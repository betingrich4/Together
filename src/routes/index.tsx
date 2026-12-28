import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Icon, SkeletonGrid, EmptyState } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { TitleCard, TITLE_GRID_CLASS } from "@/components/title-card";
import { categoriesQ, categoryItemsQ, trendingQ } from "@/lib/movies.queries";
import { getContinueWatching, type ContinueWatchingEntry } from "@/lib/identity";
import type { ListItem } from "@/lib/movies";

export const Route = createFileRoute("/")({
  component: HomePage,
});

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
      <div className={TITLE_GRID_CLASS}>
        {items.slice(0, 12).map((item) => (
          <TitleCard key={`${item.type}-${item.tmdbId}`} item={item} />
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
      <div className={TITLE_GRID_CLASS}>
        {items.slice(0, 12).map((item) => (
          <TitleCard key={`${item.type}-${item.tmdbId}`} item={item} />
        ))}
      </div>
    </div>
  );
}

// Matches the clock format synced-player.tsx uses during playback, so the
// "time left" shown here lines up with what the viewer actually saw.
function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0
    ? `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
    : `${m}:${s.toString().padStart(2, "0")}`;
}

/** Netflix-style "Continue Watching" row — reads the cross-room watch
 * progress mirror kept in localStorage by touchContinueWatching() (see
 * identity.ts), since real watch history lives per-room inside the Room
 * Durable Object and the home page has no room WebSocket open. Tapping a
 * tile jumps straight back into whichever room it was last watched in. */
function ContinueWatchingRow() {
  const [entries, setEntries] = useState<ContinueWatchingEntry[]>([]);

  useEffect(() => {
    setEntries(getContinueWatching().filter((e) => !e.finished));
  }, []);

  if (entries.length === 0) return null;

  return (
    <div>
      <h2 className="text-2xl font-bold mb-4" style={{ fontFamily: "var(--font-display)" }}>
        Continue Watching
      </h2>
      <div className="flex gap-3 overflow-x-auto pb-1">
        {entries.map((entry) => {
          const pct = entry.durationSeconds
            ? Math.min(100, Math.round((entry.lastPositionSeconds / entry.durationSeconds) * 100))
            : null;
          const remaining = entry.durationSeconds ? Math.max(0, entry.durationSeconds - entry.lastPositionSeconds) : null;
          const episodeLabel =
            entry.movie.type === "tv" && entry.movie.season && entry.movie.episode
              ? `S${entry.movie.season} E${entry.movie.episode}`
              : null;
          return (
            <Link
              key={`${entry.movie.type}-${entry.movie.tmdbId}-${entry.movie.season ?? 0}-${entry.movie.episode ?? 0}`}
              to="/room/$code"
              params={{ code: entry.roomCode }}
              className="group w-36 shrink-0 text-left sm:w-44"
            >
              <div className="relative aspect-video overflow-hidden rounded-lg bg-secondary">
                {entry.movie.cover ? (
                  <img
                    src={entry.movie.cover}
                    alt={entry.movie.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform group-hover:scale-110"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-secondary">
                    <Icon name={entry.movie.type === "tv" ? "fa-tv" : "fa-film"} className="text-2xl text-muted-foreground" />
                  </div>
                )}
                <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                  <Icon name="fa-play" className="text-xl text-white" />
                </div>
                {episodeLabel && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-foreground">
                    {episodeLabel}
                  </span>
                )}
                {pct != null && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
                    <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                )}
              </div>
              <p className="mt-1.5 line-clamp-1 text-xs font-medium">{entry.movie.title}</p>
              <p className="line-clamp-1 text-[11px] text-muted-foreground">
                {episodeLabel ? `${episodeLabel} · ` : ""}
                {remaining != null ? `${formatClock(remaining)} left` : formatClock(entry.lastPositionSeconds)}
              </p>
            </Link>
          );
        })}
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

        <ContinueWatchingRow />
        <TrendingRow />
        <CategoryRows />
      </div>
    </AppLayout>
  );
}
