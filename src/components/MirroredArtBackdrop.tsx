import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { MirroredArtRenderer } from '../backdrop/mirroredArtShader';

interface MirroredArtBackdropProps {
  artworkUrl: string;
  videoRef?: MutableRefObject<HTMLVideoElement | null>;
  hasMotionVideo: boolean;
  isPlaying: boolean;
  motionEnabled: boolean;
  fullBleed: boolean;
  visible: boolean;
  bloomRef: MutableRefObject<number>;
  dim: number;
}

export function MirroredArtBackdrop({
  artworkUrl,
  videoRef,
  hasMotionVideo,
  isPlaying,
  motionEnabled,
  fullBleed,
  visible,
  bloomRef,
  dim,
}: MirroredArtBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MirroredArtRenderer | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const [fallback, setFallback] = useState(false);

  const stateRef = useRef({
    hasMotionVideo,
    isPlaying,
    motionEnabled,
    fullBleed,
    visible,
    dim,
  });
  stateRef.current = { hasMotionVideo, isPlaying, motionEnabled, fullBleed, visible, dim };

  // Load static artwork and upload only if current renderer is alive
  useEffect(() => {
    if (!artworkUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      loadedImageRef.current = img;
      rendererRef.current?.uploadSource(img, true);
    };
    img.src = artworkUrl;
    return () => {
      cancelled = true;
    };
  }, [artworkUrl]);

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

    if (loadedImageRef.current && loadedImageRef.current.complete && loadedImageRef.current.naturalWidth > 0) {
      renderer.uploadSource(loadedImageRef.current, true);
    }

    let rafId = 0;
    let lastMs = performance.now();
    let animTime = 0;
    let lastSoftUpdateMs = 0;
    let lastVideoTime = -1;

    const tick = (nowMs: number) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) {
        lastMs = nowMs;
        return;
      }

      const s = stateRef.current;
      if (!s.visible) {
        lastMs = nowMs;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const speed = s.motionEnabled ? (s.isPlaying ? 1.0 : 0.25) : 0.0;
      animTime += dt * speed;

      const vid = videoRef?.current;
      if (s.hasMotionVideo && s.motionEnabled && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        if (vid.currentTime !== lastVideoTime) {
          lastVideoTime = vid.currentTime;
          const rebuildSoft = nowMs - lastSoftUpdateMs > 320;
          renderer.uploadSource(vid, rebuildSoft);
          if (rebuildSoft) lastSoftUpdateMs = nowMs;
        }
      }

      renderer.render({
        widthPts: window.innerWidth,
        heightPts: window.innerHeight,
        scale: window.devicePixelRatio || 1,
        time: animTime,
        bloom: bloomRef.current,
        motionActive: s.motionEnabled,
        fullBleed: s.fullBleed,
        dim: s.dim,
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
