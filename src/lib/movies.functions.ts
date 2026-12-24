import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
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
} from "./movies";
import { BERA_BASE_URL, BERA_USER_AGENT, envVar } from "./bera";
import { signStreamToken } from "./stream-token";

const mediaType = z.enum(["movie", "tv"]);
const providerId = z.enum(["8", "11", "283"]).catch("8");

const catalogInput = z.object({
  type: mediaType.catch("movie"),
  page: z.number().int().min(1).max(50).catch(1),
  provider: providerId,
});
export const getCatalog = createServerFn({ method: "GET" })
  .validator((d: unknown) => catalogInput.parse(d))
  .handler(async ({ data }) => {
    try {
      return await discoverCatalog(data.type, data.page, data.provider);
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
  });

const detailInput = z.object({ type: mediaType, tmdbId: z.number().int().positive() });
export const getMovieDetail = createServerFn({ method: "GET" })
  .validator((d: unknown) => detailInput.parse(d))
  .handler(async ({ data }) => {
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
  .handler(async ({ data }) => {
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

const searchInput = z.object({
  q: z.string().trim().min(1).max(80),
  type: mediaType.optional(),
});
export const searchMovies = createServerFn({ method: "GET" })
  .validator((d: unknown) => searchInput.parse(d))
  .handler(async ({ data }) => {
    try {
      return await searchCatalog(data.q, data.type);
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
}));

// Trending + curated categories — see getTrending()/getListItems() in
// movies.ts for why these have to be matched against our TMDB catalog
// rather than played directly off BERA's subjectId-keyed responses.
export const getTrendingTitles = createServerFn({ method: "GET" }).handler(async () => {
  try {
    return { items: await getTrending(), error: null };
  } catch {
    return { items: [], error: "Trending is temporarily unavailable." };
  }
});

export const getCategories = createServerFn({ method: "GET" }).handler(async () => {
  try {
    return { lists: await getNamedLists(), error: null };
  } catch {
    return { lists: [], error: "Categories are temporarily unavailable." };
  }
});

const listInput = z.object({ slug: z.string().trim().min(1).max(100) });
export const getCategoryItems = createServerFn({ method: "GET" })
  .validator((d: unknown) => listInput.parse(d))
  .handler(async ({ data }) => {
    try {
      return { items: await getListItems(data.slug), error: null };
    } catch {
      return { items: [], error: "This category is temporarily unavailable." };
    }
  });
