import { DurableObject } from "cloudflare:workers";
import type {
  ChatEntry,
  ClientMessage,
  PlaybackState,
  SelectedMovie,
  ServerMessage,
} from "@/lib/room-protocol";

/**
 * A logical participant slot, keyed by the browser's stable `viewerId`
 * (see src/lib/identity.ts) — NOT by WebSocket. A page reload, a dropped
 * network connection while backgrounded (e.g. taking a phone call), or a
 * brief tab suspend all open a brand new WebSocket, but carry the same
 * `viewerId`, so they reclaim this same seat instead of registering as a
 * second person.
 */
interface Seat {
  viewerId: string;
  name: string;
  connected: boolean;
  /** ms timestamp of the most recent disconnect, while still inside its grace window. */
  disconnectedAt: number | null;
}

interface RoomState {
  seats: Seat[];
  movie: SelectedMovie | null;
  watching: boolean;
  playback: PlaybackState | null;
  chat: ChatEntry[];
}

const MAX_CHAT = 100;
const MAX_PARTICIPANTS = 2;

// How long a seat stays reserved after its socket drops before the room
// gives up on it and closes for good. Long enough to survive a reload or a
// short phone call interrupting the tab; short enough that a genuine
// "my partner left" still resolves in a reasonable time.
const GRACE_MS = 2 * 60 * 1000;

/**
 * One instance per room code. Holds the two participants' live WebSocket
 * connections plus the shared watch-together state (selected movie, whether
 * playback has started, the last known play/pause/position, and chat).
 *
 * Uses the WebSocket Hibernation API so an idle room (both peers just
 * watching, no messages) doesn't keep burning Worker CPU/duration — state is
 * restored from `ws.deserializeAttachment()` / durable storage on wake.
 *
 * Closing behavior: a dropped socket does NOT immediately end the room —
 * the owning seat is marked disconnected and gets a grace window (see
 * GRACE_MS) to reconnect with the same viewerId (reload, call, brief
 * network blip). Only once a seat's grace window actually expires without a
 * reconnect does the room close for both sides ("room-closed"), matching
 * the "if someone truly leaves, the other person's session ends too"
 * requirement — it's just no longer triggered by a reload.
 */
export class Room extends DurableObject {
  private readonly sessions: Map<WebSocket, string>; // ws -> viewerId
  private state: RoomState = { seats: [], movie: null, watching: false, playback: null, chat: [] };
  private loaded = false;

  constructor(ctx: DurableObjectState<Env>, env: Env) {
    super(ctx, env);
    this.sessions = new Map();
    this.ctx.getWebSockets().forEach((ws) => {
      const viewerId = ws.deserializeAttachment() as string | null;
      if (viewerId) this.sessions.set(ws, viewerId);
    });
  }

  private async ensureLoaded() {
    if (this.loaded) return;
    const stored = await this.ctx.storage.get<RoomState>("state");
    if (stored) this.state = stored;
    this.loaded = true;
  }

  private async persist() {
    await this.ctx.storage.put("state", this.state);
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      /* socket already gone */
    }
  }

  private liveWsFor(viewerId: string | undefined): WebSocket | undefined {
    if (!viewerId) return undefined;
    for (const [ws, vid] of this.sessions) if (vid === viewerId) return ws;
    return undefined;
  }

  private peerOf(ws: WebSocket): WebSocket | undefined {
    for (const key of this.sessions.keys()) if (key !== ws) return key;
    return undefined;
  }

  private broadcast(message: ServerMessage, exclude?: WebSocket) {
    for (const ws of this.sessions.keys()) {
      if (ws === exclude) continue;
      this.send(ws, message);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get("Upgrade");
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426 });
    }
    await this.ensureLoaded();

    // The browser sends its stable per-device viewerId (see identity.ts) as
    // a query param so we can tell "you, reconnecting" apart from "a new
    // second person" before ever accepting the socket.
    const url = new URL(request.url);
    const viewerId = (url.searchParams.get("viewerId") ?? "").trim().slice(0, 100) || crypto.randomUUID();

    const existingSeat = this.state.seats.find((s) => s.viewerId === viewerId);
    if (!existingSeat && this.state.seats.length >= MAX_PARTICIPANTS) {
      // Reject politely with a normal HTTP response rather than opening and
      // immediately closing a socket (cleaner on flaky mobile networks).
      return new Response("Room is full", { status: 403 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    server.serializeAttachment(viewerId);
    this.ctx.acceptWebSocket(server);

    // Drop any stale socket still registered for this viewerId — e.g. a
    // half-dead connection from a tab that reloaded without a clean close —
    // so the new one is the single live connection for this seat.
    for (const [ws, vid] of this.sessions) {
      if (vid === viewerId && ws !== server) {
        this.sessions.delete(ws);
        try {
          ws.close(1000, "replaced-by-reconnect");
        } catch {
          /* already closing */
        }
      }
    }
    this.sessions.set(server, viewerId);

    if (existingSeat) {
      existingSeat.connected = true;
      existingSeat.disconnectedAt = null;
    } else {
      this.state.seats.push({ viewerId, name: "", connected: true, disconnectedAt: null });
    }
    await this.persist();
    await this.rescheduleAlarm();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    await this.ensureLoaded();
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    let msg: ClientMessage;
    try {
      msg = JSON.parse(text) as ClientMessage;
    } catch {
      return;
    }
    const viewerId = this.sessions.get(ws);
    if (!viewerId) return;
    const seat = this.state.seats.find((s) => s.viewerId === viewerId);
    if (!seat) return;

    switch (msg.type) {
      case "join": {
        const name = String(msg.name ?? "").trim().slice(0, 40) || "Guest";
        seat.name = name;
        seat.connected = true;
        seat.disconnectedAt = null;
        await this.persist();
        const peerSeat = this.state.seats.find((s) => s.viewerId !== viewerId);
        this.send(ws, {
          type: "joined",
          you: { id: viewerId, name: seat.name },
          peer: peerSeat?.name ? { id: peerSeat.viewerId, name: peerSeat.name } : null,
          full: this.state.seats.length >= MAX_PARTICIPANTS,
        });
        this.send(ws, {
          type: "sync",
          movie: this.state.movie,
          watching: this.state.watching,
          playback: this.state.playback,
          chat: this.state.chat,
        });
        // Tell the peer we're here — whether this is a brand new join or a
        // reconnect after a reload/dropped call, from their side it looks
        // the same: the other seat is back.
        const peerWs = peerSeat ? this.liveWsFor(peerSeat.viewerId) : undefined;
        if (peerWs) this.send(peerWs, { type: "peer-joined", peer: { id: viewerId, name: seat.name } });
        break;
      }
      case "select-movie": {
        this.state.movie = msg.movie;
        this.state.watching = false;
        this.state.playback = null;
        await this.persist();
        this.broadcast({ type: "movie-selected", movie: msg.movie, by: seat.name });
        break;
      }
      case "leave-movie": {
        this.state.movie = null;
        this.state.watching = false;
        this.state.playback = null;
        await this.persist();
        this.broadcast({ type: "watch-end" });
        break;
      }
      case "start-watching": {
        if (!this.state.movie) break;
        this.state.watching = true;
        this.state.playback = { playing: true, positionSeconds: 0, updatedAt: Date.now(), by: seat.name };
        await this.persist();
        this.broadcast({ type: "watch-start", movie: this.state.movie });
        this.broadcast({ type: "playback", state: this.state.playback });
        break;
      }
      case "playback": {
        if (!this.state.watching) break;
        const state: PlaybackState = {
          playing: Boolean(msg.playing),
          positionSeconds: Number(msg.positionSeconds) || 0,
          updatedAt: Date.now(),
          by: seat.name,
        };
        this.state.playback = state;
        await this.persist();
        this.broadcast({ type: "playback", state }, ws);
        break;
      }
      case "chat": {
        const value = String(msg.text ?? "").trim().slice(0, 500);
        if (!value) break;
        const entry: ChatEntry = {
          id: crypto.randomUUID(),
          from: viewerId,
          name: seat.name,
          text: value,
          at: Date.now(),
        };
        this.state.chat.push(entry);
        if (this.state.chat.length > MAX_CHAT) this.state.chat.shift();
        await this.persist();
        this.broadcast({ type: "chat", entry });
        break;
      }
      case "ping": {
        this.send(ws, { type: "pong" });
        break;
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.closeOut(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.closeOut(ws);
  }

  private async closeOut(ws: WebSocket) {
    await this.ensureLoaded();
    const viewerId = this.sessions.get(ws);
    this.sessions.delete(ws);
    if (!viewerId) return;

    const seat = this.state.seats.find((s) => s.viewerId === viewerId);
    if (seat) {
      seat.connected = false;
      seat.disconnectedAt = Date.now();
      await this.persist();
    }

    // Don't nuke the room yet — just let the peer know this side dropped.
    // It might be a reload, a backgrounded tab, or a phone call; the seat
    // stays reserved until GRACE_MS passes without a reconnect (see alarm()).
    const peerSeat = this.state.seats.find((s) => s.viewerId !== viewerId);
    const peerWs = peerSeat ? this.liveWsFor(peerSeat.viewerId) : undefined;
    if (peerWs) this.send(peerWs, { type: "peer-left" });

    await this.rescheduleAlarm();
  }

  private async rescheduleAlarm() {
    const deadlines = this.state.seats
      .filter((s) => !s.connected && s.disconnectedAt)
      .map((s) => s.disconnectedAt! + GRACE_MS);
    if (deadlines.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.min(...deadlines));
  }

  async alarm(): Promise<void> {
    await this.ensureLoaded();
    const now = Date.now();
    const expired = this.state.seats.some(
      (s) => !s.connected && s.disconnectedAt !== null && now - s.disconnectedAt >= GRACE_MS,
    );
    if (expired) {
      await this.finalizeClose("Your watch partner left the room.");
    } else {
      await this.rescheduleAlarm();
    }
  }

  private async finalizeClose(reason: string) {
    for (const ws of this.sessions.keys()) {
      this.send(ws, { type: "room-closed", reason });
      try {
        ws.close(1000, "room-closed");
      } catch {
        /* already closing */
      }
    }
    this.sessions.clear();
    // Reset room state so a fresh pair joining the same code starts clean.
    this.state = { seats: [], movie: null, watching: false, playback: null, chat: [] };
    await this.ctx.storage.deleteAll();
    await this.ctx.storage.deleteAlarm();
    this.loaded = true;
  }
}
