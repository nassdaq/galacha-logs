/**
 * HLS video player for pre-rendered session replays.
 *
 * Drops in wherever the rrweb Replayer canvas used to live. Falls back to
 * native HLS playback on Safari; everywhere else uses hls.js (dynamic import).
 */
"use client";

import { useEffect, useRef } from "react";

interface Props {
  // Relative URL of the .m3u8 manifest — already proxied through
  // /api/v1/sessions/:id/replay/index.m3u8.
  src: string;
  className?: string;
  autoPlay?: boolean;
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onReady?: () => void;
  onEnded?: () => void;
}

export default function HlsReplayView({
  src,
  className,
  autoPlay = false,
  onTimeUpdate,
  onReady,
  onEnded,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<{ destroy: () => void } | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;

    async function attach() {
      if (!video) return;
      // Native HLS (Safari).
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src;
        return;
      }
      // Everywhere else: hls.js lazy import to keep first-load bundle small.
      const HlsMod = (await import("hls.js")).default;
      if (cancelled) return;
      if (!HlsMod.isSupported()) {
        video.src = src; // best-effort
        return;
      }
      const hls = new HlsMod({ lowLatencyMode: false });
      hls.loadSource(src);
      hls.attachMedia(video);
      hlsRef.current = hls;
    }

    attach();

    const handleTime = () =>
      onTimeUpdate?.(video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
    const handleReady = () => onReady?.();
    const handleEnded = () => onEnded?.();

    video.addEventListener("timeupdate", handleTime);
    video.addEventListener("loadedmetadata", handleReady);
    video.addEventListener("ended", handleEnded);

    return () => {
      cancelled = true;
      video.removeEventListener("timeupdate", handleTime);
      video.removeEventListener("loadedmetadata", handleReady);
      video.removeEventListener("ended", handleEnded);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [src, onTimeUpdate, onReady, onEnded]);

  return (
    <video
      ref={videoRef}
      className={className}
      controls
      playsInline
      autoPlay={autoPlay}
      preload="metadata"
      style={{ width: "100%", height: "100%", background: "#000", objectFit: "contain" }}
    />
  );
}
