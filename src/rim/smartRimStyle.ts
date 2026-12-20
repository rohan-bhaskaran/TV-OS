import type { RimPalette, RimStyle, Track } from '../types';
import { rgbToHsv } from './dominantColors';

export interface SmartRimInput {
  track: Track;
  palette: RimPalette;
  bpm: number | null;
  instrumental?: boolean;
}

export interface SmartRimDecision {
  style: RimStyle;
  reason: string;
}

export const RIM_STYLE_LABELS: Record<RimStyle, string> = {
  ambient: 'Ambient',
  orbit: 'Orbit',
  dual_orbit: 'Dual Orbit',
  pulse: 'Pulse',
  sides: 'Side Curtains',
  wave: 'Wave',
  aurora: 'Aurora',
  prism: 'Prism',
  corners: 'Corner Halos',
  horizon: 'Horizon Glow',
};

const AURORA_RE =
  /\b(aurora|northern|sky|starlight|celestial|ethereal|heaven|moon|cosmos|nebula|cloud|angel|halo|float)\b/i;
const PRISM_RE =
  /\b(prism|rainbow|crystal|diamond|glass|iridescent|chrome|mirror|shimmer|glitter|kaleidoscope|psychedelic)\b/i;
const HORIZON_RE =
  /\b(sunset|sunrise|horizon|golden|warm|amber|dawn|dusk|ocean|beach|coast|summer night|velvet|soul|jazz)\b/i;

const HIGH_ENERGY_RE =
  /\b(blinding|lights|midnight|electric|neon|synth|remix|club|rave|dance|hyper|turbo|rush|fire|burn|wild|party|fast|run|night|city|cyber)\b/i;
const GROOVE_RE =
  /\b(safe|sound|funk|groove|disco|pop|summer|sun|magic|bounce|vibe|feel|love|crush|gold|star|wave|tidal|dream)\b/i;
const BASS_PULSE_RE =
  /\b(bass|trap|drop|hip|rap|beat|boom|hard|dark|heavy|drill|rage|kick|808|daft|punk|weeknd|malone)\b/i;
const CALM_RE =
  /\b(acoustic|piano|ambient|sleep|lofi|lo-fi|chill|rain|ballad|unplugged|orchestra|nocturne|interlude|slow|soft|quiet|lullaby|calm)\b/i;

function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2);
  return Math.min(d, 1 - d);
}

/**
 * Smartly selects the best border rim style for the current song using:
 *  1. Real-time detected BPM (when live Beat Sync is active)
 *  2. Track mood/genre cues & instrumental flag
 *  3. Album artwork palette saturation, brightness, and dual-color hue contrast
 */
export function chooseSmartRimStyle(input: SmartRimInput): SmartRimDecision {
  const { track, palette, bpm, instrumental = false } = input;
  const text = `${track.title} ${track.artist} ${track.album}`;

  const [h1, s1, v1] = rgbToHsv(palette.hot[0], palette.hot[1], palette.hot[2]);
  const [h2, s2, v2] = rgbToHsv(palette.deep[0], palette.deep[1], palette.deep[2]);
  const avgSat = (s1 + s2) * 0.5;
  const avgVal = (v1 + v2) * 0.5;
  const spread = hueDistance(h1, h2);

  // 1. Live measured tempo takes highest priority when Beat Sync is active
  if (bpm !== null && bpm >= 50 && bpm <= 220) {
    if (bpm >= 130) {
      return { style: 'dual_orbit', reason: `High tempo · ${bpm} BPM` };
    }
    if (bpm >= 115) {
      return spread >= 0.2
        ? { style: 'wave', reason: `Upbeat groove · ${bpm} BPM` }
        : { style: 'orbit', reason: `Driving tempo · ${bpm} BPM` };
    }
    if (bpm >= 94) {
      return { style: 'pulse', reason: `Mid-tempo beat · ${bpm} BPM` };
    }
    return avgSat < 0.45
      ? { style: 'sides', reason: `Chill tempo · ${bpm} BPM` }
      : { style: 'ambient', reason: `Relaxed tempo · ${bpm} BPM` };
  }

  // 2. Instrumental or explicitly calm/acoustic tracks
  if (instrumental || CALM_RE.test(text)) {
    return avgSat < 0.45
      ? { style: 'sides', reason: 'Calm atmospheric track' }
      : { style: 'aurora', reason: 'Ethereal ambient curtains' };
  }

  // 2b. Thematic aesthetic rim cues (Aurora, Prism, Horizon)
  if (PRISM_RE.test(text)) {
    return { style: 'prism', reason: 'Iridescent prism shimmer' };
  }
  if (AURORA_RE.test(text)) {
    return { style: 'aurora', reason: 'Celestial aurora curtains' };
  }
  if (HORIZON_RE.test(text)) {
    return { style: 'horizon', reason: 'Warm cinematic horizon glow' };
  }

  // 3. High-energy synthwave / night / electronic cues
  if (HIGH_ENERGY_RE.test(text)) {
    if (spread >= 0.18 && avgSat >= 0.45) {
      return { style: 'dual_orbit', reason: 'High-energy dual contrast' };
    }
    return { style: 'orbit', reason: 'Driving synth energy' };
  }

  // 4. Upbeat vibrant dual-color pop / indie groove
  if (GROOVE_RE.test(text) && spread >= 0.22 && avgSat >= 0.4) {
    return { style: 'wave', reason: 'Upbeat vivid contrast' };
  }

  // 5. Bass / rhythmic / longer electronic cuts
  if (BASS_PULSE_RE.test(text)) {
    return track.duration >= 280
      ? { style: 'pulse', reason: 'Deep rhythmic groove' }
      : { style: 'orbit', reason: 'Punchy rhythmic beat' };
  }

  // 6. Fallback purely from artwork color character & track length
  if (avgSat < 0.28 || avgVal < 0.35) {
    return { style: 'sides', reason: 'Moody monochrome cover' };
  }
  if (spread >= 0.3 && avgSat >= 0.55) {
    return { style: 'wave', reason: 'Vibrant contrasting palette' };
  }
  if (track.duration > 0 && track.duration <= 210 && avgSat >= 0.5) {
    return { style: 'orbit', reason: 'Energetic track pacing' };
  }
  if (track.duration >= 300) {
    return { style: 'corners', reason: 'Sculptural corner halos' };
  }
  return { style: 'horizon', reason: 'Cinematic horizon glow' };
}
