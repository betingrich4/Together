import { DurableObject } from "cloudflare:workers";
import type {
  BrowsingItem,
  ChatEntry,
  ClientMessage,
  PlaybackState,
  SelectedMovie,
  ServerMessage,
  WatchHistoryEntry,
} from "@/lib/room-protocol";

/**
 * A logical participant slot, keyed by the browser's stable `viewerId`
 * (see src/lib/identity.ts) — NOT by WebSocket. A page reload, a dropped
 * network connection, a closed tab, or an explicit "Reconnect" tap from the
 * home screen all open a brand new WebSocket, but carry the same
 * `viewerId`, so they reclaim this same seat instead of registering as a
 * second person.
 *
 * Seats are permanent once claimed — there is no grace-window expiry that
 * deletes the room any more (see the big comment on the class below for
 * why). `connected` is just "is this person's socket live right now", for
 * showing online/offline to the partner; it never causes data loss.
 */
interface Seat {
  viewerId: string;
  name: string;
  connected: boolean;
  /** ms timestamp of the most recent disconnect — kept for "last seen", not for expiry. */
  disconnectedAt: number | null;
}

interface RoomState {
  seats: Seat[];
  movie: SelectedMovie | null;
  watching: boolean;
  playback: PlaybackState | null;
  chat: ChatEntry[];
  history: WatchHistoryEntry[];
}

const MAX_CHAT = 300;
const MAX_HISTORY = 60;
const MAX_PARTICIPANTS = 2;

function historyKey(movie: SelectedMovie): string {
  return `${movie.type}:${movie.tmdbId}:${movie.season ?? 0}:${movie.episode ?? 0}`;
}

/**
 * One instance per room code. Holds the two participants' live WebSocket
 * connections plus the shared watch-together state (selected movie, whether
 * playback has started, the last known play/pause/position, chat, and watch
 * history) — all of it persisted indefinitely in Durable Object storage.
 *
 * Design note (replacing the old ephemeral model): rooms used to close and
 * wipe themselves the moment either seat's grace window expired, so chat
 * and watch history never survived a real disconnect. That's gone — a
 * pairing with your partner is meant to be a standing thing you can always
 * come back to via "Reconnect" (see routes/index.tsx and use-room.ts),
 * complete with your shared history and chat log. So a disconnect now only
 * flips `connected` to false and tells the peer "they just went offline" —
 * it never deletes anything, and reconnecting (same browser, same
 * viewerId, any time later) always just resumes this same room.
 *
 * The only thing still capacity-limited is `seats.length` itself: once two
 * distinct viewerIds have ever claimed this room's two seats, a third,
 * never-seen-before viewerId is turned away (403) rather than bumping
 * someone out — starting a *new* pairing means creating a *new* room code
 * (see routes/index.tsx's "Create a new room" flow), not overwriting this
 * one.
 */
export class Room extends DurableObject {
  private readonly sessions: Map<WebSocket, string>; // ws -> viewerId
  private state: RoomState = {
    seats: [],
    movie: null,
    watching: false,
    playback: null,
    chat: [],
    history: [],
  };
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
    if (stored) {
      // Backfill for rooms persisted before `history` existed.
      this.state = { ...stored, history: stored.history ?? [] };
    }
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

  private broadcast(message: ServerMessage, exclude?: WebSocket) {
    for (const ws of this.sessions.keys()) {
      if (ws === exclude) continue;
      this.send(ws, message);
    }
  }

  /** Returns true if this call just flipped an entry from not-finished to
   * finished — the one history change worth pushing to clients immediately
   * outside of the "leave-movie"/join paths, so the "Watched" badge shows
   * up live for both of you rather than only after a reconnect. */
  private recordHistory(movie: SelectedMovie, positionSeconds: number, durationSeconds: number | null): boolean {
    const key = historyKey(movie);
    const now = Date.now();
    const finished = durationSeconds != null && durationSeconds > 0 && positionSeconds / durationSeconds >= 0.92;
    const existing = this.state.history.find((h) => historyKey(h.movie) === key);
    let justFinished = false;
    if (existing) {
      existing.movie = movie;
      existing.lastPositionSeconds = positionSeconds;
      if (durationSeconds != null) existing.durationSeconds = durationSeconds;
      justFinished = finished && !existing.finished;
      existing.finished = finished || existing.finished;
      existing.updatedAt = now;
    } else {
      this.state.history.unshift({
        movie,
        lastPositionSeconds: positionSeconds,
        durationSeconds,
        finished,
        startedAt: now,
        updatedAt: now,
      });
      justFinished = finished;
    }
    this.state.history.sort((a, b) => b.updatedAt - a.updatedAt);
    if (this.state.history.length > MAX_HISTORY) this.state.history.length = MAX_HISTORY;
    return justFinished;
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
          peer: peerSeat?.name
            ? { id: peerSeat.viewerId, name: peerSeat.name, online: peerSeat.connected }
            : null,
          full: this.state.seats.length >= MAX_PARTICIPANTS,
        });
        this.send(ws, {
          type: "sync",
          movie: this.state.movie,
          watching: this.state.watching,
          playback: this.state.playback,
          chat: this.state.chat,
          history: this.state.history,
        });
        // Tell the peer we're here — whether this is a brand new join or a
        // reconnect after a reload/close/explicit "Reconnect" tap, from
        // their side it looks the same: the other seat just came online.
        const peerWs = peerSeat ? this.liveWsFor(peerSeat.viewerId) : undefined;
        if (peerWs) this.send(peerWs, { type: "peer-online", peer: { id: viewerId, name: seat.name } });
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
        let historyChanged = false;
        if (this.state.movie && this.state.playback) {
          this.recordHistory(this.state.movie, this.state.playback.positionSeconds, null);
          historyChanged = true;
        }
        this.state.movie = null;
        this.state.watching = false;
        this.state.playback = null;
        await this.persist();
        this.broadcast({ type: "watch-end" });
        // Push the freshly-updated history to both of you right away —
        // without this, "Continue watching together" wouldn't appear until
        // the next full reconnect (the only other time `history` is sent).
        if (historyChanged) this.broadcast({ type: "history", history: this.state.history });
        break;
      }
      case "start-watching": {
        if (!this.state.movie) break;
        // Never start a session alone — both people must be here (an
        // explicit "no watching without a connected partner" rule, not
        // just a UI nicety the server trusts blindly).
        const peerSeat = this.state.seats.find((s) => s.viewerId !== viewerId);
        if (!peerSeat || !peerSeat.connected) {
          this.send(ws, { type: "error", message: "Your watch partner isn't connected yet." });
          break;
        }
        const startAt = Math.max(0, msg.resumeSeconds ?? 0);
        this.state.watching = true;
        this.state.playback = { playing: true, positionSeconds: startAt, updatedAt: Date.now(), by: seat.name };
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
        let justFinished = false;
        if (this.state.movie) {
          justFinished = this.recordHistory(this.state.movie, state.positionSeconds, msg.durationSeconds ?? null);
        }
        await this.persist();
        this.broadcast({ type: "playback", state }, ws);
        if (justFinished) this.broadcast({ type: "history", history: this.state.history });
        break;
      }
      case "browsing": {
        const peerSeat = this.state.seats.find((s) => s.viewerId !== viewerId);
        const peerWs = peerSeat ? this.liveWsFor(peerSeat.viewerId) : undefined;
        if (peerWs) this.send(peerWs, { type: "partner-browsing", item: (msg.item ?? null) as BrowsingItem | null });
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
          ...(msg.replyTo
            ? {
                replyTo: {
                  id: String(msg.replyTo.id ?? ""),
                  name: String(msg.replyTo.name ?? "").slice(0, 40),
                  text: String(msg.replyTo.text ?? "").slice(0, 200),
                },
              }
            : {}),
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

    // Just tell the peer this side went offline — the room, its movie,
    // chat and history all stay exactly as they are. Reconnecting later
    // (same viewerId, any time) reclaims this same seat and everything's
    // still here.
    const peerSeat = this.state.seats.find((s) => s.viewerId !== viewerId);
    const peerWs = peerSeat ? this.liveWsFor(peerSeat.viewerId) : undefined;
    if (peerWs) this.send(peerWs, { type: "peer-offline" });
  }
}
