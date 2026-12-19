import type { RgbTuple, RimPalette } from '../types';

export function hexToRgb(hex: string): RgbTuple {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const n = parseInt(full.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]: RgbTuple): string {
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const s = max > 1e-5 ? d / max : 0;
  return [h, s, max];
}

export function hsvToRgb(h: number, s: number, v: number): RgbTuple {
  const hh = ((h % 1) + 1) % 1;
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const i = Math.floor(hh * 6);
  const f = hh * 6 - i;
  const p = vv * (1 - ss);
  const q = vv * (1 - f * ss);
  const t = vv * (1 - (1 - f) * ss);
  switch (i % 6) {
    case 0:
      return [vv, t, p];
    case 1:
      return [q, vv, p];
    case 2:
      return [p, vv, t];
    case 3:
      return [p, q, vv];
    case 4:
      return [t, p, vv];
    default:
      return [vv, p, q];
  }
}

function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2);
  return Math.min(d, 1 - d);
}

function boostForRim([r, g, b]: RgbTuple): RgbTuple {
  const max = Math.max(r, g, b);
  if (max < 0.15) return [0.35, 0.35, 0.45];
  // Ensure luminous rim glow even on dark album covers
  const scale = max < 0.6 ? 0.72 / max : 1.0;
  return [Math.min(1, r * scale), Math.min(1, g * scale), Math.min(1, b * scale)];
}

function liftForUiAccent([r, g, b]: RgbTuple, minV = 0.78, satCap = 0.85): RgbTuple {
  const [h, s, v] = rgbToHsv(r, g, b);
  return hsvToRgb(h, Math.min(satCap, Math.max(0.25, s)), Math.max(minV, v));
}

export function buildAccents(hot: RgbTuple, deep: RgbTuple, tertiary?: RgbTuple): [RgbTuple, RgbTuple, RgbTuple] {
  const a1 = liftForUiAccent(hot, 0.82, 0.9);
  const a2 = liftForUiAccent(deep, 0.74, 0.85);
  const base3: RgbTuple = tertiary ?? lerpRgb(hot, deep, 0.5);
  const a3 = liftForUiAccent(base3, 0.88, 0.52);
  return [a1, a2, a3];
}

export const FALLBACK_PALETTE: RimPalette = {
  hot: [1.0, 0.24, 0.2],
  deep: [0.55, 0.05, 0.07],
  balance: 0.5,
  accents: buildAccents([1.0, 0.24, 0.2], [0.55, 0.05, 0.07]),
};

/**
 * Extracts two strongest vibrant dominant colors (Hot, Deep), loop Balance,
 * and three UI accent colors (AccentColor1..3) from RGBA pixel data.
 * Mirrors Lumn.Core's DominantColors + RimColorModel behavior.
 */
export function extractPaletteFromRgba(pixels: Uint8ClampedArray): RimPalette {
  const buckets = Array.from({ length: 24 }, () => ({
    weight: 0,
    r: 0,
    g: 0,
    b: 0,
  }));

  let neutralWeight = 0;
  let neutralR = 0;
  let neutralG = 0;
  let neutralB = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 128) continue;
    const r = pixels[i] / 255;
    const g = pixels[i + 1] / 255;
    const b = pixels[i + 2] / 255;
    const [h, s, v] = rgbToHsv(r, g, b);

    // Skip near-black letterbox bars (common in YouTube thumbnails)
    if (v < 0.08) continue;

    if (s < 0.14) {
      const w = 0.25 + v * 0.5;
      neutralWeight += w;
      neutralR += r * w;
      neutralG += g * w;
      neutralB += b * w;
      continue;
    }

    const idx = Math.min(23, Math.floor(h * 24));
    // Favor vivid mid-to-bright tones that pop on a screen-edge glow
    const w = Math.pow(s, 1.45) * (0.35 + 0.65 * v) * (1.0 - Math.max(0, v - 0.94) * 2.0);
    const bucket = buckets[idx];
    bucket.weight += w;
    bucket.r += r * w;
    bucket.g += g * w;
    bucket.b += b * w;
  }

  const ranked = buckets
    .map((b, idx) => ({
      idx,
      hue: (idx + 0.5) / 24,
      weight: b.weight,
      rgb: (b.weight > 0 ? [b.r / b.weight, b.g / b.weight, b.b / b.weight] : [0, 0, 0]) as RgbTuple,
    }))
    .filter((b) => b.weight > 0.5)
    .sort((a, b) => b.weight - a.weight);

  if (ranked.length === 0) {
    if (neutralWeight > 0) {
      const avg: RgbTuple = [
        Math.min(1, (neutralR / neutralWeight) * 1.1),
        Math.min(1, (neutralG / neutralWeight) * 1.1),
        Math.min(1, (neutralB / neutralWeight) * 1.1),
      ];
      const deep: RgbTuple = [avg[0] * 0.72, avg[1] * 0.72, Math.min(1, avg[2] * 0.78)];
      return {
        hot: avg,
        deep,
        balance: 0.5,
        accents: buildAccents(avg, deep),
      };
    }
    return FALLBACK_PALETTE;
  }

  const primary = ranked[0];
  // Pick strongest secondary color perceptually separated in hue (>= ~45 deg)
  const secondary =
    ranked.find((c) => hueDistance(c.hue, primary.hue) >= 0.125) ||
    ranked.find((c) => hueDistance(c.hue, primary.hue) >= 0.07) ||
    null;

  // Optional tertiary accent separated from primary and secondary
  const tertiary =
    ranked.find(
      (c) =>
        hueDistance(c.hue, primary.hue) >= 0.1 &&
        (!secondary || hueDistance(c.hue, secondary.hue) >= 0.1)
    ) || null;

  const hot = boostForRim(primary.rgb);
  const deep: RgbTuple = secondary
    ? boostForRim(secondary.rgb)
    : [hot[0] * 0.45, hot[1] * 0.35, Math.min(1, hot[2] * 0.6 + 0.15)];

  const totalW = primary.weight + (secondary ? secondary.weight : primary.weight);
  const rawBalance = primary.weight / Math.max(totalW, 1e-4);
  const balance = Math.max(0.25, Math.min(0.75, rawBalance));

  return {
    hot,
    deep,
    balance,
    accents: buildAccents(hot, deep, tertiary?.rgb),
  };
}

export async function extractPaletteFromImageUrl(url: string): Promise<RimPalette> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(FALLBACK_PALETTE);
          return;
        }
        // Center-crop to avoid YouTube 16:9 black letterbox strips on square album covers
        const crop = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - crop) / 2;
        const sy = (img.naturalHeight - crop) / 2;
        ctx.drawImage(img, sx, sy, crop, crop, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        resolve(extractPaletteFromRgba(data));
      } catch {
        resolve(FALLBACK_PALETTE);
      }
    };
    img.onerror = () => {
      resolve(FALLBACK_PALETTE);
    };
    img.src = url;
  });
}

export function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}
