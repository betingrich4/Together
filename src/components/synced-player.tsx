import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./ui-bits";
import type { PlaybackState } from "@/lib/room-protocol";
import type { SubtitleTrack } from "@/lib/movies";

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
export interface NextEpisodeInfo {
  title: string;
  cover: string;
  season: number;
  episode: number;
}

// How long before the episode's true end the "Up next" card first becomes
// eligible to show.
const NEXT_UP_WINDOW_SECONDS = 90;
// Dismissing the card (the X button) only snoozes it — it reappears on its
// own after this long, same as a reminder, rather than staying gone for the
// rest of the episode. It still won't come back once the episode is
// actually about to end or has ended (nextFiredRef / onPlayNext already
// fired by then).
const DISMISS_SNOOZE_MS = 60_000;

export function SyncedPlayer({
  url,
  title,
  remoteState,
  onLocalChange,
  onClose,
  relatedVisible,
  onToggleRelated,
  nextEpisode,
  onPlayNext,
  onRetry,
  chatOverlay,
  subtitles = [],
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
  /** The episode that follows the one currently playing, if this is a TV
   * show and there is one to advance to — drives the Netflix-style "Up
   * next" card that appears near the end of playback. Omit/null for movies
   * (there's no "next episode" to advance to). */
  nextEpisode?: NextEpisodeInfo | null;
  /** Advance to `nextEpisode` — called both when the countdown reaches zero
   * and when the viewer taps "Play now". Whichever partner's player fires
   * this first drives both of you to the next episode, since it's just the
   * normal select-movie + start-watching room messages underneath. */
  onPlayNext?: () => void;
  /** Request a fresh signed playback URL after a transient stream failure. */
  onRetry?: () => void;
  subtitles?: SubtitleTrack[];
  /** Rendered inside this player's own shell (not as a page-level sibling)
   * so it stays part of the same subtree when the shell goes into the
   * browser's native Fullscreen mode, or into the fixed-position phone
   * landscape "immersive" layout — content outside that subtree gets
   * visually hidden by the browser in true fullscreen, which is why the
   * floating chat used to disappear on rotate. */
  chatOverlay?: ReactNode;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { failed } = useHlsSource(videoRef, url);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [selectedSubtitle, setSelectedSubtitle] = useState(-1);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const suppressUntilRef = useRef(0);
  const lastAppliedRemoteRef = useRef<PlaybackState | null>(null);
  const [showNextUp, setShowNextUp] = useState(false);
  // A dismiss just snoozes the card — storing "snoozed until" as a plain
  // ms-timestamp ref (not state) means the snooze check can run on every
  // `timeupdate` tick without re-subscribing the video event listeners
  // every time it changes, same pattern as the other "latest value" refs
  // below.
  const snoozedUntilRef = useRef(0);
  const nextFiredRef = useRef(false);
  // Read via refs inside the url-only video-wiring effect below, so the
  // "ended" listener always sees the latest nextEpisode/onPlayNext without
  // having to tear down and rebuild all the other video listeners whenever
  // either prop reference changes.
  const nextEpisodeRef = useRef(nextEpisode);
  const onPlayNextRef = useRef(onPlayNext);
  useEffect(() => {
    nextEpisodeRef.current = nextEpisode;
    onPlayNextRef.current = onPlayNext;
  });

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
    const handleTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      // Netflix-style "Up next" — surface it once we're within the final
      // stretch of a TV episode that actually has a follow-up (roughly
      // when the credits would start), same spirit as the
      // fullscreen/related-videos toggles: reachable without depending on
      // anything below the player. Movies (no nextEpisode) never trigger
      // this. The card's own countdown is derived straight from the
      // video's real remaining time (below, in render) rather than a
      // separate timer, so it starts ticking the instant the card appears
      // and always matches actual playback — including if the viewer
      // scrubs around while it's showing.
      const next = nextEpisodeRef.current;
      if (!next || nextFiredRef.current || !Number.isFinite(video.duration)) return;
      const remaining = video.duration - video.currentTime;
      const snoozed = Date.now() < snoozedUntilRef.current;
      if (snoozed) {
        if (showNextUp) setShowNextUp(false);
      } else if (remaining <= NEXT_UP_WINDOW_SECONDS) {
        setShowNextUp(true);
      }
      // Safety net: if we somehow reach the very end without "ended" firing
      // (some streams stall just shy of duration), advance anyway —
      // regardless of snooze, since the episode is genuinely over.
      if (remaining <= 0.25) {
        nextFiredRef.current = true;
        onPlayNextRef.current?.();
      }
    };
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
    const handleEnded = () => {
      // If the episode runs out before the countdown window even showed
      // (e.g. a short cold-open-less episode), jump straight to the next
      // one rather than leaving a dead paused frame.
      if (nextEpisodeRef.current && !nextFiredRef.current) {
        nextFiredRef.current = true;
        onPlayNextRef.current?.();
      }
    };
    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("durationchange", handleDurationChange);
    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("ended", handleEnded);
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
      video.removeEventListener("ended", handleEnded);
      clearInterval(heartbeat);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, showNextUp]);

  // A new `url` means a new episode/title loaded (including after the
  // viewer themself advanced via this same card) — reset the "up next"
  // bookkeeping so it can fire again for the episode that just started.
  useEffect(() => {
    setShowNextUp(false);
    snoozedUntilRef.current = 0;
    nextFiredRef.current = false;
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

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    const preferred = subtitles.findIndex((track) => track.isDefault);
    setSelectedSubtitle(preferred);
  }, [url, subtitles]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const applySubtitleMode = () => {
      Array.from(video.textTracks).forEach((track, index) => {
        track.mode = index === selectedSubtitle ? "showing" : "disabled";
      });
    };
    applySubtitleMode();
    video.textTracks.addEventListener("addtrack", applySubtitleMode);
    return () => video.textTracks.removeEventListener("addtrack", applySubtitleMode);
  }, [selectedSubtitle, subtitles, url]);

  useEffect(() => {
    function handleKeyboard(e: KeyboardEvent) {
      const target = e.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /INPUT|TEXTAREA|SELECT|BUTTON|A/.test(target.tagName))) return;
      if (e.key === " ") {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleSkip(-10);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleSkip(10);
      } else if (e.key.toLowerCase() === "m") {
        setMuted((value) => !value);
      } else if (e.key.toLowerCase() === "f") {
        toggleFullscreen();
      }
    }
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function togglePictureInPicture() {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      // Browser or media state does not currently permit picture-in-picture.
    }
  }

  if (failed)
    return (
      <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 rounded-lg bg-black p-6 text-center sm:rounded-2xl">
        <Icon name="fa-triangle-exclamation" className="text-2xl text-muted-foreground" />
        <p className="text-sm text-muted-foreground">This movie could not be played right now.</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              <Icon name="fa-rotate-right" /> Retry stream
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20"
            >
              <Icon name="fa-arrow-left" /> Back
            </button>
          )}
        </div>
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
      <video ref={videoRef} aria-label={title} autoPlay playsInline className="h-full w-full" onClick={handlePlayPause}>
        {subtitles.map((track, index) => (
          <track
            key={`${track.language}-${track.url}`}
            kind="subtitles"
            src={track.url}
            srcLang={track.language}
            label={track.label}
            default={index === selectedSubtitle}
          />
        ))}
      </video>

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
        <div className="flex items-center gap-2 sm:gap-3">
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
          <button
            type="button"
            onClick={() => setMuted((value) => !value)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/10"
            aria-label={muted ? "Unmute" : "Mute"}
            title={muted ? "Unmute (M)" : "Mute (M)"}
          >
            <Icon name={muted || volume === 0 ? "fa-volume-xmark" : volume < 0.5 ? "fa-volume-low" : "fa-volume-high"} />
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={muted ? 0 : volume}
            onChange={(e) => {
              const nextVolume = Number(e.target.value);
              setVolume(nextVolume);
              setMuted(nextVolume === 0);
            }}
            className="hidden w-16 accent-white sm:block"
            aria-label="Volume"
          />
          {subtitles.length > 0 && (
            <label className="flex items-center gap-1 text-white" title="Subtitles">
              <span className="text-[10px] font-bold">CC</span>
              <select
                value={selectedSubtitle}
                onChange={(e) => setSelectedSubtitle(Number(e.target.value))}
                className="max-w-24 rounded bg-black/60 px-1.5 py-1 text-xs text-white"
                aria-label="Subtitles"
              >
                <option value={-1}>Off</option>
                {subtitles.map((track, index) => (
                  <option key={`${track.language}-${track.url}`} value={index}>{track.label}</option>
                ))}
              </select>
            </label>
          )}
          {typeof document !== "undefined" && document.pictureInPictureEnabled && (
            <button
              type="button"
              onClick={() => void togglePictureInPicture()}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-white transition hover:bg-white/10 sm:inline-flex"
              aria-label="Picture in picture"
              title="Picture in picture"
            >
              <Icon name="fa-clone" />
            </button>
          )}
        </div>
      </div>

      {showNextUp && nextEpisode && (
        // Anchored above the floating-chat bubble (also bottom-right) so
        // the two never overlap when both happen to be visible at once.
        <div className="absolute bottom-20 right-4 z-40 w-[min(90vw,320px)] overflow-hidden rounded-xl bg-[#121212] shadow-2xl ring-1 ring-white/10 sm:bottom-24 sm:right-6">
          <div className="flex gap-3 p-3">
            <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-md bg-black">
              {nextEpisode.cover ? (
                <img src={nextEpisode.cover} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Icon name="fa-tv" className="text-muted-foreground" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">
                Up next · {formatTime(Math.max(0, duration - currentTime))} left
              </p>
              <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-white">{nextEpisode.title}</p>
              <p className="text-xs text-white/60">
                Season {nextEpisode.season} · Episode {nextEpisode.episode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                snoozedUntilRef.current = Date.now() + DISMISS_SNOOZE_MS;
                setShowNextUp(false);
              }}
              className="h-6 w-6 shrink-0 self-start rounded-full text-white/50 transition hover:bg-white/10 hover:text-white"
              aria-label="Dismiss"
              title="Dismiss for a minute"
            >
              <Icon name="fa-xmark" className="text-sm" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              nextFiredRef.current = true;
              onPlayNextRef.current?.();
            }}
            className="flex w-full items-center justify-center gap-2 bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            <Icon name="fa-play" />
            Play now
          </button>
        </div>
      )}

      {chatOverlay}
    </div>
  );
}
