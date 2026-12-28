import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui-bits";
import { TitleCard, TITLE_GRID_CLASS } from "@/components/title-card";
import { catalogSearchQ } from "@/lib/movies.queries";

export const Route = createFileRoute("/search")({
  component: SearchPage,
});

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

function SearchPage() {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query, 300);
  const searched = query.trim().length > 0;
  const { data, isLoading } = useQuery(catalogSearchQ(debouncedQuery));
  const results = data?.results ?? [];
  const loading = isLoading && searched;

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Search input */}
        <div className="max-w-2xl mx-auto w-full">
          <Input
            type="text"
            placeholder="Search movies and shows..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            className="text-base h-12"
          />
        </div>

        {/* Results or empty state */}
        {!searched ? (
          <div className="text-center py-16">
            <Icon name="fa-magnifying-glass" className="text-6xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground text-lg">Start typing to search for movies and shows</p>
          </div>
        ) : loading ? (
          <div className="text-center py-16">
            <Icon name="fa-spinner" className="text-4xl text-muted-foreground animate-spin mb-4" />
            <p className="text-muted-foreground">Searching...</p>
          </div>
        ) : results.length === 0 ? (
          <div className="text-center py-16">
            <Icon name="fa-inbox" className="text-6xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground text-lg">No results found for "{query}"</p>
            <p className="text-muted-foreground text-sm mt-2">Try a different search term</p>
          </div>
        ) : (
          <div className={TITLE_GRID_CLASS}>
            {results.map((item) => (
              <TitleCard key={`${item.type}-${item.tmdbId}`} item={item} />
            ))}
          </div>
        )}

        {searched && !loading && results.length > 0 && (
          <p className="text-center text-muted-foreground text-sm">
            Showing {results.length} results for "{query}"
          </p>
        )}
      </div>
    </AppLayout>
  );
}
