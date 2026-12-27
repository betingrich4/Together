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
  online?: boolean;
  lastActivityAt?: number;
  isTyping?: boolean;
}

/** A trimmed-down snapshot of the message being replied to — just enough to
 * render a quoted preview, not a live reference (the original entry could
 * scroll out of the kept chat window eventually). */
export interface ChatReplyPreview {
  id: string;
  name: string;
  text: string;
}

export interface ChatEntry {
  id: string;
  from: string;
  name: string;
  text: string;
  at: number;
  replyTo?: ChatReplyPreview;
}

/** A title either of you has watched together in this room, kept so you can
 * both see "watched together" and resume exactly where you left off. Keyed
 * by type+tmdbId+season+episode so re-watching/resuming the same episode
 * updates the same entry instead of duplicating it. */
export interface WatchHistoryEntry {
  movie: SelectedMovie;
  lastPositionSeconds: number;
  /** Best known duration, so the UI can show "92% watched" — filled in by
   * whichever client last reported a duration alongside playback. */
  durationSeconds: number | null;
  finished: boolean;
  startedAt: number;
  updatedAt: number;
}

/** A lightweight, non-persisted glimpse of what your partner is currently
 * looking at in the browse dialog — never stored in room history, just
 * relayed live so the other side can see "they're looking at…". */
export interface BrowsingItem {
  tmdbId: number;
  type: MediaType;
  title: string;
  cover: string;
}

// ---- Client -> Server ----
export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "select-movie"; movie: SelectedMovie }
  | { type: "start-watching"; resumeSeconds?: number }
  | { type: "leave-movie" }
  | { type: "playback"; playing: boolean; positionSeconds: number; durationSeconds?: number }
  | { type: "chat"; text: string; replyTo?: ChatReplyPreview; clientMessageId?: string }
  | { type: "browsing"; item: BrowsingItem | null }
  | { type: "typing"; typing: boolean }
  | { type: "activity" }
  | { type: "ping" };

// ---- Server -> Client ----
export type ServerMessage =
  | { type: "joined"; you: Participant; peer: (Participant & { online: boolean }) | null; full: boolean }
  | { type: "peer-online"; peer: Participant }
  | { type: "peer-offline" }
  | { type: "room-closed"; reason: string }
  | { type: "movie-selected"; movie: SelectedMovie; by: string }
  | { type: "watch-start"; movie: SelectedMovie }
  | { type: "watch-end" }
  | { type: "playback"; state: PlaybackState }
  | { type: "chat"; entry: ChatEntry }
  | { type: "chat-accepted"; clientMessageId: string }
  | { type: "chat-error"; clientMessageId: string; message: string }
  | { type: "partner-browsing"; item: BrowsingItem | null }
  | { type: "partner-typing"; typing: boolean; name: string }
  | { type: "history"; history: WatchHistoryEntry[] }
  | {
      type: "sync";
      movie: SelectedMovie | null;
      watching: boolean;
      playback: PlaybackState | null;
      chat: ChatEntry[];
      history: WatchHistoryEntry[];
    }
  | { type: "room-full" }
  | { type: "error"; message: string }
  | { type: "pong" };

export function randomRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
  // Alphabet length is 32, so masking to 5 bits avoids modulo bias.
  // Twelve characters provide 60 bits of entropy and fit the room route's
  // existing 12-character maximum; existing 6-character codes still work.
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => alphabet[byte & 31]).join("");
}
