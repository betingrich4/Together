import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Icon, Avatar, EmptyState } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MovieBrowser } from "@/components/movie-browser";
import { RoomChat } from "@/components/room-chat";
import { SyncedPlayer } from "@/components/synced-player";
import { getStoredName, setStoredName } from "@/lib/identity";
import { useRoom } from "@/lib/use-room";
import { playableStreamQ } from "@/lib/movies.queries";
import type { CatalogItem } from "@/lib/movies";

export const Route = createFileRoute("/room/$code")({
  component: RoomPage,
});

function RoomCodeBadge({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="flex items-center gap-2 rounded-full border border-border bg-secondary px-3 py-1.5 text-xs font-semibold"
      title="Copy room code"
    >
      <span className="room-code">{code}</span>
      <Icon name={copied ? "fa-check" : "fa-copy"} className={copied ? "text-primary" : "text-muted-foreground"} />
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

function RoomClosedScreen({ reason }: { reason: string }) {
  const navigate = useNavigate();
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="glass w-full max-w-sm p-6 text-center">
        <Icon name="fa-door-closed" className="mb-3 text-3xl text-live" />
        <h1 className="text-lg font-semibold">Room closed</h1>
        <p className="mt-2 text-sm text-muted-foreground">{reason}</p>
        <Button className="mt-5 w-full" onClick={() => void navigate({ to: "/" })}>
          Back to home
        </Button>
      </div>
    </main>
  );
}

function RoomPage() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);

  useEffect(() => {
    const stored = getStoredName();
    if (stored) setName(stored);
  }, []);

  const { snapshot, send } = useRoom(name ? code : "", name ?? "");

  const movie = snapshot.movie;
  const streamQuery = useQuery(
    playableStreamQ(movie?.type ?? "movie", movie?.tmdbId ?? 0, movie?.season, movie?.episode),
  );
  const bestStream = streamQuery.data?.streams?.[0]?.url ?? null;

  const statusLabel = useMemo(() => {
    switch (snapshot.status) {
      case "connecting":
        return "Connecting…";
      case "open":
        return snapshot.peer ? `Connected with ${snapshot.peer.name}` : "Waiting for your partner…";
      case "full":
        return "This room already has two people.";
      case "error":
        return "Connection lost. Reconnecting…";
      default:
        return "";
    }
  }, [snapshot.status, snapshot.peer]);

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

  if (snapshot.status === "closed") {
    return <RoomClosedScreen reason={snapshot.closedReason ?? "Your watch partner left."} />;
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

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="brand">
          <span className="brand-mark">T</span>
          Together
        </div>
        <div className="flex items-center gap-3">
          <RoomCodeBadge code={code} />
          <div className="flex items-center gap-2 rounded-full border border-border bg-secondary px-3 py-1.5 text-xs">
            <span className={`h-2 w-2 rounded-full ${snapshot.status === "open" && snapshot.peer ? "bg-primary" : "live-dot"}`} />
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
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Icon name="fa-hourglass-half" />
            Share the room code above with your partner.
          </p>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <section className="min-w-0">
          {snapshot.watching && movie ? (
            streamQuery.isLoading ? (
              <div className="flex aspect-video w-full items-center justify-center rounded-2xl bg-black">
                <Icon name="fa-spinner" className="fa-spin text-2xl text-muted-foreground" />
              </div>
            ) : bestStream ? (
              <SyncedPlayer
                url={bestStream}
                title={movie.title}
                remoteState={snapshot.playback}
                onLocalChange={(playing, positionSeconds) => send({ type: "playback", playing, positionSeconds })}
                onClose={() => send({ type: "leave-movie" })}
              />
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
                  </p>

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
                        send({ type: "start-watching" });
                      }}
                    >
                      <Icon name="fa-play" />
                      Start watching together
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
            <EmptyState
              icon="fa-film"
              title="Nothing picked yet"
              hint="Either of you can browse and choose a movie or show to watch together."
            />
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

        <aside className="min-h-[420px] lg:min-h-0">
          <RoomChat chat={snapshot.chat} youId={snapshot.you?.id ?? null} onSend={(text) => send({ type: "chat", text })} />
        </aside>
      </div>

      <MovieBrowser open={browserOpen} onOpenChange={setBrowserOpen} onPick={pickMovie} />
    </main>
  );
}
