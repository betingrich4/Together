// Low-level BERA Tech fetch helper: auth header, env var lookup (works both
// in local Node dev and on Cloudflare Workers), and small JSON convenience.
export const BERA_BASE_URL = "https://api.beratech.loc.cc";
const BASE = BERA_BASE_URL;
export const BERA_USER_AGENT = "TogetherApp/1.0";
const cloudflareWorkersModule = "cloudflare:workers";
type Env = Record<string, string | undefined>;
let cfEnv: Env | null | undefined;

export async function envVar(name: string): Promise<string | undefined> {
  if (typeof process !== "undefined" && process.env?.[name]) return process.env[name];
  if (cfEnv === undefined) {
    try {
      // @vite-ignore keeps Vite from resolving this Workers-only virtual module during local tests.
      const runtime = (await import(/* @vite-ignore */ cloudflareWorkersModule)) as { env?: Env };
      cfEnv = runtime.env ?? null;
    } catch {
      cfEnv = null;
    }
  }
  return cfEnv?.[name];
}

export class BeraError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function beraFetch<T = unknown>(
  path: string,
  params?: Record<string, string | number | undefined>,
): Promise<T> {
  const key = (await envVar("BERA_API_KEY")) || "";
  const url = new URL(path, BASE);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: { "x-api-key": key, "User-Agent": "TogetherApp/1.0" },
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BeraError("Could not reach the movie service.", 502);
  }
  if (!res.ok) {
    let message = `BERA request failed (${res.status}).`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      /* non-JSON error body (e.g. Cloudflare's own 502 page) */
    }
    throw new BeraError(message, res.status);
  }
  return (await res.json()) as T;
}
