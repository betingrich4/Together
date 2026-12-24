// BERA Tech movies API — thin typed layer over src/lib/bera.ts.
//
// Design (see project notes): BERA's subjectId-based detail/stream routes
// (used by its search/trending/home/lists endpoints) are confirmed broken
// (502) upstream. The only reliable path end-to-end — detail AND a real
// playable stream — is via TMDB ids, reachable through:
//   /api/movies/discover?type=movie|tv&provider=8|11|283&page=N   (browse)
//   /api/movies/movie/:tmdbId      /api/movies/tv/:tmdbId          (detail)
//   /api/movies/stream/movie/:tmdbId
//   /api/movies/stream/tv/:tmdbId/:season/:episode
// so the app is built "browse only" around these, with BERA's title
// autocomplete (`/api/movies/suggest`) offered as a lightweight search-box
// helper (titles only, not directly playable).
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

export async function suggestTitles(q: string): Promise<string[]> {
  const data = obj(await beraFetch("/api/movies/suggest", { q }));
  return Array.isArray(data.suggestions) ? data.suggestions.map((s) => str(s)).filter(Boolean) : [];
}
