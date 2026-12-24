import { useQuery } from "@tanstack/react-query";
import { Icon, SkeletonGrid } from "./ui-bits";
import { MovieCard } from "./movie-card";
import { categoriesQ, categoryItemsQ, movieDetailQ } from "@/lib/movies.queries";
import type { CatalogItem } from "@/lib/movies";
import type { SelectedMovie } from "@/lib/room-protocol";

/**
 * "Related videos" shown under the player, keyed off the currently playing
 * title's own genre — neither FRAMEX nor BERA expose a dedicated
 * recommendations endpoint, so this fetches the title's detail (for its
 * genre list) and shows other titles from the best-matching category,
 * excluding the one already playing. See movies.functions.ts/movies.ts for
 * the underlying category sourcing.
 */
export function RelatedVideos({
  current,
  onPick,
}: {
  current: SelectedMovie;
  onPick: (item: CatalogItem) => void;
}) {
  const detailQ = useQuery(movieDetailQ(current.type, current.tmdbId));
  const categoriesListQ = useQuery(categoriesQ());

  const genre = detailQ.data?.detail?.genres?.[0] ?? null;
  const lists = categoriesListQ.data?.lists ?? [];
  const match =
    (genre && lists.find((l) => l.title.toLowerCase().includes(genre.toLowerCase()))) ||
    lists.find((l) => l.title.toLowerCase() === "popular") ||
    lists[0] ||
    null;

  const itemsQ = useQuery({ ...categoryItemsQ(match?.slug ?? "", match?.source ?? "framex"), enabled: Boolean(match) });
  const items = (itemsQ.data?.items ?? []).filter(
    (item) => !(item.type === current.type && item.tmdbId === current.tmdbId),
  );

  const loading = detailQ.isLoading || categoriesListQ.isLoading || (Boolean(match) && itemsQ.isLoading);

  if (loading) {
    return (
      <div className="mt-5">
        <p className="eyebrow mb-3">
          <Icon name="fa-layer-group" />
          More like this
        </p>
        <SkeletonGrid count={6} />
      </div>
    );
  }

  if (items.length === 0) return null;

  return (
    <div className="mt-5">
      <p className="eyebrow mb-3">
        <Icon name="fa-layer-group" />
        {match ? `More ${match.title}` : "You might also like"}
      </p>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {items.slice(0, 12).map((item) => (
          <MovieCard key={`${item.type}-${item.tmdbId}`} item={item} onPick={onPick} />
        ))}
      </div>
    </div>
  );
}
