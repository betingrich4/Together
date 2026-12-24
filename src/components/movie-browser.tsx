import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Icon, SkeletonGrid, EmptyState } from "./ui-bits";
import { MovieCard } from "./movie-card";
import { catalogQ, catalogSearchQ, categoriesQ, categoryItemsQ, trendingQ } from "@/lib/movies.queries";
import { BROWSE_KINDS, type BrowseKind, type CatalogItem, type MediaType, type NamedList } from "@/lib/movies";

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

type BrowseMode = "browse" | "trending" | "categories";

function ModeTabs({ mode, onChange }: { mode: BrowseMode; onChange: (m: BrowseMode) => void }) {
  const tabs: Array<{ id: BrowseMode; label: string; icon: string }> = [
    { id: "browse", label: "Browse", icon: "fa-clapperboard" },
    { id: "trending", label: "Trending", icon: "fa-fire" },
    { id: "categories", label: "Categories", icon: "fa-layer-group" },
  ];
  return (
    <div className="flex gap-1 rounded-full bg-secondary p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${mode === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
        >
          <Icon name={t.icon} />
          {t.label}
        </button>
      ))}
    </div>
  );
}

function TrendingGrid({
  onPick,
  onHover,
}: {
  onPick: (item: CatalogItem) => void;
  onHover?: (item: CatalogItem | null) => void;
}) {
  const { data, isLoading, isError } = useQuery(trendingQ());
  const items = data?.items ?? [];
  if (isLoading) return <SkeletonGrid count={12} />;
  if (isError || items.length === 0)
    return (
      <EmptyState
        icon="fa-circle-exclamation"
        title="Nothing trending right now"
        hint={data?.error ?? "Try again in a moment."}
      />
    );
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
      {items.map((item) => (
        <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={onPick} onHover={onHover} />
      ))}
    </div>
  );
}

function CategoryList({
  selected,
  onSelect,
}: {
  selected: NamedList | null;
  onSelect: (list: NamedList) => void;
}) {
  const { data, isLoading, isError } = useQuery(categoriesQ());
  const lists = data?.lists ?? [];
  if (isLoading)
    return (
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="shimmer h-8 w-24 rounded-full" />
        ))}
      </div>
    );
  if (isError || lists.length === 0)
    return <EmptyState icon="fa-circle-exclamation" title="No categories available" hint={data?.error ?? undefined} />;
  return (
    <div className="flex flex-wrap gap-2">
      {lists.map((list) => (
        <button
          key={list.slug}
          onClick={() => onSelect(list)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${selected?.slug === list.slug ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}
        >
          {list.title}
        </button>
      ))}
    </div>
  );
}

function CategoryGrid({
  slug,
  source,
  onPick,
  onHover,
}: {
  slug: string;
  source: "framex" | "bera";
  onPick: (item: CatalogItem) => void;
  onHover?: (item: CatalogItem | null) => void;
}) {
  const { data, isLoading, isError } = useQuery(categoryItemsQ(slug, source));
  const items = data?.items ?? [];
  if (isLoading) return <SkeletonGrid count={12} />;
  if (isError || items.length === 0)
    return (
      <EmptyState
        icon="fa-circle-exclamation"
        title="Nothing playable in this category yet"
        hint={data?.error ?? "Try another category."}
      />
    );
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
      {items.map((item) => (
        <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={onPick} onHover={onHover} />
      ))}
    </div>
  );
}

export function MovieBrowser({
  open,
  onOpenChange,
  onPick,
  onHover,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (item: CatalogItem) => void;
  /** Fired as the viewer's cursor/focus settles on a title, and with `null`
   * when nothing is highlighted — relayed live to the partner (see
   * room.$code.tsx) so they can see what the other side is browsing. */
  onHover?: (item: CatalogItem | null) => void;
}) {
  const [mode, setMode] = useState<BrowseMode>("browse");
  const [category, setCategory] = useState<NamedList | null>(null);
  const [type, setType] = useState<MediaType>("movie");
  const [kind, setKind] = useState<BrowseKind>("popular");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query, 350);
  const isSearching = debouncedQuery.trim().length > 1;

  useEffect(() => {
    if (!open) onHover?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const browseQ = useQuery({ ...catalogQ(type, page, kind), enabled: !isSearching && mode === "browse" });
  const searchQ = useQuery({ ...catalogSearchQ(debouncedQuery, type), enabled: isSearching && mode === "browse" });

  const { data, isLoading, isError } = isSearching ? searchQ : browseQ;
  const results: CatalogItem[] = isSearching
    ? (searchQ.data as { results?: CatalogItem[] } | undefined)?.results ?? []
    : (browseQ.data as { results?: CatalogItem[] } | undefined)?.results ?? [];

  function switchType(next: MediaType) {
    setType(next);
    setPage(1);
  }
  function switchKind(next: BrowseKind) {
    setKind(next);
    setPage(1);
  }
  function switchMode(next: BrowseMode) {
    setMode(next);
    setQuery("");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) {
          setQuery("");
          setMode("browse");
          setCategory(null);
        }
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
            <ModeTabs mode={mode} onChange={switchMode} />
            {mode === "browse" && (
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
            )}
            {mode === "browse" && !isSearching && (
              <div className="flex gap-1 rounded-full bg-secondary p-1">
                {BROWSE_KINDS.map((k) => (
                  <button
                    key={k.id}
                    onClick={() => switchKind(k.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${kind === k.id ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
                  >
                    {k.name}
                  </button>
                ))}
              </div>
            )}
            {mode === "browse" && (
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
            )}
          </div>

          {mode === "categories" && (
            <div className="border-b border-border px-5 py-3">
              <CategoryList selected={category} onSelect={setCategory} />
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {mode === "trending" ? (
              <TrendingGrid onPick={onPick} onHover={onHover} />
            ) : mode === "categories" ? (
              category ? (
                <CategoryGrid slug={category.slug} source={category.source} onPick={onPick} onHover={onHover} />
              ) : (
                <EmptyState icon="fa-layer-group" title="Pick a category above" hint="We'll only show titles that actually play." />
              )
            ) : isLoading ? (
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
                  <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={onPick} onHover={onHover} />
                ))}
              </div>
            )}
          </div>

          {mode === "browse" && !isSearching && (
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
          {mode === "browse" && isSearching && (
            <div className="border-t border-border px-5 py-3 text-center text-xs text-muted-foreground">
              Searching the full catalog — results may take a moment the first time.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
