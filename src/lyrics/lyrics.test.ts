import { describe, expect, it } from 'vitest';
import { buildTimedLines, getActiveLyricState, parseLrc } from './lrcParser';
import {
  LYRICS_FONTS,
  VERCI_STYLES,
  chooseSmartLyricsStyle,
  matchWordIcon,
} from './verciCatalog';
import type { RimPalette, Track } from '../types';

const PALETTE: RimPalette = {
  hot: [0.1, 0.85, 0.95],
  deep: [0.98, 0.52, 0.12],
  balance: 0.52,
  accents: [
    [0.1, 0.85, 0.95],
    [0.98, 0.52, 0.12],
    [0.8, 0.9, 0.95],
  ],
};

const makeTrack = (overrides: Partial<Track>): Track => ({
  id: 'track000001',
  title: 'Untitled',
  artist: 'Artist',
  album: 'Album',
  duration: 210,
  artworkUrl: '',
  ...overrides,
});

describe('Verci catalog completeness (Mac 13 / Windows 10)', () => {
  it('includes all 13 macOS styles and marks the exact 3 macOS-only Native Design variants', () => {
    expect(VERCI_STYLES).toHaveLength(13);
    const windowsStyles = VERCI_STYLES.filter((s) => !s.macOnly);
    const macOnlyStyles = VERCI_STYLES.filter((s) => s.macOnly);
    expect(windowsStyles).toHaveLength(10);
    expect(macOnlyStyles.map((s) => s.id)).toEqual([
      'native_money',
      'native_map',
      'native_notifications',
    ]);
    expect(LYRICS_FONTS).toHaveLength(7);
  });
});

describe('Word-level lyric timing engine', () => {
  it('synthesizes character-weighted word timings from standard line LRC', () => {
    const lines = parseLrc('[00:10.00] Every clock slows down\n[00:14.00] Next line here');
    const timed = buildTimedLines(lines, 180);
    expect(timed).toHaveLength(2);
    expect(timed[0].words).toHaveLength(4);
    expect(timed[0].words[0].start).toBeCloseTo(10.0, 2);
    expect(timed[0].words[3].end).toBeGreaterThan(timed[0].words[0].end);

    const early = getActiveLyricState(timed, 10.1, 0);
    expect(early.lineIndex).toBe(0);
    expect(early.wordIndex).toBe(0);

    const late = getActiveLyricState(timed, 13.5, 0);
    expect(late.lineIndex).toBe(0);
    expect(late.wordIndex).toBe(3);
  });

  it('parses enhanced LRC word tags (<mm:ss.xx>) when present', () => {
    const lines = parseLrc('[00:05.00]<00:05.00>Fire <00:05.80>in <00:06.20>the <00:06.60>sky');
    const timed = buildTimedLines(lines, 120);
    expect(timed[0].words.map((w) => w.text)).toEqual(['Fire', 'in', 'the', 'sky']);
    expect(timed[0].words[1].start).toBeCloseTo(5.8, 2);
    expect(getActiveLyricState(timed, 6.3, 0).wordIndex).toBe(2);
  });
});

describe('Semantic icon matching and smart style auto-picker', () => {
  it('maps visual lyric words to expected semantic icons', () => {
    expect(matchWordIcon('fire')).toBe('flame');
    expect(matchWordIcon('water,')).toBe('waves');
    expect(matchWordIcon('wait')).toBe('hourglass');
    expect(matchWordIcon('minute!')).toBe('clock');
    expect(matchWordIcon('moon')).toBe('moon');
    expect(matchWordIcon('the')).toBeNull();
  });

  it('auto-picks fitting Verci styles across track themes and BPM', () => {
    expect(
      chooseSmartLyricsStyle({
        track: makeTrack({ title: 'Midnight City', artist: 'M83' }),
        palette: PALETTE,
        bpm: null,
      }).style
    ).toBe('constellation');

    expect(
      chooseSmartLyricsStyle({
        track: makeTrack({ title: 'Instant Crush', artist: 'Daft Punk' }),
        palette: PALETTE,
        bpm: null,
      }).style
    ).toBe('codestyle');

    expect(
      chooseSmartLyricsStyle({
        track: makeTrack({ title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours' }),
        palette: PALETTE,
        bpm: null,
      }).style
    ).toBe('web');

    expect(
      chooseSmartLyricsStyle({
        track: makeTrack({ title: 'Gold Coins', artist: 'Demo' }),
        palette: PALETTE,
        bpm: null,
      }).style
    ).toBe('native_money');

    expect(
      chooseSmartLyricsStyle({
        track: makeTrack({ title: 'Plain Groove', artist: 'Band' }),
        palette: PALETTE,
        bpm: 138,
      }).style
    ).toBe('fisheye');
  });
});
