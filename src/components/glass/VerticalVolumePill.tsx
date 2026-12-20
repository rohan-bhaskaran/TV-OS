import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

interface VerticalVolumePillProps {
  volume: number;
  muted: boolean;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
}

/**
 * Tall liquid-glass vertical capsule volume slider modeled directly after
 * macOS Lumn's MacBook lockscreen control cluster (fills bottom-up in crisp white).
 */
export function VerticalVolumePill({
  volume,
  muted,
  onChangeVolume,
  onToggleMute,
}: VerticalVolumePillProps) {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const effective = muted ? 0 : Math.max(0, Math.min(100, volume));

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const el = pillRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      onChangeVolume(Math.round(ratio * 100));
    },
    [onChangeVolume]
  );

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromClientY(e.clientY);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging) updateFromClientY(e.clientY);
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      setDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      onChangeVolume(Math.min(100, effective + 5));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onChangeVolume(Math.max(0, effective - 5));
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      e.stopPropagation();
      onToggleMute();
    }
  };

  const isLowFill = effective < 22;

  return (
    <div
      ref={pillRef}
      role="slider"
      tabIndex={0}
      aria-label="Volume"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={effective}
      className={`mac-vertical-vol-pill ${dragging ? 'is-dragging' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      title={`Volume ${effective}%`}
    >
      <div className="mac-vertical-vol-fill" style={{ height: `${effective}%` }} />
      <div className={`mac-vertical-vol-icon ${isLowFill ? 'is-light' : ''}`} aria-hidden="true">
        {effective === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
      </div>
    </div>
  );
}
