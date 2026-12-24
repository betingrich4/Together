// Shared message shapes between the browser and the Room Durable Object.
// Kept dependency-free (no zod) so it can be imported from both the client
// bundle and the Worker bundle without extra weight.

export type MediaType = "movie" | "tv";

export interface SelectedMovie {
  type: MediaType;
  tmdbId: number;
  title: string;
  cover: string;
  year: string;
  /** Only present for type === "tv" */
  season?: number;
  episode?: number;
}

export interface PlaybackState {
  playing: boolean;
  positionSeconds: number;
  /** server clock ms when this state was recorded — lets clients extrapolate drift */
  updatedAt: number;
  by: string;
}

export interface Participant {
  id: string;
  name: string;
}

export interface ChatEntry {
  id: string;
  from: string;
  name: string;
  text: string;
  at: number;
}

// ---- Client -> Server ----
export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "select-movie"; movie: SelectedMovie }
  | { type: "start-watching" }
  | { type: "leave-movie" }
  | { type: "playback"; playing: boolean; positionSeconds: number }
  | { type: "chat"; text: string }
  | { type: "ping" };

// ---- Server -> Client ----
export type ServerMessage =
  | { type: "joined"; you: Participant; peer: Participant | null; full: boolean }
  | { type: "peer-joined"; peer: Participant }
  | { type: "peer-left" }
  | { type: "room-closed"; reason: string }
  | { type: "movie-selected"; movie: SelectedMovie; by: string }
  | { type: "watch-start"; movie: SelectedMovie }
  | { type: "watch-end" }
  | { type: "playback"; state: PlaybackState }
  | { type: "chat"; entry: ChatEntry }
  | { type: "sync"; movie: SelectedMovie | null; watching: boolean; playback: PlaybackState | null; chat: ChatEntry[] }
  | { type: "room-full" }
  | { type: "error"; message: string }
  | { type: "pong" };

export function randomRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
  let out = "";
  for (let i = 0; i < 6; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}
