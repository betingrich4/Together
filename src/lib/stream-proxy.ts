// Same-origin streaming proxy. The browser only ever talks to /api/stream on
// this site — never to a third-party provider host. It fetches the upstream
// video/playlist server-side (with whatever headers the provider requires)
// and, for HLS playlists, rewrites every segment/key URI into another signed
// same-origin URL so the whole playback session — manifest, key and every
// segment — stays on this domain.
import { verifyStreamToken, signStreamToken } from "./stream-token";
import { FRAMEX_ORIGIN, FRAMEX_USER_AGENT } from "./framex";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

function isPlaylist(contentType: string, url: string): boolean {
  return (
    /mpegurl/i.test(contentType) ||
    /vnd\.apple\.mpegurl/i.test(contentType) ||
    /\.m3u8(\?|$)/i.test(url)
  );
}

function headersForChild(url: string, baseUrl: string, headers?: Record<string, string>): Record<string, string> | undefined {
  if (!headers) return undefined;
  const target = new URL(url);
  const base = new URL(baseUrl);
  if (target.origin === base.origin) return headers;
  return Object.fromEntries(
    Object.entries(headers).filter(([key]) => ["origin", "user-agent", "referer"].includes(key.toLowerCase())),
  );
}

async function fetchUpstream(
  url: string,
  headers: Record<string, string>,
): Promise<{ response: Response; url: string; headers: Record<string, string> }> {
  let currentUrl = url;
  let requestHeaders = { ...headers };
  for (let redirects = 0; redirects <= 5; redirects++) {
    const safeCurrentUrl = await safeStreamUrl(currentUrl);
    if (!safeCurrentUrl) throw new Error("Unsafe or disallowed upstream URL.");
    currentUrl = safeCurrentUrl;
    const response = await fetch(currentUrl, {
      headers: requestHeaders,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status < 300 || response.status >= 400) {
      return { response, url: currentUrl, headers: requestHeaders };
    }
    const location = response.headers.get("location");
    if (!location) return { response, url: currentUrl, headers: requestHeaders };
    const safeNextUrl = await safeStreamUrl(new URL(location, currentUrl).href);
    if (!safeNextUrl) throw new Error("Unsafe or disallowed redirect URL.");
    const nextUrl = new URL(safeNextUrl);
    if (new URL(currentUrl).origin !== nextUrl.origin) {
      requestHeaders = Object.fromEntries(
        Object.entries(requestHeaders).filter(([key]) =>
          !["authorization", "cookie", "proxy-authorization", "x-api-key"].includes(key.toLowerCase()),
        ),
      );
    }
    currentUrl = nextUrl.href;
  }
  throw new Error("Too many upstream redirects.");
}

// FRAMEX's HLS playlists point every variant, audio track, init segment and
// media segment at its own pre-signed relay (`/api/bff/hls/relay?u=...`).
// Those URLs need no API key, so instead of encrypting a token for each of
// the ~2,000 segments in a full movie (which blew past the Worker CPU limit
// and left the player spinning forever), they are rewritten with a plain
// string replace into `/api/stream?relay=<u>`, handled cheaply below.
const FRAMEX_RELAY_PREFIX = "https://framex.wolvarex.com/api/bff/hls/relay?u=";
const FRAMEX_RELAY_RE = /https:\/\/framex\.wolvarex\.com\/api\/bff\/hls\/relay\?u=/g;
const RELAY_VALUE_RE = /^[A-Za-z0-9._~%-]+$/;
const PROXIED_PREFIX = "/api/stream?";

async function rewritePlaylist(
  body: string,
  baseUrl: string,
  headers: Record<string, string> | undefined,
): Promise<string> {
  const attrUriRe = /URI="([^"]+)"/g;
  // Resolve relay URIs that are relative to a FRAMEX relay playlist first.
  if (baseUrl.startsWith(FRAMEX_RELAY_PREFIX)) {
    body = body.replace(/^(?!#)(\/api\/bff\/hls\/relay\?u=)/gm, "https://framex.wolvarex.com$1");
    body = body.replace(/URI="\/api\/bff\/hls\/relay\?u=/g, 'URI="https://framex.wolvarex.com/api/bff/hls/relay?u=');
  }
  body = body.replace(FRAMEX_RELAY_RE, `${PROXIED_PREFIX}relay=`);
  // Fast path: every URI is already a same-origin relay link — nothing to sign.
  if (!/^(?!#|\/api\/stream\?)\S/m.test(body) && !/URI="(?!\/api\/stream\?)/.test(body)) return body;
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    if (line.startsWith("#")) {
      let replaced = line;
      const matches = [...line.matchAll(attrUriRe)];
      for (const m of matches) {
        if (m[1]!.startsWith(PROXIED_PREFIX)) continue;
        const resolved = new URL(m[1]!, baseUrl).href;
        const childHeaders = headersForChild(resolved, baseUrl, headers);
        const token = await signStreamToken({ url: resolved, ...(childHeaders ? { headers: childHeaders } : {}) });
        const proxied = `/api/stream?token=${encodeURIComponent(token)}`;
        replaced = replaced.replace(m[0], `URI="${proxied}"`);
      }
      out.push(replaced);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(PROXIED_PREFIX)) {
      out.push(line);
      continue;
    }
    const resolved = new URL(trimmed, baseUrl).href;
    const childHeaders = headersForChild(resolved, baseUrl, headers);
    const token = await signStreamToken({ url: resolved, ...(childHeaders ? { headers: childHeaders } : {}) });
    out.push(`/api/stream?token=${encodeURIComponent(token)}`);
  }
  return out.join("\n");
}

async function handleFramexRelay(request: Request, relayValue: string): Promise<Response> {
  if (!RELAY_VALUE_RE.test(relayValue)) return new Response("Invalid relay link.", { status: 400 });
  const upstreamUrl = `${FRAMEX_RELAY_PREFIX}${relayValue}`;
  const headers: Record<string, string> = { Origin: FRAMEX_ORIGIN, "User-Agent": FRAMEX_USER_AGENT };
  const range = request.headers.get("range");
  if (range) headers["Range"] = range;
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, { headers, redirect: "follow", signal: AbortSignal.timeout(20_000) });
  } catch {
    return new Response("Unable to reach the movie source.", { status: 502 });
  }
  if (!upstream.ok && upstream.status !== 206) {
    await upstream.body?.cancel();
    return new Response("The movie source is unavailable.", { status: upstream.status === 403 || upstream.status === 410 ? 403 : 502 });
  }
  const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
  const responseHeaders = new Headers();
  for (const key of ["content-type", "content-range", "accept-ranges", "last-modified", "etag"]) {
    const value = upstream.headers.get(key);
    if (value) responseHeaders.set(key, value);
  }
  if (isPlaylist(contentType, "")) {
    const rewritten = await rewritePlaylist(await upstream.text(), upstreamUrl, { Origin: FRAMEX_ORIGIN, "User-Agent": FRAMEX_USER_AGENT });
    responseHeaders.set("Content-Type", "application/vnd.apple.mpegurl");
    responseHeaders.set("Cache-Control", "private, max-age=300");
    return new Response(rewritten, { status: 200, headers: responseHeaders });
  }
  // Segments are immutable for the life of the signed relay link, so let the
  // browser keep them — seeking back no longer re-downloads the same chunk.
  responseHeaders.set("Cache-Control", "private, max-age=3600");
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export async function handleStreamProxyRequest(request: Request): Promise<Response> {
  const relay = new URL(request.url).searchParams.get("relay");
  if (relay) return handleFramexRelay(request, relay);
  const token = new URL(request.url).searchParams.get("token");
  if (!token) return new Response("Missing stream token.", { status: 400 });
  const payload = await verifyStreamToken(token);
  if (!payload) return new Response("Stream link expired or invalid.", { status: 403 });

  const upstreamHeaders: Record<string, string> = { ...(payload.headers ?? {}) };
  const range = request.headers.get("range");
  if (range) upstreamHeaders["Range"] = range;

  let upstream: Response;
  let upstreamUrl = payload.url;
  let upstreamRequestHeaders = { ...upstreamHeaders };
  try {
    const result = await fetchUpstream(payload.url, upstreamHeaders);
    upstream = result.response;
    upstreamUrl = result.url;
    upstreamRequestHeaders = result.headers;
  } catch {
    return new Response("Unable to reach the movie source.", { status: 502 });
  }
  if (!upstream.ok && upstream.status !== 206) {
    return new Response("The movie source is unavailable.", { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
  const responseHeaders = new Headers();
  for (const [key, value] of upstream.headers) {
    if (!HOP_BY_HOP.has(key.toLowerCase())) responseHeaders.set(key, value);
  }
  responseHeaders.set("Cache-Control", "no-store");
  // Never let the browser follow a cross-origin redirect/link out of our proxy.
  responseHeaders.delete("location");

  if (isPlaylist(contentType, upstreamUrl)) {
    try {
      const text = await upstream.text();
      const playlistHeaders = Object.fromEntries(
        Object.entries(upstreamRequestHeaders).filter(([key]) => key.toLowerCase() !== "range"),
      );
      const rewritten = await rewritePlaylist(text, upstreamUrl, playlistHeaders);
      responseHeaders.set("Content-Type", "application/vnd.apple.mpegurl");
      return new Response(rewritten, { status: 200, headers: responseHeaders });
    } catch {
      return new Response("The movie playlist contains an unsafe or invalid media URL.", { status: 502 });
    }
  }

  responseHeaders.set("Content-Type", contentType);
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
import { safeStreamUrl } from "./stream-token";
