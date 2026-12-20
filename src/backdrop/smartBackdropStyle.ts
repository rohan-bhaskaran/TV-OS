import type { BackdropStyle, RimPalette, Track } from '../types';
import { rgbToHsv } from '../rim/dominantColors';

export interface SmartBackdropInput {
  track: Track;
  palette: RimPalette;
  bpm: number | null;
  instrumental?: boolean;
  hasMotionVideo?: boolean;
}

export interface SmartBackdropDecision {
  style: BackdropStyle;
  reason: string;
}

export const BACKDROP_STYLE_ORDER: BackdropStyle[] = [
  'liquid_wave',
  'aurora_silk',
  'prism_glass',
  'cinema_flare',
  'velvet_bokeh',
  'vinyl_pulse',
  'noir_halo',
  'pure_crisp',
];

export const BACKDROP_STYLE_LABELS: Record<BackdropStyle, string> = {
  liquid_wave: 'Liquid Wave',
  aurora_silk: 'Aurora Silk',
  prism_glass: 'Prism Glass',
  cinema_flare: 'Cinema Flare',
  velvet_bokeh: 'Velvet Bokeh',
  vinyl_pulse: 'Beat Pulse',
  noir_halo: 'Studio Halo',
  pure_crisp: 'Studio Crisp',
};

const PRISM_RE =
  /\b(prism|crystal|glass|diamond|chrome|mirror|iridescent|hyper|neon|electro|pop|shimmer|disco|club|dance|future)\b/i;
const CINEMA_RE =
  /\b(blinding|lights|midnight|night|drive|synth|synthwave|retro|80s|sunset|horizon|cinema|soundtrack|score|film|odyssey|city|cyber|after hours|outrun|starboy)\b/i;
const BOKEH_RE =
  /\b(acoustic|romance|romantic|love|ballad|jazz|soul|velvet|warm|golden|amber|slow|soft|r&b|rnb|unplugged|piano|serenade|lullaby|sunset)\b/i;
const AURORA_RE =
  /\b(aurora|celestial|ethereal|dream|cloud|sky|moon|starlight|cosmos|nebula|angel|halo|float|ambient|space|heaven)\b/i;
const PULSE_RE =
  /\b(bass|trap|hip|rap|drop|boom|beat|808|drill|rage|kick|workout|remix|rave|party|turbo|burn|hard|daft|punk)\b/i;
const NOIR_RE =
  /\b(noir|dark|shadow|black|monochrome|rain|lofi|lo-fi|nocturne|interlude|quiet|lonely|ghost|midnight rain|melancholy|sad|acoustic)\b/i;
const WAVE_RE =
  /\b(ocean|wave|tidal|water|sea|beach|coast|summer|surf|groove|funk|indie|breeze|island|tropical)\b/i;

function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2);
  return Math.min(d, 1 - d);
}

/**
 * Studio-quality Artwork FX auto-selector based on:
 *  1. Live animated motion cover availability (avoids over-warping video)
 *  2. Live measured BPM (when Beat Sync is active)
 *  3. Track mood/genre cues & instrumental flag
 *  4. Artwork HSV palette character (hue family, saturation, luminance, contrast) & track length
 */
export function chooseSmartBackdropStyle(input: SmartBackdropInput): SmartBackdropDecision {
  const { track, palette, bpm, instrumental = false, hasMotionVideo = false } = input;
  const text = `${track.title} ${track.artist} ${track.album}`;

  const [h1, s1, v1] = rgbToHsv(palette.hot[0], palette.hot[1], palette.hot[2]);
  const [h2, s2, v2] = rgbToHsv(palette.deep[0], palette.deep[1], palette.deep[2]);
  const avgSat = (s1 + s2) * 0.5;
  const avgVal = (v1 + v2) * 0.5;
  const spread = hueDistance(h1, h2);

  // 1. Live motion cover already animates; pair with refined studio framing
  if (hasMotionVideo) {
    if (avgSat < 0.3 || avgVal < 0.38) {
      return { style: 'noir_halo', reason: 'Live cover · studio halo framing' };
    }
    if (CINEMA_RE.test(text) || spread >= 0.25) {
      return { style: 'cinema_flare', reason: 'Live cover · subtle cinema flare' };
    }
    return { style: 'pure_crisp', reason: 'Live cover · studio crisp framing' };
  }

  // 2. Live measured tempo takes priority when Beat Sync is active
  if (bpm !== null && bpm >= 50 && bpm <= 220) {
    if (bpm >= 128) {
      return spread >= 0.22
        ? { style: 'prism_glass', reason: `High tempo · ${bpm} BPM prism` }
        : { style: 'vinyl_pulse', reason: `High tempo · ${bpm} BPM pulse` };
    }
    if (bpm >= 108) {
      return avgSat >= 0.5
        ? { style: 'liquid_wave', reason: `Upbeat groove · ${bpm} BPM` }
        : { style: 'cinema_flare', reason: `Driving pace · ${bpm} BPM` };
    }
    if (bpm >= 88) {
      return { style: 'aurora_silk', reason: `Mid-tempo flow · ${bpm} BPM` };
    }
    return avgSat < 0.35
      ? { style: 'noir_halo', reason: `Slow moody tempo · ${bpm} BPM` }
      : { style: 'velvet_bokeh', reason: `Warm slow tempo · ${bpm} BPM` };
  }

  // 3. Thematic and genre studio cues
  if (NOIR_RE.test(text) && (avgSat < 0.42 || avgVal < 0.48)) {
    return { style: 'noir_halo', reason: 'Moody studio gallery halo' };
  }
  if (CINEMA_RE.test(text)) {
    return { style: 'cinema_flare', reason: 'Widescreen anamorphic glow' };
  }
  if (PRISM_RE.test(text)) {
    return { style: 'prism_glass', reason: 'Fluted studio prism glass' };
  }
  if (BOKEH_RE.test(text)) {
    return { style: 'velvet_bokeh', reason: 'Warm velvet lens bokeh' };
  }
  if (AURORA_RE.test(text) || instrumental) {
    return avgSat < 0.35
      ? { style: 'noir_halo', reason: 'Atmospheric studio spotlight' }
      : { style: 'aurora_silk', reason: 'Ethereal silk curtain flow' };
  }
  if (PULSE_RE.test(text)) {
    return { style: 'vinyl_pulse', reason: 'Rhythmic radial beat pulse' };
  }
  if (WAVE_RE.test(text)) {
    return { style: 'liquid_wave', reason: 'Fluid liquid wave caustics' };
  }

  // 4. Palette-driven studio pairing when title/genre is neutral
  if (avgSat < 0.28 || avgVal < 0.36) {
    return { style: 'noir_halo', reason: 'Moody low-key cover art' };
  }
  if (spread >= 0.28 && avgSat >= 0.55) {
    return { style: 'prism_glass', reason: 'High-contrast vivid artwork' };
  }
  if ((h1 < 0.14 || h1 > 0.88) && avgSat >= 0.38) {
    return { style: 'velvet_bokeh', reason: 'Warm studio palette bokeh' };
  }
  if (h1 >= 0.45 && h1 <= 0.68) {
    return { style: 'liquid_wave', reason: 'Cool liquid wave reflections' };
  }
  if (h1 > 0.68 && h1 <= 0.88) {
    return { style: 'aurora_silk', reason: 'Luminous violet silk drift' };
  }
  if (track.duration >= 280) {
    return { style: 'cinema_flare', reason: 'Cinematic long-form pacing' };
  }
  if (track.duration > 0 && track.duration <= 200 && avgSat >= 0.45) {
    return { style: 'vinyl_pulse', reason: 'Punchy studio pulse' };
  }
  return { style: 'liquid_wave', reason: 'Balanced studio liquid motion' };
}
