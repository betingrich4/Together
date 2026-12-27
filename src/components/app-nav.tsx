/**
 * Top navigation bar (desktop) + bottom tab bar (phone).
 * Desktop: sticky horizontal nav with logo, links, search, user menu.
 * Phone: compact bar on top + bottom tab bar with Home, Search, My List, Watch Party.
 */
import { Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { Icon } from "./ui-bits";

interface NavItem {
  label: string;
  to: string;
  icon?: string;
  active?: boolean;
}

export function AppNav() {
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);

  const pathname = location.pathname;
  const isHome = pathname === "/";
  const isMovies = pathname.startsWith("/movies");
  const isTv = pathname.startsWith("/tv");
  const isSearch = pathname === "/search";
  const isMyList = pathname === "/my-list";
  const isRoom = pathname === "/room" || pathname.startsWith("/room/");

  return (
    <>
      {/* Desktop nav (hidden on small screens) */}
      <nav className="hidden sm:block sticky top-0 z-30 bg-background/80 backdrop-blur-sm border-b border-border">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-4 flex items-center justify-between gap-6">
          {/* Logo */}
          <Link to="/" className="brand shrink-0">
            <span className="brand-mark">4U</span>
            Movies4U
          </Link>

          {/* Nav links */}
          <div className="flex items-center gap-6 flex-1">
            <Link to="/" className={`text-sm font-medium transition-colors ${isHome ? "text-accent" : "text-muted-foreground hover:text-foreground"}`}>
              Home
            </Link>
            <a href="/movies" className={`text-sm font-medium transition-colors ${isMovies ? "text-accent" : "text-muted-foreground hover:text-foreground"}`}>
              Movies
            </a>
            <a href="/tv" className={`text-sm font-medium transition-colors ${isTv ? "text-accent" : "text-muted-foreground hover:text-foreground"}`}>
              TV Shows
            </a>
            <a href="/my-list" className={`text-sm font-medium transition-colors ${isMyList ? "text-accent" : "text-muted-foreground hover:text-foreground"}`}>
              My List
            </a>
          </div>

          {/* Search + user menu */}
          <div className="flex items-center gap-4 shrink-0">
            <button className="text-muted-foreground hover:text-foreground transition-colors">
              <Icon name="fa-magnifying-glass" />
            </button>
            <button className="w-10 h-10 rounded-full bg-accent text-accent-foreground flex items-center justify-center font-bold text-sm transition-colors hover:bg-accent-hover">
              M
            </button>
          </div>
        </div>
      </nav>

      {/* Phone bottom tab bar (hidden on larger screens) */}
      <nav className="fixed bottom-0 sm:hidden left-0 right-0 z-30 bg-background border-t border-border">
        <div className="flex items-center justify-around">
          <Link
            to="/"
            className={`flex-1 flex flex-col items-center justify-center py-3 text-xs gap-1 transition-colors ${
              isHome ? "text-accent" : "text-muted-foreground"
            }`}
          >
            <Icon name="fa-house" />
            Home
          </Link>
          <a
            href="/search"
            className={`flex-1 flex flex-col items-center justify-center py-3 text-xs gap-1 transition-colors ${
              isSearch ? "text-accent" : "text-muted-foreground"
            }`}
          >
            <Icon name="fa-magnifying-glass" />
            Search
          </a>
          <a
            href="/my-list"
            className={`flex-1 flex flex-col items-center justify-center py-3 text-xs gap-1 transition-colors ${
              isMyList ? "text-accent" : "text-muted-foreground"
            }`}
          >
            <Icon name="fa-bookmark" />
            My List
          </a>
          <a
            href="/room"
            className={`flex-1 flex flex-col items-center justify-center py-3 text-xs gap-1 transition-colors ${
              isRoom ? "text-accent" : "text-muted-foreground"
            }`}
          >
            <Icon name="fa-users" />
            Watch
          </a>
        </div>
      </nav>

      {/* Safe area for bottom tab bar on phone */}
      <div className="sm:hidden h-20" />
    </>
  );
}
