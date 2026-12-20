import { useEffect, useRef, useState, type MutableRefObject } from 'react';

interface MotionArtworkViewProps {
  artworkUrl: string;
  motionUrl: string | null;
  motionEnabled: boolean;
  isPlaying: boolean;
  alt: string;
  videoRef?: MutableRefObject<HTMLVideoElement | null>;
  onMotionReadyChange?: (ready: boolean) => void;
  className?: string;
}

/**
 * Displays high-res square catalog artwork with silky crossfades between tracks
 * and seamless transition into live looping Motion Artwork video when available.
 */
export function MotionArtworkView({
  artworkUrl,
  motionUrl,
  motionEnabled,
  isPlaying,
  alt,
  videoRef,
  onMotionReadyChange,
  className = '',
}: MotionArtworkViewProps) {
  const [displayedSrc, setDisplayedSrc] = useState(artworkUrl);
  const [previousSrc, setPreviousSrc] = useState<string | null>(null);
  const [fadingIn, setFadingIn] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const displayedRef = useRef(artworkUrl);
  const clearPrevTimerRef = useRef<number | null>(null);

  const activeMotionSrc =
    motionEnabled && motionUrl
      ? `/api/artwork/motion-mp4?url=${encodeURIComponent(motionUrl)}`
      : null;

  // Preload incoming artwork offscreen before crossfading so covers never flash blank
  useEffect(() => {
    if (!artworkUrl || artworkUrl === displayedRef.current) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const prev = displayedRef.current;
      displayedRef.current = artworkUrl;
      setPreviousSrc(prev);
      setDisplayedSrc(artworkUrl);
      setFadingIn(true);
      if (clearPrevTimerRef.current !== null) {
        window.clearTimeout(clearPrevTimerRef.current);
      }
      clearPrevTimerRef.current = window.setTimeout(() => {
        setPreviousSrc(null);
        setFadingIn(false);
      }, 480);
    };
    img.src = artworkUrl;
    return () => {
      cancelled = true;
    };
  }, [artworkUrl]);

  useEffect(() => {
    return () => {
      if (clearPrevTimerRef.current !== null) {
        window.clearTimeout(clearPrevTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setVideoReady(false);
    onMotionReadyChange?.(false);
  }, [activeMotionSrc, artworkUrl, onMotionReadyChange]);

  useEffect(() => {
    const vid = videoRef?.current;
    if (!vid || !activeMotionSrc) return;
    if (isPlaying) {
      void vid.play().catch(() => {
        // Ignore browser autoplay policy interruptions before user interaction
      });
    } else {
      vid.pause();
    }
  }, [isPlaying, activeMotionSrc, videoRef]);

  return (
    <div className={`motion-art-container ${className}`}>
      {previousSrc && (
        <img
          src={previousSrc}
          alt=""
          aria-hidden="true"
          className="cover-img cover-img-prev"
          crossOrigin="anonymous"
        />
      )}
      <img
        key={displayedSrc}
        src={displayedSrc}
        alt={alt}
        className={`cover-img ${fadingIn ? 'cover-img-enter' : ''}`}
        crossOrigin="anonymous"
      />
      {activeMotionSrc && (
        <video
          key={activeMotionSrc}
          ref={(el) => {
            if (videoRef) videoRef.current = el;
          }}
          src={activeMotionSrc}
          className={`motion-video-layer ${videoReady ? 'ready' : ''}`}
          autoPlay={isPlaying}
          loop
          muted
          playsInline
          crossOrigin="anonymous"
          onLoadedData={() => {
            setVideoReady(true);
            onMotionReadyChange?.(true);
          }}
          onError={() => {
            setVideoReady(false);
            onMotionReadyChange?.(false);
          }}
        />
      )}
    </div>
  );
}
