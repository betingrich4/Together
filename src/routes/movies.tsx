import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";

// @ts-ignore
export const Route = createFileRoute("/movies")({
  component: MoviesPage,
});

function MoviesPage() {
  const [genre, setGenre] = useState<string | null>(null);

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

        {/* Genre filters (placeholder) */}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setGenre(null)}
            className={`px-4 py-2 rounded-full border transition-colors ${
              genre === null ? "bg-accent text-accent-foreground border-accent" : "border-border hover:border-accent"
            }`}
          >
            All
          </button>
          {["Action", "Comedy", "Drama", "Horror", "Sci-Fi", "Thriller"].map((g) => (
            <button
              key={g}
              onClick={() => setGenre(g)}
              className={`px-4 py-2 rounded-full border transition-colors ${
                genre === g ? "bg-accent text-accent-foreground border-accent" : "border-border hover:border-accent"
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        {/* Movie grid (placeholder) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {[...Array(20)].map((_, i) => (
            <div
              key={i}
              className="aspect-video bg-secondary rounded-lg flex items-center justify-center text-muted-foreground"
            >
              <Icon name="fa-film" className="text-2xl" />
            </div>
          ))}
        </div>
      </div>
    </AppLayout>
  );
}
