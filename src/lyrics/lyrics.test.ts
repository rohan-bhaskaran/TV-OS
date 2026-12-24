import { describe, expect, it } from 'vitest';
import {
  buildTimedLines,
  extractYouTubeVideoId,
  getActiveLyricState,
  getUpcomingLines,
  parseLrc,
} from './lrcParser';
import {
  FUTURE_LYRICS_STYLES,
  LYRICS_FONTS,
  VERCI_STYLES,
  chooseSmartLyricsStyle,
  matchWordIcon,
  toFutureLyricsStyle,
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

describe('Verci & Aesthetic catalog completeness', () => {
  it('includes all 16 styles (4 Aesthetic & Cinema + 12 Verci) and marks the 2 macOS-only Native variants', () => {
    expect(VERCI_STYLES).toHaveLength(16);
    const windowsStyles = VERCI_STYLES.filter((s) => !s.macOnly);
    const macOnlyStyles = VERCI_STYLES.filter((s) => s.macOnly);
    expect(windowsStyles).toHaveLength(14);
    expect(macOnlyStyles.map((s) => s.id)).toEqual([
      'native_money',
      'native_notifications',
    ]);
    expect(LYRICS_FONTS).toHaveLength(7);
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Apple Glass');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Cinema');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Neon Aura');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Vinyl Card');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Drift 3D');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Starlight');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Texting');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('GPay');
    expect(VERCI_STYLES.map((s) => s.label)).toContain('Notifications');
    expect(VERCI_STYLES.map((s) => s.familyLabel)).not.toContain('iOS Screens');
  });

  it('extracts video IDs from pasted YouTube Music share strings and live links', () => {
    expect(
      extractYouTubeVideoId('Listen to FA FA FA https://music.youtube.com/watch?v=F2OGz6KtnIk&si=xyz')
    ).toBe('F2OGz6KtnIk');
    expect(extractYouTubeVideoId('https://www.youtube.com/live/F2OGz6KtnIk?feature=share')).toBe(
      'F2OGz6KtnIk'
    );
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
    expect(early.waitingForLyrics).toBe(false);

    const late = getActiveLyricState(timed, 13.5, 0);
    expect(late.lineIndex).toBe(0);
    expect(late.wordIndex).toBe(3);
  });

  it('detects intro waiting before first lyric and long musical interludes between lines', () => {
    const lines = parseLrc('[00:18.00] First line\n[00:34.00] Second line after solo');
    const timed = buildTimedLines(lines, 180);

    const intro = getActiveLyricState(timed, 6.0, 0);
    expect(intro.activeLine).toBeNull();
    expect(intro.waitingForLyrics).toBe(true);
    expect(intro.nextCueInSec).toBeCloseTo(12.0, 1);

    const solo = getActiveLyricState(timed, 26.0, 0);
    expect(solo.activeLine).toBeNull();
    expect(solo.waitingForLyrics).toBe(true);
    expect(solo.nextCueInSec).toBeCloseTo(8.0, 1);
  });

  it('parses enhanced LRC word tags (<mm:ss.xx>) when present', () => {
    const lines = parseLrc('[00:05.00]<00:05.00>Fire <00:05.80>in <00:06.20>the <00:06.60>sky');
    const timed = buildTimedLines(lines, 120);
    expect(timed[0].words.map((w) => w.text)).toEqual(['Fire', 'in', 'the', 'sky']);
    expect(timed[0].words[1].start).toBeCloseTo(5.8, 2);
    expect(getActiveLyricState(timed, 6.3, 0).wordIndex).toBe(2);
  });

  it('honors LRC [offset:ms] tags and explicit empty break timestamps', () => {
    const lines = parseLrc('[offset:500]\n[00:10.50] Hold on\n[00:13.00]\n[00:22.00] Back again');
    expect(lines[0].time).toBeCloseTo(10.0, 2);
    const timed = buildTimedLines(lines, 120);
    expect(timed).toHaveLength(2);
    expect(timed[0].endTime).toBeCloseTo(12.46, 2);
    const duringBreak = getActiveLyricState(timed, 16.0, 0);
    expect(duringBreak.waitingForLyrics).toBe(true);
  });
});

describe('Future lyrics', () => {
  const timed = buildTimedLines(parseLrc('[00:10.00] One\n[00:14.00] Two\n[00:18.00] Three'), 60);
  const texts = (index: number) => getUpcomingLines(timed, index).map((l) => l.text);

  it('returns at most the next two lines, including before the first line', () => {
    expect(texts(-1)).toEqual(['One', 'Two']);
    expect(texts(0)).toEqual(['Two', 'Three']);
    expect(texts(1)).toEqual(['Three']);
    expect(texts(2)).toEqual([]);
  });

  it('keeps supported styles and swaps every other style for a supported one', () => {
    for (const { id } of VERCI_STYLES) {
      const next = toFutureLyricsStyle(id);
      expect(FUTURE_LYRICS_STYLES).toContain(next);
      if (FUTURE_LYRICS_STYLES.includes(id)) expect(next).toBe(id);
    }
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

  it('auto-picks fitting Verci styles and matching fonts across track themes and BPM', () => {
    const midnight = chooseSmartLyricsStyle({
      track: makeTrack({ title: 'Midnight City', artist: 'M83' }),
      palette: PALETTE,
      bpm: null,
    });
    expect(midnight.style).toBe('constellation');
    expect(midnight.font).toBe('didot');

    const crush = chooseSmartLyricsStyle({
      track: makeTrack({ title: 'Instant Crush', artist: 'Daft Punk' }),
      palette: PALETTE,
      bpm: null,
    });
    expect(crush.style).toBe('codestyle');
    expect(crush.font).toBe('sf_pro');

    const blinding = chooseSmartLyricsStyle({
      track: makeTrack({ title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours' }),
      palette: PALETTE,
      bpm: null,
    });
    expect(blinding.style).toBe('web');
    expect(blinding.font).toBe('futura');

    const money = chooseSmartLyricsStyle({
      track: makeTrack({ title: 'Gold Coins', artist: 'Demo' }),
      palette: PALETTE,
      bpm: null,
    });
    expect(money.style).toBe('native_money');
    expect(money.font).toBe('sf_pro');

    const faFaFa = chooseSmartLyricsStyle({
      track: makeTrack({
        id: 'F2OGz6KtnIk',
        title: 'FA FA FA',
        artist: 'Sai Abhyankkar',
        album: 'O.M: Operation Mole',
      }),
      palette: PALETTE,
      bpm: null,
    });
    expect(faFaFa.style).toBeTruthy();
    expect(faFaFa.font).toBeTruthy();

    expect(
      chooseSmartLyricsStyle({
        track: makeTrack({ title: 'Plain Groove', artist: 'Band' }),
        palette: PALETTE,
        bpm: 138,
      }).style
    ).toBe('fisheye');
  });
});
