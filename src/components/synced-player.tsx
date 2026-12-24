import { useEffect, useRef, useState } from "react";
import { Icon } from "./ui-bits";
import type { PlaybackState } from "@/lib/room-protocol";

/** Shared HLS/MP4 attach logic. Every URL here is our own same-origin
 * /api/stream proxy — playback never leaves this site. */
function useHlsSource(videoRef: React.RefObject<HTMLVideoElement | null>, url: string | null) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    setFailed(false);
    if (!video || !url) return;
    let hls: import("hls.js").default | null = null;
    let cancelled = false;
    const mediaType = new URL(url, window.location.href).searchParams.get("type");

    if (mediaType !== "hls") {
      const handleNativeError = () => {
        if (!cancelled) setFailed(true);
      };
      video.addEventListener("error", handleNativeError);
      video.src = url;
      return () => {
        cancelled = true;
        video.removeEventListener("error", handleNativeError);
      };
    }

    // Prefer hls.js (via Media Source Extensions) whenever it's actually
    // supported, and only fall back to assigning `url` as a native <video>
    // src when it isn't. Checking `video.canPlayType(...)` *first* (the
    // more common pattern) is unreliable here: some Chromium builds report
    // "maybe" for `application/vnd.apple.mpegurl` without truly supporting
    // it, so the browser attempts "native" playback, silently fails to
    // actually demux the stream, and throws `MEDIA_ERR_SRC_NOT_SUPPORTED`
    // (confirmed happening in testing) — even though hls.js would have
    // played the exact same URL fine via MSE a moment later.
    import("hls.js").then(({ default: Hls }) => {
      if (cancelled) return;
      if (Hls.isSupported()) {
        hls = new Hls({ maxBufferLength: 30 });
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal) setFailed(true);
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
      } else {
        setFailed(true);
      }
    });
    return () => {
      cancelled = true;
      hls?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return { failed, setFailed };
}

const DRIFT_TOLERANCE_SECONDS = 1.5;

/**
 * Two-way synced player: applies playback state that arrives from the
 * Durable Object (peer's play/pause/seek), and reports the local viewer's
 * own play/pause/seek back out via onLocalChange so the room can broadcast
 * it. A short `suppressRef` window stops our own remote-applied seeks from
 * re-triggering another outgoing broadcast ("echo").
 */
export function SyncedPlayer({
  url,
  title,
  remoteState,
  onLocalChange,
  onClose,
  relatedVisible,
  onToggleRelated,
}: {
  url: string | null;
  title: string;
  remoteState: PlaybackState | null;
  onLocalChange: (playing: boolean, positionSeconds: number, durationSeconds?: number) => void;
  onClose?: () => void;
  /** Whether the "related videos" / "choose another video" row below the
   * player is currently shown. Surfaced as a button inside the player's own
   * control bar (not just below it) so it stays reachable even when the
   * player fills the whole screen in phone landscape, where everything
   * below it is off-screen. */
  relatedVisible?: boolean;
  onToggleRelated?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { failed } = useHlsSource(videoRef, url);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const suppressUntilRef = useRef(0);
  const lastAppliedRemoteRef = useRef<PlaybackState | null>(null);

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds)) return "0:00";
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return h > 0
      ? `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
      : `${m}:${s.toString().padStart(2, "0")}`;
  };

  const revealControls = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) setShowControls(false);
    }, 3000);
  };

  const reportLocal = () => {
    const video = videoRef.current;
    if (!video || Date.now() < suppressUntilRef.current) return;
    onLocalChange(!video.paused, video.currentTime, Number.isFinite(video.duration) ? video.duration : undefined);
  };

  const handlePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play();
    else video.pause();
    revealControls();
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = Number.parseFloat(e.target.value);
    if (videoRef.current && Number.isFinite(time)) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
      reportLocal();
    }
  };

  const handleSkip = (seconds: number) => {
    const video = videoRef.current;
    if (video) video.currentTime = Math.max(0, video.currentTime + seconds);
    revealControls();
    reportLocal();
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  // Local video element event wiring.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const handleTimeUpdate = () => setCurrentTime(video.currentTime);
    const handleLoadedMetadata = () => setDuration(video.duration);
    const handleDurationChange = () => setDuration(video.duration);
    const handlePlay = () => {
      setPlaying(true);
      reportLocal();
    };
    const handlePause = () => {
      setPlaying(false);
      reportLocal();
    };
    const handleSeeked = () => reportLocal();
    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("durationchange", handleDurationChange);
    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("seeked", handleSeeked);
    // A periodic heartbeat (independent of play/pause/seek events) keeps the
    // server's watch-history position roughly fresh even during long
    // uninterrupted playback, so closing the tab mid-movie still resumes
    // close to where you actually were, not just at the last pause/seek.
    const heartbeat = setInterval(() => {
      if (!video.paused) reportLocal();
    }, 15_000);
    return () => {
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("durationchange", handleDurationChange);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("seeked", handleSeeked);
      clearInterval(heartbeat);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // Apply incoming remote state (from the partner, relayed by the Room DO).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !remoteState) return;
    if (lastAppliedRemoteRef.current === remoteState) return;
    lastAppliedRemoteRef.current = remoteState;

    const elapsedSinceUpdate = remoteState.playing ? (Date.now() - remoteState.updatedAt) / 1000 : 0;
    const targetPosition = remoteState.positionSeconds + elapsedSinceUpdate;

    suppressUntilRef.current = Date.now() + 500;
    if (Math.abs(video.currentTime - targetPosition) > DRIFT_TOLERANCE_SECONDS) {
      video.currentTime = Math.max(0, targetPosition);
    }
    if (remoteState.playing && video.paused) void video.play();
    else if (!remoteState.playing && !video.paused) video.pause();
  }, [remoteState]);

  useEffect(() => {
    const handleFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  if (failed)
    return (
      <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-lg bg-black p-6 text-center sm:rounded-2xl">
        <Icon name="fa-triangle-exclamation" className="text-2xl text-muted-foreground" />
        <p className="text-sm text-muted-foreground">This movie could not be played right now.</p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="mt-1 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            <Icon name="fa-arrow-left" />
            Back
          </button>
        )}
      </div>
    );

  const progressPct = duration ? (currentTime / duration) * 100 : 0;
  const controlsVisible = showControls || !playing;

  return (
    <div
      ref={containerRef}
      className="player-shell group relative aspect-video w-full overflow-hidden bg-black sm:rounded-2xl"
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      onMouseLeave={() => {
        if (videoRef.current && !videoRef.current.paused) setShowControls(false);
      }}
    >
      <video ref={videoRef} aria-label={title} autoPlay playsInline className="h-full w-full" onClick={handlePlayPause} />

      <div
        className={`absolute inset-x-0 top-0 z-40 flex items-start justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 transition-opacity duration-300 sm:p-4 ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <p className="min-w-0 truncate text-sm font-semibold text-white drop-shadow">{title}</p>
        <div className="flex shrink-0 items-center gap-1.5">
          {onToggleRelated && (
            <button
              type="button"
              onClick={onToggleRelated}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
              aria-label={relatedVisible ? "Hide suggestions" : "Show suggestions"}
              title={relatedVisible ? "Hide suggestions" : "Show suggestions"}
            >
              <Icon name={relatedVisible ? "fa-eye-slash" : "fa-eye"} />
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          >
            <Icon name={isFullscreen ? "fa-compress" : "fa-expand"} />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
              aria-label="Close"
            >
              <Icon name="fa-xmark" className="text-lg" />
            </button>
          )}
        </div>
      </div>

      <div
        className={`absolute inset-0 flex items-center justify-center gap-5 transition-opacity duration-300 sm:gap-8 ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <button
          type="button"
          onClick={() => handleSkip(-10)}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/60 sm:h-16 sm:w-16"
          aria-label="Rewind 10 seconds"
        >
          <div className="text-center">
            <Icon name="fa-rotate-left" className="mb-0.5 text-lg sm:text-2xl" />
            <span className="block text-[10px] font-bold sm:text-xs">10</span>
          </div>
        </button>
        <button
          type="button"
          onClick={handlePlayPause}
          className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition hover:bg-primary/90 sm:h-20 sm:w-20"
          aria-label={playing ? "Pause" : "Play"}
        >
          <Icon name={playing ? "fa-pause" : "fa-play"} className="text-2xl sm:text-3xl" style={{ marginLeft: !playing ? "4px" : "0" }} />
        </button>
        <button
          type="button"
          onClick={() => handleSkip(10)}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-black/40 text-white transition hover:bg-black/60 sm:h-16 sm:w-16"
          aria-label="Forward 10 seconds"
        >
          <div className="text-center">
            <Icon name="fa-rotate-right" className="mb-0.5 text-lg sm:text-2xl" />
            <span className="block text-[10px] font-bold sm:text-xs">10</span>
          </div>
        </button>
      </div>

      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/60 to-transparent p-3 transition-opacity duration-300 sm:p-4 ${controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <div className="flex items-center gap-3">
          <div className="group/progress relative h-1 flex-1 cursor-pointer rounded-full bg-white/20">
            <input
              type="range"
              min="0"
              max={duration || 0}
              value={currentTime}
              onChange={handleSeek}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label="Progress"
            />
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progressPct}%` }} />
            <div
              className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-primary opacity-0 transition group-hover/progress:opacity-100"
              style={{ left: `${progressPct}%` }}
            />
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs text-white">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>
      </div>
    </div>
  );
}
