import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Bell,
  Building2,
  Car,
  Clock,
  Cloud,
  CloudRain,
  Coins,
  Compass,
  Crown,
  CreditCard,
  Disc3,
  Eye,
  Flame,
  Flower2,
  Gem,
  Heart,
  Home,
  Hourglass,
  KeyRound,
  Leaf,
  Lock,
  MapPin,
  Moon,
  Music2,
  Navigation,
  Phone,
  Plane,
  Snowflake,
  Sparkles,
  Star,
  Sun,
  Waves,
  Zap,
} from 'lucide-react';
import type {
  LyricsFont,
  LyricsResult,
  LyricsStyle,
  RimPalette,
  Track,
} from '../types';
import {
  buildTimedLines,
  getActiveLyricState,
  parseLrc,
  type ActiveLyricState,
  type TimedLyricLine,
} from '../lyrics/lrcParser';
import {
  LYRICS_FONT_STACK,
  VERCI_STYLE_MAP,
  matchWordIcon,
  type WordIconKey,
} from '../lyrics/verciCatalog';
import { rgbToHex, rgbToHsv } from '../rim/dominantColors';

interface VerciLyricsOverlayProps {
  visible: boolean;
  compact?: boolean;
  loading: boolean;
  lyrics: LyricsResult | null;
  track: Track;
  palette: RimPalette;
  style: LyricsStyle;
  font: LyricsFont;
  size: number;
  matchAlbumColor: boolean;
  textColor: string;
  highlightColor: string;
  secondaryColor: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  syncOffset: number;
  getPlaybackTime?: () => number | null;
}

interface ResolvedColors {
  text: string;
  highlight: string;
  secondary: string;
  highlightInk: string;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.6;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function liftColorForDarkBg(rgb: [number, number, number]): string {
  const [h, s, v] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
  const boostedV = Math.max(0.76, Math.min(0.98, v * 1.15 + 0.18));
  const boostedS = Math.max(0.35, Math.min(0.88, s * 0.95));
  // HSV -> RGB
  const c = boostedV * boostedS;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = boostedV - c;
  let r = 0;
  let g = 0;
  let b = 0;
  const sector = Math.floor(h * 6) % 6;
  if (sector === 0) [r, g, b] = [c, x, 0];
  else if (sector === 1) [r, g, b] = [x, c, 0];
  else if (sector === 2) [r, g, b] = [0, c, x];
  else if (sector === 3) [r, g, b] = [0, x, c];
  else if (sector === 4) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex([r + m, g + m, b + m]);
}

function resolveColors(
  palette: RimPalette,
  matchAlbumColor: boolean,
  textColor: string,
  highlightColor: string,
  secondaryColor: string
): ResolvedColors {
  const highlight = matchAlbumColor ? liftColorForDarkBg(palette.hot) : highlightColor;
  const text = matchAlbumColor ? '#f5f5f2' : textColor;
  const secondary = matchAlbumColor ? liftColorForDarkBg(palette.accents[2]) : secondaryColor;
  const highlightInk = hexLuminance(highlight) > 0.48 ? '#111116' : '#ffffff';
  return { text, highlight, secondary, highlightInk };
}

function WordIcon({ icon, size = 26, color }: { icon: WordIconKey; size?: number; color?: string }) {
  const props = { size, strokeWidth: 2, color, 'aria-hidden': true as const };
  switch (icon) {
    case 'flame':
      return <Flame {...props} />;
    case 'waves':
      return <Waves {...props} />;
    case 'hourglass':
      return <Hourglass {...props} />;
    case 'clock':
      return <Clock {...props} />;
    case 'moon':
      return <Moon {...props} />;
    case 'sun':
      return <Sun {...props} />;
    case 'star':
      return <Star {...props} />;
    case 'heart':
      return <Heart {...props} />;
    case 'car':
      return <Car {...props} />;
    case 'plane':
      return <Plane {...props} />;
    case 'cloud_rain':
      return <CloudRain {...props} />;
    case 'cloud':
      return <Cloud {...props} />;
    case 'zap':
      return <Zap {...props} />;
    case 'music':
      return <Music2 {...props} />;
    case 'phone':
      return <Phone {...props} />;
    case 'eye':
      return <Eye {...props} />;
    case 'home':
      return <Home {...props} />;
    case 'building':
      return <Building2 {...props} />;
    case 'map_pin':
      return <MapPin {...props} />;
    case 'coins':
      return <Coins {...props} />;
    case 'crown':
      return <Crown {...props} />;
    case 'flower':
      return <Flower2 {...props} />;
    case 'leaf':
      return <Leaf {...props} />;
    case 'snowflake':
      return <Snowflake {...props} />;
    case 'key':
      return <KeyRound {...props} />;
    case 'lock':
      return <Lock {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'bell':
      return <Bell {...props} />;
    case 'compass':
      return <Compass {...props} />;
    case 'gem':
      return <Gem {...props} />;
  }
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/* ============================================================================
   FAMILY 0: AESTHETIC & CINEMA (Apple Glass, Cinema, Neon Aura, Vinyl Card)
   ============================================================================ */

function KaraokeGlassScene({
  timedLines,
  state,
  colors,
}: {
  timedLines: TimedLyricLine[];
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const active = state.activeLine;
  if (!active) return null;

  const idx = state.lineIndex;
  const rows: Array<{ line: TimedLyricLine; offset: number; lineIdx: number }> = [];
  for (let offset = -1; offset <= 2; offset++) {
    const targetIdx = idx + offset;
    if (targetIdx >= 0 && targetIdx < timedLines.length) {
      rows.push({ line: timedLines[targetIdx], offset, lineIdx: targetIdx });
    }
  }

  return (
    <div className="verci-apple-stage">
      {rows.map(({ line, offset, lineIdx }) => {
        const isCurrent = offset === 0;
        const slotClass =
          offset < 0 ? 'is-past' : offset === 0 ? 'is-current' : offset === 1 ? 'is-next' : 'is-far';
        return (
          <div key={lineIdx} className={`verci-apple-line ${slotClass}`}>
            {isCurrent ? (
              <div className="verci-apple-words">
                {line.words.map((w, wi) => {
                  const passed = wi < state.wordIndex;
                  const activeWord = wi === state.wordIndex;
                  const fillPct = passed
                    ? 100
                    : activeWord
                      ? Math.round(Math.min(1, Math.max(0.08, state.wordProgress)) * 100)
                      : 0;
                  return (
                    <span
                      key={`${lineIdx}-${wi}`}
                      className={`verci-apple-word ${passed ? 'is-done' : ''} ${activeWord ? 'is-singing' : ''}`}
                      style={
                        {
                          '--word-fill': `${fillPct}%`,
                          '--word-glow': colors.highlight,
                        } as CSSProperties
                      }
                    >
                      {w.text}
                    </span>
                  );
                })}
              </div>
            ) : (
              <span>{line.text}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CinemaSubScene({
  state,
  colors,
  track,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
  track: Track;
}) {
  const line = state.activeLine;
  if (!line) return null;

  return (
    <div className="verci-cinema-stage">
      <div className="verci-cinema-meta">
        <span>{track.artist}</span>
        <span className="verci-cinema-sep" />
        <span>{track.title}</span>
      </div>

      {state.prevLine && <p className="verci-cinema-ghost">{state.prevLine.text}</p>}

      <p key={state.lineIndex} className="verci-cinema-main" style={{ color: colors.text }}>
        {line.words.map((w, i) => {
          const lit = i <= state.wordIndex;
          const isCur = i === state.wordIndex;
          return (
            <span
              key={`${state.lineIndex}-${i}`}
              className={`verci-cinema-word ${lit ? 'is-lit' : ''} ${isCur ? 'is-cur' : ''}`}
              style={isCur ? { color: '#ffffff', textShadow: `0 0 28px ${colors.highlight}` } : undefined}
            >
              {w.text}{' '}
            </span>
          );
        })}
      </p>

      <div className="verci-cinema-rule" aria-hidden="true">
        <div
          className="verci-cinema-rule-fill"
          style={{
            width: `${Math.round(Math.min(1, Math.max(0.04, state.lineProgress)) * 100)}%`,
            background: colors.highlight,
          }}
        />
      </div>

      {state.nextLine && <p className="verci-cinema-next">{state.nextLine.text}</p>}
    </div>
  );
}

function LiquidGlowScene({
  state,
  colors,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const line = state.activeLine;
  if (!line) return null;

  return (
    <div className="verci-neon-stage">
      <div className="verci-neon-echo" aria-hidden="true" key={`echo-${state.lineIndex}`}>
        {line.text}
      </div>

      <div key={state.lineIndex} className="verci-neon-line">
        {line.words.map((w, i) => {
          const isCur = i === state.wordIndex;
          const arrived = i <= state.wordIndex;
          return (
            <span
              key={`${state.lineIndex}-${i}`}
              className={`verci-neon-word ${arrived ? 'is-arrived' : 'is-upcoming'} ${isCur ? 'is-current' : ''}`}
              style={
                isCur
                  ? {
                      textShadow: `0 0 22px ${colors.highlight}, 0 0 54px ${colors.highlight}`,
                    }
                  : undefined
              }
            >
              {w.text}
            </span>
          );
        })}
      </div>

      {state.nextLine && <div className="verci-neon-next">{state.nextLine.text}</div>}
    </div>
  );
}

function VinylSleeveScene({
  state,
  colors,
  track,
  isPlaying,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
  track: Track;
  isPlaying: boolean;
}) {
  const line = state.activeLine;
  if (!line) return null;

  return (
    <div className="verci-vinyl-card">
      <div className="verci-vinyl-head">
        <span className={`verci-vinyl-disc ${isPlaying ? 'is-spinning' : ''}`}>
          <Disc3 size={18} style={{ color: colors.highlight }} />
        </span>
        <div className="verci-vinyl-track">
          <span className="verci-vinyl-title">{track.title}</span>
          <span className="verci-vinyl-artist">{track.artist}</span>
        </div>
        <span className="verci-vinyl-index">
          {String(state.lineIndex + 1).padStart(2, '0')}
        </span>
      </div>

      {state.prevLine && <p className="verci-vinyl-prev">{state.prevLine.text}</p>}

      <p key={state.lineIndex} className="verci-vinyl-active">
        {line.words.map((w, i) => {
          const isCur = i === state.wordIndex;
          const arrived = i <= state.wordIndex;
          return (
            <span
              key={`${state.lineIndex}-${i}`}
              className={`verci-vinyl-word ${arrived ? 'is-arrived' : ''} ${isCur ? 'is-current' : ''}`}
              style={
                isCur
                  ? {
                      color: colors.highlightInk,
                      backgroundColor: colors.highlight,
                    }
                  : undefined
              }
            >
              {w.text}
            </span>
          );
        })}
      </p>

      {state.nextLine && <p className="verci-vinyl-next">{state.nextLine.text}</p>}
    </div>
  );
}

/* ============================================================================
   FAMILY 1: KINETIC TYPE (Ship, Fisheye, Visual, Fisheye Visual)
   ============================================================================ */

function ShipScene({
  state,
  colors,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const line = state.activeLine;
  if (!line) return null;

  // Window up to 6 words so tall lines stay balanced on screen
  const maxVisible = 6;
  const startIdx = Math.max(0, state.wordIndex - (maxVisible - 1));
  const slice = line.words.slice(startIdx, Math.min(line.words.length, startIdx + maxVisible));

  return (
    <div className="verci-ship-stage">
      <div className="verci-ship-wall">
        {slice.map((w, localIdx) => {
          const absIdx = startIdx + localIdx;
          const arrived = absIdx <= state.wordIndex;
          const isCurrent = absIdx === state.wordIndex;
          const showHighlightBox = isCurrent || (arrived && w.emphasis && absIdx >= state.wordIndex - 1);
          const seed = state.lineIndex * 31 + absIdx * 17;
          const offsetX = (seededRand(seed) - 0.5) * 90;
          const tilt = (seededRand(seed + 7) - 0.5) * 7;

          return (
            <div
              key={`${state.lineIndex}-${absIdx}`}
              className={`verci-ship-word ${arrived ? 'is-landed' : 'is-pending'} ${isCurrent ? 'is-current' : ''}`}
              style={{
                transform: `translate3d(${offsetX}px, ${arrived ? 0 : 28}px, ${isCurrent ? 36 : 0}px) rotate(${tilt}deg)`,
              }}
            >
              <span
                className={showHighlightBox ? 'verci-highlight-chip' : ''}
                style={
                  showHighlightBox
                    ? { backgroundColor: colors.highlight, color: colors.highlightInk }
                    : { color: isCurrent ? colors.text : colors.secondary }
                }
              >
                {w.text}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FisheyeScene({
  state,
  colors,
  withIcons,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
  withIcons: boolean;
}) {
  const line = state.activeLine;
  if (!line) return null;

  const idx = Math.max(0, state.wordIndex);
  const prevWord = idx > 0 ? line.words[idx - 1] : null;
  const activeWord = line.words[idx] ?? null;
  const nextWord = idx + 1 < line.words.length ? line.words[idx + 1] : null;

  const renderSlot = (
    word: typeof prevWord,
    role: 'prev' | 'active' | 'next',
    slotKey: string
  ) => {
    if (!word) return <div key={slotKey} className={`verci-fisheye-slot is-${role} is-empty`} />;
    const icon = withIcons ? matchWordIcon(word.text) : null;
    const isHighlight = role === 'active' && (word.emphasis || Boolean(icon));

    return (
      <div key={slotKey} className={`verci-fisheye-slot is-${role}`}>
        <div
          className={`verci-fisheye-pill ${isHighlight ? 'has-highlight' : ''}`}
          style={
            isHighlight
              ? { backgroundColor: colors.highlight, color: colors.highlightInk }
              : { color: role === 'active' ? colors.text : colors.secondary }
          }
        >
          <span>{word.text}</span>
          {icon && (
            <span className="verci-inline-icon">
              <WordIcon
                icon={icon}
                size={role === 'active' ? 38 : 22}
                color={isHighlight ? colors.highlightInk : colors.highlight}
              />
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="verci-fisheye-lens">
      <div className="verci-fisheye-stack">
        {renderSlot(prevWord, 'prev', `${state.lineIndex}-p-${idx - 1}`)}
        {renderSlot(activeWord, 'active', `${state.lineIndex}-a-${idx}`)}
        {renderSlot(nextWord, 'next', `${state.lineIndex}-n-${idx + 1}`)}
      </div>
    </div>
  );
}

function VisualScene({
  state,
  colors,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const line = state.activeLine;
  if (!line) return null;

  const maxVisible = 5;
  const startIdx = Math.max(0, state.wordIndex - (maxVisible - 1));
  const slice = line.words.slice(startIdx, Math.min(line.words.length, startIdx + maxVisible));

  return (
    <div className="verci-visual-stack">
      {slice.map((w, localIdx) => {
        const absIdx = startIdx + localIdx;
        const arrived = absIdx <= state.wordIndex;
        const isCurrent = absIdx === state.wordIndex;
        const icon = matchWordIcon(w.text);
        const iconOnLeft = absIdx % 2 === 0;
        const highlighted = isCurrent && (w.emphasis || Boolean(icon));

        return (
          <div
            key={`${state.lineIndex}-${absIdx}`}
            className={`verci-visual-row ${arrived ? 'is-landed' : 'is-pending'} ${isCurrent ? 'is-current' : ''}`}
          >
            {icon && iconOnLeft && (
              <span
                className="verci-visual-icon"
                style={{ color: isCurrent ? colors.highlight : colors.secondary }}
              >
                <WordIcon icon={icon} size={34} />
              </span>
            )}
            <span
              className={`verci-visual-word ${highlighted ? 'verci-highlight-chip' : ''}`}
              style={
                highlighted
                  ? { backgroundColor: colors.highlight, color: colors.highlightInk }
                  : { color: isCurrent ? colors.text : colors.secondary }
              }
            >
              {w.text}
            </span>
            {icon && !iconOnLeft && (
              <span
                className="verci-visual-icon"
                style={{ color: isCurrent ? colors.highlight : colors.secondary }}
              >
                <WordIcon icon={icon} size={34} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ============================================================================
   FAMILY 2: MOTION SCENES (Codestyle, Codestyle Visual, Branches, Web, Constellation)
   ============================================================================ */

function CodestyleScene({
  state,
  colors,
  withIcons,
  track,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
  withIcons: boolean;
  track: Track;
}) {
  const line = state.activeLine;
  if (!line) return null;

  const lineNo = String(state.lineIndex + 1).padStart(2, '0');
  const prevNo = String(Math.max(1, state.lineIndex)).padStart(2, '0');
  const safeSlug = track.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'track';

  return (
    <div className="verci-code-shell">
      <div className="verci-code-chrome" aria-hidden="true">
        <span className="verci-code-dot is-red" />
        <span className="verci-code-dot is-yellow" />
        <span className="verci-code-dot is-green" />
        <span className="verci-code-filename">{safeSlug}.lrc</span>
      </div>
      {state.prevLine && (
        <div className="verci-code-line is-history">
          <span className="verci-code-gutter">{prevNo}</span>
          <span className="verci-code-comment">{'// ' + state.prevLine.text}</span>
        </div>
      )}

      <div className="verci-code-line is-active">
        <span className="verci-code-gutter">{lineNo}</span>
        <div className="verci-code-tokens">
          {line.words.map((w, i) => {
            if (i > state.wordIndex) return null;
            const isCurrent = i === state.wordIndex;
            const icon = withIcons ? matchWordIcon(w.text) : null;
            // Smooth character-level typing for the active word
            const chars = isCurrent
              ? Math.max(1, Math.ceil(w.text.length * Math.min(1, state.wordProgress * 1.45 + 0.15)))
              : w.text.length;
            const visibleText = w.text.slice(0, chars);

            return (
              <span
                key={`${state.lineIndex}-${i}`}
                className={`verci-code-token ${isCurrent ? 'is-current' : ''}`}
                style={{
                  color: isCurrent
                    ? colors.text
                    : w.emphasis
                      ? colors.highlight
                      : colors.secondary,
                }}
              >
                {visibleText}
                {icon && chars >= w.text.length && (
                  <span className="verci-code-icon" style={{ color: colors.highlight }}>
                    <WordIcon icon={icon} size={20} />
                  </span>
                )}
              </span>
            );
          })}
          <span className="verci-red-cursor" aria-hidden="true" />
        </div>
      </div>

      {state.nextLine && (
        <div className="verci-code-line is-upcoming">
          <span className="verci-code-gutter">{String(state.lineIndex + 2).padStart(2, '0')}</span>
          <span className="verci-code-muted">{state.nextLine.text}</span>
        </div>
      )}
    </div>
  );
}

function BranchesScene({
  state,
  colors,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const line = state.activeLine;
  const words = line?.words;
  const count = Math.max(1, words?.length ?? 1);

  const points = useMemo(() => {
    if (!words) return [];
    return words.map((_, i) => {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const x = 110 + t * 780;
      const wave = Math.sin(t * Math.PI * 1.8 + state.lineIndex * 1.3) * 86;
      const jitter = (seededRand(state.lineIndex * 53 + i * 19) - 0.5) * 44;
      const y = 235 + wave + jitter;
      return { x, y };
    });
  }, [words, count, state.lineIndex]);

  const pathD = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M 90 ${points[0].y} L ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x} ${points[0].y}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const cur = points[i];
      const cx = (prev.x + cur.x) * 0.5;
      d += ` C ${cx} ${prev.y}, ${cx} ${cur.y}, ${cur.x} ${cur.y}`;
    }
    return d;
  }, [points]);

  if (!line) return null;

  const drawRatio =
    count <= 1
      ? Math.max(0.2, state.lineProgress)
      : Math.min(1, (state.wordIndex + state.wordProgress * 0.85) / (count - 1));

  return (
    <div className="verci-svg-stage">
      <svg viewBox="0 0 1000 470" className="verci-motion-svg" role="presentation">
        {/* Soft guide stem */}
        <path
          d={pathD}
          fill="none"
          stroke={colors.secondary}
          strokeOpacity="0.22"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Active self-drawing glowing branch */}
        <path
          d={pathD}
          fill="none"
          stroke={colors.highlight}
          strokeWidth="3.5"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={Math.max(0, 100 - drawRatio * 100)}
          style={{ filter: `drop-shadow(0 0 10px ${colors.highlight})` }}
        />

        {/* Subtle botanical twigs & lit word nodes */}
        {points.map((pt, i) => {
          const lit = i <= state.wordIndex;
          const isCurrent = i === state.wordIndex;
          const labelAbove = i % 2 === 0;
          const twigEndY = pt.y + (labelAbove ? -34 : 34);
          const twigEndX = pt.x + (seededRand(state.lineIndex * 11 + i) - 0.5) * 28;

          return (
            <g key={`${state.lineIndex}-b-${i}`} className="verci-branch-node">
              {lit && (
                <line
                  x1={pt.x}
                  y1={pt.y}
                  x2={twigEndX}
                  y2={twigEndY}
                  stroke={isCurrent ? colors.highlight : colors.secondary}
                  strokeOpacity={isCurrent ? 0.9 : 0.42}
                  strokeWidth={isCurrent ? 2 : 1.2}
                />
              )}
              {isCurrent && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="16"
                  fill={colors.highlight}
                  fillOpacity="0.24"
                />
              )}
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isCurrent ? 7.5 : lit ? 4.5 : 3}
                fill={isCurrent ? colors.highlight : lit ? colors.text : colors.secondary}
                fillOpacity={lit ? 1 : 0.28}
              />
              {lit && (
                <text
                  x={twigEndX}
                  y={twigEndY + (labelAbove ? -12 : 28)}
                  textAnchor="middle"
                  className={isCurrent ? 'verci-svg-word is-current' : 'verci-svg-word'}
                  fill={isCurrent ? colors.text : colors.secondary}
                  fillOpacity={isCurrent ? 1 : 0.72}
                >
                  {line.words[i].text}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function WebScene({
  state,
  colors,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const line = state.activeLine;
  const words = line?.words;
  const cx = 500;
  const cy = 250;
  const count = Math.max(3, words?.length ?? 3);

  const spokes = useMemo(() => {
    if (!words) return [];
    return words.map((word, i) => {
      const angle = (i / count) * Math.PI * 2 - Math.PI / 2 + (state.lineIndex % 5) * 0.22;
      const radius = 148 + (i % 2) * 42;
      return {
        word: word.text,
        angle,
        x: cx + Math.cos(angle) * radius,
        y: cy + Math.sin(angle) * radius,
        outerX: cx + Math.cos(angle) * (radius + 36),
        outerY: cy + Math.sin(angle) * (radius + 36),
        labelX: cx + Math.cos(angle) * (radius + 26),
        labelY: cy + Math.sin(angle) * (radius + 26),
      };
    });
  }, [words, count, state.lineIndex]);

  if (!line) return null;

  const rings = [0.34, 0.64, 0.94];
  const visibleSpokes = Math.min(spokes.length, state.wordIndex + 1);

  return (
    <div className="verci-svg-stage">
      <svg viewBox="0 0 1000 500" className="verci-motion-svg" role="presentation">
        {/* Concentric spun web rings connecting arrived strands */}
        {rings.map((rFactor, rIdx) => {
          if (visibleSpokes < 2) return null;
          const pts = spokes
            .slice(0, visibleSpokes)
            .map((s) => `${cx + (s.x - cx) * rFactor},${cy + (s.y - cy) * rFactor}`)
            .join(' ');
          return (
            <polyline
              key={rIdx}
              points={pts}
              fill="none"
              stroke={colors.secondary}
              strokeOpacity={0.22 + rIdx * 0.08}
              strokeWidth="1.2"
            />
          );
        })}

        {/* Radial strands spun word by word */}
        {spokes.map((s, i) => {
          const lit = i <= state.wordIndex;
          const isCurrent = i === state.wordIndex;
          if (!lit) return null;
          const strandProgress = isCurrent ? Math.min(1, 0.25 + state.wordProgress * 0.85) : 1;

          return (
            <g key={`${state.lineIndex}-w-${i}`}>
              <line
                x1={cx}
                y1={cy}
                x2={s.outerX}
                y2={s.outerY}
                stroke={isCurrent ? colors.highlight : colors.text}
                strokeOpacity={isCurrent ? 0.92 : 0.36}
                strokeWidth={isCurrent ? 2.4 : 1.2}
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={100 - strandProgress * 100}
              />
              <circle
                cx={s.x}
                cy={s.y}
                r={isCurrent ? 6.5 : 3.5}
                fill={isCurrent ? colors.highlight : colors.text}
                style={isCurrent ? { filter: `drop-shadow(0 0 10px ${colors.highlight})` } : undefined}
              />
              <text
                x={s.labelX}
                y={s.labelY + (Math.sin(s.angle) > 0.2 ? 14 : -8)}
                textAnchor={
                  Math.cos(s.angle) > 0.25 ? 'start' : Math.cos(s.angle) < -0.25 ? 'end' : 'middle'
                }
                className={isCurrent ? 'verci-svg-word is-current' : 'verci-svg-word'}
                fill={isCurrent ? colors.text : colors.secondary}
                fillOpacity={isCurrent ? 1 : 0.72}
              >
                {s.word}
              </text>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r="4.5" fill={colors.highlight} fillOpacity="0.8" />
      </svg>
    </div>
  );
}

function fourPointStarPath(x: number, y: number, outerR: number, innerR: number): string {
  return [
    `M ${x} ${y - outerR}`,
    `Q ${x} ${y - innerR} ${x + innerR} ${y - innerR}`,
    `Q ${x + innerR} ${y} ${x + outerR} ${y}`,
    `Q ${x + innerR} ${y} ${x + innerR} ${y + innerR}`,
    `Q ${x} ${y + innerR} ${x} ${y + outerR}`,
    `Q ${x} ${y + innerR} ${x - innerR} ${y + innerR}`,
    `Q ${x - innerR} ${y} ${x - outerR} ${y}`,
    `Q ${x - innerR} ${y} ${x - innerR} ${y - innerR}`,
    `Q ${x} ${y - innerR} ${x} ${y - outerR} Z`,
  ].join(' ');
}

function ConstellationScene({
  state,
  colors,
}: {
  state: ActiveLyricState;
  colors: ResolvedColors;
}) {
  const line = state.activeLine;

  const ambientStars = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        x: 40 + seededRand(i * 19 + 3) * 920,
        y: 30 + seededRand(i * 23 + 11) * 420,
        r: 1 + seededRand(i * 7 + 5) * 1.4,
        op: 0.2 + seededRand(i * 13 + 2) * 0.45,
      })),
    []
  );

  const stars = useMemo(() => {
    if (!line) return [];
    const n = Math.max(1, line.words.length);
    return line.words.map((w, i) => {
      const t = n === 1 ? 0.5 : i / (n - 1);
      const x = 130 + t * 740 + (seededRand(state.lineIndex * 41 + i * 7) - 0.5) * 32;
      // Angular zig-zag constellation pattern matching Verci's screenshot
      const zig = (i % 2 === 0 ? -1 : 1) * (46 + seededRand(state.lineIndex * 29 + i * 13) * 68);
      const y = 232 + zig;
      return { x, y, text: w.text };
    });
  }, [line, state.lineIndex]);

  if (!line) return null;

  return (
    <div className="verci-svg-stage">
      <svg viewBox="0 0 1000 480" className="verci-motion-svg" role="presentation">
        {/* Ambient faint background starfield */}
        {ambientStars.map((st, i) => (
          <circle key={i} cx={st.x} cy={st.y} r={st.r} fill="#ffffff" fillOpacity={st.op} />
        ))}

        {/* Crisp thin straight lines linking constellation stars sequentially */}
        {stars.map((st, i) => {
          if (i === 0 || i > state.wordIndex) return null;
          const prev = stars[i - 1];
          const isCurrentSeg = i === state.wordIndex;
          return (
            <line
              key={`seg-${state.lineIndex}-${i}`}
              x1={prev.x}
              y1={prev.y}
              x2={st.x}
              y2={st.y}
              stroke={colors.text}
              strokeOpacity={isCurrentSeg ? 0.65 : 0.34}
              strokeWidth="1.25"
            />
          );
        })}

        {/* 4-pointed concave diamond stars + word labels */}
        {stars.map((st, i) => {
          const lit = i <= state.wordIndex;
          const isCurrent = i === state.wordIndex;
          if (!lit) return null;
          const outerR = isCurrent ? 16 : 7.5;
          const innerR = isCurrent ? 3.2 : 1.7;

          return (
            <g key={`star-${state.lineIndex}-${i}`}>
              {isCurrent && (
                <circle
                  cx={st.x}
                  cy={st.y}
                  r="24"
                  fill={colors.highlight}
                  fillOpacity="0.22"
                />
              )}
              <path
                d={fourPointStarPath(st.x, st.y, outerR, innerR)}
                fill={isCurrent ? colors.text : colors.secondary}
                style={
                  isCurrent ? { filter: `drop-shadow(0 0 12px ${colors.highlight})` } : undefined
                }
              />
              <text
                x={st.x}
                y={st.y + (isCurrent ? 44 : i % 2 === 0 ? -16 : 26)}
                textAnchor="middle"
                className={isCurrent ? 'verci-constellation-word is-current' : 'verci-constellation-word'}
                fill={isCurrent ? colors.text : '#f3f3f6'}
                fillOpacity={isCurrent ? 1 : 0.86}
              >
                {st.text}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ============================================================================
   FAMILY 3: NATIVE DESIGN — iPhone Screens (Messages, Money, Map, Notifications)
   (Always uses Apple's native iOS colors per Verci specification)
   ============================================================================ */

const PLACE_CUE_RE =
  /\b(city|street|road|tokyo|california|francisco|london|paris|home|town|sky|bridge|bay|drive|highway|coast|night|avenue)\b/i;

const RICH_MAP_PLACES = [
  'Shibuya Crossing, Tokyo',
  'Marina Bay, Singapore',
  'Golden Gate, San Francisco',
  'SoHo, New York',
  'Sunset Blvd, Los Angeles',
];

function NativeMessagesScene({
  timedLines,
  state,
}: {
  timedLines: TimedLyricLine[];
  state: ActiveLyricState;
}) {
  if (state.lineIndex < 0) return null;

  const start = Math.max(0, state.lineIndex - 4);
  const windowLines = timedLines.slice(start, state.lineIndex + 1);

  // Alternate sender groups of 1-2 lines so consecutive lines stack with authentic tails
  const senderOf = (idx: number): 'sent' | 'received' => {
    const group = Math.floor(idx / 2);
    return group % 2 === 0 ? 'sent' : 'received';
  };

  return (
    <div className="verci-messages-thread">
      {windowLines.map((line, i) => {
        const absIdx = start + i;
        const isCurrent = absIdx === state.lineIndex;
        const sender = senderOf(absIdx);
        const nextSameSender =
          absIdx < state.lineIndex && senderOf(absIdx + 1) === sender;
        const hasTail = !nextSameSender;
        const isMapCard =
          absIdx > 0 &&
          (PLACE_CUE_RE.test(line.text) || absIdx % 7 === 4) &&
          line.words.length >= 3;

        if (isMapCard) {
          const place = RICH_MAP_PLACES[absIdx % RICH_MAP_PLACES.length];
          return (
            <div
              key={`${absIdx}-map`}
              className={`verci-imsg-row is-${sender} ${isCurrent ? 'is-entering-card' : ''}`}
            >
              <div className="verci-imsg-map-card">
                <div className="verci-imsg-map-thumb">
                  <svg viewBox="0 0 260 88" className="verci-imsg-map-svg" role="presentation">
                    <rect width="260" height="88" fill="#17202b" />
                    <path d="M 0 24 L 260 18 M 0 58 L 260 66 M 62 0 L 50 88 M 150 0 L 166 88 M 220 0 L 210 88" stroke="#263445" strokeWidth="5" />
                    <path d="M 28 68 Q 92 48, 134 38 T 224 22" fill="none" stroke="#0a84ff" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="224" cy="22" r="7" fill="#bf5af2" stroke="#ffffff" strokeWidth="2" />
                  </svg>
                  <span className="verci-imsg-map-badge">Maps</span>
                </div>
                <div className="verci-imsg-map-body">
                  <div className="verci-imsg-text">
                    {isCurrent
                      ? line.words.map((w, wi) =>
                          wi <= state.wordIndex ? (
                            <span
                              key={wi}
                              className={`verci-imsg-word ${wi === state.wordIndex ? 'is-fresh' : ''}`}
                            >
                              {w.text}{' '}
                            </span>
                          ) : null
                        )
                      : line.text}
                  </div>
                  <div className="verci-imsg-map-sub">
                    <Navigation size={11} />
                    <span>{place}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div key={absIdx} className={`verci-imsg-row is-${sender}`}>
            <div
              className={`verci-imsg-bubble is-${sender} ${hasTail ? 'has-tail' : ''} ${isCurrent ? 'is-active' : ''}`}
            >
              {isCurrent
                ? line.words.map((w, wi) =>
                    wi <= state.wordIndex ? (
                      <span
                        key={wi}
                        className={`verci-imsg-word ${wi === state.wordIndex ? 'is-fresh' : ''}`}
                      >
                        {w.text}{' '}
                      </span>
                    ) : null
                  )
                : line.text}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function NativeMoneyScene({
  timedLines,
  state,
  track,
}: {
  timedLines: TimedLyricLine[];
  state: ActiveLyricState;
  track: Track;
}) {
  if (state.lineIndex < 0) return null;

  const start = Math.max(0, state.lineIndex - 3);
  const windowLines = timedLines.slice(start, state.lineIndex + 1).reverse();
  const runningBalance = (124.5 + (state.lineIndex + 1) * 7.25).toFixed(2);

  return (
    <div className="verci-money-shell">
      <div className="verci-money-header">
        <div className="verci-money-pill">
          <CreditCard size={14} />
          <span>Apple Cash</span>
        </div>
        <div className="verci-money-balance">${runningBalance}</div>
      </div>

      <div className="verci-money-list">
        {windowLines.map((line, idx) => {
          const absIdx = state.lineIndex - idx;
          const isCurrent = absIdx === state.lineIndex;
          const isCredit = absIdx % 3 !== 1;
          const amount = (2.4 + ((absIdx * 7 + line.words.length * 3) % 45) + 0.15 * (absIdx % 6)).toFixed(2);
          const icon = matchWordIcon(line.text) ?? 'coins';

          return (
            <div
              key={absIdx}
              className={`verci-money-card ${isCurrent ? 'is-current' : 'is-past'}`}
            >
              <div className={`verci-money-avatar ${isCredit ? 'is-green' : 'is-slate'}`}>
                <WordIcon icon={icon} size={18} color="#ffffff" />
              </div>
              <div className="verci-money-meta">
                <div className="verci-money-title">
                  {isCurrent
                    ? line.words.map((w, wi) =>
                        wi <= state.wordIndex ? (
                          <span
                            key={wi}
                            className={`verci-imsg-word ${wi === state.wordIndex ? 'is-fresh' : ''}`}
                          >
                            {w.text}{' '}
                          </span>
                        ) : null
                      )
                    : line.text}
                </div>
                <div className="verci-money-sub">
                  {track.artist} · {isCurrent ? 'Now' : `${idx}m ago`}
                </div>
              </div>
              <div className={`verci-money-amount ${isCredit ? 'is-credit' : ''}`}>
                {isCredit ? `+$${amount}` : `-$${amount}`}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const SF_WAYPOINTS = [
  { name: 'Golden Gate Bridge', x: 118, y: 84 },
  { name: 'Presidio Overlook', x: 176, y: 128 },
  { name: 'Palace of Fine Arts', x: 248, y: 112 },
  { name: "Fisherman's Wharf", x: 356, y: 102 },
  { name: 'Coit Tower', x: 422, y: 132 },
  { name: 'Chinatown Gate', x: 432, y: 186 },
  { name: 'Embarcadero Pier', x: 516, y: 170 },
  { name: 'Market Street', x: 446, y: 232 },
  { name: 'Alamo Square', x: 320, y: 244 },
  { name: 'Mission Dolores', x: 368, y: 314 },
  { name: 'Twin Peaks', x: 238, y: 322 },
  { name: 'Golden Gate Park', x: 146, y: 236 },
];

function NativeMapScene({ state }: { state: ActiveLyricState }) {
  const line = state.activeLine;
  if (!line || state.lineIndex < 0) return null;

  const wpIndex = state.lineIndex % SF_WAYPOINTS.length;
  const activeWp = SF_WAYPOINTS[wpIndex];
  const visited = SF_WAYPOINTS.slice(0, wpIndex + 1);
  const routePoints = visited.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="verci-sf-map-card">
      <div className="verci-sf-map-topbar">
        <span className="verci-sf-map-chip">
          <Navigation size={12} />
          <span>San Francisco Walk · {activeWp.name}</span>
        </span>
        <span className="verci-sf-map-brand">Apple Maps</span>
      </div>

      <div className="verci-sf-map-canvas">
        <svg viewBox="0 0 640 380" className="verci-sf-svg" role="presentation">
          {/* SF Bay & Pacific water */}
          <rect width="640" height="380" fill="#0d1c2e" />
          {/* San Francisco peninsula landmass */}
          <path
            d="M 74 370 L 74 120 Q 126 74, 240 82 L 380 78 Q 470 96, 542 162 L 560 370 Z"
            fill="#182230"
            stroke="#243448"
            strokeWidth="2"
          />
          {/* Parks (Golden Gate Park + Presidio) */}
          <rect x="108" y="216" width="150" height="36" rx="10" fill="#17342b" />
          <path d="M 118 106 L 230 96 L 220 144 L 122 146 Z" fill="#17342b" />
          {/* Dark street grid */}
          <g stroke="#263547" strokeWidth="1.5" opacity="0.72">
            <line x1="90" y1="168" x2="520" y2="168" />
            <line x1="90" y1="214" x2="540" y2="214" />
            <line x1="90" y1="268" x2="540" y2="268" />
            <line x1="90" y1="318" x2="540" y2="318" />
            <line x1="180" y1="90" x2="180" y2="365" />
            <line x1="268" y1="88" x2="268" y2="365" />
            <line x1="356" y1="88" x2="356" y2="365" />
            <line x1="444" y1="112" x2="444" y2="365" />
          </g>

          {/* Walking route polyline */}
          {visited.length > 1 && (
            <polyline
              points={routePoints}
              fill="none"
              stroke="#0a84ff"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: 'drop-shadow(0 0 8px rgba(10, 132, 255, 0.7))' }}
            />
          )}

          {/* Previous pins */}
          {visited.slice(0, -1).map((p, idx) => (
            <circle key={idx} cx={p.x} cy={p.y} r="4.5" fill="#64d2ff" stroke="#0b1320" strokeWidth="1.5" />
          ))}

          {/* Active pulsing SF walking pin */}
          <circle cx={activeWp.x} cy={activeWp.y} r="18" fill="#0a84ff" fillOpacity="0.24" />
          <circle cx={activeWp.x} cy={activeWp.y} r="8" fill="#0a84ff" stroke="#ffffff" strokeWidth="2.5" />
        </svg>

        {/* Lyric Pin Callout Pill */}
        <div className="verci-sf-callout">
          <span className="verci-sf-pin-dot">
            <MapPin size={15} />
          </span>
          <div className="verci-sf-callout-text">
            {line.words.map((w, wi) =>
              wi <= state.wordIndex ? (
                <span
                  key={wi}
                  className={`verci-imsg-word ${wi === state.wordIndex ? 'is-fresh' : ''}`}
                >
                  {w.text}{' '}
                </span>
              ) : null
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NativeNotificationsScene({
  timedLines,
  state,
  track,
}: {
  timedLines: TimedLyricLine[];
  state: ActiveLyricState;
  track: Track;
}) {
  if (state.lineIndex < 0) return null;

  const start = Math.max(0, state.lineIndex - 3);
  const stack = timedLines.slice(start, state.lineIndex + 1).reverse();

  return (
    <div className="verci-notif-shell">
      {/* Compact iOS Lock-Screen Widget Pill */}
      <div className="verci-notif-widget">
        <div className="verci-notif-widget-icon">
          <Music2 size={14} />
        </div>
        <span className="verci-notif-widget-title">{track.title}</span>
        <span className="verci-notif-widget-dot">·</span>
        <span className="verci-notif-widget-artist">{track.artist}</span>
      </div>

      {/* Stacked iOS Lock-Screen Notification Banners */}
      <div className="verci-notif-stack">
        {stack.map((line, depth) => {
          const absIdx = state.lineIndex - depth;
          const isTop = depth === 0;
          const icon = matchWordIcon(line.text) ?? 'music';

          return (
            <div
              key={absIdx}
              className={`verci-notif-card ${isTop ? 'is-top' : 'is-stacked'}`}
              style={{
                transform: `scale(${1 - depth * 0.045}) translateY(${depth * -6}px)`,
                opacity: Math.max(0.32, 1 - depth * 0.24),
                zIndex: 10 - depth,
              }}
            >
              <div className="verci-notif-app-icon">
                <WordIcon icon={icon} size={17} color="#ffffff" />
              </div>
              <div className="verci-notif-content">
                <div className="verci-notif-head">
                  <span className="verci-notif-sender">{track.artist}</span>
                  <span className="verci-notif-time">{isTop ? 'now' : `${depth}m ago`}</span>
                </div>
                <div className="verci-notif-body">
                  {isTop
                    ? line.words.map((w, wi) =>
                        wi <= state.wordIndex ? (
                          <span
                            key={wi}
                            className={`verci-imsg-word ${wi === state.wordIndex ? 'is-fresh' : ''}`}
                          >
                            {w.text}{' '}
                          </span>
                        ) : null
                      )
                    : line.text}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ============================================================================
   MUSICAL WAITING / INTRO / INTERLUDE ANIMATION
   (Luminous harmonic wave + breathing acoustic halos while music plays before vocals)
   ============================================================================ */

const WAVE_BARS = [
  { amp: 0.42, delay: '0s', dur: '1.18s' },
  { amp: 0.72, delay: '-0.22s', dur: '0.96s' },
  { amp: 0.56, delay: '-0.54s', dur: '1.32s' },
  { amp: 0.94, delay: '-0.14s', dur: '0.88s' },
  { amp: 1.0, delay: '-0.42s', dur: '1.05s' },
  { amp: 0.88, delay: '-0.68s', dur: '0.92s' },
  { amp: 0.62, delay: '-0.31s', dur: '1.24s' },
  { amp: 0.76, delay: '-0.49s', dur: '1.02s' },
  { amp: 0.44, delay: '-0.18s', dur: '1.15s' },
];

function MusicalWaitingScene({
  isPlaying,
  colors,
  mode,
  nextCueInSec,
}: {
  isPlaying: boolean;
  colors: ResolvedColors;
  mode: 'waiting' | 'instrumental' | 'loading';
  nextCueInSec: number | null;
}) {
  const imminent = nextCueInSec !== null && nextCueInSec <= 2.6;
  const label =
    mode === 'loading'
      ? 'Syncing lyrics'
      : mode === 'instrumental'
        ? 'Instrumental'
        : !isPlaying
          ? 'Press play for synced lyrics'
          : imminent
            ? 'Vocals coming in'
            : nextCueInSec !== null && nextCueInSec >= 1
              ? `Music · vocals in ${Math.ceil(nextCueInSec)}s`
              : 'Music playing';

  return (
    <div
      className={`verci-music-wait ${isPlaying ? 'is-playing' : 'is-paused'} ${imminent ? 'is-imminent' : ''}`}
      aria-label={label}
    >
      <div className="verci-wait-halos" aria-hidden="true">
        <span className="verci-wait-ring is-outer" style={{ borderColor: colors.highlight }} />
        <span className="verci-wait-ring is-inner" style={{ borderColor: colors.text }} />
      </div>

      <div className="verci-wait-bars" aria-hidden="true">
        {WAVE_BARS.map((bar, i) => (
          <span
            key={i}
            className="verci-wait-bar"
            style={
              {
                '--bar-amp': String(bar.amp),
                animationDelay: bar.delay,
                animationDuration: imminent ? '0.68s' : bar.dur,
                background: `linear-gradient(180deg, ${colors.text} 0%, ${colors.highlight} 100%)`,
                boxShadow: isPlaying ? `0 0 18px ${colors.highlight}66` : 'none',
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="verci-wait-caption">
        <span className="verci-wait-dot" style={{ backgroundColor: colors.highlight }} />
        <span>{label}</span>
      </div>
    </div>
  );
}

/* ============================================================================
   MAIN FULL-SCREEN ARTWORK OVERLAY COMPONENT
   ============================================================================ */

// Small visual lead (+120ms) so word entrance animations hit right on the vocal attack
const VISUAL_ATTACK_LEAD_SEC = 0.12;

export function VerciLyricsOverlay({
  visible,
  compact = false,
  loading,
  lyrics,
  track,
  palette,
  style,
  font,
  size,
  matchAlbumColor,
  textColor,
  highlightColor,
  secondaryColor,
  isPlaying,
  currentTime,
  duration,
  syncOffset,
  getPlaybackTime,
}: VerciLyricsOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const timedLines = useMemo(() => {
    if (!lyrics?.syncedLyrics) return [];
    return buildTimedLines(parseLrc(lyrics.syncedLyrics), duration || track.duration);
  }, [lyrics?.syncedLyrics, duration, track.duration]);

  // Drift-free 60 FPS playback clock that ONLY commits React state when visible lyric state changes
  // (avoids 60 FPS React re-renders fighting the WebGL motion artwork video compositor)
  const anchorRef = useRef({ rawTime: currentTime, atMs: performance.now() });
  const getPlaybackTimeRef = useRef(getPlaybackTime);
  getPlaybackTimeRef.current = getPlaybackTime;
  const needsContinuousProgress =
    style === 'karaoke_glass' ||
    style === 'cinema_sub' ||
    style === 'codestyle' ||
    style === 'codestyle_visual' ||
    style === 'branches' ||
    style === 'web';

  const [renderTime, setRenderTime] = useState(currentTime);
  const lastCommitSigRef = useRef('');

  const lastTrackIdRef = useRef(track.id);
  useEffect(() => {
    const trackChanged = lastTrackIdRef.current !== track.id;
    lastTrackIdRef.current = track.id;
    const delta = Math.abs(currentTime - anchorRef.current.rawTime);
    if (trackChanged || !isPlaying || delta > 0.65) {
      anchorRef.current = { rawTime: currentTime, atMs: performance.now() };
      lastCommitSigRef.current = '';
      setRenderTime(currentTime);
    }
  }, [currentTime, isPlaying, track.id]);

  useEffect(() => {
    if (!visible || !isPlaying) return;
    const view = overlayRef.current?.ownerDocument.defaultView ?? window;
    let rafId = 0;

    const tick = () => {
      rafId = view.requestAnimationFrame(tick);
      const nowMs = performance.now();

      const live = getPlaybackTimeRef.current?.();
      if (typeof live === 'number' && Number.isFinite(live)) {
        const diff = live - anchorRef.current.rawTime;
        if (Math.abs(diff) > 0.004) {
          anchorRef.current = { rawTime: live, atMs: nowMs };
        }
      }

      const elapsed = Math.min(0.28, Math.max(0, (nowMs - anchorRef.current.atMs) / 1000));
      const nowSec = anchorRef.current.rawTime + elapsed;

      let sig: string;
      if (timedLines.length === 0) {
        sig = `plain:${Math.floor(nowSec)}`;
      } else {
        const st = getActiveLyricState(timedLines, nowSec, syncOffset + VISUAL_ATTACK_LEAD_SEC);
        const cueCeil = st.nextCueInSec !== null ? Math.ceil(st.nextCueInSec) : -1;
        const progBucket = needsContinuousProgress
          ? Math.floor(st.wordProgress * 12) + Math.floor(st.lineProgress * 20) * 100
          : 0;
        sig = `${st.lineIndex}:${st.wordIndex}:${st.waitingForLyrics ? 1 : 0}:${cueCeil}:${progBucket}`;
      }

      if (sig !== lastCommitSigRef.current) {
        lastCommitSigRef.current = sig;
        setRenderTime(nowSec);
      }
    };

    rafId = view.requestAnimationFrame(tick);
    return () => view.cancelAnimationFrame(rafId);
  }, [visible, isPlaying, timedLines, syncOffset, needsContinuousProgress]);

  const lyricState = useMemo(
    () => getActiveLyricState(timedLines, renderTime, syncOffset + VISUAL_ATTACK_LEAD_SEC),
    [timedLines, renderTime, syncOffset]
  );

  const colors = useMemo(
    () =>
      resolveColors(
        palette,
        matchAlbumColor,
        textColor,
        highlightColor,
        secondaryColor
      ),
    [palette, matchAlbumColor, textColor, highlightColor, secondaryColor]
  );

  // Fallback lines for plain (unsynced) lyrics so overlay still works gracefully
  const plainLines = useMemo(() => {
    if (timedLines.length > 0 || !lyrics?.plainLyrics) return [];
    return lyrics.plainLyrics
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }, [timedLines.length, lyrics?.plainLyrics]);

  if (!visible) return null;

  const meta = VERCI_STYLE_MAP[style];
  const fontStack = meta.usesNativeColors ? LYRICS_FONT_STACK.sf_pro : LYRICS_FONT_STACK[font];
  const clampedScale = Math.max(0.75, Math.min(1.55, size));

  const renderStyleScene = () => {
    if (loading) {
      return (
        <MusicalWaitingScene
          isPlaying={isPlaying}
          colors={colors}
          mode="loading"
          nextCueInSec={null}
        />
      );
    }

    if (lyrics?.instrumental) {
      return (
        <MusicalWaitingScene
          isPlaying={isPlaying}
          colors={colors}
          mode="instrumental"
          nextCueInSec={null}
        />
      );
    }

    if (timedLines.length === 0) {
      if (plainLines.length > 0) {
        const effDur = Math.max(30, duration || track.duration || 180);
        const estIdx = Math.min(
          plainLines.length - 1,
          Math.floor((renderTime / effDur) * plainLines.length)
        );
        return (
          <div className="verci-plain-overlay">
            <p className="verci-plain-line" style={{ color: colors.text }}>
              {plainLines[estIdx]}
            </p>
          </div>
        );
      }
      return (
        <MusicalWaitingScene
          isPlaying={isPlaying}
          colors={colors}
          mode="instrumental"
          nextCueInSec={null}
        />
      );
    }

    // Intro before first lyric line OR instrumental interlude between verses
    if (!lyricState.activeLine || lyricState.waitingForLyrics) {
      return (
        <MusicalWaitingScene
          isPlaying={isPlaying}
          colors={colors}
          mode="waiting"
          nextCueInSec={lyricState.nextCueInSec}
        />
      );
    }

    switch (style) {
      case 'karaoke_glass':
        return <KaraokeGlassScene timedLines={timedLines} state={lyricState} colors={colors} />;
      case 'cinema_sub':
        return <CinemaSubScene state={lyricState} colors={colors} track={track} />;
      case 'liquid_glow':
        return <LiquidGlowScene state={lyricState} colors={colors} />;
      case 'vinyl_sleeve':
        return (
          <VinylSleeveScene
            state={lyricState}
            colors={colors}
            track={track}
            isPlaying={isPlaying}
          />
        );
      case 'ship':
        return <ShipScene state={lyricState} colors={colors} />;
      case 'fisheye':
        return <FisheyeScene state={lyricState} colors={colors} withIcons={false} />;
      case 'visual':
        return <VisualScene state={lyricState} colors={colors} />;
      case 'fisheye_visual':
        return <FisheyeScene state={lyricState} colors={colors} withIcons />;
      case 'codestyle':
        return <CodestyleScene state={lyricState} colors={colors} withIcons={false} track={track} />;
      case 'codestyle_visual':
        return <CodestyleScene state={lyricState} colors={colors} withIcons track={track} />;
      case 'branches':
        return <BranchesScene state={lyricState} colors={colors} />;
      case 'web':
        return <WebScene state={lyricState} colors={colors} />;
      case 'constellation':
        return <ConstellationScene state={lyricState} colors={colors} />;
      case 'native_messages':
        return <NativeMessagesScene timedLines={timedLines} state={lyricState} />;
      case 'native_money':
        return <NativeMoneyScene timedLines={timedLines} state={lyricState} track={track} />;
      case 'native_map':
        return <NativeMapScene state={lyricState} />;
      case 'native_notifications':
        return (
          <NativeNotificationsScene timedLines={timedLines} state={lyricState} track={track} />
        );
    }
  };

  return (
    <div
      ref={overlayRef}
      className={`verci-overlay style-${style}${compact ? ' is-compact-lyrics' : ''}`}
      aria-live="polite"
      aria-label="Synced lyrics overlay"
      style={
        {
          fontFamily: fontStack,
          '--verci-scale': String(clampedScale),
          '--verci-text': colors.text,
          '--verci-highlight': colors.highlight,
          '--verci-secondary': colors.secondary,
        } as CSSProperties
      }
    >
      <div className="verci-scale-frame" style={{ transform: `scale(${clampedScale})` }}>
        {renderStyleScene()}
      </div>
      {compact && !lyricState.waitingForLyrics && lyricState.activeLine &&
        (style === 'branches' || style === 'web' || style === 'constellation') && (
        <p className="verci-compact-caption">{lyricState.activeLine.text}</p>
      )}
    </div>
  );
}
