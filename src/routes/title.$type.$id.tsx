import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui-bits";
import { getMovieDetail } from "@/lib/movies.functions";

// @ts-ignore
export const Route = createFileRoute("/title/$type/$id")({
  component: TitleDetailsPage,
});

function TitleDetailsPage() {
  const navigate = useNavigate();
  const params = Route.useParams() as { type: "movie" | "tv"; id: string };
  const tmdbId = parseInt(params.id, 10);

  const { data: detailData, isLoading, error } = useSuspenseQuery({
    queryKey: ["detail", params.type, tmdbId],
    queryFn: async () => {
      return await getMovieDetail.useServerFn()({
        type: params.type,
        tmdbId,
      });
    },
    staleTime: 1000 * 60 * 30, // 30 minutes
  });

  const detail = detailData?.detail;
  const detailError = detailData?.error;

  if (isLoading || !detail) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center py-32">
          <Icon name="fa-spinner" className="text-4xl text-muted-foreground animate-spin" />
        </div>
      </AppLayout>
    );
  }

  if (detailError || !detail) {
    return (
      <AppLayout>
        <div className="rounded-lg bg-red-900/20 border border-red-700/50 p-6 text-center">
          <Icon name="fa-exclamation-triangle" className="text-4xl text-red-400 mb-4" />
          <p className="text-red-200 mb-4">{detailError || "This title could not be loaded."}</p>
          <Button onClick={() => navigate({ to: params.type === "movie" ? "/movies" : "/tv" })}>
            <Icon name="fa-arrow-left" /> Back
          </Button>
        </div>
      </AppLayout>
    );
  }

  const runtime =
    detail.type === "movie" && detail.runtime ? `${detail.runtime}m` : detail.seasons ? `${detail.seasons} seasons` : null;

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Hero backdrop */}
        <div className="relative -mx-4 sm:-mx-6 h-96 bg-secondary rounded-b-lg overflow-hidden backdrop-hero">
          <div className="absolute inset-0 bg-hero-shade" />

          <div className="relative h-full flex items-end p-6 sm:p-10">
            <div className="flex gap-6 w-full max-w-4xl">
              {/* Poster */}
              <div className="w-32 h-48 bg-secondary rounded-lg flex items-center justify-center shrink-0 overflow-hidden">
                {detail.cover ? (
                  <img src={detail.cover} alt={detail.title} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <Icon name="fa-film" className="text-4xl text-muted-foreground" />
                )}
              </div>

              {/* Info */}
              <div className="flex-1 flex flex-col justify-end pb-2">
                <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
                  {detail.title}
                </h1>
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground mb-4">
                  {detail.year && <span>{detail.year}</span>}
                  {runtime && <span>{runtime}</span>}
                  {detail.rating > 0 && (
                    <div className="flex items-center gap-1">
                      <Icon name="fa-star" className="text-accent" />
                      <span>{detail.rating.toFixed(1)}/10</span>
                    </div>
                  )}
                </div>

                {/* Buttons */}
                <div className="flex flex-wrap gap-3">
                  <Button className="gap-2" onClick={() => navigate({ to: "/room" })}>
                    <Icon name="fa-play" />
                    Watch Now
                  </Button>
                  <Button variant="outline" className="gap-2">
                    <Icon name="fa-bookmark" />+ My List
                  </Button>
                  <Button variant="ghost" size="sm">
                    <Icon name="fa-share-nodes" />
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
            {detail.description && (
              <div>
                <h2 className="text-xl font-bold mb-3">Story</h2>
                <p className="text-muted-foreground leading-relaxed">{detail.description}</p>
              </div>
            )}

            {/* Genres */}
            {detail.genres && detail.genres.length > 0 && (
              <div>
                <h2 className="text-xl font-bold mb-3">Genres</h2>
                <div className="flex flex-wrap gap-2">
                  {detail.genres.map((genre) => (
                    <span key={genre} className="px-3 py-1 bg-secondary rounded-full text-sm">
                      {genre}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Info box */}
            <div className="bg-card rounded-lg p-4 space-y-3 text-sm">
              <div>
                <p className="text-muted-foreground mb-1 font-medium">Type</p>
                <p className="capitalize">{detail.type === "tv" ? "TV Series" : "Movie"}</p>
              </div>
              {detail.year && (
                <div>
                  <p className="text-muted-foreground mb-1 font-medium">Year</p>
                  <p>{detail.year}</p>
                </div>
              )}
              {detail.rating > 0 && (
                <div>
                  <p className="text-muted-foreground mb-1 font-medium">Rating</p>
                  <div className="flex items-center gap-1">
                    <Icon name="fa-star" className="text-accent" />
                    <span>{detail.rating.toFixed(1)}/10</span>
                  </div>
                </div>
              )}
              {detail.type === "movie" && detail.runtime && (
                <div>
                  <p className="text-muted-foreground mb-1 font-medium">Runtime</p>
                  <p>{detail.runtime} minutes</p>
                </div>
              )}
              {detail.type === "tv" && detail.seasons && (
                <div>
                  <p className="text-muted-foreground mb-1 font-medium">Seasons</p>
                  <p>{detail.seasons}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
