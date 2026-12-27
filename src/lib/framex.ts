// Low-level FRAMEX fetch helper — mirrors src/lib/bera.ts's shape (auth
// header, env var lookup, small JSON convenience) but for the FRAMEX API
// (https://framex.wolvarex.com/api), which this app uses as the *primary*
// movie data/streaming source, with BERA kept as the automatic fallback
// (see src/lib/movies.functions.ts for the try-FRAMEX-then-BERA wiring).
//
// FRAMEX is token-metered (1 token = 1 request, flat KES 0.01; issuing a
// stream/playback URL also costs 1 token; HLS segment/range follow-through
// for an already-issued stream is free) — see framex-movies.ts for the
// caching built on top of this to conserve the configured key's balance.
//
// Important: FRAMEX enforces a per-project allowed-domain check even on
// pure server-to-server calls, keyed off the `Origin` header (not
// `Referer` — confirmed via live testing). The project backing this key is
// configured to allow any `*.workers.dev` origin, which is why every
// request here sends a fixed, literal `https://together.workers.dev`
// Origin — it doesn't need to match where this Worker is actually
// deployed, only the allow-listed pattern on FRAMEX's side.
export const FRAMEX_BASE_URL = "https://framex.wolvarex.com/api";
const BASE = FRAMEX_BASE_URL;
export const FRAMEX_USER_AGENT = "TogetherApp/1.0";
export const FRAMEX_ORIGIN = "https://together.workers.dev";

import { safeStreamUrl } from "./stream-token";

export class FramexError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isInsufficientTokens(err: unknown): boolean {
  return err instanceof FramexError && (err.status === 402 || err.code === "INSUFFICIENT_TOKENS");
}

async function framexKey(envVarFn: (name: string) => Promise<string | undefined>): Promise<string> {
  return (await envVarFn("FRAMEX_API_KEY")) || "";
}

export async function framexFetch<T = unknown>(
  path: string,
  params?: Record<string, string | number | undefined>,
): Promise<T> {
  const { envVar } = await import("./bera");
  const key = await framexKey(envVar);
  // BASE already has a path component (`/api`) — `new URL(path, BASE)` with
  // a leading-slash `path` resolves relative to the *origin*, silently
  // discarding `/api` entirely (e.g. "/v1/movies/popular" against
  // "https://framex.wolvarex.com/api" becomes
  // "https://framex.wolvarex.com/v1/movies/popular", a 404 HTML page, not
  // JSON). Stripping the leading slash and anchoring BASE with a trailing
  // one makes URL resolution append instead of replace.
  const url = new URL(path.replace(/^\/+/, ""), BASE.endsWith("/") ? BASE : `${BASE}/`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: {
        "X-API-Key": key,
        Origin: FRAMEX_ORIGIN,
        "User-Agent": FRAMEX_USER_AGENT,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new FramexError("Could not reach FRAMEX.", 502);
  }
  if (!res.ok) {
    let message = `FRAMEX request failed (${res.status}).`;
    let code: string | undefined;
    try {
      const body = (await res.json()) as { error?: string | { message?: string; code?: string } };
      if (typeof body?.error === "string") message = body.error;
      else if (body?.error?.message) {
        message = body.error.message;
        code = body.error.code;
      }
    } catch {
      /* non-JSON error body */
    }
    throw new FramexError(message, res.status, code);
  }
  return (await res.json()) as T;
}

/** Probe an already-issued FRAMEX stream/playlist URL for real reachability.
 * Free follow-through per FRAMEX's own billing docs (no extra token spent) —
 * used to confirm a signed URL actually resolves before handing it to a
 * client, since `/v1/stream-url` itself returns 200 even for ids with no
 * real backing source (confirmed in testing: the signed URL is issued
 * unconditionally; only fetching it reveals a 502 for a bad id). */
export async function probeFramexStream(url: string, headers: Record<string, string> = {}): Promise<boolean> {
  try {
    let currentUrl = await safeStreamUrl(url);
    if (!currentUrl) return false;
    let requestHeaders: Record<string, string> = { ...headers, Origin: FRAMEX_ORIGIN, Range: "bytes=0-512" };
    for (let redirects = 0; redirects <= 5; redirects++) {
      const res = await fetch(currentUrl, {
        headers: requestHeaders,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status < 300 || res.status >= 400) {
        await res.body?.cancel();
        return res.ok || res.status === 206;
      }
      const location = res.headers.get("location");
      await res.body?.cancel();
      if (!location) return false;
      const nextUrl = await safeStreamUrl(new URL(location, currentUrl).href);
      if (!nextUrl) return false;
      if (new URL(currentUrl).origin !== new URL(nextUrl).origin) {
        requestHeaders = Object.fromEntries(
          Object.entries(requestHeaders).filter(([key]) =>
            !["authorization", "cookie", "proxy-authorization", "x-api-key"].includes(key.toLowerCase()),
          ),
        );
      }
      currentUrl = nextUrl;
    }
    return false;
  } catch {
    return false;
  }
}
