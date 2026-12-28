import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui-bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { movieDetailQ } from "@/lib/movies.queries";
import { randomRoomCode } from "@/lib/room-protocol";
import type { MediaType } from "@/lib/room-protocol";

export const Route = createFileRoute("/title/$type/$id")({
  component: TitleDetailsPage,
});

function TitleDetailsPage() {
  const params = Route.useParams() as { type: MediaType; id: string };
  const navigate = useNavigate();
  const tmdbId = parseInt(params.id, 10);
  const { data, isLoading } = useQuery(movieDetailQ(params.type, tmdbId));
  const title = data?.detail ?? null;
  const loading = isLoading;
  const [trailerOpen, setTrailerOpen] = useState(false);

  // Hand the title off to a brand-new room via deep-link search params (see
  // room_.$code.tsx's roomDeepLinkSearch) rather than opening a WebSocket
  // from this page just to send one message — the room page itself applies
  // it the moment its own connection is ready.
  function goToRoom(autostart: boolean) {
    if (!title) return;
    const code = randomRoomCode().slice(0, 6);
    void navigate({
      to: "/room/$code",
      params: { code },
      search: {
        playType: title.type,
        playId: title.tmdbId,
        playTitle: title.title,
        playCover: title.cover,
        playYear: title.year,
        autostart,
      },
    });
  }

  const trailerSearchUrl = title
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title.title} ${title.year} official trailer`)}`
    : "#";

  if (loading) {
    return (
      <AppLayout>
        <div className="text-center py-12">
          <Icon name="fa-spinner" className="text-4xl text-muted-foreground animate-spin mb-4" />
          <p className="text-muted-foreground">Loading...</p>
        </div>
      </AppLayout>
    );
  }

  if (!title) {
    return (
      <AppLayout>
        <div className="text-center py-12">
          <Icon name="fa-inbox" className="text-4xl text-muted-foreground mb-4" />
          <p className="text-muted-foreground">Title not found</p>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Hero backdrop */}
        <div className="relative -mx-4 sm:-mx-6 h-96 bg-secondary rounded-b-lg overflow-hidden">
          {title.cover && (
            <img
              src={title.cover}
              alt={title.title}
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-hero-shade" />

          <div className="relative h-full flex items-end p-6 sm:p-10">
            <div className="flex gap-6 w-full max-w-4xl">
              {/* Poster */}
              {title.cover && (
                <img
                  src={title.cover}
                  alt={title.title}
                  className="w-32 h-48 rounded-lg object-cover shrink-0"
                />
              )}

              {/* Info */}
              <div className="flex-1 flex flex-col justify-end pb-2">
                <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
                  {title.title}
                </h1>
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground mb-4">
                  <span>{title.year}</span>
                  {title.runtime && <span>{Math.floor(title.runtime / 60)}h {title.runtime % 60}m</span>}
                  {title.rating > 0 && (
                    <div className="flex items-center gap-1">
                      <Icon name="fa-star" className="text-accent" />
                      <span>{(title.rating / 10).toFixed(1)}/10</span>
                    </div>
                  )}
                </div>

                {/* Buttons */}
                <div className="flex flex-wrap gap-3">
                  <Button className="gap-2" onClick={() => goToRoom(true)}>
                    <Icon name="fa-play" />
                    Play
                  </Button>
                  <Button variant="outline" className="gap-2" onClick={() => goToRoom(false)}>
                    <Icon name="fa-users" />
                    Watch Together
                  </Button>
                  <Button variant="secondary" className="gap-2" onClick={() => setTrailerOpen(true)}>
                    <Icon name="fa-film" />
                    Watch Trailer
                  </Button>
                  <Button variant="ghost" className="gap-2">
                    <Icon name="fa-bookmark" />
                    + My List
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Details sections */}
        <div className="grid gap-8 md:grid-cols-3">
          {/* Main content */}
          <div className="md:col-span-2 space-y-8">
            {/* Synopsis */}
            {title.description && (
              <div>
                <h2 className="text-xl font-bold mb-3">Story</h2>
                <p className="text-muted-foreground leading-relaxed">{title.description}</p>
              </div>
            )}

            {/* More info */}
            {(title.genres || title.type) && (
              <div>
                <h2 className="text-xl font-bold mb-3">More Info</h2>
                <div className="space-y-2 text-sm">
                  {title.genres && title.genres.length > 0 && (
                    <div>
                      <p className="text-muted-foreground">Genres</p>
                      <p>{title.genres.join(", ")}</p>
                    </div>
                  )}
                  {title.type && (
                    <div>
                      <p className="text-muted-foreground">Type</p>
                      <p className="capitalize">{title.type}</p>
                    </div>
                  )}
                  {title.seasons && title.type === "tv" && (
                    <div>
                      <p className="text-muted-foreground">Seasons</p>
                      <p>{title.seasons}</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Info box */}
            <div className="bg-card rounded-lg p-4 space-y-3 text-sm border border-border">
              <div>
                <p className="text-muted-foreground mb-1">Title ID</p>
                <p className="font-mono text-xs">{title.tmdbId}</p>
              </div>
              <div>
                <p className="text-muted-foreground mb-1">Rating</p>
                <p className="font-medium">{title.rating.toFixed(1)}/10</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* No TMDB API key is configured in this project, and FRAMEX's
       * detail endpoint carries no trailer/video field (confirmed against
       * its live response) — so rather than faking an embedded player,
       * this opens a pre-filled YouTube search in a new tab. */}
      <Dialog open={trailerOpen} onOpenChange={setTrailerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Watch Trailer</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Trailers aren't included in the catalog data for this title, so we'll search YouTube for "
            {title.title} {title.year} official trailer" instead.
          </p>
          <a href={trailerSearchUrl} target="_blank" rel="noreferrer" onClick={() => setTrailerOpen(false)}>
            <Button className="w-full gap-2">
              <Icon name="fa-arrow-up-right-from-square" />
              Search on YouTube
            </Button>
          </a>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
