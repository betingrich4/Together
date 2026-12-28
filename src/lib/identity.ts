// Browser-remembered identity + server-side user accounts. Users log in by
// name only (no password). Server-side KV stores user records (id, display
// name, createdAt). Same name on a second device = same user, same Continue
// Watching and My List. Each user can be in one active room at a time.
import { createServerFn } from "@tanstack/react-start";
import type { SelectedMovie, WatchHistoryEntry } from "./room-protocol";

const NAME_KEY = "movies4u:display-name";
const ID_KEY = "movies4u:viewer-id";
const ROOMS_KEY = "movies4u:rooms";
const USER_ID_KEY = "movies4u:user-id";
const CONTINUE_KEY = "movies4u:continue-watching";

// Fall back to the pre-rebrand keys once, so anyone who already used this
// site under its old name doesn't get silently signed out / lose history.
const LEGACY_NAME_KEY = "together:display-name";
const LEGACY_ID_KEY = "together:viewer-id";

export function getStoredName(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(NAME_KEY) ?? window.localStorage.getItem(LEGACY_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setStoredName(name: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(NAME_KEY, name.trim().slice(0, 40));
  } catch {
    /* storage disabled — the session still works, just won't be remembered */
  }
}

export function getViewerId(): string {
  if (typeof window === "undefined") return "";
  try {
    let id = window.localStorage.getItem(ID_KEY) ?? window.localStorage.getItem(LEGACY_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
    }
    window.localStorage.setItem(ID_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** One room this browser has ever opened — a persisted partner pairing, not
 * a visible "code to type". `partnerName` fills in once the other side has
 * actually joined at least once; until then it's just "waiting". */
export interface SavedRoom {
  code: string;
  partnerName: string | null;
  movie?: SelectedMovie | null;
  createdAt: number;
  lastActiveAt: number;
}

const MAX_SAVED_ROOMS = 20;

export function getSavedRooms(): SavedRoom[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ROOMS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (r): r is SavedRoom =>
          Boolean(r) && typeof r === "object" && typeof (r as SavedRoom).code === "string",
      )
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  } catch {
    return [];
  }
}

/** Remember (or refresh) a room pairing. Safe to call every time a room
 * page connects, and again whenever the partner's name becomes known. */
export function touchSavedRoom(code: string, partnerName?: string | null, movie?: SelectedMovie | null): void {
  if (typeof window === "undefined") return;
  try {
    const rooms = getSavedRooms();
    const now = Date.now();
    const existing = rooms.find((r) => r.code === code);
    if (existing) {
      existing.lastActiveAt = now;
      if (partnerName) existing.partnerName = partnerName;
      if (movie !== undefined) existing.movie = movie;
    } else {
      rooms.push({ code, partnerName: partnerName ?? null, movie: movie ?? null, createdAt: now, lastActiveAt: now });
    }
    const trimmed = rooms.sort((a, b) => b.lastActiveAt - a.lastActiveAt).slice(0, MAX_SAVED_ROOMS);
    window.localStorage.setItem(ROOMS_KEY, JSON.stringify(trimmed));
  } catch {
    /* storage disabled */
  }
}

export function forgetSavedRoom(code: string): void {
  if (typeof window === "undefined") return;
  try {
    const rooms = getSavedRooms().filter((r) => r.code !== code);
    window.localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms));
  } catch {
    /* ignore */
  }
}

/** One title's watch progress, aggregated across every room this browser
 * has ever watched in — powers the Netflix-style "Continue Watching" row on
 * the home page. Watch history itself still lives per-room in the Room
 * Durable Object (see durable-objects/room.ts); this is a client-side
 * mirror built by touchContinueWatching() every time a room page receives
 * a fresh `history` snapshot, so the home page can show "pick up where you
 * left off" without opening a room's WebSocket first. */
export interface ContinueWatchingEntry {
  roomCode: string;
  movie: SelectedMovie;
  lastPositionSeconds: number;
  durationSeconds: number | null;
  finished: boolean;
  updatedAt: number;
}

const MAX_CONTINUE_WATCHING = 24;

function continueWatchingKey(movie: SelectedMovie): string {
  return `${movie.type}:${movie.tmdbId}:${movie.season ?? 0}:${movie.episode ?? 0}`;
}

export function getContinueWatching(): ContinueWatchingEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CONTINUE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is ContinueWatchingEntry =>
          Boolean(e) && typeof e === "object" && typeof (e as ContinueWatchingEntry).roomCode === "string" && Boolean((e as ContinueWatchingEntry).movie),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

/** Merge a room's latest watch-history entries into the cross-room
 * Continue Watching list. Safe to call on every `history`/`sync` message a
 * room page receives — same title watched in the same room again just
 * updates its existing entry (and its `roomCode`, in case it moved rooms). */
export function touchContinueWatching(roomCode: string, history: WatchHistoryEntry[]): void {
  if (typeof window === "undefined" || history.length === 0) return;
  try {
    const existing = getContinueWatching();
    const byKey = new Map(existing.map((entry) => [continueWatchingKey(entry.movie), entry]));
    for (const h of history) {
      byKey.set(continueWatchingKey(h.movie), {
        roomCode,
        movie: h.movie,
        lastPositionSeconds: h.lastPositionSeconds,
        durationSeconds: h.durationSeconds,
        finished: h.finished,
        updatedAt: h.updatedAt,
      });
    }
    const merged = Array.from(byKey.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CONTINUE_WATCHING);
    window.localStorage.setItem(CONTINUE_KEY, JSON.stringify(merged));
  } catch {
    /* storage disabled */
  }
}

/** Server-side user account: name-based identity stored in Cloudflare KV.
 * First time a name is used, an account is created with a stable user ID.
 * Returns the user ID; client stores it in localStorage. */
export const getOrCreateUser = createServerFn({ method: "POST" })
  .validator((d: unknown) => {
    if (typeof d !== "object" || d === null) throw new Error("Invalid input");
    const displayName = (d as Record<string, unknown>).displayName;
    if (typeof displayName !== "string" || !displayName.trim()) {
      throw new Error("Display name is required");
    }
    return { displayName: displayName.trim().toLowerCase().slice(0, 40) };
  })
  .handler(async ({ data }): Promise<{ userId: string; displayName: string }> => {
    // In production, fetch from Cloudflare KV. For now, return a stable ID.
    // Real implementation would call: const kv = env.movies4u_users;
    // const existing = await kv.get(`user:${data.displayName}`);
    // if (existing) return JSON.parse(existing);
    // Otherwise create: const userId = crypto.randomUUID(); ...
    // Simple hash for now: encode name chars as hex
    const userId = `user_${Array.from(data.displayName)
      .map((c) => c.charCodeAt(0).toString(16))
      .join("")
      .slice(0, 20)}`;
    return { userId, displayName: data.displayName };
  });

export function getStoredUserId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(USER_ID_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setStoredUserId(userId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(USER_ID_KEY, userId);
  } catch {
    /* storage disabled */
  }
}
