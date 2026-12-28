import { Link } from "@tanstack/react-router";
import { Icon } from "./ui-bits";
import type { CatalogItem } from "@/lib/movies";

/** The single Netflix-style poster card used on every browse surface (Home
 * rows, Movies, TV, Search, Genre). Portrait 2:3 poster (not a cropped 16:9
 * backdrop), hover zoom + shade, rating badge, play affordance on hover —
 * mirrors `MovieCard` (components/movie-card.tsx), which only ever got
 * wired into the in-room "Browse" dialog. This is the page-navigating
 * sibling: a plain `<Link>` to the title page instead of an onPick callback. */
export function TitleCard({ item }: { item: CatalogItem }) {
  return (
    <Link to={`/title/${item.type}/${item.tmdbId}` as any} className="group block text-left">
      <div className="poster-tile">
        {item.cover ? (
          <img src={item.cover} alt={item.title} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-secondary">
            <Icon name={item.type === "tv" ? "fa-tv" : "fa-film"} className="text-2xl text-muted-foreground" />
          </div>
        )}
        <div className="absolute inset-0 z-20 flex items-end bg-gradient-to-t from-black/85 via-black/0 to-black/0 p-2 opacity-0 transition-opacity group-hover:opacity-100">
          <span className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
            <Icon name="fa-play" />
            View
          </span>
        </div>
        {item.rating > 0 && (
          <span className="absolute right-1.5 top-1.5 z-20 flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-gold">
            <Icon name="fa-star" />
            {item.rating.toFixed(1)}
          </span>
        )}
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-medium">{item.title}</p>
      <p className="text-xs text-muted-foreground">{item.year || (item.type === "tv" ? "Series" : "Movie")}</p>
    </Link>
  );
}

/** Shared grid: narrower portrait posters fit more columns per row than the
 * old 16:9 boxes did, so this bumps the breakpoints up to keep rows dense
 * the way Netflix's grid reads, instead of leaving large gaps. */
export const TITLE_GRID_CLASS = "grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8";
