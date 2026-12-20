import type { ArtworkCandidate } from '../types';

export interface ArtworkFingerprint {
  hashHi: number;
  hashLo: number;
  rgbGrid: Float32Array; // 4x4x3 = 48 normalized RGB values (0..1)
}

const HASH_W = 9;
const HASH_H = 8;
const THUMB_TIMEOUT_MS = 2800;

/**
 * Rewrites high-res artwork URLs to tiny ~2-15 KB thumbnails so visual deduplication
 * uses <1% bandwidth and never slows down full-res rendering or playback.
 */
export function toArtworkThumbUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();

    if (host.endsWith('.mzstatic.com')) {
      return rawUrl.replace(/\/\d+x\d+[^/]*\.([a-z0-9]+)$/i, '/64x64bb.$1');
    }
    if (host.endsWith('googleusercontent.com') || host.endsWith('ggpht.com')) {
      if (/=w\d+-h\d+/i.test(rawUrl)) {
        return rawUrl.replace(/=w\d+-h\d+[^&\s]*/i, '=w64-h64-l80-rj');
      }
      return `${rawUrl}=w64-h64-l80-rj`;
    }
    if (host === 'coverartarchive.org') {
      return rawUrl.replace(/\/front-\d+$/i, '/front-250');
    }
    if (host === 'i.ytimg.com' || host === 'img.youtube.com') {
      // mqdefault is 320x180 true 16:9 (no 4:3 black letterbox bars) so center-square matches maxresdefault
      return rawUrl.replace(/\/(?:maxresdefault|sddefault|hqdefault)\.jpg$/i, '/mqdefault.jpg');
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

function popcount32(x: number): number {
  let v = x >>> 0;
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export function hammingDistance64(aHi: number, aLo: number, bHi: number, bLo: number): number {
  return popcount32((aHi ^ bHi) >>> 0) + popcount32((aLo ^ bLo) >>> 0);
}

export function colorGridMae(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 1;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

/**
 * Computes a 64-bit difference hash (dHash) and a 4x4 normalized RGB spatial grid
 * from a 9x8 RGBA image buffer (72 pixels).
 */
export function computeArtworkFingerprint(
  rgba: Uint8ClampedArray,
  width = HASH_W,
  height = HASH_H
): ArtworkFingerprint {
  let hashHi = 0;
  let hashLo = 0;
  let bitIdx = 0;

  // 8 rows x 8 horizontal luminance comparisons = 64 bits
  for (let y = 0; y < 8; y++) {
    const sy = Math.min(height - 1, Math.floor((y * height) / 8));
    for (let x = 0; x < 8; x++) {
      const sx1 = Math.min(width - 1, Math.floor((x * width) / 9));
      const sx2 = Math.min(width - 1, Math.floor(((x + 1) * width) / 9));
      const i1 = (sy * width + sx1) * 4;
      const i2 = (sy * width + sx2) * 4;
      const l1 = rgba[i1] * 0.299 + rgba[i1 + 1] * 0.587 + rgba[i1 + 2] * 0.114;
      const l2 = rgba[i2] * 0.299 + rgba[i2 + 1] * 0.587 + rgba[i2 + 2] * 0.114;
      if (l1 > l2) {
        if (bitIdx < 32) {
          hashHi = (hashHi | (1 << bitIdx)) >>> 0;
        } else {
          hashLo = (hashLo | (1 << (bitIdx - 32))) >>> 0;
        }
      }
      bitIdx++;
    }
  }

  // 4x4 spatial RGB signature (averaging 2x2 pixel blocks from the 8x8 region)
  const rgbGrid = new Float32Array(16 * 3);
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = 0; dy < 2; dy++) {
        const py = Math.min(height - 1, gy * 2 + dy);
        for (let dx = 0; dx < 2; dx++) {
          const px = Math.min(width - 1, gx * 2 + dx);
          const idx = (py * width + px) * 4;
          r += rgba[idx];
          g += rgba[idx + 1];
          b += rgba[idx + 2];
          n++;
        }
      }
      const out = (gy * 4 + gx) * 3;
      const denom = n * 255;
      rgbGrid[out] = r / denom;
      rgbGrid[out + 1] = g / denom;
      rgbGrid[out + 2] = b / denom;
    }
  }

  return { hashHi, hashLo, rgbGrid };
}

/**
 * Decides whether two covers are visually the same artwork across different sites.
 * Combines structural gradient similarity (dHash) with spatial color agreement so
 * recompression/resizing duplicates collapse while recolored editions stay distinct.
 */
export function areFingerprintsVisuallyDuplicate(
  a: ArtworkFingerprint,
  b: ArtworkFingerprint
): boolean {
  const dist = hammingDistance64(a.hashHi, a.hashLo, b.hashHi, b.hashLo);
  const mae = colorGridMae(a.rgbGrid, b.rgbGrid);

  if (dist <= 10 && mae <= 0.11) return true;
  if (dist <= 5 && mae <= 0.16) return true;
  if (dist <= 14 && mae <= 0.045) return true;
  return false;
}

/**
 * Collapses visually duplicate candidates while keeping the highest-ranked studio source.
 * Fails open for any candidate whose thumbnail fingerprint could not be loaded.
 */
export function deduplicateByFingerprints(
  candidates: ArtworkCandidate[],
  fingerprints: Array<ArtworkFingerprint | null>
): ArtworkCandidate[] {
  const kept: ArtworkCandidate[] = [];
  const keptFps: ArtworkFingerprint[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const fp = fingerprints[i] ?? null;
    if (!fp) {
      kept.push(cand);
      continue;
    }
    const isDup = keptFps.some((existing) => areFingerprintsVisuallyDuplicate(existing, fp));
    if (!isDup) {
      kept.push(cand);
      keptFps.push(fp);
    }
  }
  return kept;
}

function loadThumbImage(proxiedUrl: string, signal?: AbortSignal): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    const onAbort = () => {
      img.src = '';
      finish(null);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = window.setTimeout(() => {
      img.src = '';
      finish(null);
    }, THUMB_TIMEOUT_MS);

    img.onload = () => finish(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = proxiedUrl;
  });
}

const dedupeCache = new Map<string, ArtworkCandidate[]>();

/**
 * Asynchronously removes visually identical artworks returned by different sites
 * using tiny thumbnails (~2-15 KB) and a single reused 9x8 offscreen canvas.
 */
export async function deduplicateArtworksVisually(
  candidates: ArtworkCandidate[],
  signal?: AbortSignal
): Promise<ArtworkCandidate[]> {
  if (candidates.length <= 1) return candidates;
  if (typeof document === 'undefined') return candidates;

  const cacheKey = candidates.map((c) => c.url).join('|');
  const cached = dedupeCache.get(cacheKey);
  if (cached) return cached;

  const images = await Promise.all(
    candidates.map((c) => {
      const thumb = toArtworkThumbUrl(c.url);
      return loadThumbImage(`/api/artwork?url=${encodeURIComponent(thumb)}`, signal);
    })
  );

  if (signal?.aborted) return candidates;

  const canvas = document.createElement('canvas');
  canvas.width = HASH_W;
  canvas.height = HASH_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return candidates;

  const fingerprints: Array<ArtworkFingerprint | null> = images.map((img) => {
    if (!img) return null;
    try {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const side = Math.min(w, h);
      const sx = (w - side) * 0.5;
      const sy = (h - side) * 0.5;
      ctx.clearRect(0, 0, HASH_W, HASH_H);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, HASH_W, HASH_H);
      const data = ctx.getImageData(0, 0, HASH_W, HASH_H).data;
      return computeArtworkFingerprint(data, HASH_W, HASH_H);
    } catch {
      return null;
    }
  });

  const distinct = deduplicateByFingerprints(candidates, fingerprints);

  if (dedupeCache.size >= 80) {
    const oldest = dedupeCache.keys().next().value;
    if (oldest) dedupeCache.delete(oldest);
  }
  dedupeCache.set(cacheKey, distinct);
  return distinct;
}
