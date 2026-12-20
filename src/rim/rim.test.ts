import { describe, expect, it } from 'vitest';
import { colorAtReference, phiCdf, thickAtReference } from './rimShader';
import {
  extractPaletteFromRgba,
  hexToRgb,
  hsvToRgb,
  rgbToHex,
  rgbToHsv,
} from './dominantColors';
import { extractYouTubeVideoId, findActiveLineIndex, parseLrc } from '../lyrics/lrcParser';
import { edgeMaskAlpha, mirroredTileU } from '../backdrop/mirroredArtShader';
import { chooseSmartBackdropStyle } from '../backdrop/smartBackdropStyle';
import {
  areFingerprintsVisuallyDuplicate,
  computeArtworkFingerprint,
  deduplicateByFingerprints,
  toArtworkThumbUrl,
} from '../backdrop/artworkDedupe';
import { MusicSyncClock } from '../audio/musicSyncClock';
import { chooseSmartRimStyle } from './smartRimStyle';
import type { RgbTuple, RimPalette, Track } from '../types';

// Exact 8 reference vectors extracted from ARKProprietary.Lumn v1.1.2.0 (Lumn.rim.json)
const LUMN_RIM_CASES: Array<{
  name: string;
  hot: RgbTuple;
  deep: RgbTuple;
  balance: number;
  bloom: number;
  glow: number;
  phase: number;
  thickness: number;
  time: number;
}> = [
  { name: 'default', hot: [1, 0.24, 0.2], deep: [0.55, 0.05, 0.07], balance: 0.5, bloom: 0, glow: 1, phase: 0, thickness: 1, time: 0 },
  { name: 'blue_purple', hot: [0.2, 0.5, 1], deep: [0.45, 0.2, 0.9], balance: 0.6, bloom: 0, glow: 1, phase: 0.37, thickness: 1, time: 3.7 },
  { name: 'thin_noglow', hot: [1, 0.24, 0.2], deep: [0.55, 0.05, 0.07], balance: 0.5, bloom: 0, glow: 0, phase: 0.12, thickness: 0.15, time: 1.3 },
  { name: 'thick_maxglow', hot: [0.1, 0.9, 0.5], deep: [0.05, 0.3, 0.8], balance: 0.7, bloom: 0, glow: 3, phase: 0.81, thickness: 2.5, time: 5.2 },
  { name: 'glow2', hot: [1, 0.55, 0.1], deep: [0.1, 0.7, 0.7], balance: 0.54, bloom: 0, glow: 2, phase: 0.5, thickness: 1, time: 2 },
  { name: 'bloom', hot: [1, 0.24, 0.2], deep: [0.55, 0.05, 0.07], balance: 0.5, bloom: 0.8, glow: 1, phase: 0.25, thickness: 1, time: 0.9 },
  { name: 'glow_half', hot: [0.9, 0.1, 0.5], deep: [0.3, 0.1, 0.8], balance: 0.4, bloom: 0, glow: 0.5, phase: 0.66, thickness: 1.6, time: 7.7 },
  { name: 'neutral_white', hot: [1, 1, 1], deep: [0.84, 0.84, 0.84], balance: 0.5, bloom: 0, glow: 1, phase: 0.05, thickness: 1, time: 4.4 },
];

describe('Rim shader math (Lumn.Rim.hlsl + Lumn.rim.json vectors)', () => {
  it('computes Normal CDF Phi within Abramowitz-Stegun 7.1.26 precision', () => {
    expect(phiCdf(0)).toBeCloseTo(0.5, 6);
    expect(phiCdf(1)).toBeCloseTo(0.8413447, 5);
    expect(phiCdf(-1)).toBeCloseTo(0.1586553, 5);
    expect(phiCdf(6)).toBeCloseTo(1.0, 6);
  });

  it('produces valid bounded colors and thicknesses across all 8 Lumn.rim.json cases', () => {
    for (const c of LUMN_RIM_CASES) {
      const thick = thickAtReference(c.phase, c.time, c.thickness, c.bloom);
      expect(thick).toBeGreaterThanOrEqual(2.0);
      const col = colorAtReference(c.phase, c.balance, c.hot, c.deep, c.bloom);
      for (const ch of col) {
        expect(ch).toBeGreaterThanOrEqual(0);
        expect(ch).toBeLessThanOrEqual(1);
      }
    }
    const base = thickAtReference(0.25, 0.9, 1.0, 0);
    const bloomed = thickAtReference(0.25, 0.9, 1.0, 0.8);
    expect(bloomed - base).toBeCloseTo(7.2, 5);
  });
});

describe('MirroredArtView shader math', () => {
  it('mirrors odd neighbor tiles cleanly around the center tile', () => {
    expect(mirroredTileU(0.25)).toBeCloseTo(0.25, 6);
    expect(mirroredTileU(1.25)).toBeCloseTo(0.75, 6);
    expect(mirroredTileU(-0.25)).toBeCloseTo(0.25, 6);
  });

  it('blends edges smoothly from solid (1) at borders to clear (0) in the center', () => {
    expect(edgeMaskAlpha(0, 1000, 0.2, 0.45)).toBe(1);
    expect(edgeMaskAlpha(500, 1000, 0.2, 0.45)).toBe(0);
    expect(edgeMaskAlpha(1000, 1000, 0.2, 0.45)).toBe(1);
  });
});

describe('MusicSyncClock', () => {
  it('freezes time in off mode and accelerates with bloom in music_sync mode', () => {
    const clock = new MusicSyncClock();
    const offFrame = clock.step(0.016, 'off', true, false);
    expect(offFrame.time).toBe(0);
    expect(offFrame.bloom).toBe(0);

    const idle = clock.step(0.016, 'idle', true, false);
    expect(idle.time).toBeGreaterThan(0);

    clock.reset();
    const normal = clock.step(0.016, 'music_sync', true, true, {
      bloom: 0,
      energy: 0.1,
      bpm: 120,
      isBeat: false,
    });
    clock.reset();
    const drop = clock.step(0.016, 'music_sync', true, true, {
      bloom: 0.9,
      energy: 0.8,
      bpm: 140,
      isBeat: true,
    });
    expect(drop.time).toBeGreaterThan(normal.time);
    expect(drop.bloom).toBeGreaterThan(0.2);
    expect(drop.bpm).toBe(140);
  });
});

describe('Dominant color extraction and HSV conversion', () => {
  it('extracts two distinct vivid colors plus three UI accents from split artwork', () => {
    const pixels = new Uint8ClampedArray(64 * 4);
    for (let i = 0; i < 40; i++) {
      pixels.set([240, 40, 60, 255], i * 4);
    }
    for (let i = 40; i < 64; i++) {
      pixels.set([20, 210, 230, 255], i * 4);
    }
    const palette = extractPaletteFromRgba(pixels);
    expect(palette.hot[0]).toBeGreaterThan(0.7);
    expect(palette.deep[2]).toBeGreaterThan(0.7);
    expect(palette.balance).toBeGreaterThan(0.5);
    expect(palette.accents).toHaveLength(3);
  });

  it('round-trips hex <-> RGB and RGB <-> HSV', () => {
    expect(rgbToHex(hexToRgb('#f95482'))).toBe('#f95482');
    const rgb = hexToRgb('#3b82f6');
    const [h, s, v] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    const back = hsvToRgb(h, s, v);
    expect(back[0]).toBeCloseTo(rgb[0], 4);
    expect(back[1]).toBeCloseTo(rgb[1], 4);
    expect(back[2]).toBeCloseTo(rgb[2], 4);
  });
});

describe('LRCLIB parser and YouTube Music URL extractor', () => {
  it('parses synced LRC timestamps and applies sync nudge offset', () => {
    const lrc = '[00:10.00] First line\n[00:15.50] Second line\n[00:22.00] Third line';
    const lines = parseLrc(lrc);
    expect(lines).toHaveLength(3);
    expect(findActiveLineIndex(lines, 12.0, 0)).toBe(0);
    expect(findActiveLineIndex(lines, 15.3, 0.25)).toBe(1);
    expect(findActiveLineIndex(lines, 15.6, -0.25)).toBe(0);
  });

  it('extracts video IDs from YouTube Music, YouTube, and youtu.be URLs', () => {
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=ApXoWvfEYVU&feature=share')).toBe(
      'ApXoWvfEYVU'
    );
    expect(extractYouTubeVideoId('https://youtu.be/47dtFZ8CFo8?si=abc')).toBe('47dtFZ8CFo8');
    expect(extractYouTubeVideoId('ApXoWvfEYVU')).toBe('ApXoWvfEYVU');
    expect(extractYouTubeVideoId('https://example.com/nope')).toBeNull();
  });
});

describe('Smart song-based rim style selector', () => {
  const vividContrast: RimPalette = {
    hot: [0.1, 0.85, 0.95],
    deep: [0.98, 0.52, 0.12],
    balance: 0.52,
    accents: [
      [0.1, 0.85, 0.95],
      [0.98, 0.52, 0.12],
      [0.8, 0.9, 0.95],
    ],
  };

  const track = (overrides: Partial<Track>): Track => ({
    id: 'test1234567',
    title: 'Track',
    artist: 'Artist',
    album: 'Album',
    duration: 200,
    artworkUrl: '',
    ...overrides,
  });

  it('picks dual_orbit for high live BPM and wave for upbeat contrasting pop', () => {
    const highBpm = chooseSmartRimStyle({
      track: track({ title: 'Safe and Sound', artist: 'Capital Cities' }),
      palette: vividContrast,
      bpm: 136,
    });
    expect(highBpm.style).toBe('dual_orbit');

    const upbeat = chooseSmartRimStyle({
      track: track({ title: 'Safe and Sound', artist: 'Capital Cities' }),
      palette: vividContrast,
      bpm: null,
    });
    expect(upbeat.style).toBe('wave');
  });

  it('picks dual_orbit for high-energy synthwave and calm styles for acoustic or instrumental', () => {
    const synth = chooseSmartRimStyle({
      track: track({ title: 'Blinding Lights', artist: 'The Weeknd' }),
      palette: vividContrast,
      bpm: null,
    });
    expect(synth.style).toBe('dual_orbit');

    const calm = chooseSmartRimStyle({
      track: track({ title: 'Rain Piano', artist: 'Ambient' }),
      palette: {
        hot: [0.6, 0.62, 0.65],
        deep: [0.4, 0.42, 0.45],
        balance: 0.5,
        accents: [
          [0.6, 0.62, 0.65],
          [0.4, 0.42, 0.45],
          [0.5, 0.52, 0.55],
        ],
      },
      bpm: null,
    });
    expect(calm.style).toBe('sides');
  });
});

describe('Smart studio Artwork FX selector', () => {
  const vividContrast: RimPalette = {
    hot: [0.1, 0.85, 0.95],
    deep: [0.98, 0.52, 0.12],
    balance: 0.52,
    accents: [
      [0.1, 0.85, 0.95],
      [0.98, 0.52, 0.12],
      [0.8, 0.9, 0.95],
    ],
  };

  const moodyPalette: RimPalette = {
    hot: [0.3, 0.31, 0.34],
    deep: [0.16, 0.17, 0.2],
    balance: 0.5,
    accents: [
      [0.3, 0.31, 0.34],
      [0.16, 0.17, 0.2],
      [0.24, 0.25, 0.28],
    ],
  };

  const track = (overrides: Partial<Track>): Track => ({
    id: 'art12345678',
    title: 'Track',
    artist: 'Artist',
    album: 'Album',
    duration: 210,
    artworkUrl: '',
    ...overrides,
  });

  it('picks subtle studio framing when live motion video is active', () => {
    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'After Hours', artist: 'The Weeknd' }),
        palette: moodyPalette,
        bpm: null,
        hasMotionVideo: true,
      }).style
    ).toBe('noir_halo');

    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'Blinding Lights', artist: 'The Weeknd' }),
        palette: vividContrast,
        bpm: null,
        hasMotionVideo: true,
      }).style
    ).toBe('cinema_flare');
  });

  it('picks studio FX across cinema, prism, bokeh, noir, and live BPM', () => {
    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'Blinding Lights', artist: 'The Weeknd' }),
        palette: vividContrast,
        bpm: null,
      }).style
    ).toBe('cinema_flare');

    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'Crystal Neon', artist: 'Chromeo' }),
        palette: vividContrast,
        bpm: null,
      }).style
    ).toBe('prism_glass');

    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'Golden Acoustic', artist: 'Norah Jones' }),
        palette: vividContrast,
        bpm: null,
      }).style
    ).toBe('velvet_bokeh');

    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'Untitled', artist: 'Artist' }),
        palette: moodyPalette,
        bpm: null,
      }).style
    ).toBe('noir_halo');

    expect(
      chooseSmartBackdropStyle({
        track: track({ title: 'Track', artist: 'Artist' }),
        palette: vividContrast,
        bpm: 134,
      }).style
    ).toBe('prism_glass');
  });
});

describe('Perceptual cross-site artwork deduplication', () => {
  const makePatternRgba = (fn: (x: number, y: number) => [number, number, number]) => {
    const buf = new Uint8ClampedArray(9 * 8 * 4);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 9; x++) {
        const [r, g, b] = fn(x, y);
        const idx = (y * 9 + x) * 4;
        buf[idx] = Math.max(0, Math.min(255, Math.round(r)));
        buf[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        buf[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        buf[idx + 3] = 255;
      }
    }
    return buf;
  };

  it('rewrites high-res artwork URLs to tiny fast thumbnails across hosts', () => {
    expect(
      toArtworkThumbUrl('https://is1-ssl.mzstatic.com/image/thumb/x/2000x2000bb.jpg')
    ).toBe('https://is1-ssl.mzstatic.com/image/thumb/x/64x64bb.jpg');
    expect(
      toArtworkThumbUrl('https://yt3.googleusercontent.com/abc=w1200-h1200-l95-rj')
    ).toBe('https://yt3.googleusercontent.com/abc=w64-h64-l80-rj');
    expect(
      toArtworkThumbUrl('https://coverartarchive.org/release/abc/front-1200')
    ).toBe('https://coverartarchive.org/release/abc/front-250');
    expect(
      toArtworkThumbUrl('https://i.ytimg.com/vi/J7p4bzqLvCw/maxresdefault.jpg')
    ).toBe('https://i.ytimg.com/vi/J7p4bzqLvCw/mqdefault.jpg');
  });

  it('collapses 3 visually duplicate sites into 1 while keeping distinct artworks and recolored variants', () => {
    const baseCover = makePatternRgba((x, y) => [20 + x * 24, 30 + y * 22, 180 - x * 12]);
    // Slight JPEG/color-profile shift simulating YouTube Music & Cover Art Archive copies
    const ytmCopy = makePatternRgba((x, y) => [25 + x * 23, 34 + y * 21, 174 - x * 11]);
    const caaCopy = makePatternRgba((x, y) => [17 + x * 24, 28 + y * 22, 184 - x * 12]);
    // Different artwork composition (e.g. Deluxe edition)
    const deluxeCover = makePatternRgba((x, y) => [230 - x * 25, 220 - y * 24, 30 + y * 20]);
    // Same structure but drastically recolored edition (should stay distinct!)
    const recoloredCover = makePatternRgba((x, y) => [180 - x * 12, 20 + x * 24, 30 + y * 22]);

    const fpBase = computeArtworkFingerprint(baseCover);
    const fpYtm = computeArtworkFingerprint(ytmCopy);
    const fpCaa = computeArtworkFingerprint(caaCopy);
    const fpDeluxe = computeArtworkFingerprint(deluxeCover);
    const fpRecolor = computeArtworkFingerprint(recoloredCover);

    expect(areFingerprintsVisuallyDuplicate(fpBase, fpYtm)).toBe(true);
    expect(areFingerprintsVisuallyDuplicate(fpBase, fpCaa)).toBe(true);
    expect(areFingerprintsVisuallyDuplicate(fpBase, fpDeluxe)).toBe(false);
    expect(areFingerprintsVisuallyDuplicate(fpBase, fpRecolor)).toBe(false);

    const candidates = [
      { url: 'https://a.example/1', source: 'apple' as const, label: 'Apple Music' },
      { url: 'https://b.example/2', source: 'ytmusic' as const, label: 'YouTube Music' },
      { url: 'https://c.example/3', source: 'coverartarchive' as const, label: 'Cover Art Archive' },
      { url: 'https://d.example/4', source: 'itunes' as const, label: 'Edition · Deluxe' },
      { url: 'https://e.example/5', source: 'youtube_still' as const, label: 'YouTube Video Frame' },
    ];
    const kept = deduplicateByFingerprints(candidates, [fpBase, fpYtm, fpCaa, fpDeluxe, fpRecolor]);
    expect(kept.map((c) => c.label)).toEqual([
      'Apple Music',
      'Edition · Deluxe',
      'YouTube Video Frame',
    ]);
  });
});
