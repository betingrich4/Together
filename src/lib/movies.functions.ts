import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  CATALOG_PROVIDERS,
  discoverCatalog,
  getDetail,
  getMovieStream,
  getTvStream,
  searchCatalog,
  suggestTitles,
} from "./movies";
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
      const streams =
        data.type === "movie"
          ? await getMovieStream(data.tmdbId)
          : await getTvStream(data.tmdbId, data.season ?? 1, data.episode ?? 1);
      if (!streams.length) return { streams: [], error: "No playable stream was found." };
      // Rank by quality (higher p first) so the client can default to the best option.
      const ranked = [...streams].sort((a, b) => (parseInt(b.quality) || 0) - (parseInt(a.quality) || 0));
      const proxied = await Promise.all(
        ranked.map(async (s) => ({
          ...s,
          url: `/api/stream?token=${encodeURIComponent(await signStreamToken({ url: s.url }))}&type=${s.format === "hls" ? "hls" : "mp4"}`,
        })),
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
