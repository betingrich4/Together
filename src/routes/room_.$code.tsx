import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Icon, Avatar, EmptyState } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MovieBrowser } from "@/components/movie-browser";
import { RoomChat } from "@/components/room-chat";
import { FloatingChat } from "@/components/floating-chat";
import { SyncedPlayer, type NextEpisodeInfo } from "@/components/synced-player";
import { RelatedVideos } from "@/components/related-videos";
import { getStoredName, setStoredName, touchContinueWatching, touchSavedRoom } from "@/lib/identity";
import { useRoom } from "@/lib/use-room";
import { movieDetailQ, movieSubtitlesQ, playableStreamQ } from "@/lib/movies.queries";
import type { CatalogItem } from "@/lib/movies";
import type { ChatReplyPreview, MediaType, WatchHistoryEntry } from "@/lib/room-protocol";

// Carries a title picked on the title-detail page (see
// routes/title.$type.$id.tsx's Play/Watch Together buttons) into a freshly
// created room — so clicking "Play" there can jump straight into a
// solo-watch session instead of landing on an empty "choose what to watch"
// room. `autostart=1` additionally fires `start-watching` the moment the
// movie is selected (Play); without it the title is just pre-selected and
// waits for the viewer to press Start (Watch Together, so a partner who
// joins a beat later still sees the "start together" moment).
const roomDeepLinkSearch = z.object({
  playType: z.enum(["movie", "tv"]).optional(),
  playId: z.coerce.number().int().positive().optional(),
  playTitle: z.string().optional(),
  playCover: z.string().optional(),
  playYear: z.string().optional(),
  autostart: z.coerce.boolean().optional(),
});

export const Route = createFileRoute("/room_/$code")({
  validateSearch: roomDeepLinkSearch,
  component: RoomPage,
});

function InviteBadge({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    const link = `${typeof window !== "undefined" ? window.location.origin : ""}/room/${code}`;
    void navigator.clipboard?.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="flex items-center gap-2 rounded-full border border-border bg-secondary px-3 py-1.5 text-xs font-semibold transition hover:bg-accent"
      title="Copy invite link for your partner"
    >
      <Icon name={copied ? "fa-check" : "fa-link"} className={copied ? "text-primary" : "text-muted-foreground"} />
      {copied ? "Link copied" : "Copy invite link"}
    </button>
  );
}

function NameGate({ onSubmit }: { onSubmit: (name: string) => void }) {
  // Read localStorage only after mount (useEffect), never in the state
  // initializer: that function runs synchronously during the client's first
  // render too, before hydration settles, and would diverge from the empty
  // string the server rendered — causing a hydration mismatch.
  const [name, setName] = useState("");
  useEffect(() => {
    const stored = getStoredName();
    if (stored) setName(stored);
  }, []);
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="glass w-full max-w-sm p-6 text-center">
        <div className="brand mb-4 justify-center">
          <span className="brand-mark">4U</span>
          Movies 4U
        </div>
        <Icon name="fa-user" className="mb-3 text-2xl text-primary" />
        <h1 className="text-lg font-semibold">What should we call you?</h1>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onSubmit(name.trim());
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={40} autoFocus />
          <Button type="submit" className="w-full" disabled={!name.trim()}>
            Continue
          </Button>
        </form>
      </div>
    </main>
  );
}

// Matches synced-player.tsx's own clock format, so "time left" here lines
// up with what's shown on screen during actual playback.
function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h > 0
    ? `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
    : `${m}:${s.toString().padStart(2, "0")}`;
}

function HistoryStrip({ history, onResume }: { history: WatchHistoryEntry[]; onResume: (entry: WatchHistoryEntry) => void }) {
  if (history.length === 0) return null;
  return (
    <div className="mb-5">
      <p className="eyebrow mb-3">
        <Icon name="fa-clock-rotate-left" />
        Continue watching together
      </p>
      <div className="flex gap-3 overflow-x-auto pb-1">
        {history.slice(0, 10).map((entry) => {
          const pct = entry.durationSeconds
            ? Math.min(100, Math.round((entry.lastPositionSeconds / entry.durationSeconds) * 100))
            : null;
          const remaining = entry.durationSeconds ? Math.max(0, entry.durationSeconds - entry.lastPositionSeconds) : null;
          const episodeLabel =
            entry.movie.type === "tv" && entry.movie.season && entry.movie.episode
              ? `S${entry.movie.season} E${entry.movie.episode}`
              : null;
          return (
            <button
              key={`${entry.movie.type}-${entry.movie.tmdbId}-${entry.movie.season ?? 0}-${entry.movie.episode ?? 0}`}
              type="button"
              onClick={() => onResume(entry)}
              className="group w-28 shrink-0 text-left sm:w-32"
            >
              <div className="poster-tile">
                {entry.movie.cover ? (
                  <img src={entry.movie.cover} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-secondary">
                    <Icon name="fa-film" className="text-xl text-muted-foreground" />
                  </div>
                )}
                <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                  <Icon name={entry.finished ? "fa-rotate-right" : "fa-play"} className="text-xl text-white" />
                </div>
                {episodeLabel && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-foreground">
                    {episodeLabel}
                  </span>
                )}
                {pct != null && !entry.finished && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
                    <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                )}
                {entry.finished && (
                  <span className="absolute right-1.5 top-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground">
                    Watched
                  </span>
                )}
              </div>
              <p className="mt-1.5 line-clamp-1 text-xs font-medium">{entry.movie.title}</p>
              <p className="line-clamp-1 text-[10px] text-muted-foreground">
                {entry.finished
                  ? episodeLabel ?? "Finished"
                  : remaining != null
                    ? `${formatClock(remaining)} left`
                    : formatClock(entry.lastPositionSeconds)}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RoomPage() {
  const { code } = Route.useParams();
  const deepLink = Route.useSearch();
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [relatedOpen, setRelatedOpen] = useState(true);
  const deepLinkAppliedRef = useRef(false);

  useEffect(() => {
    const stored = getStoredName();
    if (stored) setName(stored);
  }, []);

  const { snapshot, send } = useRoom(name ? code : "", name ?? "");

  useEffect(() => {
    if (snapshot.status === "open") touchSavedRoom(code, snapshot.peer?.name ?? null, snapshot.movie);
  }, [snapshot.status, snapshot.peer?.name, snapshot.movie, code]);

  useEffect(() => {
    if (snapshot.history.length > 0) touchContinueWatching(code, snapshot.history);
  }, [snapshot.history, code]);

  // Apply a title carried over from the title-detail page's Play/Watch
  // Together buttons, exactly once, the moment the socket is actually open
  // (sending "select-movie" before then would silently no-op — see
  // use-room.ts's send()). Only fires into a genuinely empty room, so
  // reconnecting to a room that already has a movie picked never clobbers it.
  useEffect(() => {
    if (deepLinkAppliedRef.current) return;
    if (snapshot.status !== "open" || snapshot.movie) return;
    if (!deepLink.playType || !deepLink.playId) return;
    deepLinkAppliedRef.current = true;
    const movie = {
      type: deepLink.playType as MediaType,
      tmdbId: deepLink.playId,
      title: deepLink.playTitle ?? "Untitled",
      cover: deepLink.playCover ?? "",
      year: deepLink.playYear ?? "",
      ...(deepLink.playType === "tv" ? { season: 1, episode: 1 } : {}),
    };
    send({ type: "select-movie", movie });
    if (deepLink.autostart) send({ type: "start-watching" });
    // Clear the deep-link params from the URL once applied, so a later
    // reload/reconnect doesn't try to re-apply (or re-autostart) it.
    void navigate({ to: "/room/$code", params: { code }, search: {}, replace: true });
  }, [deepLink, snapshot.status, snapshot.movie, send, navigate, code]);

  const movie = snapshot.movie;
  const streamQuery = useQuery(
    {
      ...playableStreamQ(movie?.type ?? "movie", movie?.tmdbId ?? 0, movie?.season, movie?.episode),
      // Merely browsing or inspecting a title must not issue a billable
      // playback URL. Resolve a stream only after the viewer starts playback.
      enabled: Boolean(movie && snapshot.watching),
    },
  );
  const subtitlesQuery = useQuery({
    ...movieSubtitlesQ(movie?.type ?? "movie", movie?.tmdbId ?? 0, movie?.season, movie?.episode),
    enabled: Boolean(movie && snapshot.watching),
  });
  const detailQuery = useQuery(movieDetailQ(movie?.type ?? "movie", movie?.tmdbId ?? 0));
  const detail = detailQuery.data?.detail ?? null;
  const bestStream = streamQuery.data?.streams?.[0]?.url ?? null;

  useEffect(() => {
    if (movie?.type === "tv") {
      setSeason(movie.season ?? 1);
      setEpisode(movie.episode ?? 1);
    }
  }, [movie?.type, movie?.tmdbId, movie?.season, movie?.episode]);

  const historyEntry = useMemo(() => {
    if (!movie) return null;
    return (
      snapshot.history.find(
        (h) =>
          h.movie.type === movie.type &&
          h.movie.tmdbId === movie.tmdbId &&
          (h.movie.season ?? 0) === (movie.season ?? 0) &&
          (h.movie.episode ?? 0) === (movie.episode ?? 0),
      ) ?? null
    );
  }, [movie, snapshot.history]);

  // Use source episode counts when available to cross season boundaries
  // cleanly and stop at the series finale. If the source has no episode
  // metadata, preserve the simple same-season next-episode behavior.
  const nextEpisode: NextEpisodeInfo | null = useMemo(() => {
    if (!movie || movie.type !== "tv") return null;
    const currentSeason = movie.season ?? 1;
    const currentEpisode = movie.episode ?? 1;
    const episodeCount = detail?.episodesPerSeason?.[currentSeason];
    if (episodeCount && currentEpisode >= episodeCount) {
      if (detail?.seasons && currentSeason >= detail.seasons) return null;
      if (!detail?.seasons) return null;
      return { title: movie.title, cover: movie.cover, season: currentSeason + 1, episode: 1 };
    }
    return {
      title: movie.title,
      cover: movie.cover,
      season: currentSeason,
      episode: currentEpisode + 1,
    };
  }, [movie, detail?.episodesPerSeason, detail?.seasons]);

  function playNextEpisode() {
    if (!movie || movie.type !== "tv" || !nextEpisode) return;
    send({
      type: "select-movie",
      movie: { ...movie, season: nextEpisode.season, episode: nextEpisode.episode },
    });
    setSeason(nextEpisode.season);
    setEpisode(nextEpisode.episode);
    send({ type: "start-watching" });
  }

  const hasPartner = Boolean(snapshot.peer && snapshot.peerOnline);

  const statusLabel = useMemo(() => {
    switch (snapshot.status) {
      case "connecting":
        return "Connecting…";
      case "open":
        if (hasPartner) return `Connected with ${snapshot.peer!.name}`;
        if (snapshot.watching) return snapshot.peer ? `Watching solo · ${snapshot.peer.name} can rejoin` : "Watching solo · invite a partner";
        return snapshot.peer ? `${snapshot.peer.name} is offline` : "Ready to browse solo";
      case "full":
        return "This room already has two people.";
      case "error":
        return "Connection lost. Reconnecting…";
      default:
        return "";
    }
  }, [snapshot.status, hasPartner, snapshot.peer, snapshot.watching]);

  if (!name) {
    return (
      <NameGate
        onSubmit={(value) => {
          setStoredName(value);
          setName(value);
        }}
      />
    );
  }

  if (snapshot.status === "full") {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="glass w-full max-w-sm p-6 text-center">
          <Icon name="fa-users-slash" className="mb-3 text-3xl text-live" />
          <h1 className="text-lg font-semibold">Room is full</h1>
          <p className="mt-2 text-sm text-muted-foreground">This room already has two people watching together.</p>
          <Button className="mt-5 w-full" onClick={() => void navigate({ to: "/" })}>
            Back to home
          </Button>
        </div>
      </main>
    );
  }

  function pickMovie(item: CatalogItem) {
    setBrowserOpen(false);
    send({
      type: "select-movie",
      movie: {
        type: item.type,
        tmdbId: item.tmdbId,
        title: item.title,
        cover: item.cover,
        year: item.year,
        ...(item.type === "tv" ? { season: 1, episode: 1 } : {}),
      },
    });
    setSeason(1);
    setEpisode(1);
  }

  function resumeFromHistory(entry: WatchHistoryEntry) {
    send({ type: "select-movie", movie: entry.movie });
    if (entry.movie.type === "tv") {
      setSeason(entry.movie.season ?? 1);
      setEpisode(entry.movie.episode ?? 1);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="brand">
          <span className="brand-mark">4U</span>
          Movies 4U
        </div>
        <div className="flex items-center gap-3">
          <Button variant="secondary" size="sm" onClick={() => void navigate({ to: "/" })}>
            <Icon name="fa-house" />
            Rooms
          </Button>
          <InviteBadge code={code} />
          <div className="flex items-center gap-2 rounded-full border border-border bg-secondary px-3 py-1.5 text-xs">
            <span className={`h-2 w-2 rounded-full ${hasPartner || snapshot.watching ? "bg-primary" : "live-dot"}`} />
            {statusLabel}
          </div>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Avatar name={snapshot.you?.name ?? name} />
          <span className="text-sm font-medium">{snapshot.you?.name ?? name} (you)</span>
        </div>
        {snapshot.peer ? (
          <div className="flex items-center gap-2">
            <Avatar name={snapshot.peer.name} />
            <span className="text-sm font-medium" style={{ color: "var(--peer)" }}>
              {snapshot.peer.name}
            </span>
            <span className={`h-1.5 w-1.5 rounded-full ${hasPartner ? "bg-primary" : "bg-muted-foreground/40"}`} />
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon name="fa-hourglass-half" />
            Send your partner the invite link above to connect.
          </p>
        )}
      </div>

      <div className={`grid gap-5 ${snapshot.watching && movie ? "" : "lg:grid-cols-[1fr_320px]"}`}>
        <section className="min-w-0">
          {!hasPartner && !movie && !snapshot.watching && (
            <div className="glass mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Icon name="fa-user-clock" className="text-primary" />
                Browse and start on your own; your partner can join this room later.
              </p>
              <InviteBadge code={code} />
            </div>
          )}

          {snapshot.watching && movie ? (
            streamQuery.isLoading ? (
              <div className="flex aspect-video w-full items-center justify-center rounded-2xl bg-black">
                <Icon name="fa-spinner" className="fa-spin text-2xl text-muted-foreground" />
              </div>
            ) : bestStream ? (
              <>
                <SyncedPlayer
                  url={bestStream}
                  title={movie.type === "tv" ? `${movie.title} · S${movie.season ?? season} E${movie.episode ?? episode}` : movie.title}
                  remoteState={snapshot.playback}
                  onLocalChange={(playing, positionSeconds, durationSeconds) =>
                    send({ type: "playback", playing, positionSeconds, durationSeconds })
                  }
                  onClose={() => send({ type: "leave-movie" })}
                  relatedVisible={relatedOpen}
                  onToggleRelated={() => setRelatedOpen((v) => !v)}
                  nextEpisode={nextEpisode}
                  subtitles={subtitlesQuery.data?.tracks ?? []}
                  onPlayNext={playNextEpisode}
                  onRetry={() => void streamQuery.refetch()}
                  chatOverlay={
                    <FloatingChat
                      chat={snapshot.chat}
                      youId={snapshot.you?.id ?? null}
                      peerName={snapshot.peer?.name ?? null}
                      peerOnline={hasPartner}
                      partnerBrowsing={snapshot.partnerBrowsing}
                      chatAcceptedId={snapshot.chatAcceptedId}
                      chatError={snapshot.chatError}
                      connectionStatus={snapshot.status}
                      draftStorageKey={`room-chat-draft-${code}`}
                      onSend={(text, replyTo, clientMessageId) => send({ type: "chat", text, replyTo, clientMessageId })}
                    />
                  }
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setBrowserOpen(true)}>
                    <Icon name="fa-arrows-rotate" />
                    Choose another video
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setRelatedOpen((v) => !v)}>
                    <Icon name={relatedOpen ? "fa-chevron-up" : "fa-chevron-down"} />
                    {relatedOpen ? "Hide suggestions" : "Show suggestions"}
                  </Button>
                </div>
                {relatedOpen && <RelatedVideos current={movie} onPick={pickMovie} />}
              </>
            ) : (
                <div className="glass flex flex-col items-center gap-3 px-6 py-10 text-center">
                <Icon name="fa-triangle-exclamation" className="text-2xl text-muted-foreground" />
                <p className="font-medium">Couldn't load a stream</p>
                <p className="text-sm text-muted-foreground">{streamQuery.data?.error ?? "Try picking another title."}</p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <Button variant="secondary" onClick={() => send({ type: "leave-movie" })}>
                    <Icon name="fa-arrow-left" />
                    Back
                  </Button>
                  <Button variant="secondary" onClick={() => void streamQuery.refetch()}>
                    <Icon name="fa-rotate-right" />
                    Retry stream
                  </Button>
                  <Button onClick={() => setBrowserOpen(true)}>
                    <Icon name="fa-magnifying-glass" />
                    Pick another title
                  </Button>
                </div>
              </div>
            )
          ) : movie ? (
            <div className="glass overflow-hidden">
              <div className="flex flex-col gap-4 p-5 sm:flex-row">
                <div className="poster-tile w-28 shrink-0 sm:w-36">
                  {movie.cover ? <img src={movie.cover} alt="" referrerPolicy="no-referrer" /> : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="eyebrow mb-1">
                    <Icon name="fa-clapperboard" />
                    Selected to watch
                  </p>
                  <h2 className="text-xl font-bold">{movie.title}</h2>
                  <p className="text-sm text-muted-foreground">
                    {movie.year} · {movie.type === "tv" ? "Series" : "Movie"}
                    {movie.type === "tv" ? ` · Season ${season}, Episode ${episode}` : ""}
                  </p>

                  {detailQuery.isLoading ? (
                    <p className="mt-3 text-sm text-muted-foreground">Loading title details…</p>
                  ) : detail?.description ? (
                    <p className="mt-3 line-clamp-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                      {detail.description}
                    </p>
                  ) : null}
                  {(detail?.genres?.length || detail?.runtime || detail?.rating) ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {detail?.rating ? <span className="rounded-full bg-secondary px-2.5 py-1">★ {detail.rating.toFixed(1)}</span> : null}
                      {detail?.runtime ? <span className="rounded-full bg-secondary px-2.5 py-1">{detail.runtime} min</span> : null}
                      {detail?.genres?.slice(0, 4).map((genre) => (
                        <span key={genre} className="rounded-full bg-secondary px-2.5 py-1">{genre}</span>
                      ))}
                    </div>
                  ) : null}

                  {historyEntry && !historyEntry.finished && historyEntry.durationSeconds && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-primary">
                      <Icon name="fa-clock-rotate-left" />
                      Resume from {Math.round((historyEntry.lastPositionSeconds / 60) * 10) / 10} min in
                    </p>
                  )}

                  {movie.type === "tv" && (
                    <div className="mt-3 flex items-center gap-2 text-sm">
                      <label className="text-muted-foreground">Season</label>
                      <select
                        value={season}
                        onChange={(e) => setSeason(Math.max(1, Number(e.target.value) || 1))}
                        className="h-9 rounded-full border border-input bg-background px-3"
                        aria-label="Season"
                      >
                        {Array.from({ length: Math.max(1, detail?.seasons ?? 1, season) }, (_, i) => i + 1).map((number) => (
                          <option key={number} value={number}>Season {number}</option>
                        ))}
                      </select>
                      <label className="text-muted-foreground">Episode</label>
                      <input
                        type="number"
                        min={1}
                        value={episode}
                        onChange={(e) => setEpisode(Math.max(1, Number(e.target.value) || 1))}
                        className="h-9 w-20 rounded-full border border-input bg-background px-2 text-center"
                        aria-label="Episode"
                      />
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      onClick={() => {
                        const selected = movie.type === "tv" ? { ...movie, season, episode } : movie;
                        send({ type: "select-movie", movie: selected });
                        send({
                          type: "start-watching",
                          resumeSeconds: historyEntry && !historyEntry.finished ? historyEntry.lastPositionSeconds : 0,
                        });
                      }}
                    >
                      <Icon name="fa-play" />
                      {historyEntry && !historyEntry.finished
                        ? hasPartner ? "Resume together" : "Resume watching"
                        : hasPartner ? "Start watching together" : "Start watching"}
                    </Button>
                    <Button variant="secondary" onClick={() => setBrowserOpen(true)}>
                      <Icon name="fa-arrows-rotate" />
                      Choose something else
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <HistoryStrip history={snapshot.history} onResume={resumeFromHistory} />
              <EmptyState
                icon="fa-film"
                title="Choose what to watch"
                hint={hasPartner ? "You can browse together or pick a title for the room." : "Browse the catalog, inspect title details, and start a movie or show whenever you're ready."}
              />
            </>
          )}

          {!snapshot.watching && (
            <div className="mt-4">
              <Button size="lg" className="w-full sm:w-auto" onClick={() => setBrowserOpen(true)}>
                <Icon name="fa-magnifying-glass" />
                Browse movies & shows
              </Button>
            </div>
          )}
        </section>

        {/* The sidebar chat is only useful before/without an active player —
            once a movie is playing, the floating chat docked inside the
            player itself (chatOverlay above) covers the same need without
            a second, redundant chat panel sitting under the video. On
            narrower screens the sidebar sits below the hero/browse section,
            which made chat feel "missing" until you scrolled all the way
            down — so on small screens a floating bubble (same component the
            player uses) stays reachable instantly instead, and the inline
            panel only renders at the `lg` breakpoint where it's already
            on-screen beside the content. */}
        {!(snapshot.watching && movie) && (
          <aside className="hidden min-h-0 lg:block lg:min-h-[420px]">
            <RoomChat
              chat={snapshot.chat}
              youId={snapshot.you?.id ?? null}
              peerName={snapshot.peer?.name ?? null}
              peerOnline={hasPartner}
              partnerBrowsing={snapshot.partnerBrowsing}
              chatAcceptedId={snapshot.chatAcceptedId}
              chatError={snapshot.chatError}
              connectionStatus={snapshot.status}
              draftStorageKey={`room-chat-draft-${code}`}
              onSend={(text, replyTo, clientMessageId) => send({ type: "chat", text, replyTo, clientMessageId })}
            />
          </aside>
        )}
      </div>

      {!(snapshot.watching && movie) && (
        <div className="lg:hidden">
          <FloatingChat
            chat={snapshot.chat}
            youId={snapshot.you?.id ?? null}
            peerName={snapshot.peer?.name ?? null}
            peerOnline={hasPartner}
            partnerBrowsing={snapshot.partnerBrowsing}
            chatAcceptedId={snapshot.chatAcceptedId}
            chatError={snapshot.chatError}
            connectionStatus={snapshot.status}
            draftStorageKey={`room-chat-draft-${code}`}
            onSend={(text, replyTo, clientMessageId) => send({ type: "chat", text, replyTo, clientMessageId })}
          />
        </div>
      )}

      <MovieBrowser
        open={browserOpen}
        onOpenChange={setBrowserOpen}
        onPick={pickMovie}
        onHover={(item) =>
          send({
            type: "browsing",
            item: item ? { tmdbId: item.tmdbId, type: item.type, title: item.title, cover: item.cover } : null,
          })
        }
      />
    </main>
  );
}
