import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { AppLayout } from "@/components/app-layout";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui-bits";
import { searchMovies } from "@/lib/movies.functions";
import type { CatalogItem } from "@/lib/movies";
import { Link } from "@tanstack/react-router";

// @ts-ignore
export const Route = createFileRoute("/search")({
  component: SearchPage,
});

function SearchPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      setSearched(true);
      try {
        const res = await searchMovies({ q: query.trim() });
        setResults(res.results);
      } catch (err) {
        console.error("Search failed:", err);
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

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
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {results.map((item) => (
              <Link key={item.tmdbId} to={`/title/${item.type}/${item.tmdbId}` as any}>
                <div className="aspect-video bg-secondary rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-accent transition-all group">
                  {item.cover && (
                    <img
                      src={item.cover}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                    />
                  )}
                  <div className="inset-0 bg-hero-shade flex items-end p-2">
                    <p className="text-xs font-semibold line-clamp-2 text-foreground">{item.title}</p>
                  </div>
                </div>
              </Link>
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
