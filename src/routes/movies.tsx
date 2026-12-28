import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";
import { TitleCard, TITLE_GRID_CLASS } from "@/components/title-card";
import { catalogQ } from "@/lib/movies.queries";
import type { BrowseKind } from "@/lib/movies";

export const Route = createFileRoute("/movies")({
  component: MoviesPage,
});

function MoviesPage() {
  const [kind, setKind] = useState<BrowseKind>("popular");
  const { data, isLoading } = useQuery(catalogQ("movie", 1, kind));
  const movies = data?.results ?? [];
  const loading = isLoading;

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Page header */}
        <div>
          <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
            Movies
          </h1>
          <p className="text-muted-foreground">Browse our collection of films</p>
        </div>

        {/* Browse kind filters */}
        <div className="flex flex-wrap gap-2">
          {(["popular", "latest", "upcoming"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`px-4 py-2 rounded-full border transition-colors capitalize ${
                kind === k
                  ? "bg-accent text-accent-foreground border-accent"
                  : "border-border hover:border-accent"
              }`}
            >
              {k}
            </button>
          ))}
        </div>

        {/* Loading state */}
        {loading ? (
          <div className="text-center py-12">
            <Icon name="fa-spinner" className="text-4xl text-muted-foreground animate-spin mb-4" />
            <p className="text-muted-foreground">Loading movies...</p>
          </div>
        ) : movies.length === 0 ? (
          <div className="text-center py-12">
            <Icon name="fa-inbox" className="text-4xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground">No movies found</p>
          </div>
        ) : (
          <div className={TITLE_GRID_CLASS}>
            {movies.map((movie) => (
              <TitleCard key={`${movie.type}-${movie.tmdbId}`} item={movie} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
