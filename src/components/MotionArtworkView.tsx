import { useEffect, useState, type MutableRefObject } from 'react';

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
 * Displays high-res square catalog artwork and seamlessly crossfades into live
 * looping Motion Artwork video when available and enabled.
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
  const [videoReady, setVideoReady] = useState(false);

  const activeMotionSrc =
    motionEnabled && motionUrl
      ? `/api/artwork/motion-mp4?url=${encodeURIComponent(motionUrl)}`
      : null;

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
      <img
        src={artworkUrl}
        alt={alt}
        className="cover-img"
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
          onCanPlay={() => {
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
