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
import { framexFetch, probeFramexStream, isInsufficientTokens, FRAMEX_BASE_URL, FRAMEX_ORIGIN, FRAMEX_USER_AGENT } from "./framex";
import { envVar } from "./bera";
import { str, num, obj, BROWSE_KINDS } from "./movies";
import { safeStreamUrl } from "./stream-token";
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

function unwrap(raw: unknown): Record<string, unknown> {
  const root = obj(raw);
  const nested = obj(root.data);
  return Object.keys(nested).length ? { ...root, ...nested } : root;
}

function resultItems(data: Record<string, unknown>): unknown[] {
  for (const key of ["results", "items", "movies", "series", "categories", "genres"]) {
    if (Array.isArray(data[key])) return data[key] as unknown[];
  }
  return [];
}

function toCatalogItem(raw: unknown): CatalogItem {
  const r = obj(raw);
  const id = num(r.id, num(r.tmdbId, num(r.tmdb_id)));
  return {
    id,
    tmdbId: id,
    title: str(r.title ?? r.name, "Untitled"),
    type: normalizeType(r.type ?? r.mediaType ?? r.media_type),
    year: str(r.year ?? r.releaseYear ?? r.release_year ?? r.releaseDate ?? r.firstAirDate),
    rating: num(r.rating, num(r.voteAverage, num(r.vote_average))),
    cover: str(r.poster ?? r.posterUrl ?? r.poster_url ?? r.cover ?? r.image),
    description: str(r.description ?? r.overview),
  };
}

function toCatalogPage(
  data: Record<string, unknown>,
  type: MediaType,
  page: number,
  label: string,
  idForLabel: string,
): CatalogPage {
  const results = resultItems(data).map(toCatalogItem);
  const hasMore = Boolean(data.hasMore);
  const totalPages = data.totalPages != null ? num(data.totalPages, 1) : hasMore ? page + 1 : page;
  return {
    provider: label,
    providerId: idForLabel,
    type,
    page: num(data.page, page),
    totalPages,
    totalResults: num(data.total ?? data.totalResults, results.length),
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
    const path =
      kind === "upcoming"
        ? type === "tv" ? "/v1/series/latest" : "/v1/movies/upcoming"
        : type === "tv" ? `/v1/series/${kind}` : `/v1/movies/${kind}`;
    let data: Record<string, unknown>;
    try {
      data = unwrap(await framexFetch(path, { page }));
      if (!resultItems(data).length) throw new Error("FRAMEX v1 returned no results");
    } catch {
      const v2Path =
        kind === "upcoming"
          ? type === "tv" ? "/v2/series/latest" : "/v2/movies/latest"
          : type === "tv"
            ? `/v2/series/${kind}`
            : `/v2/movies/${kind}`;
      data = unwrap(await framexFetch(v2Path, { page }));
    }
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
      let data: Record<string, unknown>;
      try {
        data = unwrap(await framexFetch(`/v1/movies/${slug}`));
        if (data.error || !Object.keys(data).length) {
          data = unwrap(await framexFetch(`/v2/movies/${slug}`, { type }));
        }
      } catch {
        data = unwrap(await framexFetch(`/v2/movies/${slug}`, { type }));
      }
      if (data.error) return null;
      const seasons = Array.isArray(data.seasons) ? data.seasons : [];
      const episodesPerSeason: Record<number, number> = {};
      seasons.forEach((rawSeason, index) => {
        const season = obj(rawSeason);
        const seasonNumber = num(season.seasonNumber ?? season.season_number ?? season.number ?? season.season, index + 1);
        const episodeCount = num(
          season.episodeCount ?? season.episode_count ?? season.episodesCount ??
            (Array.isArray(season.episodes) ? season.episodes.length : undefined),
        );
        if (seasonNumber >= 0 && episodeCount > 0) episodesPerSeason[seasonNumber] = episodeCount;
      });
      const duration = data.duration != null ? num(data.duration) : null;
      const runtime = data.runtime != null
        ? num(data.runtime)
        : duration != null
          ? Math.round(duration > 300 ? duration / 60 : duration)
          : null;
      const genreValues = Array.isArray(data.genres)
        ? data.genres
        : typeof data.genre === "string"
          ? data.genre.split(",")
          : [];
      return {
        title: str(data.title ?? data.name, "Untitled"),
        year: str(data.year ?? data.releaseYear ?? data.release_year),
        tmdbId,
        type,
        hasSubject: true,
        cover: str(data.poster ?? data.posterUrl ?? data.cover),
        description: str(data.description ?? data.overview),
        rating: num(data.rating, num(data.voteAverage, num(data.vote_average))),
        genres: genreValues.map((g) => str(obj(g).name ?? obj(g).title ?? g).trim()).filter(Boolean),
        runtime: runtime || null,
        seasons: seasons.length || num(data.numberOfSeasons ?? data.number_of_seasons, 0) || null,
        ...(Object.keys(episodesPerSeason).length ? { episodesPerSeason } : {}),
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
    let data: Record<string, unknown>;
    try {
      data = unwrap(await framexFetch("/v1/search", { q: query }));
      if (!resultItems(data).length) throw new Error("FRAMEX v1 search returned no results");
    } catch {
      data = unwrap(await framexFetch("/v2/search", { q: query }));
    }
    let results = resultItems(data).map(toCatalogItem).filter((item) => item.tmdbId > 0);
    if (type) results = results.filter((r) => r.type === type);
    return { query, results, indexedTitles: num(data.total ?? data.totalResults, results.length) };
  });
}

// FRAMEX's trending endpoint is a single combined movie+series feed (no
// type filter) — surfaced as-is, same ListItem shape BERA's trending uses.
export async function fxGetTrending(): Promise<ListItem[]> {
  return cached("fx-trending", 900, async () => {
    let data: Record<string, unknown>;
    try {
      data = unwrap(await framexFetch("/v1/movies/trending", { page: 1 }));
      if (!resultItems(data).length) throw new Error("FRAMEX v1 trending returned no results");
    } catch {
      data = unwrap(await framexFetch("/v2/movies/trending", { page: 1 }));
    }
    return resultItems(data).map((raw) => {
      const item = toCatalogItem(raw);
      const r = obj(raw);
      const genres = Array.isArray(r.genres) ? r.genres.map((g) => str(g)) : [];
      return { ...item, genre: genres[0] ?? "Trending" };
    });
  });
}

export async function fxGetCategories(): Promise<NamedList[]> {
  return cached("fx-categories", 3600, async () => {
    let raw: unknown[] = [];
    try {
      const data = await framexFetch<unknown>("/v1/categories");
      raw = Array.isArray(data) ? data : resultItems(unwrap(data));
    } catch {
      // Categories are only requested when the browsing panel is opened.
    }
    if (!raw.length) {
      try {
        const data = await framexFetch<unknown>("/v1/genres");
        raw = Array.isArray(data) ? data : resultItems(unwrap(data));
      } catch {
        const data = unwrap(await framexFetch("/v2/genres"));
        raw = resultItems(data);
      }
    }
    return raw.map((entry) => {
      const e = obj(entry);
      const slug = str(e.slug ?? e.id ?? entry);
      return {
        title: str(e.name ?? e.title, slug),
        slug,
        count: num(e.itemCount ?? e.count, 0),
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

export type FxStreamOption = StreamOption & { headers?: Record<string, string> };

function framexUrl(path: string, params: Record<string, string | number | undefined>): string {
  const url = new URL(path.replace(/^\/+/, ""), `${FRAMEX_BASE_URL.replace(/\/+$/, "")}/`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  return url.href;
}

async function framexAuthHeaders(): Promise<Record<string, string>> {
  const key = (await envVar("FRAMEX_API_KEY")) || "";
  return { "X-API-Key": key, Origin: FRAMEX_ORIGIN, "User-Agent": FRAMEX_USER_AGENT };
}

function extractPlaybackLinks(data: Record<string, unknown>): Array<{ url: string; quality: string; format: string }> {
  const candidates: unknown[] = [];
  for (const key of ["links", "playLinks", "play_links", "streams", "results", "options", "qualities"]) {
    const value = data[key];
    if (Array.isArray(value)) candidates.push(...value);
    else if (value && typeof value === "object") candidates.push(...Object.values(obj(value)));
  }
  candidates.unshift(data);
  const found: Array<{ url: string; quality: string; format: string }> = [];
  const seen = new Set<string>();
  for (const value of candidates) {
    const item = obj(value);
    const quality = str(item.quality ?? item.resolution, "auto");
    const urls = [
      [item.hlsUrl ?? item.hls_url ?? item.m3u8, "hls"],
      [item.proxyUrl ?? item.proxy_url, str(item.format, "")],
      [item.streamUrl ?? item.stream_url, str(item.format, "")],
      [item.url ?? item.link, str(item.format ?? item.type, "")],
    ] as Array<[unknown, string]>;
    for (const [rawUrl, hintedFormat] of urls) {
      if (typeof rawUrl !== "string" || !rawUrl.trim()) continue;
      let url: string;
      try {
        url = new URL(rawUrl, `${FRAMEX_BASE_URL.replace(/\/+$/, "")}/`).href;
      } catch {
        continue;
      }
      if (!/^https?:$/.test(new URL(url).protocol) || seen.has(url)) continue;
      seen.add(url);
      const format = /\.m3u8(?:\?|$)/i.test(url) || hintedFormat.toLowerCase() === "hls" ? "hls" : "mp4";
      found.push({ url, quality, format });
    }
  }
  return found.sort((a, b) => Number.parseInt(b.quality, 10) - Number.parseInt(a.quality, 10));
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
  return unwrap(await framexFetch<unknown>("/v1/stream-url", params)) as unknown as FxStream;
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
): Promise<{ stream: FxStream; options: FxStreamOption[] } | null> {
  const params: Record<string, string | number | undefined> = { id: tmdbId, type, resolution: "1080" };
  if (type === "tv") {
    params.se = season ?? 1;
    params.ep = episode ?? 1;
  }
  const originHeaders = { Origin: FRAMEX_ORIGIN, "User-Agent": FRAMEX_USER_AGENT };
  const authHeaders = await framexAuthHeaders();
  let relayCandidate: { url: string; quality: string; format: string } | null = null;
  try {
    const data = unwrap(await framexFetch("/play-links", params));
    for (const candidate of extractPlaybackLinks(data)) {
      relayCandidate ??= candidate;
      if (await probeFramexStream(candidate.url, originHeaders)) {
        const stream: FxStream = { url: candidate.url, hlsUrl: candidate.url, expiresAt: "", expiresIn: 0 };
        return {
          stream,
          options: [{ quality: candidate.quality, format: candidate.format, url: candidate.url, size: null, codec: null, headers: originHeaders }],
        };
      }
    }
  } catch (err) {
    if (isInsufficientTokens(err)) throw err;
  }

  let issued: FxStream | null = null;
  try {
    issued = await fxIssueStreamUrl(type, tmdbId, season, episode);
    const candidates = [
      { url: issued.hlsUrl, format: "hls" },
      { url: issued.url, format: /\.m3u8(?:\?|$)/i.test(issued.url) ? "hls" : "mp4" },
    ].filter((candidate) => candidate.url);
    for (const candidate of candidates) {
      if (await probeFramexStream(candidate.url, originHeaders)) {
        return {
          stream: { ...issued, hlsUrl: candidate.url },
          options: [{ quality: "auto", format: candidate.format, url: candidate.url, size: null, codec: null, headers: originHeaders }],
        };
      }
    }
  } catch (err) {
    if (isInsufficientTokens(err)) throw err;
  }

  const issuedUrl = relayCandidate?.url || issued?.hlsUrl || issued?.url;
  if (issuedUrl) {
    try {
      const cdnUrl = framexUrl("/cdn/stream", { url: issuedUrl });
      if (await probeFramexStream(cdnUrl, authHeaders)) {
        return {
          stream: { url: cdnUrl, hlsUrl: cdnUrl, expiresAt: "", expiresIn: 0 },
          options: [{ quality: relayCandidate?.quality ?? "auto", format: relayCandidate?.format ?? (/\.m3u8(?:\?|$)/i.test(issuedUrl) ? "hls" : "mp4"), url: cdnUrl, size: null, codec: null, headers: authHeaders }],
        };
      }
    } catch (err) {
      if (isInsufficientTokens(err)) throw err;
    }
  }

  for (const [path, format] of [["/bff/hls", "hls"], ["/bff/stream", "mp4"]] as const) {
    try {
      const bffUrl = framexUrl(path, params);
      if (await probeFramexStream(bffUrl, authHeaders)) {
        return {
          stream: { url: bffUrl, hlsUrl: bffUrl, expiresAt: "", expiresIn: 0 },
          options: [{ quality: "auto", format, url: bffUrl, size: null, codec: null, headers: authHeaders }],
        };
      }
    } catch (err) {
      if (isInsufficientTokens(err)) throw err;
    }
  }
  return null;
}

export interface FxSubtitleTrack {
  label: string;
  language: string;
  url: string;
  isDefault: boolean;
  headers: Record<string, string>;
}

export async function fxGetSubtitleTracks(
  type: MediaType,
  tmdbId: number,
  season?: number,
  episode?: number,
): Promise<FxSubtitleTrack[]> {
  const params: Record<string, string | number | undefined> = { id: tmdbId, type, resolution: "1080" };
  if (type === "tv") {
    params.se = season ?? 1;
    params.ep = episode ?? 1;
  }
  const response = await framexFetch<unknown>("/subtitles", params);
  const data = unwrap(response);
  let rows: unknown[] = Array.isArray(response) ? response : [];
  if (!rows.length) {
    for (const key of ["subtitles", "tracks", "captions", "results", "items"]) {
      const entry = data[key];
      if (Array.isArray(entry)) {
        rows = entry;
        break;
      }
      if (entry && typeof entry === "object") {
        rows = Object.values(obj(entry));
        break;
      }
    }
  }
  const authenticatedHeaders = await framexAuthHeaders();
  const framexOrigin = new URL(FRAMEX_BASE_URL).origin;
  const tracks: FxSubtitleTrack[] = [];
  for (const row of rows) {
    const item = obj(row);
    const rawUrl = item.relayUrl ?? item.relay_url ?? item.vttUrl ?? item.vtt_url ??
      item.url ?? item.src ?? item.file ?? item.downloadUrl ?? item.download_url;
    if (typeof rawUrl !== "string" || !rawUrl.trim()) continue;
    try {
      const resolvedUrl = new URL(rawUrl, `${FRAMEX_BASE_URL.replace(/\/+$/, "")}/`).href;
      const url = await safeStreamUrl(resolvedUrl);
      if (!url) continue;
      const language = str(item.language ?? item.lang ?? item.languageCode ?? item.language_code, "und");
      tracks.push({
        label: str(item.label ?? item.name, language),
        language,
        url,
        isDefault: Boolean(item.default ?? item.isDefault ?? item.is_default),
        // A FRAMEX API key must never be sent to an arbitrary subtitle CDN.
        headers: new URL(url).origin === framexOrigin
          ? authenticatedHeaders
          : { Origin: FRAMEX_ORIGIN, "User-Agent": FRAMEX_USER_AGENT },
      });
    } catch {
      continue;
    }
  }
  return tracks.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export { FRAMEX_ORIGIN };
