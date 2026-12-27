import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";

// @ts-ignore
export const Route = createFileRoute("/tv")({
  component: TvPage,
});

function TvPage() {
  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Page header */}
        <div>
          <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
            TV Shows
          </h1>
          <p className="text-muted-foreground">Binge-watch your favorite series</p>
        </div>

        {/* Genre filters */}
        <div className="flex flex-wrap gap-2">
          {["All", "Action", "Comedy", "Drama", "Documentary", "Reality", "Sci-Fi"].map((g) => (
            <button
              key={g}
              className={`px-4 py-2 rounded-full border transition-colors ${
                g === "All" ? "bg-accent text-accent-foreground border-accent" : "border-border hover:border-accent"
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        {/* TV grid (placeholder) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {[...Array(20)].map((_, i) => (
            <div
              key={i}
              className="aspect-video bg-secondary rounded-lg flex items-center justify-center text-muted-foreground"
            >
              <Icon name="fa-tv" className="text-2xl" />
            </div>
          ))}
        </div>
      </div>
    </AppLayout>
  );
}
