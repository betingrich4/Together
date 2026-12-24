import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Icon, SkeletonGrid, EmptyState } from "./ui-bits";
import { MovieCard } from "./movie-card";
import { catalogQ } from "@/lib/movies.queries";
import { CATALOG_PROVIDERS, type CatalogItem, type MediaType } from "@/lib/movies";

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
  const [filter, setFilter] = useState("");

  const { data, isLoading, isError } = useQuery(catalogQ(type, page, provider));
  const results = data?.results ?? [];
  const filtered = filter.trim()
    ? results.filter((r: CatalogItem) => r.title.toLowerCase().includes(filter.trim().toLowerCase()))
    : results;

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
        if (!v) setFilter("");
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
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter this page by title…"
              className="ml-auto h-9 min-w-[10rem] flex-1 rounded-full border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none"
            />
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {isLoading ? (
              <SkeletonGrid count={12} />
            ) : isError || !data || data.results.length === 0 ? (
              <EmptyState
                icon="fa-circle-exclamation"
                title="Nothing to show"
                hint={(data as { error?: string } | undefined)?.error ?? "Try another catalog or page."}
              />
            ) : filtered.length === 0 ? (
              <EmptyState icon="fa-magnifying-glass" title="No matches on this page" hint="Clear the filter or try another page." />
            ) : (
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                {filtered.map((item: CatalogItem) => (
                  <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={onPick} />
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <Icon name="fa-chevron-left" />
              Prev
            </Button>
            <span className="text-xs text-muted-foreground">
              Page {data?.page ?? page} of {data?.totalPages ?? "…"}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!data || page >= data.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <Icon name="fa-chevron-right" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
