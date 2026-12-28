import { Link, useNavigate } from "@tanstack/react-router";
import type * as React from "react";
import { Icon } from "./ui-bits";
import { randomRoomCode } from "@/lib/room-protocol";
import type { CatalogItem } from "@/lib/movies";

/** The single Netflix-style poster card used on every browse surface (Home
 * rows, Movies, TV, Search, Genre). Portrait 2:3 poster (not a cropped 16:9
 * backdrop), hover zoom + shade, rating badge, play affordance on hover —
 * mirrors `MovieCard` (components/movie-card.tsx), which only ever got
 * wired into the in-room "Browse" dialog. This is the page-navigating
 * sibling: a plain `<Link>` to the title page instead of an onPick callback. */
export function TitleCard({ item }: { item: CatalogItem }) {
  const navigate = useNavigate();

  // Lets a card be played immediately from the home/browse grid — without
  // first clicking through to the title page just to hit its own Play
  // button — the same way Netflix's hover card has its own play control.
  // Mirrors goToRoom(true) on title.$type.$id.tsx: spins up a brand-new
  // solo room and deep-links the title into it via search params, which
  // room_.$code.tsx applies (select-movie + start-watching) the instant
  // its socket opens.
  function playSolo(e: React.MouseEvent | React.KeyboardEvent) {
    e.preventDefault();
    e.stopPropagation();
    const code = randomRoomCode().slice(0, 6);
    void navigate({
      to: "/room/$code",
      params: { code },
      search: {
        playType: item.type,
        playId: item.tmdbId,
        playTitle: item.title,
        playCover: item.cover,
        playYear: item.year,
        autostart: true,
      },
    });
  }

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
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/0 opacity-0 transition-opacity group-hover:bg-black/60 group-hover:opacity-100">
          {/* A <span role="button"> instead of a real <button> — this card
              is itself an <a> (via Link), and nesting an interactive
              <button> inside an <a> is invalid HTML. preventDefault +
              stopPropagation on both click and keyboard activation still
              fully stops the surrounding Link from navigating. */}
          <span
            role="button"
            tabIndex={0}
            aria-label={`Play ${item.title} now, solo`}
            title="Play now (solo)"
            onClick={playSolo}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") playSolo(e);
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-110 hover:bg-accent-hover"
          >
            <Icon name="fa-play" />
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-white/80">View details</span>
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
