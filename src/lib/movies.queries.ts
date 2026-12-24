import { queryOptions } from "@tanstack/react-query";
import {
  getCatalog,
  getCategories,
  getCategoryItems,
  getMovieDetail,
  getPlayableStream,
  getSuggestions,
  getTrendingTitles,
  searchMovies,
} from "./movies.functions";
import type { MediaType } from "./room-protocol";

export const catalogQ = (type: MediaType, page: number, provider: "8" | "11" | "283" = "8") =>
  queryOptions({
    queryKey: ["catalog", type, provider, page],
    queryFn: () => getCatalog({ data: { type, page, provider } }),
    staleTime: 5 * 60 * 1000,
  });

// Real search across the full indexed catalog (not just the currently
// loaded browse page) — see searchCatalog() in lib/movies.ts for why this
// has to crawl+cache the full provider lists rather than call a live
// search param on `discover` (BERA's discover endpoint ignores one).
export const catalogSearchQ = (q: string, type?: MediaType) =>
  queryOptions({
    queryKey: ["catalog-search", q.trim().toLowerCase(), type ?? "all"],
    queryFn: () => searchMovies({ data: { q, type } }),
    staleTime: 60_000,
    enabled: q.trim().length > 1,
  });

export const movieDetailQ = (type: MediaType, tmdbId: number) =>
  queryOptions({
    queryKey: ["movie-detail", type, tmdbId],
    queryFn: () => getMovieDetail({ data: { type, tmdbId } }),
    staleTime: 30 * 60 * 1000,
    enabled: tmdbId > 0,
  });

export const playableStreamQ = (
  type: MediaType,
  tmdbId: number,
  season?: number,
  episode?: number,
) =>
  queryOptions({
    queryKey: ["playable-stream", type, tmdbId, season ?? 0, episode ?? 0],
    queryFn: () => getPlayableStream({ data: { type, tmdbId, season, episode } }),
    staleTime: 0,
    gcTime: 0,
    enabled: tmdbId > 0,
  });

export const trendingQ = () =>
  queryOptions({
    queryKey: ["trending"],
    queryFn: () => getTrendingTitles(),
    staleTime: 10 * 60 * 1000,
  });

export const categoriesQ = () =>
  queryOptions({
    queryKey: ["categories"],
    queryFn: () => getCategories(),
    staleTime: 60 * 60 * 1000,
  });

export const categoryItemsQ = (slug: string) =>
  queryOptions({
    queryKey: ["category-items", slug],
    queryFn: () => getCategoryItems({ data: { slug } }),
    staleTime: 15 * 60 * 1000,
    enabled: slug.length > 0,
  });

export const suggestQ = (q: string) =>
  queryOptions({
    queryKey: ["suggest", q],
    queryFn: () => getSuggestions({ data: { q } }),
    staleTime: 60_000,
    enabled: q.trim().length > 0,
  });
