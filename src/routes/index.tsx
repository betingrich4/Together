import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getStoredName, setStoredName } from "@/lib/identity";
import { randomRoomCode } from "@/lib/room-protocol";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [mode, setMode] = useState<"create" | "join">("create");

  useEffect(() => {
    setName(getStoredName());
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
            "radial-gradient(60% 50% at 15% 10%, oklch(0.72 0.19 35 / 0.25), transparent), radial-gradient(55% 45% at 85% 85%, oklch(0.78 0.13 190 / 0.22), transparent)",
        }}
      />
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
        <div className="brand mb-8 justify-center">
          <span className="brand-mark">T</span>
          Together
        </div>
        <h1 className="text-center text-3xl font-black tracking-tight sm:text-4xl">
          Watch movies in sync,
          <br />
          wherever you are.
        </h1>
        <p className="mt-3 text-center text-sm text-muted-foreground">
          Pick a name, then create a room for your watch partner to join — or join theirs with a code.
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

          <div className="mt-5 grid grid-cols-2 gap-1 rounded-full bg-secondary p-1">
            <button
              type="button"
              onClick={() => setMode("create")}
              className={`rounded-full py-2 text-sm font-semibold transition ${mode === "create" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              Create room
            </button>
            <button
              type="button"
              onClick={() => setMode("join")}
              className={`rounded-full py-2 text-sm font-semibold transition ${mode === "join" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
            >
              Join room
            </button>
          </div>

          {mode === "create" ? (
            <Button
              className="mt-5 w-full"
              size="lg"
              disabled={!canContinue}
              onClick={() => go(randomRoomCode())}
            >
              <Icon name="fa-plus" />
              Create a room
            </Button>
          ) : (
            <form
              className="mt-5 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const code = joinCode.trim();
                if (canContinue && code) go(code);
              }}
            >
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Room code"
                maxLength={12}
                className="room-code text-center text-lg"
              />
              <Button type="submit" className="w-full" size="lg" disabled={!canContinue || !joinCode.trim()}>
                <Icon name="fa-right-to-bracket" />
                Join room
              </Button>
            </form>
          )}
        </div>

        <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <Icon name="fa-shield-halved" />
          No sign-up. Your name stays on this browser.
        </p>
      </div>
    </main>
  );
}
