import { DurableObject } from "cloudflare:workers";
import type {
  ChatEntry,
  ClientMessage,
  PlaybackState,
  SelectedMovie,
  ServerMessage,
} from "@/lib/room-protocol";

interface ConnectionState {
  id: string;
  name: string;
}

interface RoomState {
  movie: SelectedMovie | null;
  watching: boolean;
  playback: PlaybackState | null;
  chat: ChatEntry[];
}

const MAX_CHAT = 100;
const MAX_PARTICIPANTS = 2;

/**
 * One instance per room code. Holds the two participants' live WebSocket
 * connections plus the shared watch-together state (selected movie, whether
 * playback has started, the last known play/pause/position, and chat).
 *
 * Uses the WebSocket Hibernation API so an idle room (both peers just
 * watching, no messages) doesn't keep burning Worker CPU/duration — state is
 * restored from `ws.deserializeAttachment()` / durable storage on wake.
 *
 * Closing behavior: if either participant disconnects, the room is
 * considered over — the remaining peer is told immediately ("room-closed")
 * and their socket is closed too, matching the "if one person closes the
 * site, the other person's session ends" requirement.
 */
export class Room extends DurableObject {
  private readonly sessions: Map<WebSocket, ConnectionState>;
  private state: RoomState = { movie: null, watching: false, playback: null, chat: [] };
  private loaded = false;

  constructor(ctx: DurableObjectState<Env>, env: Env) {
    super(ctx, env);
    this.sessions = new Map();
    this.ctx.getWebSockets().forEach((ws) => {
      const attachment = ws.deserializeAttachment() as ConnectionState | null;
      if (attachment) this.sessions.set(ws, attachment);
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

  private broadcast(message: ServerMessage, exclude?: WebSocket) {
    for (const ws of this.sessions.keys()) {
      if (ws === exclude) continue;
      this.send(ws, message);
    }
  }

  private peerOf(ws: WebSocket): WebSocket | undefined {
    for (const key of this.sessions.keys()) if (key !== ws) return key;
    return undefined;
  }

  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get("Upgrade");
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== "websocket") {
      return new Response("Expected Upgrade: websocket", { status: 426 });
    }
    await this.ensureLoaded();

    if (this.sessions.size >= MAX_PARTICIPANTS) {
      // Reject politely with a normal HTTP response rather than opening and
      // immediately closing a socket (cleaner on flaky mobile networks).
      return new Response("Room is full", { status: 403 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    const connectionState: ConnectionState = { id: crypto.randomUUID(), name: "" };
    server.serializeAttachment(connectionState);
    this.ctx.acceptWebSocket(server);
    this.sessions.set(server, connectionState);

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
    const me = this.sessions.get(ws);
    if (!me) return;

    switch (msg.type) {
      case "join": {
        const name = String(msg.name ?? "").trim().slice(0, 40) || "Guest";
        me.name = name;
        ws.serializeAttachment(me);
        const peerWs = this.peerOf(ws);
        const peerState = peerWs ? this.sessions.get(peerWs) : undefined;
        this.send(ws, {
          type: "joined",
          you: { id: me.id, name: me.name },
          peer: peerState ? { id: peerState.id, name: peerState.name } : null,
          full: this.sessions.size >= MAX_PARTICIPANTS,
        });
        this.send(ws, {
          type: "sync",
          movie: this.state.movie,
          watching: this.state.watching,
          playback: this.state.playback,
          chat: this.state.chat,
        });
        if (peerWs) this.send(peerWs, { type: "peer-joined", peer: { id: me.id, name: me.name } });
        break;
      }
      case "select-movie": {
        this.state.movie = msg.movie;
        this.state.watching = false;
        this.state.playback = null;
        await this.persist();
        this.broadcast({ type: "movie-selected", movie: msg.movie, by: me.name });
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
        this.state.playback = { playing: true, positionSeconds: 0, updatedAt: Date.now(), by: me.name };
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
          by: me.name,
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
          from: me.id,
          name: me.name,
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
    await this.closeOut(ws, "Your watch partner left the room.");
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.closeOut(ws, "Connection lost with your watch partner.");
  }

  private async closeOut(ws: WebSocket, reason: string) {
    this.sessions.delete(ws);
    const peerWs = this.peerOf(ws);
    if (peerWs) {
      this.send(peerWs, { type: "room-closed", reason });
      try {
        peerWs.close(1000, "room-closed");
      } catch {
        /* already closing */
      }
      this.sessions.delete(peerWs);
    }
    // Reset room state so a fresh pair joining the same code starts clean.
    this.state = { movie: null, watching: false, playback: null, chat: [] };
    await this.ctx.storage.deleteAll();
    this.loaded = true;
  }
}
