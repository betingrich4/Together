// BERA Tech movies API — thin typed layer over src/lib/bera.ts.
//
// Design (see project notes): BERA's subjectId-based detail/stream routes
// (used by its search/trending/home/lists endpoints) are confirmed broken
// (502) upstream. The only reliable path end-to-end — detail AND a real
// playable stream — is via TMDB ids, reachable through:
//   /api/movies/discover?type=movie|tv&provider=8|11|283&page=N   (browse)
//   /api/movies/movie/:tmdbId      /api/movies/tv/:tmdbId          (detail)
//   /api/movies/stream/movie/:tmdbId                               (exists? + CDN links — CDN is flaky)
//   /api/movies/stream/tv/:tmdbId/:season/:episode
//   /api/movies/play/:tmdbId?quality=    /api/movies/play/tv/:tmdbId/:s/:e?quality=
//                                                                   (actual playback — reliable)
// BERA's real free-text search (`/api/movies/search?q=`) does return rich
// results, but every result is keyed by a `subjectId` (not a tmdbId) and
// every subjectId-based detail/stream/play/download route is confirmed
// broken (502) upstream — so those results can never be connected to a
// working stream. Real "search anything" is instead built by crawling +
// caching the full `discover` catalog (see searchCatalog() below) and
// searching titles locally, since every result from `discover` already
// carries a working tmdbId.
//
// Playback itself goes through `/api/movies/play/:tmdbId?quality=`
// (and its `/play/tv/...` form), not the `url`s returned by
// `/api/movies/stream/...`. Those `stream` URLs point at BERA's own CDN
// (bcdnw.hakunaymatata.com) and have repeatedly 502'd in testing, while
// `play` streams the video directly from BERA's own backend
// (`vidnest-beta`/`hls-proxy`) and has been reliable in every test,
// including for a few titles whose `stream` CDN links failed outright.
// `stream` is still called once as an availability check (BERA 502s it
// outright for titles with no matching source at all, e.g. some TV
// entries), then `play` URLs are built directly without another BERA
// round-trip — see movies.functions.ts.
import { cached } from "./kv";
import { beraFetch } from "./bera";

export type MediaType = "movie" | "tv";

export interface CatalogItem {
  id: number;
  tmdbId: number;
  title: string;
  type: MediaType;
  year: string;
  rating: number;
  cover: string;
  description: string;
}

export interface CatalogPage {
  provider: string;
  providerId: string;
  type: MediaType;
  page: number;
  totalPages: number;
  totalResults: number;
  results: CatalogItem[];
}

export interface MovieDetail {
  title: string;
  year: string;
  tmdbId: number;
  type: MediaType;
  hasSubject: boolean;
  cover: string;
  description: string;
  rating: number;
  genres: string[];
  runtime: number | null;
  seasons: number | null;
}

export interface StreamOption {
  quality: string;
  format: string;
  url: string;
  size: string | null;
  codec: string | null;
}

// Netflix (8) is the only catalog with real breadth (4600+ movies / 3500+
// tv). MUBI (11) and Crunchyroll (283) are kept as smaller supplementary
// catalogs — every other provider id BERA lists returns zero TMDB results.
export const CATALOG_PROVIDERS = [
  { id: "8", name: "Netflix" },
  { id: "11", name: "MUBI" },
  { id: "283", name: "Crunchyroll" },
] as const;

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback;
}
function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export async function discoverCatalog(
  type: MediaType,
  page: number,
  providerId = "8",
): Promise<CatalogPage> {
  return cached(`discover:${type}:${providerId}:${page}`, 600, async () => {
    const data = obj(
      await beraFetch("/api/movies/discover", { type, provider: providerId, page }),
    );
    const results = Array.isArray(data.results) ? data.results : [];
    return {
      provider: str(data.provider, "Unknown"),
      providerId: str(data.providerId, providerId),
      type,
      page: num(data.page, page),
      totalPages: num(data.totalPages, 1),
      totalResults: num(data.totalResults, 0),
      results: results.map((raw) => {
        const r = obj(raw);
        return {
          id: num(r.id),
          tmdbId: num(r.tmdbId, num(r.id)),
          title: str(r.title, "Untitled"),
          type: (r.type === "tv" ? "tv" : "movie") as MediaType,
          year: str(r.year),
          rating: num(r.rating),
          cover: str(r.cover),
          description: str(r.description),
        };
      }),
    };
  });
}

export async function getDetail(type: MediaType, tmdbId: number): Promise<MovieDetail | null> {
  return cached(`detail:${type}:${tmdbId}`, 1800, async () => {
    try {
      const data = obj(await beraFetch(`/api/movies/${type}/${tmdbId}`));
      const subject = data.subject && typeof data.subject === "object" ? obj(data.subject) : null;
      const genresRaw = subject?.genre ?? data.genre;
      const genres =
        typeof genresRaw === "string"
          ? genresRaw.split(",").map((g) => g.trim()).filter(Boolean)
          : [];
      return {
        title: str(data.title, "Untitled"),
        year: str(data.year),
        tmdbId,
        type,
        hasSubject: Boolean(subject),
        cover: str(subject?.cover ?? data.cover),
        description: str(subject?.description ?? data.description),
        rating: num(subject?.rating ?? data.rating),
        genres,
        runtime: subject?.duration ? num(subject.duration) : null,
        seasons: subject?.seasons ? num(subject.seasons) : null,
      };
    } catch {
      return null;
    }
  });
}

export async function getMovieStream(tmdbId: number): Promise<StreamOption[]> {
  const data = obj(await beraFetch(`/api/movies/stream/movie/${tmdbId}`));
  const streams = Array.isArray(data.streams) ? data.streams : [];
  return streams.map((raw) => {
    const s = obj(raw);
    return {
      quality: str(s.quality, "auto"),
      format: str(s.format, "mp4").toLowerCase(),
      url: str(s.url),
      size: s.size ? str(s.size) : null,
      codec: s.codec ? str(s.codec) : null,
    };
  });
}

export async function getTvStream(
  tmdbId: number,
  season: number,
  episode: number,
): Promise<StreamOption[]> {
  const data = obj(await beraFetch(`/api/movies/stream/tv/${tmdbId}/${season}/${episode}`));
  const streams = Array.isArray(data.streams) ? data.streams : [];
  return streams.map((raw) => {
    const s = obj(raw);
    return {
      quality: str(s.quality, "auto"),
      format: str(s.format, "mp4").toLowerCase(),
      url: str(s.url),
      size: s.size ? str(s.size) : null,
      codec: s.codec ? str(s.codec) : null,
    };
  });
}

// `/api/movies/stream/movie|tv/...` hands back direct URLs on BERA's
// `bcdnw.hakunaymatata.com` CDN — those have repeatedly 502'd in testing
// (rate-limited / flaky on this upstream CDN host). BERA also exposes a
// `/api/movies/play/:tmdbId?quality=` route that streams the video bytes
// itself (served from a `vidnest-beta`/`hls-proxy` backend) instead of
// redirecting to that CDN, and it has been consistently reliable (200 OK
// with real video bytes) in every test so far, including for titles whose
// `stream` CDN links failed. There's no metadata call needed — the same
// qualities BERA documents (1080/720/480/360) are requested directly as
// query params, so this builds BERA-relative paths without an extra
// round-trip; movies.functions.ts turns each into a same-origin proxied,
// authenticated URL.
export const PLAY_QUALITIES = ["1080", "720", "480", "360"] as const;

export function moviePlayPath(tmdbId: number, quality: string): string {
  return `/api/movies/play/${tmdbId}?quality=${quality}`;
}

export function tvPlayPath(
  tmdbId: number,
  season: number,
  episode: number,
  quality: string,
): string {
  return `/api/movies/play/tv/${tmdbId}/${season}/${episode}?quality=${quality}`;
}

export async function suggestTitles(q: string): Promise<string[]> {
  const data = obj(await beraFetch("/api/movies/suggest", { q }));
  return Array.isArray(data.suggestions) ? data.suggestions.map((s) => str(s)).filter(Boolean) : [];
}

// ---------------------------------------------------------------------
// Real cross-catalog search.
//
// BERA's text-search endpoint (`/api/movies/search?q=`) returns real
// results, but every detail/stream route keyed by *its* subjectId is
// confirmed broken (502) upstream — so those results can never actually
// play. The only endpoints that both (a) accept pagination and (b) hand
// back a TMDB id that *does* stream successfully are the per-provider
// `discover` pages. `discover` has no query/title parameter at all (every
// value we tried for q/query/title/search was silently ignored), so a
// real "search my whole catalog" feature has to fetch the whole catalog
// once and search locally. There are only ~9,500 titles across the three
// providers with any breadth (8/11/283 — see CATALOG_PROVIDERS), so this
// is cheap to keep warm: each provider's full list is paginated once and
// cached for a few hours, then title search runs in memory against the
// union of all three.
const CATALOG_CONCURRENCY = 20;

async function fetchFullProviderList(
  type: MediaType,
  providerId: string,
): Promise<CatalogItem[]> {
  return cached(`catalog-full:${type}:${providerId}`, 4 * 60 * 60, async () => {
    const first = await discoverCatalog(type, 1, providerId);
    const all = [...first.results];
    const totalPages = Math.max(1, Math.min(first.totalPages, 500));
    let page = 2;
    while (page <= totalPages) {
      const batch: number[] = [];
      for (let i = 0; i < CATALOG_CONCURRENCY && page <= totalPages; i++, page++) batch.push(page);
      const pages = await Promise.all(
        batch.map((p) =>
          discoverCatalog(type, p, providerId).catch(() => ({ results: [] as CatalogItem[] })),
        ),
      );
      for (const p of pages) all.push(...p.results);
    }
    // de-dupe (discover pages can occasionally overlap across refreshes)
    const seen = new Set<string>();
    return all.filter((item) => {
      const key = `${item.type}-${item.tmdbId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });
}

export interface CatalogSearchResult {
  query: string;
  results: CatalogItem[];
  indexedTitles: number;
}

export async function searchCatalog(
  query: string,
  type?: MediaType,
): Promise<CatalogSearchResult> {
  const types: MediaType[] = type ? [type] : ["movie", "tv"];
  const lists = await Promise.all(
    types.flatMap((t) => CATALOG_PROVIDERS.map((p) => fetchFullProviderList(t, p.id))),
  );
  const merged = new Map<string, CatalogItem>();
  let indexedTitles = 0;
  for (const list of lists) {
    indexedTitles += list.length;
    for (const item of list) merged.set(`${item.type}-${item.tmdbId}`, item);
  }

  const needle = query.trim().toLowerCase();
  const scored = [...merged.values()]
    .map((item) => {
      const title = item.title.toLowerCase();
      let score = -1;
      if (title === needle) score = 100;
      else if (title.startsWith(needle)) score = 80;
      else if (title.includes(needle)) score = 50;
      else if (needle.split(/\s+/).every((word) => title.includes(word))) score = 20;
      return { item, score };
    })
    .filter((r) => r.score >= 0)
    .sort((a, b) => b.score - a.score || b.item.rating - a.item.rating)
    .slice(0, 60)
    .map((r) => r.item);

  return { query, results: scored, indexedTitles };
}
