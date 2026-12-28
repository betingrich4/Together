import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Icon, SkeletonGrid, EmptyState } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { categoriesQ, categoryItemsQ, trendingQ } from "@/lib/movies.queries";
import type { ListItem } from "@/lib/movies";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function TitleTile({ item }: { item: ListItem }) {
  return (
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
  );
}

function Row({
  title,
  slug,
  source,
}: {
  title: string;
  slug: string;
  source: "framex" | "bera";
}) {
  const { data, isLoading, isError } = useQuery(categoryItemsQ(slug, source));
  const items = data?.items ?? [];

  if (isLoading) {
    return (
      <div>
        <h2 className="text-2xl font-bold mb-4" style={{ fontFamily: "var(--font-display)" }}>
          {title}
        </h2>
        <SkeletonGrid count={6} />
      </div>
    );
  }

  if (isError || items.length === 0) return null;

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
          {title}
        </h2>
        <Link
          to="/genre/$slug"
          params={{ slug }}
          search={{ source }}
          className="text-accent hover:text-accent-hover transition-colors text-sm font-medium"
        >
          View All →
        </Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {items.slice(0, 12).map((item) => (
          <TitleTile key={`${item.type}-${item.tmdbId}`} item={item} />
        ))}
      </div>
    </div>
  );
}

function TrendingRow() {
  const { data, isLoading, isError } = useQuery(trendingQ());
  const items = data?.items ?? [];

  if (isLoading) {
    return (
      <div>
        <h2 className="text-2xl font-bold mb-4" style={{ fontFamily: "var(--font-display)" }}>
          Trending Now
        </h2>
        <SkeletonGrid count={6} />
      </div>
    );
  }

  if (isError || items.length === 0) {
    return (
      <EmptyState
        icon="fa-circle-exclamation"
        title="Nothing trending right now"
        hint={data?.error ?? "Try again in a moment."}
      />
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-2xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
          Trending Now
        </h2>
        <Link to="/movies" className="text-accent hover:text-accent-hover transition-colors text-sm font-medium">
          View All →
        </Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
        {items.slice(0, 12).map((item) => (
          <TitleTile key={`${item.type}-${item.tmdbId}`} item={item} />
        ))}
      </div>
    </div>
  );
}

function CategoryRows() {
  const { data, isLoading, isError } = useQuery(categoriesQ());
  const lists = data?.lists ?? [];

  if (isLoading) {
    return (
      <div className="space-y-12">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i}>
            <div className="shimmer h-7 w-48 rounded mb-4" />
            <SkeletonGrid count={6} />
          </div>
        ))}
      </div>
    );
  }

  if (isError || lists.length === 0) {
    return (
      <EmptyState
        icon="fa-circle-exclamation"
        title="No categories available"
        hint={data?.error ?? "Try again in a moment."}
      />
    );
  }

  // Show every available category as its own row — the home page should
  // surface the full breadth of the catalog, not just one list.
  return (
    <div className="space-y-12">
      {lists.map((list) => (
        <Row key={`${list.source}-${list.slug}`} title={list.title} slug={list.slug} source={list.source} />
      ))}
    </div>
  );
}

function HomePage() {
  return (
    <AppLayout>
      <div className="space-y-12">
        {/* Hero billboard */}
        <div className="relative -mx-4 sm:-mx-6 h-96 bg-gradient-to-br from-secondary via-card to-background rounded-b-lg overflow-hidden">
          {/* Hero backdrop */}
          <div
            className="absolute inset-0 opacity-20"
            style={{
              background: "radial-gradient(ellipse at center, #F5B53D 0%, transparent 70%)",
            }}
          />

          {/* Hero content */}
          <div className="relative h-full flex flex-col items-center justify-center text-center px-4">
            <h1 className="text-5xl sm:text-6xl font-black mb-4" style={{ fontFamily: "var(--font-display)" }}>
              Movies 4U
            </h1>
            <p className="text-xl text-muted-foreground mb-8 max-w-2xl">
              Premium streaming. Watch together. Stream separately. Your choice.
            </p>
            <div className="flex flex-wrap justify-center gap-4">
              <Link to="/movies">
                <Button className="gap-2" size="lg">
                  <Icon name="fa-play" />
                  Browse Movies
                </Button>
              </Link>
              <Link to="/tv">
                <Button variant="outline" className="gap-2" size="lg">
                  <Icon name="fa-tv" />
                  Browse Shows
                </Button>
              </Link>
              <Link to="/room">
                <Button variant="ghost" className="gap-2" size="lg">
                  <Icon name="fa-users" />
                  Watch Together
                </Button>
              </Link>
            </div>
          </div>
        </div>

        <TrendingRow />
        <CategoryRows />
      </div>
    </AppLayout>
  );
}
