import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { AppLayout } from "@/components/app-layout";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui-bits";

// @ts-ignore
export const Route = createFileRoute("/search")({
  component: SearchPage,
});

function SearchPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);

  // Debounce search
  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      // TODO: Call search server function here
      // For now, mock results
      setResults(
        [...Array(12)].map((_, i) => ({
          id: i,
          title: `Result ${i + 1}`,
        }))
      );
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Search input */}
        <div className="max-w-2xl">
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
        {!query.trim() ? (
          <div className="text-center py-16">
            <Icon name="fa-magnifying-glass" className="text-4xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground">Start typing to search for movies and shows</p>
          </div>
        ) : results.length === 0 ? (
          <div className="text-center py-16">
            <Icon name="fa-inbox" className="text-4xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground">No results found for "{query}"</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {results.map((item) => (
              <div
                key={item.id}
                className="aspect-video bg-secondary rounded-lg flex items-center justify-center text-muted-foreground cursor-pointer hover:ring-2 hover:ring-accent transition-all"
              >
                <Icon name="fa-film" className="text-2xl" />
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
