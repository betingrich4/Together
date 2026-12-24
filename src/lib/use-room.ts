import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatEntry,
  ClientMessage,
  PlaybackState,
  SelectedMovie,
  ServerMessage,
} from "./room-protocol";
import { getViewerId } from "./identity";

export type RoomConnectionStatus = "connecting" | "open" | "closed" | "full" | "error";

export interface RoomSnapshot {
  status: RoomConnectionStatus;
  closedReason: string | null;
  you: { id: string; name: string } | null;
  peer: { id: string; name: string } | null;
  movie: SelectedMovie | null;
  watching: boolean;
  playback: PlaybackState | null;
  chat: ChatEntry[];
}

const initialSnapshot: RoomSnapshot = {
  status: "connecting",
  closedReason: null,
  you: null,
  peer: null,
  movie: null,
  watching: false,
  playback: null,
  chat: [],
};

/**
 * Owns the single WebSocket connection to /api/room/:code for the lifetime
 * of the room screen.
 *
 * Every connection carries the browser's stable `viewerId` (localStorage,
 * see identity.ts) as a query param, so the Room Durable Object recognizes
 * "it's still me" across a page reload, a backgrounded tab, or a dropped
 * connection during a phone call, and reclaims the same seat instead of
 * treating it as a second person leaving/joining. Because of that, a
 * reconnect here is always safe to retry — only an explicit `room-closed`
 * from the server (the partner's seat actually expired, or this room never
 * existed for you) stops retrying.
 */
export function useRoom(roomCode: string, name: string) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(initialSnapshot);
  const wsRef = useRef<WebSocket | null>(null);
  const deliberateCloseRef = useRef(false);
  const attemptRef = useRef(0);
  const everOpenedRef = useRef(false);

  const send = useCallback((message: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    if (!roomCode || !name) return;
    deliberateCloseRef.current = false;

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const viewerId = getViewerId();

    function connect() {
      if (cancelled) return;
      setSnapshot((prev) => ({ ...prev, status: prev.status === "open" ? "open" : "connecting" }));
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const url = `${protocol}://${window.location.host}/api/room/${encodeURIComponent(roomCode)}?viewerId=${encodeURIComponent(viewerId)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        everOpenedRef.current = true;
        send({ type: "join", name });
        setSnapshot((prev) => ({ ...prev, status: "open" }));
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        setSnapshot((prev) => {
          switch (msg.type) {
            case "joined":
              return { ...prev, you: msg.you, peer: msg.peer, status: msg.full && !msg.peer ? "full" : prev.status };
            case "peer-joined":
              return { ...prev, peer: msg.peer };
            case "peer-left":
              return { ...prev, peer: null };
            case "room-closed":
              deliberateCloseRef.current = true;
              return { ...prev, status: "closed", closedReason: msg.reason };
            case "movie-selected":
              return { ...prev, movie: msg.movie, watching: false, playback: null };
            case "watch-start":
              return { ...prev, movie: msg.movie, watching: true };
            case "watch-end":
              return { ...prev, movie: null, watching: false, playback: null };
            case "playback":
              return { ...prev, playback: msg.state };
            case "chat":
              return { ...prev, chat: [...prev.chat, msg.entry].slice(-200) };
            case "sync":
              return { ...prev, movie: msg.movie, watching: msg.watching, playback: msg.playback, chat: msg.chat };
            case "room-full":
              return { ...prev, status: "full" };
            default:
              return prev;
          }
        });
      };

      ws.onclose = () => {
        if (cancelled) return;
        // A real "room-closed" (partner's seat actually expired, or the
        // room doesn't exist) already set deliberateCloseRef — don't retry
        // that. Everything else — a reload mid-flight, the tab losing its
        // connection in the background during a call, a brief network
        // drop — is worth retrying: the server holds this seat open for a
        // couple of minutes (see GRACE_MS in room.ts) specifically so this
        // keeps working and the user never gets kicked out over it.
        if (deliberateCloseRef.current) return;
        // A connection that has never once succeeded (e.g. the room was
        // already full of two other people, or the code doesn't exist)
        // isn't a reconnect scenario — stop after a few quick tries instead
        // of spinning forever.
        if (!everOpenedRef.current && attemptRef.current >= 4) {
          setSnapshot((prev) => ({ ...prev, status: "full" }));
          return;
        }
        setSnapshot((prev) => (prev.status === "closed" ? prev : { ...prev, status: "connecting" }));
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
      deliberateCloseRef.current = true;
      if (retryTimer) clearTimeout(retryTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, name]);

  return { snapshot, send };
}
