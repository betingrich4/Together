import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { getTrendingTitles, getCatalog } from "@/lib/movies.functions";
import type { ListItem, CatalogItem } from "@/lib/movies";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  const [trending, setTrending] = useState<ListItem[]>([]);
  const [popular, setPopular] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const trend = await getTrendingTitles();
        if (trend.items) setTrending(trend.items);

        const pop = await getCatalog({ type: "movie", page: 1, provider: "8", kind: "popular" });
        if (pop.results) setPopular(pop.results);
      } catch (err) {
        console.error("Failed to load content:", err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return (
    <AppLayout>
      <div className="space-y-12">
        {/* Hero billboard */}
        <div className="relative -mx-4 sm:-mx-6 h-96 bg-gradient-to-br from-secondary via-card to-background rounded-b-lg overflow-hidden">
          {/* Hero backdrop */}
          <div className="absolute inset-0 opacity-20" style={{
            background: "radial-gradient(ellipse at center, #F5B53D 0%, transparent 70%)",
          }} />
          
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

        {/* Trending row */}
        {trending.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
                Trending Now
              </h2>
              <Link to="/movies">
                <a className="text-accent hover:text-accent-hover transition-colors text-sm font-medium">
                  View All →
                </a>
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 overflow-x-auto pb-4">
              {trending.slice(0, 12).map((item) => (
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
          </div>
        )}

        {/* Popular row */}
        {popular.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
                Popular
              </h2>
              <Link to="/tv">
                <a className="text-accent hover:text-accent-hover transition-colors text-sm font-medium">
                  View All →
                </a>
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 overflow-x-auto pb-4">
              {popular.slice(0, 12).map((item) => (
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
          </div>
        )}

        {/* Loading state */}
        {loading && (
          <div className="text-center py-12">
            <Icon name="fa-spinner" className="text-4xl text-muted-foreground animate-spin mb-4" />
            <p className="text-muted-foreground">Loading content...</p>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
