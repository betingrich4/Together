import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { AppLayout } from "@/components/app-layout";
import { Icon, SkeletonGrid, EmptyState } from "@/components/ui-bits";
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
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {items.map((item) => (
              <Link key={`${item.type}-${item.tmdbId}`} to={`/title/${item.type}/${item.tmdbId}` as any}>
                <div className="aspect-video bg-secondary rounded-lg overflow-hidden cursor-pointer hover:ring-2 hover:ring-accent transition-all group relative">
                  {item.cover ? (
                    <img
                      src={item.cover}
                      alt={item.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-secondary">
                      <Icon name={item.type === "tv" ? "fa-tv" : "fa-film"} className="text-2xl text-muted-foreground" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-hero-shade flex items-end p-2">
                    <p className="text-xs font-semibold line-clamp-2 text-foreground">{item.title}</p>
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
