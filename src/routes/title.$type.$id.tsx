import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui-bits";

// @ts-ignore
export const Route = createFileRoute("/title/$type/$id")({
  component: TitleDetailsPage,
});

function TitleDetailsPage() {
  const params = Route.useParams() as any;

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Hero backdrop (placeholder) */}
        <div className="relative -mx-4 sm:-mx-6 h-96 bg-secondary rounded-b-lg overflow-hidden backdrop-hero">
          <div className="absolute inset-0 bg-hero-shade" />

          <div className="relative h-full flex items-end p-6 sm:p-10">
            <div className="flex gap-6 w-full max-w-4xl">
              {/* Poster */}
              <div className="w-32 h-48 bg-secondary rounded-lg flex items-center justify-center shrink-0">
                <Icon name="fa-film" className="text-4xl text-muted-foreground" />
              </div>

              {/* Info */}
              <div className="flex-1 flex flex-col justify-end pb-2">
                <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
                  Title {params.id}
                </h1>
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground mb-4">
                  <span>2024</span>
                  <span>2h 28m</span>
                  <div className="flex items-center gap-1">
                    <Icon name="fa-star" className="text-accent" />
                    <span>8.5/10</span>
                  </div>
                </div>

                {/* Buttons */}
                <div className="flex flex-wrap gap-3">
                  <Button className="gap-2">
                    <Icon name="fa-play" />
                    Play
                  </Button>
                  <Button variant="outline" className="gap-2">
                    <Icon name="fa-users" />
                    Watch Together
                  </Button>
                  <Button variant="ghost" className="gap-2">
                    <Icon name="fa-bookmark" />+ My List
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
            <div>
              <h2 className="text-xl font-bold mb-3">Story</h2>
              <p className="text-muted-foreground leading-relaxed">
                This is a placeholder for the full synopsis. In a real app, this would be populated from FRAMEX API
                with the actual description of the movie or show.
              </p>
            </div>

            {/* Cast (placeholder) */}
            <div>
              <h2 className="text-xl font-bold mb-3">Cast</h2>
              <div className="flex flex-wrap gap-4">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="text-center">
                    <div className="w-20 h-20 rounded-full bg-secondary flex items-center justify-center mb-2 mx-auto">
                      <Icon name="fa-user" className="text-muted-foreground" />
                    </div>
                    <p className="text-sm font-medium">Actor {i + 1}</p>
                    <p className="text-xs text-muted-foreground">Character</p>
                  </div>
                ))}
              </div>
            </div>

            {/* More like this (placeholder) */}
            <div>
              <h2 className="text-xl font-bold mb-4">More Like This</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {[...Array(6)].map((_, i) => (
                  <div
                    key={i}
                    className="aspect-video bg-secondary rounded-lg flex items-center justify-center text-muted-foreground cursor-pointer hover:ring-2 hover:ring-accent transition-all"
                  >
                    <Icon name="fa-film" className="text-2xl" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Info box */}
            <div className="bg-card rounded-lg p-4 space-y-3 text-sm">
              <div>
                <p className="text-muted-foreground mb-1">Type</p>
                <p className="font-medium capitalize">{params.type}</p>
              </div>
              <div>
                <p className="text-muted-foreground mb-1">Genres</p>
                <div className="flex flex-wrap gap-1">
                  {["Drama", "Thriller"].map((g) => (
                    <span key={g} className="px-2 py-1 bg-secondary rounded text-xs">
                      {g}
                    </span>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-muted-foreground mb-1">Director</p>
                <p className="font-medium">Director Name</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
