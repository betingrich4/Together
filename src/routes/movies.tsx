import { createFileRoute } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";
import { getCatalog } from "@/lib/movies.functions";
import type { CatalogItem } from "@/lib/movies";
import { Link } from "@tanstack/react-router";

// @ts-ignore
export const Route = createFileRoute("/movies")({
  component: MoviesPage,
});

function MoviesPage() {
  const [kind, setKind] = useState<"popular" | "latest" | "upcoming">("popular");
  const [movies, setMovies] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await getCatalog({
          type: "movie",
          page: 1,
          provider: "8",
          kind,
        });
        setMovies(res.results || []);
      } catch (err) {
        console.error("Failed to load movies:", err);
        setMovies([]);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [kind]);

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
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {movies.map((movie) => (
              <Link key={movie.tmdbId} to={`/title/${movie.type}/${movie.tmdbId}` as any}>
                <div className="aspect-video bg-secondary rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-accent transition-all group">
                  {movie.cover && (
                    <img
                      src={movie.cover}
                      alt={movie.title}
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                    />
                  )}
                  <div className="inset-0 bg-hero-shade flex items-end p-2">
                    <p className="text-xs font-semibold line-clamp-2 text-foreground">{movie.title}</p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
