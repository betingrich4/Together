import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Icon, Avatar } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStoredName, setStoredName, getSavedRooms, forgetSavedRoom, type SavedRoom } from "@/lib/identity";
import { randomRoomCode } from "@/lib/room-protocol";

export const Route = createFileRoute("/")({
  component: Home,
});

function timeAgo(ms: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function SavedRoomRow({
  room,
  onOpen,
  onForget,
}: {
  room: SavedRoom;
  onOpen: () => void;
  onForget: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-secondary/60 px-4 py-3">
      <Avatar name={room.partnerName ?? "?"} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">
          {room.partnerName ? room.partnerName : "Waiting for your partner to join"}
        </p>
        {room.movie && (
          <p className="truncate text-xs text-foreground/80">
            {room.movie.title}
            {room.movie.type === "tv" ? ` · Season ${room.movie.season ?? 1}, Episode ${room.movie.episode ?? 1}` : ""}
          </p>
        )}
        <p className="text-xs text-muted-foreground">Active {timeAgo(room.lastActiveAt)}</p>
      </div>
      <Button size="sm" onClick={onOpen}>
        <Icon name="fa-rotate-right" />
        Reconnect
      </Button>
      <button
        type="button"
        onClick={onForget}
        aria-label="Forget this room"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground"
      >
        <Icon name="fa-xmark" />
      </button>
    </div>
  );
}

function Home() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [showJoin, setShowJoin] = useState(false);
  const [rooms, setRooms] = useState<SavedRoom[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setName(getStoredName());
    setRooms(getSavedRooms());
    setHydrated(true);
  }, []);

  const canContinue = name.trim().length > 0;

  function go(code: string) {
    setStoredName(name);
    void navigate({ to: "/room/$code", params: { code: code.toUpperCase() } });
  }

  return (
    <main className="relative min-h-screen overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(60% 50% at 15% 10%, oklch(0.72 0.19 145 / 0.22), transparent), radial-gradient(55% 45% at 85% 85%, oklch(0.82 0.13 85 / 0.18), transparent)",
        }}
      />
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
        <div className="brand mb-8 justify-center">
          <span className="brand-mark">4U</span>
          Movies 4U
        </div>
        <h1 className="text-center text-3xl font-black tracking-tight sm:text-4xl">
          Watch movies in sync,
          <br />
          wherever you are.
        </h1>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Pick a name, then reconnect with a partner you've watched with before — or link up with someone new.
        </p>

        <div className="glass mt-8 p-5">
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Your display name
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Amina"
            maxLength={40}
            autoFocus
          />

          {hydrated && rooms.length > 0 && (
            <div className="mt-5 space-y-2">
              <p className="eyebrow">
                <Icon name="fa-link" />
                Your rooms
              </p>
              {rooms.map((room) => (
                <SavedRoomRow
                  key={room.code}
                  room={room}
                  onOpen={() => canContinue && go(room.code)}
                  onForget={() => {
                    forgetSavedRoom(room.code);
                    setRooms(getSavedRooms());
                  }}
                />
              ))}
            </div>
          )}

          <div className="mt-5 flex flex-col gap-2">
            <Button className="w-full" size="lg" disabled={!canContinue} onClick={() => go(randomRoomCode())}>
              <Icon name="fa-user-plus" />
              {rooms.length > 0 ? "Link a new partner" : "Create a room"}
            </Button>
            {!showJoin ? (
              <button
                type="button"
                onClick={() => setShowJoin(true)}
                className="text-center text-xs font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                Have an invite code instead?
              </button>
            ) : (
              <form
                className="space-y-2 pt-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  const code = joinCode.trim();
                  if (canContinue && code) go(code);
                }}
              >
                <Input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Invite code"
                  maxLength={12}
                  className="room-code text-center text-lg"
                  autoFocus
                />
                <Button type="submit" variant="secondary" className="w-full" disabled={!canContinue || !joinCode.trim()}>
                  <Icon name="fa-right-to-bracket" />
                  Join their room
                </Button>
              </form>
            )}
          </div>
        </div>

        <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <Icon name="fa-shield-halved" />
          No sign-up. Your name and rooms stay on this browser.
        </p>
      </div>
    </main>
  );
}
