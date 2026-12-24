import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatEntry,
  ClientMessage,
  PlaybackState,
  SelectedMovie,
  ServerMessage,
} from "./room-protocol";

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
 * of the room screen. Reconnection is intentionally NOT automatic on a
 * peer-initiated close — per the "room closes instantly for both sides"
 * requirement, a close means the session is over, not a network blip to
 * retry past. Transient network drops (onclose without a room-closed
 * message) do get one quiet retry.
 */
export function useRoom(roomCode: string, name: string) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(initialSnapshot);
  const wsRef = useRef<WebSocket | null>(null);
  const deliberateCloseRef = useRef(false);
  const retriedRef = useRef(false);

  const send = useCallback((message: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    if (!roomCode || !name) return;
    deliberateCloseRef.current = false;

    let cancelled = false;

    function connect() {
      if (cancelled) return;
      setSnapshot((prev) => ({ ...prev, status: "connecting" }));
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${protocol}://${window.location.host}/api/room/${encodeURIComponent(roomCode)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        retriedRef.current = false;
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
        if (deliberateCloseRef.current) return;
        if (!retriedRef.current) {
          // One quiet reconnect attempt for a transient drop; a real
          // peer-initiated close already set status to "closed" above and
          // deliberateCloseRef prevents retrying that case.
          retriedRef.current = true;
          setTimeout(connect, 800);
          return;
        }
        setSnapshot((prev) => (prev.status === "closed" ? prev : { ...prev, status: "error" }));
      };

      ws.onerror = () => {
        /* onclose follows; handled there */
      };
    }

    connect();
    return () => {
      cancelled = true;
      deliberateCloseRef.current = true;
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, name]);

  return { snapshot, send };
}
