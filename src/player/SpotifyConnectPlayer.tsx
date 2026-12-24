import { useEffect, useRef } from 'react';
import type { Track } from '../types';
import type { PlayerHandle } from './YouTubePlayer';

interface SpotifyPlayerResponse {
  active: boolean;
  isPlaying: boolean;
  progressSec: number;
  durationSec: number;
  volumePercent: number | null;
  device: { id: string; name: string; type: string; isActive: boolean } | null;
  track: Track | null;
}

interface SpotifyControlResponse {
  mode: 'connect' | 'fallback';
  reason?: 'no_active_device' | 'premium_required' | 'unavailable';
  deviceName?: string;
}

interface SpotifyConnectPlayerProps {
  active: boolean;
  track: Track | null;
  volume: number;
  autoPlay: boolean;
  onReady: (handle: PlayerHandle) => void;
  onStateChange: (playing: boolean) => void;
  onProgress: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onDeviceChange: (deviceName: string | null) => void;
  onFallbackNeeded: (track: Track, reason?: string) => void;
}

/**
 * Headless Spotify Connect playback controller matching YouTubePlayer's PlayerHandle API.
 * Polls `/api/spotify/player` and interpolates playback time at 60 FPS for smooth lyrics & rim sync.
 */
export function SpotifyConnectPlayer({
  active,
  track,
  volume,
  autoPlay,
  onReady,
  onStateChange,
  onProgress,
  onEnded,
  onDeviceChange,
  onFallbackNeeded,
}: SpotifyConnectPlayerProps) {
  const syncAnchorRef = useRef<{
    baseSec: number;
    atPerfMs: number;
    playing: boolean;
    durationSec: number;
  }>({ baseSec: 0, atPerfMs: 0, playing: false, durationSec: 0 });

  const loadedTrackIdRef = useRef<string | null>(null);
  const endedFiredForRef = useRef<string | null>(null);
  const lastVolumeSentRef = useRef<number>(-1);
  const latestRef = useRef({ track, volume, autoPlay, active });
  latestRef.current = { track, volume, autoPlay, active };

  const callbacksRef = useRef({
    onReady,
    onStateChange,
    onProgress,
    onEnded,
    onDeviceChange,
    onFallbackNeeded,
  });
  callbacksRef.current = {
    onReady,
    onStateChange,
    onProgress,
    onEnded,
    onDeviceChange,
    onFallbackNeeded,
  };

  const getInterpolatedTime = (): number | null => {
    const anchor = syncAnchorRef.current;
    if (anchor.atPerfMs === 0) return null;
    const elapsed = anchor.playing ? (performance.now() - anchor.atPerfMs) / 1000 : 0;
    const est = Math.max(0, anchor.baseSec + elapsed);
    return anchor.durationSec > 0 ? Math.min(anchor.durationSec, est) : est;
  };

  // Expose PlayerHandle whenever Spotify Connect engine is active
  useEffect(() => {
    if (!active) return;

    const handle: PlayerHandle = {
      play: () => {
        const cur = latestRef.current.track;
        const pos = getInterpolatedTime() ?? 0;
        syncAnchorRef.current = {
          ...syncAnchorRef.current,
          baseSec: pos,
          atPerfMs: performance.now(),
          playing: true,
        };
        callbacksRef.current.onStateChange(true);
        void fetch('/api/spotify/player/play', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            cur?.uri && loadedTrackIdRef.current !== cur.id
              ? { uris: [cur.uri], positionMs: Math.round(pos * 1000) }
              : {}
          ),
        })
          .then((r) => r.json())
          .then((res: SpotifyControlResponse) => {
            if (res.mode === 'fallback' && cur) {
              callbacksRef.current.onFallbackNeeded(cur, res.reason);
            } else if (res.deviceName) {
              callbacksRef.current.onDeviceChange(res.deviceName);
            }
          })
          .catch(() => {
            if (cur) callbacksRef.current.onFallbackNeeded(cur, 'unavailable');
          });
      },
      pause: () => {
        const pos = getInterpolatedTime() ?? syncAnchorRef.current.baseSec;
        syncAnchorRef.current = {
          ...syncAnchorRef.current,
          baseSec: pos,
          atPerfMs: performance.now(),
          playing: false,
        };
        callbacksRef.current.onStateChange(false);
        void fetch('/api/spotify/player/pause', { method: 'POST' }).catch(() => {
          // Ignore transient pause failure
        });
      },
      seekTo: (sec: number) => {
        const target = Math.max(0, sec);
        syncAnchorRef.current = {
          ...syncAnchorRef.current,
          baseSec: target,
          atPerfMs: performance.now(),
        };
        callbacksRef.current.onProgress(target, syncAnchorRef.current.durationSec);
        void fetch('/api/spotify/player/seek', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ positionSec: target }),
        }).catch(() => {
          // Ignore transient seek failure
        });
      },
      setVolume: (vol: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(vol)));
        lastVolumeSentRef.current = clamped;
        void fetch('/api/spotify/player/volume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ volumePercent: clamped }),
        }).catch(() => {
          // Some Spotify Connect devices disallow remote volume control
        });
      },
      getTime: getInterpolatedTime,
      isPlayingNow: () => syncAnchorRef.current.playing,
    };

    callbacksRef.current.onReady(handle);
  }, [active]);

  // Trigger Spotify Connect playback when a new Spotify track is selected
  useEffect(() => {
    if (!active || !track?.uri) {
      loadedTrackIdRef.current = null;
      return;
    }
    if (loadedTrackIdRef.current === track.id) return;
    loadedTrackIdRef.current = track.id;
    endedFiredForRef.current = null;
    syncAnchorRef.current = {
      baseSec: 0,
      atPerfMs: performance.now(),
      playing: autoPlay,
      durationSec: track.duration || 0,
    };

    if (!autoPlay) return;

    let cancelled = false;
    void fetch('/api/spotify/player/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: [track.uri], positionMs: 0 }),
    })
      .then((r) => r.json())
      .then((res: SpotifyControlResponse) => {
        if (cancelled) return;
        if (res.mode === 'fallback') {
          callbacksRef.current.onFallbackNeeded(track, res.reason);
          return;
        }
        callbacksRef.current.onDeviceChange(res.deviceName ?? null);
        callbacksRef.current.onStateChange(true);
      })
      .catch(() => {
        if (!cancelled) callbacksRef.current.onFallbackNeeded(track, 'unavailable');
      });

    return () => {
      cancelled = true;
    };
  }, [active, track, autoPlay]);

  // Debounced volume sync to Spotify Connect
  useEffect(() => {
    if (!active) return;
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    if (lastVolumeSentRef.current === clamped) return;
    const timer = window.setTimeout(() => {
      lastVolumeSentRef.current = clamped;
      void fetch('/api/spotify/player/volume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ volumePercent: clamped }),
      }).catch(() => {
        // Ignore devices without volume control
      });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [active, volume]);

  // Poll Spotify Connect state + smooth UI progress ticks
  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const pollRemote = async () => {
      try {
        const res = await fetch('/api/spotify/player');
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as SpotifyPlayerResponse;
        if (cancelled) return;
        callbacksRef.current.onDeviceChange(data.device?.name ?? null);
        const curTrack = latestRef.current.track;
        if (!data.active || !curTrack) return;

        // Detect natural end of the currently loaded Spotify track
        if (
          data.track &&
          data.track.id === curTrack.id &&
          !data.isPlaying &&
          syncAnchorRef.current.playing &&
          data.durationSec > 5 &&
          data.progressSec >= data.durationSec - 1.5 &&
          endedFiredForRef.current !== curTrack.id
        ) {
          endedFiredForRef.current = curTrack.id;
          syncAnchorRef.current.playing = false;
          callbacksRef.current.onStateChange(false);
          callbacksRef.current.onEnded();
          return;
        }

        if (!data.track || data.track.id === curTrack.id) {
          const dur = data.durationSec || curTrack.duration || 0;
          syncAnchorRef.current = {
            baseSec: data.progressSec,
            atPerfMs: performance.now(),
            playing: data.isPlaying,
            durationSec: dur,
          };
          callbacksRef.current.onStateChange(data.isPlaying);
          callbacksRef.current.onProgress(data.progressSec, dur);
        }
      } catch {
        // Keep interpolating locally on transient poll hiccups
      }
    };

    const pollId = window.setInterval(() => {
      void pollRemote();
    }, 1800);

    const tickId = window.setInterval(() => {
      const anchor = syncAnchorRef.current;
      if (!anchor.playing || anchor.atPerfMs === 0) return;
      const t = getInterpolatedTime();
      if (t === null) return;
      callbacksRef.current.onProgress(t, anchor.durationSec);
      if (
        anchor.durationSec > 5 &&
        t >= anchor.durationSec - 0.15 &&
        latestRef.current.track &&
        endedFiredForRef.current !== latestRef.current.track.id
      ) {
        endedFiredForRef.current = latestRef.current.track.id;
        syncAnchorRef.current.playing = false;
        callbacksRef.current.onStateChange(false);
        callbacksRef.current.onEnded();
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [active]);

  return null;
}
