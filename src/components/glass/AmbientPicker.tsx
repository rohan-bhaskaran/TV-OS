import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../../rim/dominantColors';
import type { GradientMode } from '../../types';

interface AmbientPickerProps {
  gradientMode: GradientMode;
  primaryHex: string;
  secondaryHex: string;
  onChangePrimary: (hex: string) => void;
  onChangeSecondary: (hex: string) => void;
}

const RIM_PRESETS: Array<{ name: string; hot: string; deep: string }> = [
  { name: 'Crimson', hot: '#ff3d33', deep: '#8c0d12' },
  { name: 'Cobalt', hot: '#3380ff', deep: '#7333e6' },
  { name: 'Aurora', hot: '#1ae680', deep: '#0d4dcc' },
  { name: 'Solar', hot: '#ff8c1a', deep: '#1ab3b3' },
  { name: 'Magenta', hot: '#e61a80', deep: '#4d1acc' },
  { name: 'Snow', hot: '#ffffff', deep: '#d6d6d6' },
];

/**
 * Interactive HSV ColorWheel + 2D AmbientColorField modeled after Lumn.UI's
 * AmbientPicker, ColorWheel, and AmbientColorField views.
 */
export function AmbientPicker({
  gradientMode,
  primaryHex,
  secondaryHex,
  onChangePrimary,
  onChangeSecondary,
}: AmbientPickerProps) {
  const [slot, setSlot] = useState<'primary' | 'secondary'>('primary');
  const activeSlot = gradientMode === 'one' ? 'primary' : slot;
  const activeHex = activeSlot === 'primary' ? primaryHex : secondaryHex;

  const [h, s, v] = useMemo(() => {
    const rgb = hexToRgb(activeHex);
    return rgbToHsv(rgb[0], rgb[1], rgb[2]);
  }, [activeHex]);

  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fieldRef = useRef<HTMLDivElement | null>(null);
  const [dragMode, setDragMode] = useState<'wheel' | 'field' | null>(null);

  const commitHsv = useCallback(
    (nextH: number, nextS: number, nextV: number) => {
      const hex = rgbToHex(hsvToRgb(nextH, nextS, nextV));
      if (activeSlot === 'primary') onChangePrimary(hex);
      else onChangeSecondary(hex);
    },
    [activeSlot, onChangePrimary, onChangeSecondary]
  );

  // Paint crisp high-DPI HSV Hue ring once on mount
  useEffect(() => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const size = 164;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2;
    const outerR = size / 2 - 2;
    const innerR = outerR - 18;

    ctx.clearRect(0, 0, size, size);
    for (let deg = 0; deg < 360; deg += 1) {
      const start = ((deg - 0.8) * Math.PI) / 180;
      const end = ((deg + 1.2) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx, cy, (outerR + innerR) / 2, start, end);
      ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      ctx.lineWidth = outerR - innerR;
      ctx.stroke();
    }
  }, []);

  const updateHueFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = wheelCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      const angle = Math.atan2(dy, dx);
      const nextH = ((angle / (2 * Math.PI)) + 1) % 1;
      commitHsv(nextH, Math.max(0.08, s), Math.max(0.15, v));
    },
    [commitHsv, s, v]
  );

  const updateSvFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = fieldRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const nextS = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const nextV = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));
      commitHsv(h, nextS, nextV);
    },
    [commitHsv, h]
  );

  const onWheelDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragMode('wheel');
    updateHueFromPointer(e.clientX, e.clientY);
  };

  const onWheelMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (dragMode === 'wheel') updateHueFromPointer(e.clientX, e.clientY);
  };

  const onFieldDown = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragMode('field');
    updateSvFromPointer(e.clientX, e.clientY);
  };

  const onFieldMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragMode === 'field') updateSvFromPointer(e.clientX, e.clientY);
  };

  const onEndDrag = () => setDragMode(null);

  const huePureHex = rgbToHex(hsvToRgb(h, 1, 1));
  const ringRadius = 71;
  const wheelAngle = h * Math.PI * 2;
  const knobX = 82 + Math.cos(wheelAngle) * ringRadius;
  const knobY = 82 + Math.sin(wheelAngle) * ringRadius;

  return (
    <div className="ambient-picker">
      <div className="ambient-swatches">
        <button
          type="button"
          className={`ambient-swatch-btn ${activeSlot === 'primary' ? 'is-selected' : ''}`}
          onClick={() => setSlot('primary')}
        >
          <span className="swatch-dot" style={{ background: primaryHex }} />
          <span className="swatch-meta">
            <span className="swatch-title">Primary</span>
            <span className="swatch-hex">{primaryHex.toUpperCase()}</span>
          </span>
        </button>

        {gradientMode === 'two' && (
          <button
            type="button"
            className={`ambient-swatch-btn ${activeSlot === 'secondary' ? 'is-selected' : ''}`}
            onClick={() => setSlot('secondary')}
          >
            <span className="swatch-dot" style={{ background: secondaryHex }} />
            <span className="swatch-meta">
              <span className="swatch-title">Secondary</span>
              <span className="swatch-hex">{secondaryHex.toUpperCase()}</span>
            </span>
          </button>
        )}
      </div>

      <div className="ambient-wheel-stage">
        <canvas
          ref={wheelCanvasRef}
          className="ambient-wheel-canvas"
          onPointerDown={onWheelDown}
          onPointerMove={onWheelMove}
          onPointerUp={onEndDrag}
          onPointerCancel={onEndDrag}
        />
        <div
          className="wheel-knob"
          style={{ left: `${knobX}px`, top: `${knobY}px`, background: huePureHex }}
          aria-hidden="true"
        />
        <div
          ref={fieldRef}
          className="ambient-color-field"
          style={{ background: huePureHex }}
          onPointerDown={onFieldDown}
          onPointerMove={onFieldMove}
          onPointerUp={onEndDrag}
          onPointerCancel={onEndDrag}
          aria-label="Saturation and brightness field"
        >
          <div className="field-white-grad" />
          <div className="field-black-grad" />
          <div
            className="field-knob"
            style={{
              left: `${s * 100}%`,
              top: `${(1 - v) * 100}%`,
              background: activeHex,
            }}
          />
        </div>
      </div>

      <div className="ambient-presets" aria-label="Quick ambient palettes">
        {RIM_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            className="preset-pill"
            title={preset.name}
            onClick={() => {
              onChangePrimary(preset.hot);
              onChangeSecondary(preset.deep);
            }}
          >
            <span
              className="preset-swatch"
              style={{
                background:
                  gradientMode === 'two'
                    ? `linear-gradient(135deg, ${preset.hot}, ${preset.deep})`
                    : preset.hot,
              }}
            />
          </button>
        ))}
      </div>
    </div>
  );
}
