import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppLayout } from "@/components/app-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Icon } from "@/components/ui-bits";
import { getSavedRooms, type SavedRoom } from "@/lib/identity";

export const Route = createFileRoute("/room")({
  component: RoomHubPage,
});

// Short, easy-to-say-over-chat room codes — uppercase letters/digits only,
// skipping visually-ambiguous characters (0/O, 1/I/L) so a code read aloud
// or typed on a phone keyboard is never misheard/mistyped.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function generateRoomCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function RoomHubPage() {
  const navigate = useNavigate();
  const [roomCode, setRoomCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [savedRooms, setSavedRooms] = useState<SavedRoom[]>([]);

  useEffect(() => {
    setSavedRooms(getSavedRooms());
  }, []);

  const handleCreate = () => {
    setCreating(true);
    const code = generateRoomCode();
    void navigate({ to: "/room/$code", params: { code } });
  };

  const handleJoin = () => {
    const code = roomCode.trim().toUpperCase();
    if (code) void navigate({ to: "/room/$code", params: { code } });
  };

  return (
    <AppLayout>
      <div className="space-y-12">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "var(--font-display)" }}>
            Watch Together
          </h1>
          <p className="text-muted-foreground">Watch movies and shows in real time with friends</p>
        </div>

        {/* Create or join section */}
        <div className="grid gap-8 md:grid-cols-2">
          {/* Create new room */}
          <div className="bg-card rounded-lg p-6 border border-border">
            <h2 className="text-xl font-bold mb-4">Create a Room</h2>
            <p className="text-muted-foreground text-sm mb-4">
              Start a new watch party and share the code with a friend
            </p>
            <Button className="w-full gap-2" onClick={handleCreate} disabled={creating}>
              <Icon name={creating ? "fa-spinner" : "fa-plus"} className={creating ? "fa-spin" : ""} />
              {creating ? "Creating…" : "Create Room"}
            </Button>
          </div>

          {/* Join room */}
          <div className="bg-card rounded-lg p-6 border border-border">
            <h2 className="text-xl font-bold mb-4">Join a Room</h2>
            <p className="text-muted-foreground text-sm mb-4">
              Enter a room code to join a watch party
            </p>
            <div className="flex flex-col gap-2">
              <Input
                type="text"
                placeholder="Room code"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === "Enter" && handleJoin()}
                maxLength={6}
                className="text-center font-mono text-lg"
              />
              <Button onClick={handleJoin} variant="outline" className="gap-2" disabled={!roomCode.trim()}>
                <Icon name="fa-arrow-right" />
                Join
              </Button>
            </div>
          </div>
        </div>

        {/* Recent rooms */}
        {savedRooms.length > 0 && (
          <div>
            <h2 className="text-2xl font-bold mb-4">Recent Rooms</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {savedRooms.map((room) => (
                <Link
                  key={room.code}
                  to="/room/$code"
                  params={{ code: room.code }}
                  className="bg-card rounded-lg p-4 border border-border hover:border-accent transition-colors cursor-pointer"
                >
                  <p className="font-mono text-sm text-accent mb-2">{room.code}</p>
                  <p className="font-medium mb-1">{room.movie?.title || "No movie selected"}</p>
                  <p className="text-xs text-muted-foreground">
                    {room.partnerName ? `With ${room.partnerName}` : "Waiting for partner"}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
