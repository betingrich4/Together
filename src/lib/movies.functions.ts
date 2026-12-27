import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  BROWSE_KINDS,
  CATALOG_PROVIDERS,
  discoverCatalog,
  getDetail,
  getListItems,
  getMovieStream,
  getNamedLists,
  getTrending,
  getTvStream,
  moviePlayPath,
  PLAY_QUALITIES,
  searchCatalog,
  suggestTitles,
  tvPlayPath,
  type BrowseKind,
  type CatalogPage,
  type ListItem,
  type MediaType,
  type MovieDetail,
  type NamedList,
  type StreamOption,
  type SubtitleTrack,
} from "./movies";
import { BERA_BASE_URL, BERA_USER_AGENT, envVar } from "./bera";
import {
  fxDiscover,
  fxGetCategories,
  fxGetCategoryItems,
  fxGetDetail,
  fxGetPlayableStream,
  fxGetSubtitleTracks,
  fxGetTrending,
  fxSearch,
} from "./framex-movies";
import { isInsufficientTokens, FRAMEX_ORIGIN } from "./framex";
import { signStreamToken } from "./stream-token";

// ---------------------------------------------------------------------
// FRAMEX-first, BERA-fallback dispatch.
//
// Per the project brief: FRAMEX is the primary movie data/streaming
// source, BERA stays wired in as the automatic fallback — never removed.
// Every exported server fn below tries FRAMEX first and only falls back
// to the existing BERA-backed implementation if FRAMEX throws (network
// error, 401/404/502, or `402 INSUFFICIENT_TOKENS` once the configured
// key's balance runs out). isInsufficientTokens() doesn't change the
// *behavior* here (both paths still fall back the same way) — it's just
// surfaced so these catches can log/short-circuit distinctly later if
// needed.
function logFramexFallback(what: string, err: unknown) {
  const reason = isInsufficientTokens(err) ? "out of tokens" : err instanceof Error ? err.message : String(err);
  console.warn(`[framex] ${what} failed, falling back to BERA: ${reason}`);
}

const mediaType = z.enum(["movie", "tv"]);
const providerId = z.enum(["8", "11", "283"]).catch("8");
const browseKind = z.enum(["popular", "latest", "upcoming"]).catch("popular");

const catalogInput = z.object({
  type: mediaType.catch("movie"),
  page: z.number().int().min(1).max(50).catch(1),
  provider: providerId,
  kind: browseKind,
});
export const getCatalog = createServerFn({ method: "GET" })
  .validator((d: unknown) => catalogInput.parse(d))
  .handler(async ({ data }): Promise<CatalogPage & { error: string | null }> => {
    try {
      const page = await fxDiscover(data.kind as BrowseKind, data.type, data.page);
      return { ...page, error: null };
    } catch (err) {
      logFramexFallback("discover", err);
      try {
        const page = await discoverCatalog(data.type, data.page, data.provider);
        return { ...page, error: null };
      } catch {
        return {
          provider: "Unavailable",
          providerId: data.provider,
          type: data.type,
          page: data.page,
          totalPages: 1,
          totalResults: 0,
          results: [],
          error: "The catalog is temporarily unavailable.",
        };
      }
    }
  });

const detailInput = z.object({ type: mediaType, tmdbId: z.number().int().positive() });
export const getMovieDetail = createServerFn({ method: "GET" })
  .validator((d: unknown) => detailInput.parse(d))
  .handler(async ({ data }): Promise<{ detail: MovieDetail | null; error: string | null }> => {
    try {
      const detail = await fxGetDetail(data.type, data.tmdbId);
      if (detail) return { detail, error: null };
    } catch (err) {
      logFramexFallback("detail", err);
    }
    const detail = await getDetail(data.type, data.tmdbId);
    return { detail, error: detail ? null : "This title is not available right now." };
  });

const streamInput = z.object({
  type: mediaType,
  tmdbId: z.number().int().positive(),
  season: z.number().int().min(1).max(60).optional(),
  episode: z.number().int().min(1).max(200).optional(),
});
export const getPlayableStream = createServerFn({ method: "GET" })
  .validator((d: unknown) => streamInput.parse(d))
  .handler(async ({ data }): Promise<{ streams: StreamOption[]; error: string | null }> => {
    try {
      const fx = await fxGetPlayableStream(data.type, data.tmdbId, data.season, data.episode);
      if (fx) {
        // fxGetPlayableStream() only probed the raw FRAMEX hlsUrl server-side
        // to confirm it's real — it must never be handed to the browser
        // as-is. FRAMEX requires an `Origin: *.workers.dev` header on every
        // request (confirmed via testing, including the signed playback
        // URLs themselves), which a <video>/hls.js request from the
        // browser's real origin can't supply, and the project's playback
        // design keeps every URL same-origin anyway — so this routes
        // through the same signed `/api/stream` proxy BERA's URLs use,
        // with FRAMEX's required Origin header attached server-side.
        const proxied = await Promise.all(fx.options.map(async (opt) => {
          const token = await signStreamToken({ url: opt.url, headers: opt.headers ?? { Origin: FRAMEX_ORIGIN } });
          const { headers: _privateHeaders, ...publicOption } = opt;
          return { ...publicOption, url: `/api/stream?token=${encodeURIComponent(token)}&type=${opt.format}` };
        }));
        return { streams: proxied, error: null };
      }
      // FRAMEX answered but had no real source for this title — fall
      // through to BERA rather than treat it as a hard failure.
      logFramexFallback("stream", new Error("no working source"));
    } catch (err) {
      logFramexFallback("stream", err);
    }
    try {
      // `/api/movies/stream/...` is only used here as an existence check —
      // it tells us whether BERA has a matching source at all (it 502s for
      // titles with no subject, e.g. Lupin). Its own CDN URLs
      // (bcdnw.hakunaymatata.com) have repeatedly 502'd in testing, so the
      // actual playable URLs we hand to the client point at BERA's
      // `/api/movies/play/:tmdbId?quality=` route instead, which streams
      // the video directly and has been reliable every time it's been
      // tested — see movies.ts for details.
      const streams =
        data.type === "movie"
          ? await getMovieStream(data.tmdbId)
          : await getTvStream(data.tmdbId, data.season ?? 1, data.episode ?? 1);
      if (!streams.length) return { streams: [], error: "No playable stream was found." };

      const key = (await envVar("BERA_API_KEY")) || "";
      const headers = { "x-api-key": key, "User-Agent": BERA_USER_AGENT };
      const proxied = await Promise.all(
        PLAY_QUALITIES.map(async (quality) => {
          const path =
            data.type === "movie"
              ? moviePlayPath(data.tmdbId, quality)
              : tvPlayPath(data.tmdbId, data.season ?? 1, data.episode ?? 1, quality);
          const url = new URL(path, BERA_BASE_URL).href;
          const token = await signStreamToken({ url, headers });
          return {
            quality,
            format: "mp4",
            url: `/api/stream?token=${encodeURIComponent(token)}&type=mp4`,
            size: null,
            codec: null,
          };
        }),
      );
      return { streams: proxied, error: null };
    } catch {
      return { streams: [], error: "This title could not be streamed right now." };
    }
  });

export const getMovieSubtitles = createServerFn({ method: "GET" })
  .validator((d: unknown) => streamInput.parse(d))
  .handler(async ({ data }): Promise<{ tracks: SubtitleTrack[]; error: string | null }> => {
    try {
      const tracks = await fxGetSubtitleTracks(data.type, data.tmdbId, data.season, data.episode);
      const proxied = await Promise.all(tracks.map(async (track) => {
        const token = await signStreamToken({ url: track.url, headers: track.headers });
        const { headers: _privateHeaders, ...publicTrack } = track;
        return { ...publicTrack, url: `/api/stream?token=${encodeURIComponent(token)}` };
      }));
      return { tracks: proxied, error: null };
    } catch (err) {
      logFramexFallback("subtitles", err);
      return { tracks: [], error: "Subtitles are not available for this title." };
    }
  });

const searchInput = z.object({
  q: z.string().trim().min(1).max(80),
  type: mediaType.optional(),
});
export const searchMovies = createServerFn({ method: "GET" })
  .validator((d: unknown) => searchInput.parse(d))
  .handler(async ({ data }) => {
    try {
      const result = await fxSearch(data.q, data.type);
      if (result.results.length > 0) return { ...result, error: null };
      // Empty FRAMEX result could just mean "no matches" — but it's cheap
      // to also check BERA's local index, since a real miss there returns
      // instantly too (its catalog is already warm/cached most of the time).
      logFramexFallback("search (empty)", new Error("no results"));
    } catch (err) {
      logFramexFallback("search", err);
    }
    try {
      const result = await searchCatalog(data.q, data.type);
      return { ...result, error: null };
    } catch {
      return { query: data.q, results: [], indexedTitles: 0, error: "Search is temporarily unavailable." };
    }
  });

const suggestInput = z.object({ q: z.string().trim().min(1).max(80) });
export const getSuggestions = createServerFn({ method: "GET" })
  .validator((d: unknown) => suggestInput.parse(d))
  .handler(async ({ data }) => {
    try {
      return { suggestions: await suggestTitles(data.q) };
    } catch {
      return { suggestions: [] };
    }
  });

export const listProviders = createServerFn({ method: "GET" }).handler(async () => ({
  providers: CATALOG_PROVIDERS,
  kinds: BROWSE_KINDS,
}));

// Trending + curated categories — FRAMEX's own `/movies/trending` and
// `/categories/*` are both already TMDB-id-keyed (see framex-movies.ts),
// unlike BERA's subjectId-keyed equivalents which getTrending()/
// getListItems() in movies.ts have to title-match against our own TMDB
// catalog before anything is playable.
export const getTrendingTitles = createServerFn({ method: "GET" }).handler(async (): Promise<{
  items: ListItem[];
  error: string | null;
}> => {
  try {
    const items = await fxGetTrending();
    if (items.length > 0) return { items, error: null };
    logFramexFallback("trending (empty)", new Error("no results"));
  } catch (err) {
    logFramexFallback("trending", err);
  }
  try {
    return { items: await getTrending(), error: null };
  } catch {
    return { items: [], error: "Trending is temporarily unavailable." };
  }
});

export const getCategories = createServerFn({ method: "GET" }).handler(async (): Promise<{
  lists: NamedList[];
  error: string | null;
}> => {
  try {
    const lists = await fxGetCategories();
    if (lists.length > 0) return { lists, error: null };
    logFramexFallback("categories (empty)", new Error("no results"));
  } catch (err) {
    logFramexFallback("categories", err);
  }
  try {
    return { lists: await getNamedLists(), error: null };
  } catch {
    return { lists: [], error: "Categories are temporarily unavailable." };
  }
});

// `slug` alone doesn't say which backend it came from (FRAMEX genre slugs
// vs. BERA list slugs are different universes) — the client always sends
// back the `source` tag getCategories() attached to each NamedList so this
// calls the matching fetcher directly instead of guessing/double-trying.
const listInput = z.object({
  slug: z.string().trim().min(1).max(100),
  source: z.enum(["framex", "bera"]).catch("framex"),
});
export const getCategoryItems = createServerFn({ method: "GET" })
  .validator((d: unknown) => listInput.parse(d))
  .handler(async ({ data }): Promise<{ items: ListItem[]; error: string | null }> => {
    if (data.source === "bera") {
      try {
        return { items: await getListItems(data.slug), error: null };
      } catch {
        return { items: [], error: "This category is temporarily unavailable." };
      }
    }
    try {
      const items = await fxGetCategoryItems(data.slug);
      return { items, error: null };
    } catch (err) {
      logFramexFallback("category items", err);
      try {
        return { items: await getListItems(data.slug), error: null };
      } catch {
        return { items: [], error: "This category is temporarily unavailable." };
      }
    }
  });
