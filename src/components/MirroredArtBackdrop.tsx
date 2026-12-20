import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { MirroredArtRenderer } from '../backdrop/mirroredArtShader';
import type { BackdropStyle } from '../types';

interface MirroredArtBackdropProps {
  artworkUrl: string;
  videoRef?: MutableRefObject<HTMLVideoElement | null>;
  hasMotionVideo: boolean;
  isPlaying: boolean;
  motionEnabled: boolean;
  backdropStyle: BackdropStyle;
  fullBleed: boolean;
  visible: boolean;
  bloomRef: MutableRefObject<number>;
  dim: number;
}

const CROSSFADE_SEC = 0.45;

export function MirroredArtBackdrop({
  artworkUrl,
  videoRef,
  hasMotionVideo,
  isPlaying,
  motionEnabled,
  backdropStyle,
  fullBleed,
  visible,
  bloomRef,
  dim,
}: MirroredArtBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MirroredArtRenderer | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const crossfadeRef = useRef<number>(1);
  const usingVideoRef = useRef<boolean>(false);
  const [fallback, setFallback] = useState(false);

  const stateRef = useRef({
    hasMotionVideo,
    isPlaying,
    motionEnabled,
    backdropStyle,
    fullBleed,
    visible,
    dim,
  });
  stateRef.current = {
    hasMotionVideo,
    isPlaying,
    motionEnabled,
    backdropStyle,
    fullBleed,
    visible,
    dim,
  };

  // Preload static artwork and trigger a smooth GPU crossfade when ready
  useEffect(() => {
    if (!artworkUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      loadedImageRef.current = img;
      usingVideoRef.current = false;
      rendererRef.current?.uploadSource(img, true);
      crossfadeRef.current = 0;
    };
    img.src = artworkUrl;
    return () => {
      cancelled = true;
    };
  }, [artworkUrl]);

  // If motion video is turned off or unavailable, crossfade cleanly back to static cover
  useEffect(() => {
    if ((!hasMotionVideo || !motionEnabled) && usingVideoRef.current) {
      usingVideoRef.current = false;
      const img = loadedImageRef.current;
      if (img && img.complete && img.naturalWidth > 0) {
        rendererRef.current?.uploadSource(img, true);
        crossfadeRef.current = 0;
      }
    }
  }, [hasMotionVideo, motionEnabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let renderer: MirroredArtRenderer;
    try {
      renderer = new MirroredArtRenderer(canvas);
    } catch {
      setFallback(true);
      return;
    }
    rendererRef.current = renderer;

    if (
      loadedImageRef.current &&
      loadedImageRef.current.complete &&
      loadedImageRef.current.naturalWidth > 0
    ) {
      renderer.uploadSource(loadedImageRef.current, false);
      crossfadeRef.current = 1;
    }

    let rafId = 0;
    let lastMs = performance.now();
    let animTime = 0;
    let smoothSpeed = 0;
    let smoothBloom = 0;
    let smoothDim = stateRef.current.dim;
    let lastVideoTime = -1;
    let wasVisible = false;

    const tick = (nowMs: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) {
        lastMs = nowMs;
        return;
      }

      const s = stateRef.current;
      if (!s.visible) {
        wasVisible = false;
        lastMs = nowMs;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      if (!wasVisible) {
        wasVisible = true;
        smoothDim = s.dim;
      }

      // Smoothly ramp drift speed, bloom, and dim for liquid transitions
      const targetSpeed = s.motionEnabled ? (s.isPlaying ? 1.0 : 0.22) : 0.0;
      const damp = 1 - Math.exp(-dt * 6.5);
      smoothSpeed += (targetSpeed - smoothSpeed) * damp;
      smoothBloom += (bloomRef.current - smoothBloom) * (1 - Math.exp(-dt * 10));
      smoothDim += (s.dim - smoothDim) * (1 - Math.exp(-dt * 7.5));
      animTime += dt * smoothSpeed;

      // Advance GPU crossfade smoothly with cubic ease
      if (crossfadeRef.current < 1) {
        crossfadeRef.current = Math.min(1, crossfadeRef.current + dt / CROSSFADE_SEC);
      }
      const t = crossfadeRef.current;
      const easedMix = t * t * (3 - 2 * t);

      const vid = videoRef?.current;
      if (s.hasMotionVideo && s.motionEnabled && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        if (!usingVideoRef.current) {
          usingVideoRef.current = true;
          lastVideoTime = vid.currentTime;
          renderer.uploadSource(vid, true);
          crossfadeRef.current = 0;
        } else if (vid.currentTime !== lastVideoTime) {
          lastVideoTime = vid.currentTime;
          renderer.uploadSource(vid, false);
        }
      }

      renderer.render({
        widthPts: window.innerWidth,
        heightPts: window.innerHeight,
        scale: window.devicePixelRatio || 1,
        time: animTime,
        bloom: smoothBloom,
        motionActive: s.motionEnabled,
        backdropStyle: s.backdropStyle,
        fullBleed: s.fullBleed,
        dim: smoothDim,
        crossfade: easedMix,
      });
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      rendererRef.current = null;
      renderer.dispose();
    };
  }, [bloomRef, videoRef]);

  if (fallback) {
    return (
      <div className={`backdrop-layer ${visible ? 'is-visible' : ''}`} aria-hidden="true">
        <div
          className="backdrop-fallback"
          style={{
            background:
              'radial-gradient(circle at 30% 35%, color-mix(in srgb, var(--hot) 28%, transparent), transparent 60%), radial-gradient(circle at 75% 70%, color-mix(in srgb, var(--deep) 32%, transparent), #111112 75%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      className={`backdrop-layer ${visible ? 'is-visible' : ''} ${fullBleed ? 'is-full-bleed' : ''}`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="mirrored-backdrop-canvas" />
      {fullBleed && <div className="full-bleed-scrim" />}
    </div>
  );
}
