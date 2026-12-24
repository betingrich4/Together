// FRAMEX movies API — the *primary* catalog/search/stream source (see
// movies.functions.ts for the FRAMEX-first, BERA-fallback wiring). Unlike
// BERA, every FRAMEX result (discover, trending, search, categories) is
// already keyed by the real TMDB id + type — no fuzzy title/year matching
// needed to recover a playable id (contrast with movies.ts's
// resolveSubjectItemsToPlayable()).
//
// Token conservation: FRAMEX charges 1 token per API request *and* 1 token
// per issued stream/playback URL (see framex.ts). So, deliberately unlike
// BERA's discoverCatalog()/getTrending()/searchCatalog() (which probe real
// stream existence for every item on a page before showing it, because
// BERA's own catalog is full of dead titles), nothing here pre-checks
// playability per item — that would burn one stream-url token per title
// shown, just for browsing. FRAMEX's catalog is trustworthy enough (every
// item already carries a real TMDB id) that playability is only verified
// once, lazily, when a title is actually picked to watch — see
// fxGetPlayableStream() below, which issues exactly one stream-url call.
import { cached } from "./kv";
import { framexFetch, probeFramexStream, isInsufficientTokens, FRAMEX_ORIGIN } from "./framex";
import { str, num, obj, BROWSE_KINDS } from "./movies";
import type {
  CatalogItem,
  CatalogPage,
  MediaType,
  MovieDetail,
  NamedList,
  ListItem,
  StreamOption,
  BrowseKind,
} from "./movies";

function normalizeType(raw: unknown): MediaType {
  return raw === "tv" || raw === "series" ? "tv" : "movie";
}

function toCatalogItem(raw: unknown): CatalogItem {
  const r = obj(raw);
  const id = num(r.id);
  return {
    id,
    tmdbId: id,
    title: str(r.title, "Untitled"),
    type: normalizeType(r.type),
    year: str(r.year),
    rating: num(r.rating),
    cover: str(r.poster),
    description: str(r.description),
  };
}

function toCatalogPage(
  data: Record<string, unknown>,
  type: MediaType,
  page: number,
  label: string,
  idForLabel: string,
): CatalogPage {
  const rawResults = Array.isArray(data.results) ? data.results : [];
  const results = rawResults.map(toCatalogItem);
  const hasMore = Boolean(data.hasMore);
  const totalPages = data.totalPages != null ? num(data.totalPages, 1) : hasMore ? page + 1 : page;
  return {
    provider: label,
    providerId: idForLabel,
    type,
    page: num(data.page, page),
    totalPages,
    totalResults: num(data.total, results.length),
    results,
  };
}

// MovieBox's `latest`/`upcoming` endpoints only have a movie-flavored
// route in FRAMEX's docs (no `/v1/series/upcoming` — confirmed 401
// upstream, i.e. not a real route). `popular`/`latest` do have TV
// equivalents (`/v1/series/popular`, `/v1/series/latest`). There is no TV
// "upcoming" at all, so that combination quietly serves the latest TV
// list instead — still a sensible "what's new" result for a show browser.
export async function fxDiscover(kind: BrowseKind, type: MediaType, page: number): Promise<CatalogPage> {
  const label = BROWSE_KINDS.find((k) => k.id === kind)?.name ?? "Popular";
  return cached(`fx-discover:${kind}:${type}:${page}`, 600, async () => {
    let path: string;
    if (kind === "upcoming") {
      path = type === "tv" ? "/v1/series/latest" : "/v1/movies/upcoming";
    } else {
      path = type === "tv" ? `/v1/series/${kind}` : `/v1/movies/${kind}`;
    }
    const data = obj(await framexFetch(path, { page }));
    return toCatalogPage(data, type, page, label, kind);
  });
}

// `/v1/movies/{slug}` doubles as the movie/series detail route (slug is
// `movie-<tmdbId>` / `tv-<tmdbId>`) — confirmed directly resolvable by
// TMDB id, no separate id-lookup round trip needed.
export async function fxGetDetail(type: MediaType, tmdbId: number): Promise<MovieDetail | null> {
  return cached(`fx-detail:${type}:${tmdbId}`, 1800, async () => {
    try {
      const slug = `${type === "tv" ? "tv" : "movie"}-${tmdbId}`;
      const data = obj(await framexFetch(`/v1/movies/${slug}`));
      if (data.error) return null;
      const seasons = Array.isArray(data.seasons) ? data.seasons : [];
      const durationSeconds = data.duration != null ? num(data.duration) : null;
      return {
        title: str(data.title, "Untitled"),
        year: str(data.year),
        tmdbId,
        type,
        hasSubject: true,
        cover: str(data.poster),
        description: str(data.description),
        rating: num(data.rating),
        genres: Array.isArray(data.genres) ? data.genres.map((g) => str(g)).filter(Boolean) : [],
        runtime: durationSeconds ? Math.round(durationSeconds / 60) : null,
        seasons: seasons.length || null,
      };
    } catch {
      return null;
    }
  });
}

export interface FxCatalogSearchResult {
  query: string;
  results: CatalogItem[];
  indexedTitles: number;
}

// FRAMEX's `/v1/search` is a real, live, full-text search (with its own
// Showbox fallback upstream) — unlike BERA's discover-only pagination, no
// local crawl/cache of the whole catalog is needed here.
export async function fxSearch(query: string, type?: MediaType): Promise<FxCatalogSearchResult> {
  return cached(`fx-search:${query.trim().toLowerCase()}:${type ?? "all"}`, 300, async () => {
    const data = obj(await framexFetch("/v1/search", { q: query }));
    const rawResults = Array.isArray(data.results) ? data.results : [];
    let results = rawResults.map(toCatalogItem);
    if (type) results = results.filter((r) => r.type === type);
    return { query, results, indexedTitles: num(data.total, results.length) };
  });
}

// FRAMEX's trending endpoint is a single combined movie+series feed (no
// type filter) — surfaced as-is, same ListItem shape BERA's trending uses.
export async function fxGetTrending(): Promise<ListItem[]> {
  return cached("fx-trending", 900, async () => {
    const data = obj(await framexFetch("/v1/movies/trending", { page: 1 }));
    const rawResults = Array.isArray(data.results) ? data.results : [];
    return rawResults.map((raw) => {
      const item = toCatalogItem(raw);
      const r = obj(raw);
      const genres = Array.isArray(r.genres) ? r.genres.map((g) => str(g)) : [];
      return { ...item, genre: genres[0] ?? "Trending" };
    });
  });
}

export async function fxGetCategories(): Promise<NamedList[]> {
  return cached("fx-categories", 3600, async () => {
    const data = await framexFetch<unknown>("/v1/categories");
    const raw = Array.isArray(data) ? data : [];
    return raw.map((entry) => {
      const e = obj(entry);
      return {
        title: str(e.name, str(e.slug)),
        slug: str(e.slug),
        count: e.itemCount != null ? num(e.itemCount) : 0,
        source: "framex" as const,
      };
    });
  });
}

// FRAMEX's `/v1/categories/{slug}` param `subjectType` doesn't actually
// filter the results (confirmed in testing — both subjectType=1 and
// subjectType=2 return the same mixed movie+series page), so categories
// are shown as mixed movie/TV lists rather than split per type.
export async function fxGetCategoryItems(slug: string, page = 1): Promise<ListItem[]> {
  return cached(`fx-category:${slug}:${page}`, 900, async () => {
    const data = obj(await framexFetch(`/v1/categories/${encodeURIComponent(slug)}`, { page }));
    const rawResults = Array.isArray(data.results) ? data.results : [];
    return rawResults.map((raw) => {
      const item = toCatalogItem(raw);
      const r = obj(raw);
      const genres = Array.isArray(r.genres) ? r.genres.map((g) => str(g)) : [];
      return { ...item, genre: genres[0] ?? slug };
    });
  });
}

export interface FxStream {
  url: string;
  hlsUrl: string;
  expiresAt: string;
  expiresIn: number;
}

async function fxIssueStreamUrl(
  type: MediaType,
  tmdbId: number,
  season?: number,
  episode?: number,
): Promise<FxStream> {
  const params: Record<string, string | number | undefined> = {
    id: tmdbId,
    type,
    resolution: "1080",
  };
  if (type === "tv") {
    params.se = season ?? 1;
    params.ep = episode ?? 1;
  }
  return framexFetch<FxStream>("/v1/stream-url", params);
}

// The one place a FRAMEX stream is actually resolved to something playable.
// `/v1/stream-url` itself returns 200 with a signed URL unconditionally —
// even for a made-up TMDB id — so the only real signal of "does this
// title truly have a working source" is probing the resulting HLS
// manifest (free follow-through, no extra token per FRAMEX's billing
// model). A single adaptive HLS URL is requested (not one fixed-quality
// MP4 per resolution tier) so the player can switch quality itself and
// this only ever costs one token per watch session, not one per quality
// option.
export async function fxGetPlayableStream(
  type: MediaType,
  tmdbId: number,
  season?: number,
  episode?: number,
): Promise<{ stream: FxStream; options: StreamOption[] } | null> {
  try {
    const stream = await fxIssueStreamUrl(type, tmdbId, season, episode);
    const ok = await probeFramexStream(stream.hlsUrl);
    if (!ok) return null;
    return {
      stream,
      options: [{ quality: "auto", format: "hls", url: stream.hlsUrl, size: null, codec: null }],
    };
  } catch (err) {
    if (isInsufficientTokens(err)) throw err; // surface so caller can stop retrying FRAMEX for this request
    return null;
  }
}

export { FRAMEX_ORIGIN };
