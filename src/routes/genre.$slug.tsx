import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { AppLayout } from "@/components/app-layout";
import { SkeletonGrid, EmptyState } from "@/components/ui-bits";
import { TitleCard, TITLE_GRID_CLASS } from "@/components/title-card";
import { categoriesQ, categoryItemsQ } from "@/lib/movies.queries";

const genreSearch = z.object({
  source: z.enum(["framex", "bera"]).catch("framex"),
});

export const Route = createFileRoute("/genre/$slug")({
  validateSearch: genreSearch,
  component: GenrePage,
});

function GenrePage() {
  const { slug } = Route.useParams();
  const { source } = Route.useSearch();
  const categoriesQuery = useQuery(categoriesQ());
  const itemsQuery = useQuery(categoryItemsQ(slug, source));

  const list = categoriesQuery.data?.lists.find((l) => l.slug === slug);
  const title = list?.title ?? slug;
  const items = itemsQuery.data?.items ?? [];

  return (
    <AppLayout>
      <div className="space-y-8">
        <div>
          <h1 className="text-4xl font-bold mb-2 capitalize" style={{ fontFamily: "var(--font-display)" }}>
            {title}
          </h1>
          <p className="text-muted-foreground">Browse everything in this category</p>
        </div>

        {itemsQuery.isLoading ? (
          <SkeletonGrid count={18} />
        ) : itemsQuery.isError || items.length === 0 ? (
          <EmptyState
            icon="fa-circle-exclamation"
            title="Nothing here yet"
            hint={itemsQuery.data?.error ?? "Try another category."}
          />
        ) : (
          <div className={TITLE_GRID_CLASS}>
            {items.map((item) => (
              <TitleCard key={`${item.type}-${item.tmdbId}`} item={item} />
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
