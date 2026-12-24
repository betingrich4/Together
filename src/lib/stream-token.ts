// Signed, time-limited tokens that let the browser request a stream through
// our own /api/stream proxy without ever seeing the upstream provider URL.
// Signing uses Web Crypto (available in both Node and Cloudflare Workers),
// keyed off the same server-side BERA_API_KEY secret — nothing new to configure.
import { envVar } from "./bera";

type TokenPayload = { url: string; headers?: Record<string, string>; exp: number };

const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

function toBinaryString(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]!);
  return out;
}
function fromBinaryString(bin: string): Uint8Array {
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function base64UrlEncode(bytes: Uint8Array): string {
  return btoa(toBinaryString(bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return fromBinaryString(atob(padded + pad));
}

let keyPromise: Promise<CryptoKey> | null = null;
async function signingKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const secret = (await envVar("BERA_API_KEY")) || "dev-only-insecure-stream-key";
      const material = new TextEncoder().encode(`together-stream-proxy:${secret}`);
      return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, [
        "sign",
        "verify",
      ]);
    })();
  }
  return keyPromise;
}

/** Sign a token that authorizes fetching exactly this upstream URL (with optional headers) through our proxy. */
export async function signStreamToken(source: {
  url: string;
  headers?: Record<string, string>;
}): Promise<string> {
  const payload: TokenPayload = {
    url: source.url,
    exp: Date.now() + TOKEN_TTL_MS,
    ...(source.headers && Object.keys(source.headers).length ? { headers: source.headers } : {}),
  };
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const signature = await crypto.subtle.sign("HMAC", await signingKey(), data);
  return `${base64UrlEncode(data)}.${base64UrlEncode(new Uint8Array(signature))}`;
}

/** Verify a token minted by signStreamToken; returns null if missing, tampered, expired, or unsafe. */
export async function verifyStreamToken(token: string): Promise<TokenPayload | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const data = base64UrlDecode(body);
    const valid = await crypto.subtle.verify(
      "HMAC",
      await signingKey(),
      base64UrlDecode(sig) as BufferSource,
      data as BufferSource,
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(data)) as TokenPayload;
    if (typeof payload.url !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp < Date.now()) return null;
    const parsed = new URL(payload.url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return payload;
  } catch {
    return null;
  }
}
