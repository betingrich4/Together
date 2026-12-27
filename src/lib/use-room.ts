import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BrowsingItem,
  ChatEntry,
  ClientMessage,
  PlaybackState,
  SelectedMovie,
  ServerMessage,
  WatchHistoryEntry,
} from "./room-protocol";
import { getViewerId, touchSavedRoom } from "./identity";

export type RoomConnectionStatus = "connecting" | "open" | "full" | "error";

export interface RoomSnapshot {
  status: RoomConnectionStatus;
  you: { id: string; name: string } | null;
  peer: { 
    id: string; 
    name: string;
    lastActivityAt?: number;
    isTyping?: boolean;
  } | null;
  /** Whether the peer's socket is live right now — distinct from `peer`
   * existing at all: a partner you've ever paired with is remembered
   * forever (see identity.ts), but may simply not be online this moment. */
  peerOnline: boolean;
  movie: SelectedMovie | null;
  watching: boolean;
  playback: PlaybackState | null;
  chat: ChatEntry[];
  history: WatchHistoryEntry[];
  /** What the partner is currently looking at in the browse dialog, if anything. */
  partnerBrowsing: BrowsingItem | null;
  errorMessage: string | null;
  chatAcceptedId: string | null;
  chatError: { clientMessageId: string; message: string; receivedAt: number } | null;
}

const initialSnapshot: RoomSnapshot = {
  status: "connecting",
  you: null,
  peer: null,
  peerOnline: false,
  movie: null,
  watching: false,
  playback: null,
  chat: [],
  history: [],
  partnerBrowsing: null,
  errorMessage: null,
  chatAcceptedId: null,
  chatError: null,
};

/**
 * Owns the single WebSocket connection to /api/room/:code for the lifetime
 * of the room screen.
 *
 * Every connection carries the browser's stable `viewerId` (localStorage,
 * see identity.ts) as a query param, so the Room Durable Object recognizes
 * "it's still me" across a page reload, a dropped connection, or re-opening
 * this room much later via "Reconnect" on the home screen, and reclaims the
 * same seat (with all shared history/chat intact) instead of treating it as
 * a second person leaving/joining. A dropped connection always retries —
 * the room itself never expires or closes for either side any more (see
 * durable-objects/room.ts) — except a room that's already full of two
 * *other* people, which gives up after a few quick attempts.
 */
export function useRoom(roomCode: string, name: string) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(initialSnapshot);
  const wsRef = useRef<WebSocket | null>(null);
  const attemptRef = useRef(0);
  const terminalRef = useRef(false);

  const send = useCallback((message: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (!roomCode || !name) return;

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const viewerId = getViewerId();

    function connect() {
      if (cancelled || terminalRef.current) return;
      setSnapshot((prev) => ({ ...prev, status: prev.status === "open" ? "open" : "connecting" }));
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const url = `${protocol}://${window.location.host}/api/room/${encodeURIComponent(roomCode)}?viewerId=${encodeURIComponent(viewerId)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        send({ type: "join", name });
        setSnapshot((prev) => ({ ...prev, status: "open" }));
        touchSavedRoom(roomCode);
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        if (msg.type === "room-full") {
          terminalRef.current = true;
          setSnapshot((prev) => ({ ...prev, status: "full" }));
          ws.close();
          return;
        }
        setSnapshot((prev) => {
          switch (msg.type) {
            case "joined": {
              if (msg.peer?.name) touchSavedRoom(roomCode, msg.peer.name);
              return {
                ...prev,
                you: msg.you,
                peer: msg.peer ? { id: msg.peer.id, name: msg.peer.name } : null,
                peerOnline: msg.peer?.online ?? false,
              };
            }
            case "peer-online":
              touchSavedRoom(roomCode, msg.peer.name);
              return { ...prev, peer: { ...msg.peer, lastActivityAt: msg.peer.lastActivityAt, isTyping: msg.peer.isTyping }, peerOnline: true };
            case "peer-offline":
              return { ...prev, peerOnline: false };
            case "partner-typing":
              return { ...prev, peer: prev.peer ? { ...prev.peer, isTyping: msg.typing } : null };
            case "movie-selected":
              return { ...prev, movie: msg.movie, watching: false, playback: null };
            case "watch-start":
              return { ...prev, movie: msg.movie, watching: true };
            case "watch-end":
              return { ...prev, movie: null, watching: false, playback: null };
            case "playback":
              return { ...prev, playback: msg.state };
            case "chat":
              return { ...prev, chat: [...prev.chat, msg.entry].slice(-500) };
            case "chat-accepted":
              return { ...prev, chatAcceptedId: msg.clientMessageId };
            case "chat-error":
              return { ...prev, chatError: { ...msg, receivedAt: Date.now() } };
            case "partner-browsing":
              return { ...prev, partnerBrowsing: msg.item };
            case "history":
              return { ...prev, history: msg.history };
            case "sync":
              return {
                ...prev,
                movie: msg.movie,
                watching: msg.watching,
                playback: msg.playback,
                chat: msg.chat,
                history: msg.history,
              };
            case "error":
              return { ...prev, errorMessage: msg.message };
            default:
              return prev;
          }
        });
      };

      ws.onclose = () => {
        if (cancelled || terminalRef.current) return;
        setSnapshot((prev) => ({ ...prev, status: "connecting" }));
        const attempt = attemptRef.current++;
        const delay = Math.min(800 * 2 ** attempt, 5000);
        retryTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        /* onclose follows; handled there */
      };
    }

    connect();
    return () => {
      cancelled = true;
      terminalRef.current = false;
      if (retryTimer) clearTimeout(retryTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, name]);

  return { snapshot, send };
}
