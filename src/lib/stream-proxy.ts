// Same-origin streaming proxy. The browser only ever talks to /api/stream on
// this site — never to a third-party provider host. It fetches the upstream
// video/playlist server-side (with whatever headers the provider requires)
// and, for HLS playlists, rewrites every segment/key URI into another signed
// same-origin URL so the whole playback session — manifest, key and every
// segment — stays on this domain.
import { verifyStreamToken, signStreamToken } from "./stream-token";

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

async function rewritePlaylist(
  body: string,
  baseUrl: string,
  headers: Record<string, string> | undefined,
): Promise<string> {
  const attrUriRe = /URI="([^"]+)"/g;
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  for (const line of lines) {
    if (line.startsWith("#")) {
      let replaced = line;
      const matches = [...line.matchAll(attrUriRe)];
      for (const m of matches) {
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
    if (!trimmed) {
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

export async function handleStreamProxyRequest(request: Request): Promise<Response> {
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
