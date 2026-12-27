import { useEffect, useRef, useState } from "react";
import { Icon } from "./ui-bits";
import { RoomChat } from "./room-chat";
import type { BrowsingItem, ChatEntry, ChatReplyPreview } from "@/lib/room-protocol";

/**
 * A chat bubble pinned to the corner of the screen, always reachable
 * without scrolling the page — the whole point is that while a movie is
 * playing (chat sits below a tall player + related-videos section) you'd
 * otherwise have to scroll down just to say something. Tap to expand a
 * compact chat panel over the content; tap again (or the X) to collapse it
 * back out of the way. New messages while collapsed bump an unread badge,
 * never pop the panel open or steal focus on their own.
 */
export function FloatingChat({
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
}) {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const lastSeenCountRef = useRef(chat.length);

  useEffect(() => {
    if (chat.length > lastSeenCountRef.current) {
      if (open) {
        lastSeenCountRef.current = chat.length;
      } else {
        setUnread((n) => n + (chat.length - lastSeenCountRef.current));
        lastSeenCountRef.current = chat.length;
      }
    }
  }, [chat.length, open]);

  return (
    <div className="floating-chat-root pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
      <div
        aria-hidden={!open}
        className={`pointer-events-auto h-[70vh] max-h-[520px] w-[92vw] max-w-sm overflow-hidden rounded-2xl shadow-2xl sm:w-96 ${open ? "" : "hidden"}`}
      >
        <RoomChat
          chat={chat}
          youId={youId}
          peerName={peerName}
          peerOnline={peerOnline}
          partnerBrowsing={partnerBrowsing}
          chatAcceptedId={chatAcceptedId}
          chatError={chatError}
          connectionStatus={connectionStatus}
          draftStorageKey={draftStorageKey}
          onSend={onSend}
          compact
        />
      </div>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) {
            setUnread(0);
            lastSeenCountRef.current = chat.length;
          }
        }}
        aria-label={open ? "Close chat" : "Open chat"}
        className="pointer-events-auto relative flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl transition hover:bg-primary/90"
      >
        <Icon name={open ? "fa-xmark" : "fa-comments"} className="text-xl" />
        {!open && unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-live px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
    </div>
  );
}
