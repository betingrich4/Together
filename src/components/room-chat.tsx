import { useEffect, useRef, useState } from "react";
import { Icon, Avatar } from "./ui-bits";
import type { BrowsingItem, ChatEntry, ChatReplyPreview } from "@/lib/room-protocol";

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const SWIPE_REPLY_THRESHOLD = 44;

/** One chat bubble, draggable sideways (mouse or touch) to quote-reply —
 * mirrors the WhatsApp/Telegram "swipe a message to reply" gesture. A
 * small reply arrow fades in as you drag past the threshold; releasing
 * past it fires `onReply` with a lightweight preview of this message. */
function ChatBubble({
  entry,
  mine,
  showHeader,
  onReply,
}: {
  entry: ChatEntry;
  mine: boolean;
  showHeader: boolean;
  onReply: (preview: ChatReplyPreview) => void;
}) {
  const [dragX, setDragX] = useState(0);
  const dragState = useRef<{ startX: number; startY: number; active: boolean; pointerId: number | null }>({
    startX: 0,
    startY: 0,
    active: false,
    pointerId: null,
  });

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // Only primary button / primary touch, and don't hijack text selection drags.
    if (e.button !== 0 && e.pointerType === "mouse") return;
    dragState.current = { startX: e.clientX, startY: e.clientY, active: true, pointerId: e.pointerId };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const state = dragState.current;
    if (!state.active) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    // A mostly-vertical drag is a scroll gesture, not a reply swipe — bail
    // out so the chat list still scrolls normally.
    if (Math.abs(dy) > Math.abs(dx) + 8) return;
    // Swipe toward the center (left for your own bubbles on the right,
    // right for the partner's on the left) — never away, off-screen.
    const clamped = mine ? Math.min(0, Math.max(dx, -80)) : Math.max(0, Math.min(dx, 80));
    setDragX(clamped);
  }

  function endDrag() {
    const state = dragState.current;
    if (state.active && Math.abs(dragX) >= SWIPE_REPLY_THRESHOLD) {
      onReply({ id: entry.id, name: entry.name, text: entry.text });
    }
    dragState.current.active = false;
    setDragX(0);
  }

  return (
    <div
      className={`flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${showHeader ? "mt-1" : "mt-0.5"}`}
    >
      {!mine && showHeader && <Avatar name={entry.name} />}
      {!mine && !showHeader && <span className="w-9 shrink-0" aria-hidden="true" />}
      <div className="group relative max-w-[78%] touch-pan-y select-none">
        {/* Reply-swipe affordance revealed behind the bubble as it's dragged. */}
        <div
          className={`pointer-events-none absolute inset-y-0 flex items-center ${mine ? "right-full pr-2" : "left-full pl-2"}`}
          style={{ opacity: Math.min(1, Math.abs(dragX) / SWIPE_REPLY_THRESHOLD) }}
        >
          <Icon name="fa-reply" className="text-sm text-primary" />
        </div>
        {!mine && showHeader && (
          <p className="mb-0.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{entry.name}</p>
        )}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => onReply({ id: entry.id, name: entry.name, text: entry.text })}
          style={{ transform: `translateX(${dragX}px)`, transition: dragX === 0 ? "transform 0.15s ease" : "none" }}
          className={`cursor-grab rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-sm active:cursor-grabbing ${mine ? "chat-bubble-you rounded-br-sm" : "chat-bubble-peer rounded-bl-sm"}`}
        >
          {entry.replyTo && (
            <div
              className={`mb-1.5 truncate rounded-lg border-l-2 px-2 py-1 text-xs opacity-80 ${mine ? "border-primary-foreground/50 bg-black/10" : "border-primary bg-black/5"}`}
            >
              <span className="font-semibold">{entry.replyTo.name}</span>: {entry.replyTo.text}
            </div>
          )}
          <p className="break-words">{entry.text}</p>
        </div>
        <p className={`mt-0.5 px-1 text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 ${mine ? "text-right" : "text-left"}`}>
          {formatClock(entry.at)}
        </p>
      </div>
    </div>
  );
}

export function RoomChat({
  chat,
  youId,
  peerName,
  peerOnline,
  partnerBrowsing,
  onSend,
  compact,
}: {
  chat: ChatEntry[];
  youId: string | null;
  peerName: string | null;
  peerOnline: boolean;
  partnerBrowsing?: BrowsingItem | null;
  onSend: (text: string, replyTo?: ChatReplyPreview) => void;
  /** Tighter paddings/heights for the floating overlay used while a movie
   * is playing (see synced-player.tsx's chat dock). */
  compact?: boolean;
}) {
  const [value, setValue] = useState("");
  const [replyTo, setReplyTo] = useState<ChatReplyPreview | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  // Only auto-scroll to a new message if the reader was already at (or near)
  // the bottom — so a message arriving while you're scrolled up reading
  // older chat, or mid-typing, never yanks your view or steals focus.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [chat.length]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  return (
    <div className={`glass flex h-full min-h-0 flex-col ${compact ? "text-sm" : ""}`}>
      <div className={`flex items-center gap-2.5 border-b border-border ${compact ? "px-3 py-2" : "px-4 py-3"}`}>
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

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 space-y-0 overflow-y-auto px-3 py-3">
        {chat.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-6 text-center">
            <Icon name="fa-comment-dots" className="text-2xl text-muted-foreground" />
            <p className="text-xs text-muted-foreground">
              Say hi — your messages only reach the two of you in this room. Swipe a message to reply to it.
            </p>
          </div>
        )}
        {chat.map((entry, i) => {
          const mine = entry.from === youId;
          const prev = chat[i - 1];
          const grouped = Boolean(prev && prev.from === entry.from && entry.at - prev.at < 60_000 && !entry.replyTo);
          return (
            <ChatBubble key={entry.id} entry={entry} mine={mine} showHeader={!grouped} onReply={setReplyTo} />
          );
        })}
      </div>

      {replyTo && (
        <div className="flex items-center gap-2 border-t border-border bg-secondary/60 px-3 py-2">
          <Icon name="fa-reply" className="shrink-0 text-xs text-primary" />
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            Replying to <span className="font-semibold text-foreground">{replyTo.name}</span>: {replyTo.text}
          </p>
          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Icon name="fa-xmark" className="text-xs" />
          </button>
        </div>
      )}

      <form
        className={`flex items-center gap-2 border-t border-border ${compact ? "p-2" : "p-3"}`}
        onSubmit={(e) => {
          e.preventDefault();
          const text = value.trim();
          if (!text) return;
          onSend(text, replyTo ?? undefined);
          setValue("");
          setReplyTo(null);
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
