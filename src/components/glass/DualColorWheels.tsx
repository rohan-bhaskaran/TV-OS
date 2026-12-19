import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Sun, SunDim } from 'lucide-react';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../../rim/dominantColors';
import type { GradientMode } from '../../types';
import { GlassHoverSlider } from './GlassHoverSlider';

interface SingleDiscProps {
  label: string;
  sharePct: number;
  hex: string;
  onChange: (hex: string) => void;
}

/**
 * Full radial HSV color disc + dedicated brightness slider matching macOS Lumn's
 * side-by-side Primary / Secondary wheels.
 */
function HsvDisc({ label, sharePct, hex, onChange }: SingleDiscProps) {
  const [h, s, v] = useMemo(() => {
    const rgb = hexToRgb(hex);
    return rgbToHsv(rgb[0], rgb[1], rgb[2]);
  }, [hex]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragging, setDragging] = useState(false);

  // Render full radial HSV disc darkened in real time by current brightness v
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 104;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = size * dpr;
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(px, px);
    const data = img.data;
    const rMax = px / 2;
    const cx = rMax;
    const cy = rMax;

    for (let y = 0; y < px; y++) {
      const dy = y - cy;
      for (let x = 0; x < px; x++) {
        const dx = x - cx;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * px + x) * 4;
        if (dist > rMax) {
          data[idx + 3] = 0;
          continue;
        }
        const hue = ((Math.atan2(dy, dx) / (Math.PI * 2)) + 1) % 1;
        const sat = Math.min(1, dist / rMax);
        const [rr, gg, bb] = hsvToRgb(hue, sat, v);
        // Subtle 1px edge antialias
        const alpha = dist > rMax - 1 ? Math.max(0, rMax - dist) : 1;
        data[idx] = Math.round(rr * 255);
        data[idx + 1] = Math.round(gg * 255);
        data[idx + 2] = Math.round(bb * 255);
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [v]);

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const radius = rect.width / 2;
      const dx = clientX - (rect.left + radius);
      const dy = clientY - (rect.top + radius);
      const dist = Math.min(radius, Math.sqrt(dx * dx + dy * dy));
      const nextH = ((Math.atan2(dy, dx) / (Math.PI * 2)) + 1) % 1;
      const nextS = radius > 0 ? dist / radius : 0;
      const nextV = Math.max(0.08, v);
      onChange(rgbToHex(hsvToRgb(nextH, nextS, nextV)));
    },
    [v, onChange]
  );

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (dragging) updateFromPointer(e.clientX, e.clientY);
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (dragging) {
      setDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const discRadius = 52;
  const angle = h * Math.PI * 2;
  const knobX = discRadius + Math.cos(angle) * (s * (discRadius - 6));
  const knobY = discRadius + Math.sin(angle) * (s * (discRadius - 6));

  return (
    <div className="mac-wheel-col">
      <div className="mac-wheel-caption">
        <span className="mac-wheel-label">{label}</span>
        <span className="mac-wheel-pct">{sharePct}%</span>
      </div>

      <div className="mac-disc-stage">
        <canvas
          ref={canvasRef}
          className="mac-disc-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        <div
          className="mac-disc-knob"
          style={{ left: `${knobX}px`, top: `${knobY}px` }}
          aria-hidden="true"
        />
      </div>

      <div className="mac-brightness-row">
        <SunDim size={12} className="mac-sun-icon" />
        <div className="mac-brightness-slider">
          <GlassHoverSlider
            value={v}
            min={0.05}
            max={1}
            step={0.01}
            ariaLabel={`${label} brightness`}
            accentColor="var(--apple-blue)"
            compact
            onChange={(nextV) => onChange(rgbToHex(hsvToRgb(h, s, nextV)))}
          />
        </div>
        <Sun size={12} className="mac-sun-icon" />
      </div>
    </div>
  );
}

interface DualColorWheelsProps {
  gradientMode: GradientMode;
  primaryHex: string;
  secondaryHex: string;
  balance: number;
  onChangePrimary: (hex: string) => void;
  onChangeSecondary: (hex: string) => void;
}

export function DualColorWheels({
  gradientMode,
  primaryHex,
  secondaryHex,
  balance,
  onChangePrimary,
  onChangeSecondary,
}: DualColorWheelsProps) {
  const primaryPct = gradientMode === 'one' ? 100 : Math.round(balance * 100);
  const secondaryPct = 100 - primaryPct;

  return (
    <div className={`mac-dual-wheels ${gradientMode === 'one' ? 'is-single' : ''}`}>
      <HsvDisc
        label="Primary"
        sharePct={primaryPct}
        hex={primaryHex}
        onChange={onChangePrimary}
      />
      {gradientMode === 'two' && (
        <HsvDisc
          label="Secondary"
          sharePct={secondaryPct}
          hex={secondaryHex}
          onChange={onChangeSecondary}
        />
      )}
    </div>
  );
}
