// Short-lived encrypted tokens authorize fetching a specific upstream URL
// through our same-origin stream proxy. AES-GCM keeps provider URLs and
// authentication headers opaque to the browser; the authentication tag also
// prevents token tampering. The encryption key comes from a deployment secret.
import { envVar } from "./bera";

type TokenPayload = { url: string; headers?: Record<string, string>; exp: number };

const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
const TOKEN_VERSION = "together-stream-token-v2";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const BLOCKED_HOST_SUFFIXES = ["localhost", "local", "internal", "lan", "home", "test", "example", "invalid", "onion"];
const DEFAULT_ALLOWED_HOSTS = ["framex.wolvarex.com", "api.beratech.loc.cc"];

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
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid token encoding");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return fromBinaryString(atob(padded + pad));
}

/**
 * Normalize a server-issued media URL and reject untrusted destinations.
 * The provider API hosts are allowed by default; STREAM_ALLOWED_HOSTS adds
 * trusted media hosts. *.example.com matches subdomains, not the apex.
 */
let configuredAllowlistPromise: Promise<string | undefined> | null = null;

export async function safeStreamUrl(raw: string): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  // Reject IP literals (including normalized/legacy IPv4 forms and IPv6),
  // single-label intranet names, and reserved local/private DNS suffixes.
  if (!hostname || hostname.includes(":") || hostname.startsWith("[") ||
      /^(?:0x[\da-f]+|\d+)(?:\.(?:0x[\da-f]+|\d+))*$/i.test(hostname) ||
      !hostname.includes(".")) return null;
  const labels = hostname.split(".");
  if (labels.some((label) => !label || label.length > 63 || label.startsWith("-") || label.endsWith("-") || !/^[a-z\d-]+$/i.test(label))) return null;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))) return null;

  configuredAllowlistPromise ??= envVar("STREAM_ALLOWED_HOSTS").then((value) => value?.trim());
  const configuredAllowlist = await configuredAllowlistPromise;
  const entries = [
    ...DEFAULT_ALLOWED_HOSTS,
    ...(configuredAllowlist ? configuredAllowlist.split(",").map((entry) => entry.trim().toLowerCase().replace(/\.$/, "")).filter(Boolean) : []),
  ];
  const allowed = entries.some((entry) => {
    if (entry.startsWith("*.")) {
      const suffix = entry.slice(2);
      return suffix.includes(".") && hostname.endsWith(`.${suffix}`);
    }
    return hostname === entry;
  });
  if (!allowed) return null;

  parsed.hash = "";
  return parsed.href;
}

let keyPromise: Promise<CryptoKey> | null = null;
async function encryptionKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const secret =
        (await envVar("STREAM_TOKEN_SECRET")) ||
        (await envVar("BERA_API_KEY")) ||
        (await envVar("FRAMEX_API_KEY"));
      if (!secret) throw new Error("Configure STREAM_TOKEN_SECRET or a movie API key before enabling streaming.");
      const material = await crypto.subtle.digest("SHA-256", encoder.encode(`${TOKEN_VERSION}:${secret}`));
      return crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
    })();
  }
  return keyPromise;
}

/** Create an opaque token for exactly one safe upstream URL and its required headers. */
export async function signStreamToken(source: {
  url: string;
  headers?: Record<string, string>;
}): Promise<string> {
  const url = await safeStreamUrl(source.url);
  if (!url) throw new Error("Unsafe or disallowed stream URL.");
  const payload: TokenPayload = {
    url,
    exp: Date.now() + TOKEN_TTL_MS,
    ...(source.headers && Object.keys(source.headers).length ? { headers: source.headers } : {}),
  };
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(TOKEN_VERSION) },
    await encryptionKey(),
    encoder.encode(JSON.stringify(payload)),
  );
  return `${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ciphertext))}`;
}

/** Decrypt and validate a stream token; returns null if missing, tampered, expired, or unsafe. */
export async function verifyStreamToken(token: string): Promise<TokenPayload | null> {
  const [ivPart, bodyPart, extra] = token.split(".");
  if (!ivPart || !bodyPart || extra !== undefined) return null;
  try {
    const iv = base64UrlDecode(ivPart);
    if (iv.byteLength !== 12) return null;
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource, additionalData: encoder.encode(TOKEN_VERSION) },
      await encryptionKey(),
      base64UrlDecode(bodyPart) as BufferSource,
    );
    const payload = JSON.parse(decoder.decode(plaintext)) as TokenPayload;
    if (typeof payload.url !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp < Date.now() || payload.exp > Date.now() + TOKEN_TTL_MS + 60_000) return null;
    if (payload.headers !== undefined) {
      if (!payload.headers || typeof payload.headers !== "object" || Array.isArray(payload.headers)) return null;
      if (Object.entries(payload.headers).some(([key, value]) => !key || typeof value !== "string")) return null;
    }
    const safeUrl = await safeStreamUrl(payload.url);
    if (!safeUrl || safeUrl !== payload.url) return null;
    return payload;
  } catch {
    return null;
  }
}
