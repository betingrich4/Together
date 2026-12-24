import { Icon } from "./ui-bits";
import type { CatalogItem } from "@/lib/movies";

export function MovieCard({
  item,
  onPick,
  onHover,
}: {
  item: CatalogItem;
  onPick: (item: CatalogItem) => void;
  onHover?: (item: CatalogItem | null) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPick(item)}
      onMouseEnter={() => onHover?.(item)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(item)}
      onBlur={() => onHover?.(null)}
      className="group text-left"
    >
      <div className="poster-tile">
        {item.cover ? (
          <img src={item.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-secondary">
            <Icon name={item.type === "tv" ? "fa-tv" : "fa-film"} className="text-2xl text-muted-foreground" />
          </div>
        )}
        <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/85 via-black/0 to-black/0 p-2 opacity-0 transition-opacity group-hover:opacity-100">
          <span className="flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
            <Icon name="fa-play" />
            Pick this
          </span>
        </div>
        {item.rating > 0 && (
          <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-gold">
            <Icon name="fa-star" />
            {item.rating.toFixed(1)}
          </span>
        )}
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-medium">{item.title}</p>
      <p className="text-xs text-muted-foreground">{item.year || (item.type === "tv" ? "Series" : "Movie")}</p>
    </button>
  );
}
