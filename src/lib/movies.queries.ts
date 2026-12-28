import { queryOptions } from "@tanstack/react-query";
import {
  getCatalog,
  getCategories,
  getCategoryItems,
  getMovieDetail,
  getMovieSubtitles,
  getPlayableStream,
  getSuggestions,
  getTrendingTitles,
  searchMovies,
} from "./movies.functions";
import type { MediaType } from "./room-protocol";
import type { BrowseKind } from "./movies";

// `provider` only matters for the BERA fallback path (Netflix/MUBI/
// Crunchyroll) — FRAMEX (tried first, see getCatalog() in
// movies.functions.ts) browses by `kind` (Popular/Latest/Upcoming)
// instead, since it has no per-provider catalogs of its own.
export const catalogQ = (
  type: MediaType,
  page: number,
  kind: BrowseKind = "popular",
  provider: "8" | "11" | "283" = "8",
) =>
  queryOptions({
    queryKey: ["catalog", type, kind, provider, page],
    queryFn: () => getCatalog({ data: { type, page, provider, kind } }),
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
    // A stream link lasts ~6 hours. Re-fetching it on tab focus/reconnect
    // handed the player a brand-new URL, which reloaded the video from the
    // start and spent another FRAMEX token. Only Retry (or an expired link)
    // should ask for a new one.
    staleTime: 5 * 60 * 60 * 1000,
    gcTime: 5 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    retry: 1,
    enabled: tmdbId > 0,
  });

export const movieSubtitlesQ = (type: MediaType, tmdbId: number, season?: number, episode?: number) =>
  queryOptions({
    queryKey: ["movie-subtitles", type, tmdbId, season ?? 0, episode ?? 0],
    queryFn: () => getMovieSubtitles({ data: { type, tmdbId, season, episode } }),
    staleTime: 60 * 60 * 1000,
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

export const categoryItemsQ = (slug: string, source: "framex" | "bera" = "framex") =>
  queryOptions({
    queryKey: ["category-items", source, slug],
    queryFn: () => getCategoryItems({ data: { slug, source } }),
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
