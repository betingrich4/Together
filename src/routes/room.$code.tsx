import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon, Avatar, EmptyState } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MovieBrowser } from "@/components/movie-browser";
import { RoomChat } from "@/components/room-chat";
import { FloatingChat } from "@/components/floating-chat";
import { SyncedPlayer, type NextEpisodeInfo } from "@/components/synced-player";
import { RelatedVideos } from "@/components/related-videos";
import { getStoredName, setStoredName, touchSavedRoom } from "@/lib/identity";
import { useRoom } from "@/lib/use-room";
import { playableStreamQ } from "@/lib/movies.queries";
import type { CatalogItem } from "@/lib/movies";
import type { ChatReplyPreview, WatchHistoryEntry } from "@/lib/room-protocol";

export const Route = createFileRoute("/room/$code")({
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

function WaitingForPartner({ code }: { code: string }) {
  return (
    <div className="glass flex flex-col items-center gap-3 px-6 py-10 text-center">
      <Icon name="fa-user-clock" className="text-3xl text-primary" />
      <p className="font-medium">Waiting for your partner to join</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        You can't start watching alone — share this room's invite link so they can hop in. Once they're
        connected, you'll both see the browse button light up.
      </p>
      <InviteBadge code={code} />
    </div>
  );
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
                {pct != null && !entry.finished && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
                    <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                )}
                {entry.finished && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground">
                    Watched
                  </span>
                )}
              </div>
              <p className="mt-1.5 line-clamp-1 text-xs font-medium">{entry.movie.title}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RoomPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [relatedOpen, setRelatedOpen] = useState(true);

  useEffect(() => {
    const stored = getStoredName();
    if (stored) setName(stored);
  }, []);

  const { snapshot, send } = useRoom(name ? code : "", name ?? "");

  useEffect(() => {
    if (snapshot.status === "open") touchSavedRoom(code, snapshot.peer?.name ?? null);
  }, [snapshot.status, snapshot.peer?.name, code]);

  const movie = snapshot.movie;
  const streamQuery = useQuery(
    playableStreamQ(movie?.type ?? "movie", movie?.tmdbId ?? 0, movie?.season, movie?.episode),
  );
  const bestStream = streamQuery.data?.streams?.[0]?.url ?? null;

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

  // Netflix-style "Up next" only makes sense for a TV episode (not a
  // movie) — we don't know the season's total episode count from either
  // catalog source, so rather than guess a ceiling, just always offer
  // "episode + 1"; if it turns out not to exist, the normal
  // couldn't-load-a-stream fallback below the player handles that the
  // same way picking a bad episode manually would.
  const nextEpisode: NextEpisodeInfo | null = useMemo(() => {
    if (!movie || movie.type !== "tv") return null;
    return {
      title: movie.title,
      cover: movie.cover,
      season: movie.season ?? 1,
      episode: (movie.episode ?? 1) + 1,
    };
  }, [movie]);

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
        return hasPartner ? `Connected with ${snapshot.peer!.name}` : "Waiting for your partner…";
      case "full":
        return "This room already has two people.";
      case "error":
        return "Connection lost. Reconnecting…";
      default:
        return "";
    }
  }, [snapshot.status, hasPartner, snapshot.peer]);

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
            <span className={`h-2 w-2 rounded-full ${hasPartner ? "bg-primary" : "live-dot"}`} />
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

      <div className={`grid gap-5 ${hasPartner && snapshot.watching && movie ? "" : "lg:grid-cols-[1fr_320px]"}`}>
        <section className="min-w-0">
          {!hasPartner && !snapshot.watching && <WaitingForPartner code={code} />}

          {hasPartner && snapshot.watching && movie ? (
            streamQuery.isLoading ? (
              <div className="flex aspect-video w-full items-center justify-center rounded-2xl bg-black">
                <Icon name="fa-spinner" className="fa-spin text-2xl text-muted-foreground" />
              </div>
            ) : bestStream ? (
              <>
                <SyncedPlayer
                  url={bestStream}
                  title={movie.title}
                  remoteState={snapshot.playback}
                  onLocalChange={(playing, positionSeconds, durationSeconds) =>
                    send({ type: "playback", playing, positionSeconds, durationSeconds })
                  }
                  onClose={() => send({ type: "leave-movie" })}
                  relatedVisible={relatedOpen}
                  onToggleRelated={() => setRelatedOpen((v) => !v)}
                  nextEpisode={nextEpisode}
                  onPlayNext={playNextEpisode}
                  chatOverlay={
                    <FloatingChat
                      chat={snapshot.chat}
                      youId={snapshot.you?.id ?? null}
                      peerName={snapshot.peer?.name ?? null}
                      peerOnline={hasPartner}
                      partnerBrowsing={snapshot.partnerBrowsing}
                      onSend={(text, replyTo) => send({ type: "chat", text, replyTo })}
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
                  <Button onClick={() => setBrowserOpen(true)}>
                    <Icon name="fa-magnifying-glass" />
                    Pick another title
                  </Button>
                </div>
              </div>
            )
          ) : hasPartner && movie ? (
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
                  </p>

                  {historyEntry && !historyEntry.finished && historyEntry.durationSeconds && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-primary">
                      <Icon name="fa-clock-rotate-left" />
                      Resume from {Math.round((historyEntry.lastPositionSeconds / 60) * 10) / 10} min in
                    </p>
                  )}

                  {movie.type === "tv" && (
                    <div className="mt-3 flex items-center gap-2 text-sm">
                      <label className="text-muted-foreground">Season</label>
                      <input
                        type="number"
                        min={1}
                        value={season}
                        onChange={(e) => setSeason(Math.max(1, Number(e.target.value) || 1))}
                        className="h-8 w-16 rounded-full border border-input bg-background px-2 text-center"
                      />
                      <label className="text-muted-foreground">Episode</label>
                      <input
                        type="number"
                        min={1}
                        value={episode}
                        onChange={(e) => setEpisode(Math.max(1, Number(e.target.value) || 1))}
                        className="h-8 w-16 rounded-full border border-input bg-background px-2 text-center"
                      />
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      onClick={() => {
                        if (movie.type === "tv") {
                          send({
                            type: "select-movie",
                            movie: { ...movie, season, episode },
                          });
                        }
                        send({
                          type: "start-watching",
                          resumeSeconds: historyEntry && !historyEntry.finished ? historyEntry.lastPositionSeconds : 0,
                        });
                      }}
                    >
                      <Icon name="fa-play" />
                      {historyEntry && !historyEntry.finished ? "Resume together" : "Start watching together"}
                    </Button>
                    <Button variant="secondary" onClick={() => setBrowserOpen(true)}>
                      <Icon name="fa-arrows-rotate" />
                      Choose something else
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : hasPartner ? (
            <>
              <HistoryStrip history={snapshot.history} onResume={resumeFromHistory} />
              <EmptyState
                icon="fa-film"
                title="Nothing picked yet"
                hint="Either of you can browse and choose a movie or show to watch together."
              />
            </>
          ) : null}

          {hasPartner && !snapshot.watching && (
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
            a second, redundant chat panel sitting under the video. */}
        {!(hasPartner && snapshot.watching && movie) && (
          <aside className="min-h-[420px] lg:min-h-0">
            <RoomChat
              chat={snapshot.chat}
              youId={snapshot.you?.id ?? null}
              peerName={snapshot.peer?.name ?? null}
              peerOnline={hasPartner}
              partnerBrowsing={snapshot.partnerBrowsing}
              onSend={(text, replyTo) => send({ type: "chat", text, replyTo })}
            />
          </aside>
        )}
      </div>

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
