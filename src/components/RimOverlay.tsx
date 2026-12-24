import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { LumnSettings, RimPalette } from '../types';
import { RimRenderer } from '../rim/rimShader';
import { hexToRgb, lerpRgb } from '../rim/dominantColors';
import type { BeatDetector } from '../audio/beatDetector';
import { MusicSyncClock } from '../audio/musicSyncClock';

interface RimOverlayProps {
  settings: LumnSettings;
  palette: RimPalette;
  isPlaying: boolean;
  beatDetector: BeatDetector;
  bloomRef?: MutableRefObject<number>;
  getPlaybackTime?: () => number | null;
  lyricCueTimes?: readonly number[];
  estimatedBpm?: number;
  onBpmChange?: (bpm: number | null) => void;
}

export function RimOverlay({
  settings,
  palette,
  isPlaying,
  beatDetector,
  bloomRef,
  getPlaybackTime,
  lyricCueTimes,
  estimatedBpm,
  onBpmChange,
}: RimOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const stateRef = useRef({
    settings,
    palette,
    isPlaying,
    getPlaybackTime,
    lyricCueTimes,
    estimatedBpm,
    onBpmChange,
  });
  stateRef.current = {
    settings,
    palette,
    isPlaying,
    getPlaybackTime,
    lyricCueTimes,
    estimatedBpm,
    onBpmChange,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // The canvas can live in another window (the desktop full-screen rim).
    const view = canvas.ownerDocument.defaultView ?? window;

    let renderer: RimRenderer;
    try {
      renderer = new RimRenderer(canvas);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL2 unavailable');
      return;
    }

    const clock = new MusicSyncClock();
    let rafId = 0;
    let lastMs = performance.now();
    let curHot = [...stateRef.current.palette.hot] as [number, number, number];
    let curDeep = [...stateRef.current.palette.deep] as [number, number, number];
    let curBalance = stateRef.current.palette.balance;
    let lastReportedBpm: number | null = null;
    let songAnchor = { rawTime: 0, atMs: lastMs, valid: false };
    let lastLiveSample: number | null = null;

    const tick = (nowMs: number) => {
      rafId = view.requestAnimationFrame(tick);
      if (view.document.hidden) {
        lastMs = nowMs;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const {
        settings: s,
        palette: p,
        isPlaying: playing,
        getPlaybackTime: readTime,
        lyricCueTimes: cues,
        estimatedBpm: tempoBpm,
        onBpmChange: reportBpm,
      } = stateRef.current;

      const targetHot = s.ambientOverride ? hexToRgb(s.ambientColor) : p.hot;
      const targetDeepRaw = s.ambientOverride ? hexToRgb(s.ambientColor2) : p.deep;
      const targetDeep = s.gradientMode === 'one' ? targetHot : targetDeepRaw;
      const targetBalance = s.gradientMode === 'one' ? 0.5 : p.balance;

      const colorStep = 1 - Math.exp(-dt * 4.5);
      curHot = lerpRgb(curHot, targetHot, colorStep);
      curDeep = lerpRgb(curDeep, targetDeep, colorStep);
      curBalance += (targetBalance - curBalance) * colorStep;

      let songTimeSec: number | null = null;
      const live = readTime?.();
      if (typeof live === 'number' && Number.isFinite(live)) {
        if (lastLiveSample === null || Math.abs(live - lastLiveSample) > 0.004 || !playing) {
          lastLiveSample = live;
          songAnchor = { rawTime: live, atMs: nowMs, valid: true };
        }
      }
      if (songAnchor.valid) {
        const extra = playing ? Math.min(1.5, Math.max(0, (nowMs - songAnchor.atMs) / 1000)) : 0;
        songTimeSec = songAnchor.rawTime + extra;
      }

      const beat =
        s.animationMode === 'music_sync'
          ? beatDetector.sample(dt, nowMs, playing, {
              songTimeSec,
              tempoBpm,
              lyricCueTimes: cues,
            })
          : undefined;

      const frame = clock.step(dt, s.animationMode, playing, beatDetector.isActive, beat);

      if (bloomRef) {
        bloomRef.current = frame.bloom;
      }

      if (frame.bpm !== lastReportedBpm) {
        lastReportedBpm = frame.bpm;
        reportBpm?.(frame.bpm);
      }

      const dpr = Math.min(view.devicePixelRatio || 1, 2);
      renderer.render({
        widthPts: view.innerWidth,
        heightPts: view.innerHeight,
        scale: dpr,
        time: frame.time,
        phase: frame.phase,
        corner: s.cornerRadius,
        balance: curBalance,
        bloom: frame.bloom,
        hot: curHot,
        deep: curDeep,
        thickMul: s.rimThickness,
        glow: s.rimGlow,
        rimStyle: s.rimStyle,
      });
    };

    rafId = view.requestAnimationFrame(tick);
    return () => {
      view.cancelAnimationFrame(rafId);
      renderer.dispose();
    };
  }, [beatDetector, bloomRef]);

  if (webglError) {
    return null;
  }

  return <canvas ref={canvasRef} aria-hidden="true" className="rim-overlay-canvas" />;
}
