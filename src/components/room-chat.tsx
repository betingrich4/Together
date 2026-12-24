import { useEffect, useRef, useState } from "react";
import { Icon, Avatar } from "./ui-bits";
import type { BrowsingItem, ChatEntry } from "@/lib/room-protocol";

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function RoomChat({
  chat,
  youId,
  peerName,
  peerOnline,
  partnerBrowsing,
  onSend,
}: {
  chat: ChatEntry[];
  youId: string | null;
  peerName: string | null;
  peerOnline: boolean;
  partnerBrowsing?: BrowsingItem | null;
  onSend: (text: string) => void;
}) {
  const [value, setValue] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chat.length]);

  return (
    <div className="glass flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
        <Icon name="fa-comments" className="text-primary" />
        <h2 className="text-sm font-semibold">Chat</h2>
        {peerName && (
          <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`h-1.5 w-1.5 rounded-full ${peerOnline ? "bg-primary" : "bg-muted-foreground/40"}`} />
            {peerName} {peerOnline ? "online" : "offline"}
          </span>
        )}
      </div>

      {partnerBrowsing && (
        <div className="flex items-center gap-2.5 border-b border-border bg-secondary/50 px-4 py-2.5">
          {partnerBrowsing.cover ? (
            <img src={partnerBrowsing.cover} alt="" className="h-9 w-7 shrink-0 rounded-md object-cover" referrerPolicy="no-referrer" />
          ) : (
            <div className="flex h-9 w-7 shrink-0 items-center justify-center rounded-md bg-secondary">
              <Icon name="fa-film" className="text-xs text-muted-foreground" />
            </div>
          )}
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{peerName ?? "Your partner"}</span> is looking at{" "}
            <span className="text-foreground">{partnerBrowsing.title}</span>
          </p>
        </div>
      )}

      <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
        {chat.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-6 text-center">
            <Icon name="fa-comment-dots" className="text-2xl text-muted-foreground" />
            <p className="text-xs text-muted-foreground">Say hi — your messages only reach the two of you in this room.</p>
          </div>
        )}
        {chat.map((entry, i) => {
          const mine = entry.from === youId;
          const prev = chat[i - 1];
          const grouped = prev && prev.from === entry.from && entry.at - prev.at < 60_000;
          return (
            <div key={entry.id} className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${grouped ? "mt-0.5" : "mt-1"}`}>
              {!mine && !grouped && <Avatar name={entry.name} />}
              {!mine && grouped && <span className="w-9 shrink-0" aria-hidden="true" />}
              <div className={`group relative max-w-[78%] ${mine ? "items-end" : "items-start"}`}>
                {!mine && !grouped && (
                  <p className="mb-0.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{entry.name}</p>
                )}
                <div
                  className={`rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-sm ${mine ? "chat-bubble-you rounded-br-sm" : "chat-bubble-peer rounded-bl-sm"}`}
                >
                  <p className="break-words">{entry.text}</p>
                </div>
                <p className={`mt-0.5 px-1 text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 ${mine ? "text-right" : "text-left"}`}>
                  {formatClock(entry.at)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="flex items-center gap-2 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const text = value.trim();
          if (!text) return;
          onSend(text);
          setValue("");
        }}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Message your partner…"
          maxLength={500}
          className="h-10 flex-1 rounded-full border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Chat message"
        />
        <button
          type="submit"
          disabled={!value.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
          aria-label="Send"
        >
          <Icon name="fa-paper-plane" />
        </button>
      </form>
    </div>
  );
}
