import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Avatar } from "./ui-bits";
import type { BrowsingItem, ChatEntry, ChatReplyPreview } from "@/lib/room-protocol";

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const SWIPE_REPLY_THRESHOLD = 44;
type PendingChatDraft = { id: string; text: string; replyTo: ChatReplyPreview | null };
type StoredChatDraft = { value: string; replyTo: ChatReplyPreview | null; pending: PendingChatDraft | null };

/** One chat bubble, draggable sideways (mouse or touch) to quote-reply —
 * mirrors the WhatsApp/Telegram "swipe a message to reply" gesture. A
 * small reply arrow fades in as you drag past the threshold; releasing
 * past it fires `onReply` with a lightweight preview of this message. */
const ChatBubble = memo(function ChatBubble({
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
});

export function RoomChat({
  chat,
  youId,
  peerName,
  peerOnline,
  partnerBrowsing,
  chatAcceptedId,
  chatError,
  connectionStatus,
  draftStorageKey,
  onSend,
  compact,
}: {
  chat: ChatEntry[];
  youId: string | null;
  peerName: string | null;
  peerOnline: boolean;
  partnerBrowsing?: BrowsingItem | null;
  chatAcceptedId?: string | null;
  chatError?: { clientMessageId: string; message: string; receivedAt?: number } | null;
  connectionStatus?: "connecting" | "open" | "full" | "error";
  draftStorageKey?: string;
  onSend: (text: string, replyTo?: ChatReplyPreview, clientMessageId?: string) => boolean | void;
  /** Tighter paddings/heights for the floating overlay used while a movie
   * is playing (see synced-player.tsx's chat dock). */
  compact?: boolean;
}) {
  const [value, setValue] = useState("");
  const [replyTo, setReplyTo] = useState<ChatReplyPreview | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [inFlightId, setInFlightId] = useState<string | null>(null);
  const pendingDraft = useRef<PendingChatDraft | null>(null);
  const wasConnectedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  // Mirrors `value` without being a render dependency, so handleReply below
  // can read the latest draft text while keeping a stable function
  // identity across keystrokes (a new identity every render would defeat
  // memo()'ing ChatBubble, which is the whole point of this ref).
  const valueRef = useRef(value);
  valueRef.current = value;

  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Writing to localStorage (JSON.stringify + setItem, both synchronous and
  // occasionally slow on low-end devices) on *every keystroke* was the main
  // cause of the chat feeling laggy while typing. Debounce the actual write
  // by a beat; `value`/`replyTo` state itself still updates instantly so the
  // input never feels delayed, only the disk write does. Sending a message
  // or switching rooms still needs the draft persisted immediately, so
  // `immediate` flushes synchronously for those call sites.
  function persistDraft(
    nextValue = value,
    nextReplyTo = replyTo,
    nextPending = pendingDraft.current,
    immediate = false,
  ) {
    if (!draftStorageKey || typeof window === "undefined") return;
    const write = () => {
      try {
        if (!nextValue && !nextPending) window.localStorage.removeItem(draftStorageKey);
        else window.localStorage.setItem(draftStorageKey, JSON.stringify({ value: nextValue, replyTo: nextReplyTo, pending: nextPending }));
      } catch {
        /* storage may be disabled or full; in-memory draft handling remains active */
      }
    };
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    if (immediate) {
      write();
    } else {
      persistTimerRef.current = setTimeout(write, 300);
    }
  }

  useEffect(() => () => { if (persistTimerRef.current) clearTimeout(persistTimerRef.current); }, []);

  useEffect(() => {
    if (!draftStorageKey || typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(draftStorageKey);
      if (!raw) return;
      const stored = JSON.parse(raw) as Partial<StoredChatDraft>;
      const restoredValue = typeof stored.value === "string" ? stored.value.slice(0, 500) : "";
      const restoredReply = stored.replyTo && typeof stored.replyTo.id === "string" && typeof stored.replyTo.text === "string"
        ? { id: stored.replyTo.id.slice(0, 100), name: String(stored.replyTo.name ?? "").slice(0, 40), text: stored.replyTo.text.slice(0, 200) }
        : null;
      setValue(restoredValue);
      setReplyTo(restoredReply);
      const pending = stored.pending;
      if (pending && typeof pending.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(pending.id) && typeof pending.text === "string") {
        pendingDraft.current = {
          id: pending.id,
          text: pending.text.trim().slice(0, 500),
          replyTo: pending.replyTo ?? null,
        };
      }
    } catch {
      try { window.localStorage.removeItem(draftStorageKey); } catch { /* ignore storage errors */ }
    }
  }, [draftStorageKey]);

  useEffect(() => {
    if (connectionStatus !== "open") {
      wasConnectedRef.current = false;
      setInFlightId(null);
      return;
    }
    if (wasConnectedRef.current) return;
    wasConnectedRef.current = true;
    const pending = pendingDraft.current;
    if (!pending) return;
    if (onSend(pending.text, pending.replyTo ?? undefined, pending.id) === false) {
      setSendError("Connection unavailable. Your draft is still here—try sending again when reconnected.");
      return;
    }
    setInFlightId(pending.id);
  }, [connectionStatus, onSend]);

  useEffect(() => {
    const pending = pendingDraft.current;
    if (!pending || pending.id !== chatAcceptedId) return;
    pendingDraft.current = null;
    setInFlightId(null);
    let nextValue = value;
    let nextReplyTo = replyTo;
    if (value.trim() === pending.text && replyTo?.id === pending.replyTo?.id) {
      nextValue = "";
      nextReplyTo = null;
      setValue("");
      setReplyTo(null);
    }
    persistDraft(nextValue, nextReplyTo, null);
    setSendError(null);
  }, [chatAcceptedId, value, replyTo]);

  useEffect(() => {
    const pending = pendingDraft.current;
    if (!chatError || !pending || pending.id !== chatError.clientMessageId) return;
    pendingDraft.current = null;
    setInFlightId(null);
    persistDraft(value, replyTo, null);
    setSendError(chatError.message);
  }, [chatError, value, replyTo]);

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

  // Stable identity across renders (unlike an inline arrow function per
  // bubble) so memo()'d ChatBubble instances don't re-render just because
  // their *parent* re-rendered (e.g. on every keystroke in the input below)
  // — the actual point of memoizing ChatBubble in the first place.
  const handleReply = useCallback((preview: ChatReplyPreview) => {
    setReplyTo(preview);
    persistDraft(valueRef.current, preview, pendingDraft.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Precompute grouping once per `chat` change instead of on every render
  // of the list (e.g. a parent re-render from input typing no longer
  // reruns this O(n) pass at all, since `chat` itself hasn't changed).
  const rows = useMemo(
    () =>
      chat.map((entry, i) => {
        const prev = chat[i - 1];
        const grouped = Boolean(prev && prev.from === entry.from && entry.at - prev.at < 60_000 && !entry.replyTo);
        return { entry, grouped };
      }),
    [chat],
  );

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
        {rows.map(({ entry, grouped }) => (
          <ChatBubble
            key={entry.id}
            entry={entry}
            mine={entry.from === youId}
            showHeader={!grouped}
            onReply={handleReply}
          />
        ))}
      </div>

      {replyTo && (
        <div className="flex items-center gap-2 border-t border-border bg-secondary/60 px-3 py-2">
          <Icon name="fa-reply" className="shrink-0 text-xs text-primary" />
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            Replying to <span className="font-semibold text-foreground">{replyTo.name}</span>: {replyTo.text}
          </p>
          <button
            type="button"
            onClick={() => {
              setReplyTo(null);
              persistDraft(value, null, pendingDraft.current);
            }}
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
          if (!text || inFlightId) return;
          const clientMessageId = crypto.randomUUID();
          const pending = { id: clientMessageId, text, replyTo };
          pendingDraft.current = pending;
          persistDraft(value, replyTo, pending, true);
          const sent = onSend(text, replyTo ?? undefined, clientMessageId);
          if (sent === false) {
            pendingDraft.current = null;
            persistDraft(value, replyTo, null);
            setSendError("Connection unavailable. Your draft is still here—try sending again when reconnected.");
            return;
          }
          setInFlightId(clientMessageId);
          setSendError(null);
        }}
      >
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            persistDraft(e.target.value, replyTo, pendingDraft.current);
            setSendError(null);
          }}
          placeholder="Message your partner…"
          maxLength={500}
          className="h-10 flex-1 rounded-full border border-input bg-background px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Chat message"
        />
        <button
          type="submit"
          disabled={!value.trim() || Boolean(inFlightId) || (connectionStatus != null && connectionStatus !== "open")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
          aria-label={inFlightId ? "Sending" : "Send"}
        >
          <Icon name={inFlightId ? "fa-spinner" : "fa-paper-plane"} className={inFlightId ? "fa-spin" : ""} />
        </button>
      </form>
      {inFlightId && <p role="status" className="px-4 pb-2 text-xs text-muted-foreground">Sending…</p>}
      {sendError && <p role="status" className="px-4 pb-2 text-xs text-live">{sendError}</p>}
    </div>
  );
}
