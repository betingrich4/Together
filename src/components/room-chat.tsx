import { useEffect, useRef, useState } from "react";
import { Icon } from "./ui-bits";
import type { ChatEntry } from "@/lib/room-protocol";

export function RoomChat({
  chat,
  youId,
  onSend,
}: {
  chat: ChatEntry[];
  youId: string | null;
  onSend: (text: string) => void;
}) {
  const [value, setValue] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [chat.length]);

  return (
    <div className="glass flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Icon name="fa-comments" className="text-primary" />
        <h2 className="text-sm font-semibold">Chat</h2>
      </div>
      <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {chat.length === 0 && (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            Say hi — your messages only reach the two of you in this room.
          </p>
        )}
        {chat.map((entry) => {
          const mine = entry.from === youId;
          return (
            <div key={entry.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${mine ? "chat-bubble-you rounded-br-sm" : "chat-bubble-peer rounded-bl-sm"}`}
              >
                {!mine && <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-70">{entry.name}</p>}
                <p className="break-words">{entry.text}</p>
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
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition disabled:opacity-40"
          aria-label="Send"
        >
          <Icon name="fa-paper-plane" />
        </button>
      </form>
    </div>
  );
}
