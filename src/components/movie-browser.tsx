import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Icon, SkeletonGrid, EmptyState } from "./ui-bits";
import { MovieCard } from "./movie-card";
import { catalogQ, catalogSearchQ } from "@/lib/movies.queries";
import { CATALOG_PROVIDERS, type CatalogItem, type MediaType } from "@/lib/movies";

// Debounce the search box so typing doesn't fire a request per keystroke —
// the search query crawls/caches BERA's full catalog server-side (see
// searchCatalog() in lib/movies.ts), so it's heavier than a page fetch.
function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function MovieBrowser({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (item: CatalogItem) => void;
}) {
  const [type, setType] = useState<MediaType>("movie");
  const [provider, setProvider] = useState<"8" | "11" | "283">("8");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query, 350);
  const isSearching = debouncedQuery.trim().length > 1;

  const browseQ = useQuery({ ...catalogQ(type, page, provider), enabled: !isSearching });
  const searchQ = useQuery({ ...catalogSearchQ(debouncedQuery, type), enabled: isSearching });

  const { data, isLoading, isError } = isSearching ? searchQ : browseQ;
  const results: CatalogItem[] = isSearching
    ? (searchQ.data as { results?: CatalogItem[] } | undefined)?.results ?? []
    : (browseQ.data as { results?: CatalogItem[] } | undefined)?.results ?? [];

  function switchType(next: MediaType) {
    setType(next);
    setPage(1);
  }
  function switchProvider(next: "8" | "11" | "283") {
    setProvider(next);
    setPage(1);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) setQuery("");
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-hidden p-0">
        <div className="flex max-h-[85vh] flex-col">
          <DialogHeader className="border-b border-border px-5 py-4">
            <DialogTitle className="flex items-center gap-2">
              <Icon name="fa-clapperboard" className="text-primary" />
              Pick something to watch
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
            <div className="flex gap-1 rounded-full bg-secondary p-1">
              {(["movie", "tv"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => switchType(t)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${type === t ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                >
                  {t === "movie" ? "Movies" : "TV Shows"}
                </button>
              ))}
            </div>
            {!isSearching && (
              <div className="flex gap-1 rounded-full bg-secondary p-1">
                {CATALOG_PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => switchProvider(p.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${provider === p.id ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
            <div className="relative ml-auto min-w-[12rem] flex-1 sm:flex-none">
              <Icon
                name="fa-magnifying-glass"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search every title…"
                className="h-9 w-full rounded-full border border-input bg-background pl-8 pr-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {isLoading ? (
              <SkeletonGrid count={12} />
            ) : isError || !data || results.length === 0 ? (
              isSearching ? (
                <EmptyState
                  icon="fa-magnifying-glass"
                  title={`No matches for "${debouncedQuery}"`}
                  hint="Try a different spelling, or clear search to browse the catalog."
                />
              ) : (
                <EmptyState
                  icon="fa-circle-exclamation"
                  title="Nothing to show"
                  hint={(data as { error?: string } | undefined)?.error ?? "Try another catalog or page."}
                />
              )
            ) : (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                {results.map((item: CatalogItem) => (
                  <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={onPick} />
                ))}
              </div>
            )}
          </div>

          {!isSearching && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <Icon name="fa-chevron-left" />
                Prev
              </Button>
              <span className="text-xs text-muted-foreground">
                Page {(data as { page?: number } | undefined)?.page ?? page} of{" "}
                {(data as { totalPages?: number } | undefined)?.totalPages ?? "…"}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={!data || page >= ((data as { totalPages?: number }).totalPages ?? 1)}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
                <Icon name="fa-chevron-right" />
              </Button>
            </div>
          )}
          {isSearching && (
            <div className="border-t border-border px-5 py-3 text-center text-xs text-muted-foreground">
              Searching the full catalog — results may take a moment the first time.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
