import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { MirroredArtRenderer } from '../backdrop/mirroredArtShader';

interface MirroredArtBackdropProps {
  artworkUrl: string;
  videoRef?: MutableRefObject<HTMLVideoElement | null>;
  hasMotionVideo: boolean;
  isPlaying: boolean;
  motionEnabled: boolean;
  bloomRef: MutableRefObject<number>;
  dim: number;
}

export function MirroredArtBackdrop({
  artworkUrl,
  videoRef,
  hasMotionVideo,
  isPlaying,
  motionEnabled,
  bloomRef,
  dim,
}: MirroredArtBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MirroredArtRenderer | null>(null);
  const [fallback, setFallback] = useState(false);

  const stateRef = useRef({
    hasMotionVideo,
    isPlaying,
    motionEnabled,
    dim,
  });
  stateRef.current = { hasMotionVideo, isPlaying, motionEnabled, dim };

  // Load static artwork into the WebGL2 textures whenever artworkUrl changes
  useEffect(() => {
    if (!artworkUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) {
        rendererRef.current?.uploadSource(img, true);
      }
    };
    img.src = artworkUrl;
    return () => {
      cancelled = true;
    };
  }, [artworkUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: MirroredArtRenderer;
    try {
      renderer = new MirroredArtRenderer(canvas);
    } catch {
      setFallback(true);
      return;
    }
    rendererRef.current = renderer;

    // Upload initial artwork if already cached
    if (artworkUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => renderer.uploadSource(img, true);
      img.src = artworkUrl;
    }

    let rafId = 0;
    let lastMs = performance.now();
    let animTime = 0;
    let lastSoftUpdateMs = 0;

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden) {
        lastMs = nowMs;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
      lastMs = nowMs;

      const s = stateRef.current;
      const speed = s.motionEnabled ? (s.isPlaying ? 1.0 : 0.32) : 0.0;
      animTime += dt * speed;

      // Feed live Motion Artwork video frames into the warped backdrop when playing
      const vid = videoRef?.current;
      if (s.hasMotionVideo && s.motionEnabled && vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        const rebuildSoft = nowMs - lastSoftUpdateMs > 90;
        renderer.uploadSource(vid, rebuildSoft);
        if (rebuildSoft) lastSoftUpdateMs = nowMs;
      }

      renderer.render({
        widthPts: window.innerWidth,
        heightPts: window.innerHeight,
        scale: window.devicePixelRatio || 1,
        time: animTime,
        bloom: bloomRef.current,
        motionActive: s.motionEnabled,
        dim: s.dim,
      });
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      rendererRef.current = null;
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bloomRef, videoRef]);

  if (fallback) {
    return (
      <div className="backdrop-layer" aria-hidden="true">
        <div
          className="backdrop-fallback"
          style={{
            background:
              'radial-gradient(circle at 30% 35%, color-mix(in srgb, var(--hot) 34%, transparent), transparent 60%), radial-gradient(circle at 75% 70%, color-mix(in srgb, var(--deep) 38%, transparent), #060609 75%)',
          }}
        />
      </div>
    );
  }

  return (
    <div className="backdrop-layer" aria-hidden="true">
      <canvas ref={canvasRef} className="mirrored-backdrop-canvas" />
    </div>
  );
}
