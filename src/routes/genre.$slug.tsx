import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { MovieCard } from "@/components/movie-card";
import { getCategoryItems } from "@/lib/movies.functions";
import type { ListItem } from "@/lib/movies";

// @ts-ignore
export const Route = createFileRoute("/genre/$slug")({
  component: GenrePage,
});

interface GenreRoute {
  slug: string;
  source?: "framex" | "bera";
}

function GenrePage() {
  const navigate = useNavigate();
  const params = Route.useParams() as GenreRoute;
  const [page, setPage] = useState(1);

  const { data: categoryData, isLoading, error } = useSuspenseQuery({
    queryKey: ["category", params.slug, params.source || "framex", page],
    queryFn: async () => {
      return await getCategoryItems.useServerFn()({
        slug: params.slug,
        source: params.source || "framex",
      });
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });

  const items = categoryData?.items || [];
  const categoryError = categoryData?.error;

  const handlePick = (item: ListItem) => {
    void navigate({
      to: "/title/$type/$id",
      params: { type: item.type, id: String(item.tmdbId) },
    });
  };

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Page header */}
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate({ to: "/movies" })}
            className="mb-4"
          >
            <Icon name="fa-arrow-left" /> Back
          </Button>
          <h1 className="text-4xl font-bold mb-2 capitalize" style={{ fontFamily: "var(--font-display)" }}>
            {params.slug.replace(/-/g, " ")}
          </h1>
          <p className="text-muted-foreground">Browse titles in this genre</p>
        </div>

        {/* Error state */}
        {categoryError && (
          <div className="rounded-lg bg-red-900/20 border border-red-700/50 p-4">
            <p className="text-sm text-red-200">{categoryError}</p>
          </div>
        )}

        {/* Loading state */}
        {isLoading && (
          <div className="flex items-center justify-center py-16">
            <Icon name="fa-spinner" className="text-2xl text-muted-foreground animate-spin" />
          </div>
        )}

        {/* Movie grid */}
        {items.length > 0 && !isLoading && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {items.map((item) => (
              <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={handlePick} />
            ))}
          </div>
        )}

        {/* Empty state */}
        {items.length === 0 && !isLoading && !categoryError && (
          <div className="text-center py-16">
            <Icon name="fa-inbox" className="text-4xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground">No titles found in this genre</p>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
