// Browser-remembered display name — no password, no account server-side.
// Just a localStorage value plus a stable per-browser id used to tell
// "you" apart from your partner inside a room.
const NAME_KEY = "together:display-name";
const ID_KEY = "together:viewer-id";

export function getStoredName(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(NAME_KEY) ?? "";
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
    let id = window.localStorage.getItem(ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      window.localStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}
