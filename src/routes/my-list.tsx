import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/app-layout";
import { Icon } from "@/components/ui-bits";

// @ts-ignore
export const Route = createFileRoute("/my-list")({
  component: MyListPage,
});

function MyListPage() {
  const savedItems: any[] = []; // TODO: Load from server

  return (
    <AppLayout>
      <div className="space-y-8">
        {/* Page header */}
        <div>
          <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
            My List
          </h1>
          <p className="text-muted-foreground">Your saved movies and shows</p>
        </div>

        {/* Empty or list */}
        {savedItems.length === 0 ? (
          <div className="text-center py-16">
            <Icon name="fa-bookmark" className="text-4xl text-muted-foreground mb-4" />
            <p className="text-muted-foreground">Your list is empty</p>
            <p className="text-sm text-muted-foreground mt-2">Save movies and shows to watch later</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {savedItems.map((item) => (
              <div
                key={item.id}
                className="aspect-video bg-secondary rounded-lg flex items-center justify-center text-muted-foreground"
              >
                <Icon name="fa-film" className="text-2xl" />
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
