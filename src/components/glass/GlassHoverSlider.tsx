import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

interface GlassHoverSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  ariaLabel: string;
  accentColor?: string;
  compact?: boolean;
  onChange: (value: number) => void;
}

/**
 * Hover-expanding liquid-glass slider modeled after Lumn.UI's GlassHoverSlider.
 * Expands smoothly on hover/drag with pointer capture and full keyboard support.
 */
export function GlassHoverSlider({
  value,
  min,
  max,
  step = 0.01,
  ariaLabel,
  accentColor,
  compact = false,
  onChange,
}: GlassHoverSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const range = Math.max(1e-6, max - min);
  const clamped = Math.max(min, Math.min(max, value));
  const pct = ((clamped - min) / range) * 100;

  const commitFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const raw = min + ratio * range;
      const stepped = step > 0 ? Math.round((raw - min) / step) * step + min : raw;
      const next = Number(Math.max(min, Math.min(max, stepped)).toFixed(4));
      onChange(next);
    },
    [min, max, range, step, onChange]
  );

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    commitFromClientX(e.clientX);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    commitFromClientX(e.clientX);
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
    const big = range / 10;
    const delta = e.shiftKey ? big : Math.max(step, range / 40);
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      onChange(Math.min(max, clamped + delta));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      onChange(Math.max(min, clamped - delta));
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      onChange(max);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(clamped.toFixed(2))}
      className={`glass-hover-slider ${dragging ? 'is-dragging' : ''} ${compact ? 'is-compact' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    >
      <div className="glass-slider-track">
        <div
          className="glass-slider-fill"
          style={{
            width: `${pct}%`,
            background: accentColor || 'var(--accent-1)',
          }}
        />
      </div>
      <div className="glass-slider-thumb" style={{ left: `${pct}%` }} />
    </div>
  );
}
