import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type { LyricsResult, Track } from '../types';
import { findActiveLineIndex, parseLrc } from '../lyrics/lrcParser';
import { MotionArtworkView } from './MotionArtworkView';
import { GlassCircleButton } from './glass/GlassCircleButton';
import { GlassHoverSlider } from './glass/GlassHoverSlider';

interface LyricsPanelProps {
  open: boolean;
  loading: boolean;
  lyrics: LyricsResult | null;
  track: Track;
  artworkUrl: string;
  motionUrl: string | null;
  motionEnabled: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  syncOffset: number;
  videoRef?: MutableRefObject<HTMLVideoElement | null>;
  onMotionReadyChange?: (ready: boolean) => void;
  onTogglePlay: () => void;
  onStepTrack: (delta: number) => void;
  onNudge: (deltaSec: number) => void;
  onResetSync: () => void;
  onSeek: (sec: number) => void;
  onClose: () => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function LyricsPanel({
  open,
  loading,
  lyrics,
  track,
  artworkUrl,
  motionUrl,
  motionEnabled,
  isPlaying,
  currentTime,
  duration,
  syncOffset,
  videoRef,
  onMotionReadyChange,
  onTogglePlay,
  onStepTrack,
  onNudge,
  onResetSync,
  onSeek,
  onClose,
}: LyricsPanelProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  // Smooth 60 FPS interpolated playback clock anchored to YouTube player ticks
  const anchorRef = useRef({ baseTime: currentTime, atMs: performance.now() });
  const [smoothTime, setSmoothTime] = useState(currentTime);

  useEffect(() => {
    anchorRef.current = { baseTime: currentTime, atMs: performance.now() };
    setSmoothTime(currentTime);
  }, [currentTime, track.id]);

  useEffect(() => {
    if (!open || !isPlaying) return;
    let rafId = 0;
    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      const elapsed = Math.min(0.35, Math.max(0, (nowMs - anchorRef.current.atMs) / 1000));
      setSmoothTime(anchorRef.current.baseTime + elapsed);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, isPlaying]);

  const parsedLines = useMemo(
    () => (lyrics?.syncedLyrics ? parseLrc(lyrics.syncedLyrics) : []),
    [lyrics?.syncedLyrics]
  );

  const activeIdx = useMemo(
    () => findActiveLineIndex(parsedLines, smoothTime, syncOffset),
    [parsedLines, smoothTime, syncOffset]
  );

  useEffect(() => {
    if (!open || activeIdx < 0) {
      wasOpenRef.current = open;
      return;
    }
    const behavior = wasOpenRef.current ? 'smooth' : 'auto';
    wasOpenRef.current = true;
    activeRef.current?.scrollIntoView({ behavior, block: 'center' });
  }, [activeIdx, open]);

  if (!open) return null;

  const effectiveDuration = duration || track.duration || 1;
  const hasActiveLine = activeIdx >= 0;
  const durationDelta =
    lyrics?.trackDuration && duration > 0 ? Math.round(duration - lyrics.trackDuration) : 0;
  const hasDurationMismatch = Math.abs(durationDelta) >= 8;

  return (
    <section className="lyrics-stage" aria-label="Synced Lyrics">
      <GlassCircleButton
        size="sm"
        variant="glass"
        className="lyrics-close-btn"
        onClick={onClose}
        title="Back to Dashboard (Esc)"
        aria-label="Exit lyrics view"
      >
        <X size={18} />
      </GlassCircleButton>

      <div className="lyrics-cover-col">
        <div className="mac-art-bezel lyrics-bezel">
          <div className="mac-art-inner">
            <MotionArtworkView
              artworkUrl={artworkUrl}
              motionUrl={motionUrl}
              motionEnabled={motionEnabled}
              isPlaying={isPlaying}
              alt={`${track.title} cover`}
              videoRef={videoRef}
              onMotionReadyChange={onMotionReadyChange}
            />
          </div>
        </div>

        <div className="lyrics-track-info">
          <h2>{track.title}</h2>
          <p>{track.artist}</p>
        </div>

        <div className="lyrics-mini-timeline">
          <GlassHoverSlider
            value={Math.min(smoothTime, effectiveDuration)}
            min={0}
            max={effectiveDuration}
            step={0.5}
            ariaLabel="Seek track position"
            accentColor="rgba(255,255,255,0.88)"
            compact
            onChange={onSeek}
          />
          <div className="time-row">
            <span>{formatTime(smoothTime)}</span>
            <span>{formatTime(effectiveDuration)}</span>
          </div>
        </div>

        <div className="lyrics-mini-transport">
          <GlassCircleButton size="sm" variant="glass" onClick={() => onStepTrack(-1)} aria-label="Previous track">
            <SkipBack size={18} fill="currentColor" />
          </GlassCircleButton>
          <GlassCircleButton
            size="md"
            variant="glass"
            className="mac-play-circle"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" className="play-nudge" />}
          </GlassCircleButton>
          <GlassCircleButton size="sm" variant="glass" onClick={() => onStepTrack(1)} aria-label="Next track">
            <SkipForward size={18} fill="currentColor" />
          </GlassCircleButton>
        </div>

        <div className="lyric-sync-nudge glass-pill">
          <span className="sync-label">
            Sync {syncOffset === 0 ? '0.00s' : `${syncOffset > 0 ? '+' : ''}${syncOffset.toFixed(2)}s`}
          </span>
          <div className="sync-actions">
            <button
              type="button"
              className="nudge-btn"
              onClick={(e) => onNudge(e.shiftKey ? -1.0 : -0.25)}
              title="Lyrics earlier (-0.25s, Shift for -1s)"
              aria-label="Lyrics earlier"
            >
              <Minus size={12} />
            </button>
            <button
              type="button"
              className="nudge-btn"
              onClick={(e) => onNudge(e.shiftKey ? 1.0 : 0.25)}
              title="Lyrics later (+0.25s, Shift for +1s)"
              aria-label="Lyrics later"
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              className="nudge-btn"
              onClick={onResetSync}
              disabled={syncOffset === 0}
              title="Reset sync offset"
              aria-label="Reset sync offset"
            >
              <RotateCcw size={11} />
            </button>
          </div>
        </div>

        {hasDurationMismatch && (
          <p className="sync-mismatch-hint">
            Video is {durationDelta > 0 ? `+${durationDelta}s` : `${durationDelta}s`} vs studio track. Hold Shift + nudge to align intro.
          </p>
        )}
      </div>

      <div className="lyrics-viewport-col">
        <div className="lyrics-stage-scroll">
          {loading && <p className="lyrics-stage-status">Finding lyrics…</p>}

          {!loading && lyrics?.instrumental && (
            <div className="lyrics-stage-status">
              <div className="instrumental-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
              <p>Instrumental</p>
            </div>
          )}

          {!loading && !lyrics?.instrumental && parsedLines.length > 0 && (
            <div className="lyrics-stage-lines">
              {parsedLines.map((line, i) => {
                const isActive = hasActiveLine && i === activeIdx;
                const isPast = hasActiveLine && i < activeIdx;
                let depthClass = 'is-upcoming-idle';
                if (hasActiveLine) {
                  const dist = Math.abs(i - activeIdx);
                  depthClass =
                    isActive
                      ? 'is-active'
                      : dist === 1
                        ? 'is-near'
                        : dist === 2
                          ? 'is-mid'
                          : 'is-far';
                }
                return (
                  <button
                    key={`${line.time}-${i}`}
                    ref={isActive ? activeRef : undefined}
                    type="button"
                    onClick={() => onSeek(Math.max(0, line.time - syncOffset))}
                    className={`stage-lyric-line ${depthClass} ${isPast ? 'is-past' : ''}`}
                  >
                    {line.text || '♪'}
                  </button>
                );
              })}
            </div>
          )}

          {!loading && !lyrics?.instrumental && parsedLines.length === 0 && lyrics?.plainLyrics && (
            <pre className="stage-plain-lyrics">{lyrics.plainLyrics}</pre>
          )}

          {!loading && !lyrics?.instrumental && parsedLines.length === 0 && !lyrics?.plainLyrics && (
            <p className="lyrics-stage-status">No synced lyrics found for this track.</p>
          )}
        </div>
      </div>
    </section>
  );
}
