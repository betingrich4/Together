import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";

// @ts-ignore
export const Route = createFileRoute("/genre/$slug")({
  component: GenrePage,
});

function GenrePage() {
  return (
    <AppLayout>
      <div className="text-center py-16">
        <Icon name="fa-film" className="text-6xl text-muted-foreground mb-4" />
        <p className="text-muted-foreground text-lg">Genre browsing coming soon</p>
      </div>
    </AppLayout>
  );
}
