import { useEffect, useRef } from 'react';

interface YTPlayerInstance {
  loadVideoById(videoId: string): void;
  cueVideoById(videoId: string): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (window.YT) resolve(window.YT);
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    document.head.appendChild(tag);
  });
  return apiPromise;
}

export interface PlayerHandle {
  play: () => void;
  pause: () => void;
  seekTo: (sec: number) => void;
  setVolume: (vol: number) => void;
  getTime: () => number | null;
  isPlayingNow: () => boolean;
}

interface YouTubePlayerProps {
  videoId: string | null;
  volume: number;
  autoPlay: boolean;
  onReady: (handle: PlayerHandle) => void;
  onStateChange: (playing: boolean) => void;
  onProgress: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onError: (code: number) => void;
}

export function YouTubePlayer({
  videoId,
  volume,
  autoPlay,
  onReady,
  onStateChange,
  onProgress,
  onEnded,
  onError,
}: YouTubePlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const loadedIdRef = useRef<string | null>(null);
  const switchingUntilRef = useRef(0);
  const lastProgressRef = useRef({ cur: -1, dur: -1 });

  const latestPropsRef = useRef({ videoId, volume, autoPlay });
  latestPropsRef.current = { videoId, volume, autoPlay };

  const callbacksRef = useRef({ onReady, onStateChange, onProgress, onEnded, onError });
  callbacksRef.current = { onReady, onStateChange, onProgress, onEnded, onError };

  const hasVideo = Boolean(videoId);

  useEffect(() => {
    if (!hasVideo) return;
    let cancelled = false;
    let pollTimer: number | null = null;
    const initialVideoId = latestPropsRef.current.videoId;
    if (!initialVideoId) return;

    loadYouTubeIframeApi().then((YT) => {
      if (cancelled || !hostRef.current) return;
      const mount = document.createElement('div');
      hostRef.current.innerHTML = '';
      hostRef.current.appendChild(mount);

      const player = new YT.Player(mount, {
        height: '180',
        width: '320',
        videoId: initialVideoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            readyRef.current = true;
            const latest = latestPropsRef.current;
            loadedIdRef.current = initialVideoId;
            e.target.setVolume(Math.max(0, Math.min(100, Math.round(latest.volume))));
            if (latest.videoId && latest.videoId !== initialVideoId) {
              loadedIdRef.current = latest.videoId;
              switchingUntilRef.current = performance.now() + 1200;
              if (latest.autoPlay) {
                e.target.loadVideoById(latest.videoId);
              } else {
                e.target.cueVideoById(latest.videoId);
              }
            } else if (latest.autoPlay) {
              e.target.playVideo();
            }
            callbacksRef.current.onReady({
              play: () => e.target.playVideo(),
              pause: () => e.target.pauseVideo(),
              seekTo: (sec) => {
                const target = Math.max(0, sec);
                lastProgressRef.current.cur = target;
                e.target.seekTo(target, true);
                callbacksRef.current.onProgress(target, Math.max(0, lastProgressRef.current.dur));
              },
              setVolume: (v) => e.target.setVolume(Math.max(0, Math.min(100, Math.round(v)))),
              getTime: () => {
                if (!readyRef.current || performance.now() < switchingUntilRef.current) {
                  return null;
                }
                try {
                  const st = e.target.getPlayerState?.();
                  if (st !== 1 && st !== 2 && st !== 3) return null;
                  const t = e.target.getCurrentTime?.();
                  return Number.isFinite(t) ? t : null;
                } catch {
                  return null;
                }
              },
              isPlayingNow: () => {
                try {
                  return e.target.getPlayerState?.() === 1;
                } catch {
                  return false;
                }
              },
            });
          },
          onStateChange: (e) => {
            if (cancelled) return;
            if (e.data === 1) {
              switchingUntilRef.current = 0;
              callbacksRef.current.onStateChange(true);
            } else if (e.data === 2 || e.data === 3 || e.data === 5 || e.data === -1) {
              callbacksRef.current.onStateChange(false);
            } else if (e.data === 0) {
              callbacksRef.current.onStateChange(false);
              callbacksRef.current.onEnded();
            }
          },
          onError: (e) => {
            if (!cancelled) callbacksRef.current.onError(e.data);
          },
        },
      });

      playerRef.current = player;
      const iframe = hostRef.current?.querySelector('iframe');
      if (iframe) {
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      }

      pollTimer = window.setInterval(() => {
        if (!readyRef.current || !playerRef.current) return;
        if (performance.now() < switchingUntilRef.current) return;
        try {
          const cur = playerRef.current.getCurrentTime?.() ?? 0;
          const dur = playerRef.current.getDuration?.() ?? 0;
          if (!Number.isFinite(cur) || !Number.isFinite(dur)) return;
          const prev = lastProgressRef.current;
          if (Math.abs(cur - prev.cur) >= 0.1 || Math.abs(dur - prev.dur) >= 0.5) {
            lastProgressRef.current = { cur, dur };
            callbacksRef.current.onProgress(cur, dur);
          }
        } catch {
          // Ignore transient iframe bridge reads
        }
      }, 100);
    });

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      readyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore teardown race
      }
      playerRef.current = null;
    };
  }, [hasVideo]);

  // Load new video when track changes
  useEffect(() => {
    if (!readyRef.current || !playerRef.current || !videoId) return;
    if (loadedIdRef.current === videoId) return;
    loadedIdRef.current = videoId;
    switchingUntilRef.current = performance.now() + 1200;
    lastProgressRef.current = { cur: 0, dur: 0 };
    if (autoPlay) {
      playerRef.current.loadVideoById(videoId);
    } else {
      playerRef.current.cueVideoById(videoId);
    }
  }, [videoId, autoPlay]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current) return;
    playerRef.current.setVolume(Math.max(0, Math.min(100, Math.round(volume))));
  }, [volume]);

  // Kept visually hidden at 200x200 (meets YouTube IFrame minimum player size without display:none)
  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        width: 200,
        height: 200,
        opacity: 0.001,
        pointerEvents: 'none',
        bottom: 0,
        right: 0,
        overflow: 'hidden',
        zIndex: -1,
      }}
    />
  );
}
