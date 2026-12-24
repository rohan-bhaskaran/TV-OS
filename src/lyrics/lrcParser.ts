import type { LrcLine } from '../types';

const TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\s*\[offset:\s*([+-]?\d+(?:\.\d+)?)\s*\]\s*$/i;
const WORD_TAG_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'i', 'me', 'my',
  'you', 'your', 'we', 'us', 'our', 'they', 'them', 'he', 'him', 'she', 'her', 'so',
  'that', 'this', 'just', 'like', 'as', 'if', 'not', 'no', 'do', 'dont', "don't",
  'im', "i'm", 'oh', 'ooh', 'yeah', 'uh', 'ya', 'from', 'up', 'out', 'all', 'can',
]);

export interface TimedWord {
  text: string;
  start: number;
  end: number;
  emphasis: boolean;
}

export interface TimedLyricLine {
  time: number;
  endTime: number;
  text: string;
  words: TimedWord[];
}

export interface ActiveLyricState {
  lineIndex: number;
  wordIndex: number;
  wordProgress: number;
  lineProgress: number;
  activeLine: TimedLyricLine | null;
  prevLine: TimedLyricLine | null;
  nextLine: TimedLyricLine | null;
  waitingForLyrics: boolean;
  nextCueInSec: number | null;
}

function parseTagTime(minsStr: string, secsStr: string, fracStr?: string): number {
  const mins = Number(minsStr);
  const secs = Number(secsStr);
  const f = fracStr || '0';
  return mins * 60 + secs + Number(f) / Math.pow(10, f.length);
}

/**
 * Parses standard LRC synced lyrics (from LRCLIB) into sorted timestamped lines.
 * Honors LRC `[offset:ms]` headers (positive offset shifts lyrics earlier per spec).
 */
export function parseLrc(raw: string): LrcLine[] {
  const lines: LrcLine[] = [];
  let offsetSec = 0;

  for (const rawLine of raw.split(/\r?\n/)) {
    const offsetMatch = OFFSET_TAG_RE.exec(rawLine);
    if (offsetMatch) {
      const parsed = Number(offsetMatch[1]);
      if (Number.isFinite(parsed)) offsetSec = parsed / 1000;
      continue;
    }

    const timestamps: number[] = [];
    TIMESTAMP_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_RE.exec(rawLine)) !== null) {
      timestamps.push(parseTagTime(match[1], match[2], match[3]));
    }
    if (timestamps.length === 0) continue;
    const text = rawLine.replace(TIMESTAMP_RE, '').trim();
    for (const time of timestamps) {
      lines.push({ time: Math.max(0, time - offsetSec), text });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

function isEmphasisCandidate(word: string): boolean {
  const clean = word.toLowerCase().replace(/[^a-z0-9']/g, '');
  if (clean.length < 4) return false;
  return !STOP_WORDS.has(clean);
}

function pickEmphasisIndices(words: string[]): Set<number> {
  const result = new Set<number>();
  if (words.length === 0) return result;
  let bestIdx = -1;
  let bestScore = -1;
  for (let i = 0; i < words.length; i++) {
    const clean = words[i].toLowerCase().replace(/[^a-z0-9']/g, '');
    if (!isEmphasisCandidate(words[i])) continue;
    // Favor substantive words near the middle/end of the line
    const score = clean.length + (i >= Math.floor(words.length * 0.4) ? 1.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) {
    result.add(bestIdx);
  } else {
    result.add(words.length - 1);
  }
  return result;
}

/**
 * Converts LRC lines into word-by-word timed lines.
 * Supports enhanced LRC `<mm:ss.xx>` word timestamps when present, and synthesizes
 * natural character-weighted word timings from line intervals otherwise.
 */
export function buildTimedLines(lines: LrcLine[], totalDuration = 0): TimedLyricLine[] {
  // Capture explicit empty LRC break timestamps as end markers for the preceding lyric line
  const explicitEnds = new Map<number, number>();
  const nonEmpty: LrcLine[] = [];
  for (const line of lines) {
    if (line.text.trim().length > 0) {
      nonEmpty.push(line);
    } else if (nonEmpty.length > 0) {
      const prevIdx = nonEmpty.length - 1;
      if (!explicitEnds.has(prevIdx) && line.time > nonEmpty[prevIdx].time + 0.2) {
        explicitEnds.set(prevIdx, line.time);
      }
    }
  }

  return nonEmpty.map((line, idx) => {
    const nextTime = nonEmpty[idx + 1]?.time;
    const explicitEnd = explicitEnds.get(idx);
    const rawSpan =
      nextTime !== undefined
        ? Math.max(0.5, nextTime - line.time)
        : totalDuration > line.time
          ? Math.min(7.0, Math.max(1.6, totalDuration - line.time))
          : 4.5;
    const cleanText = line.text.replace(WORD_TAG_RE, '').replace(/\s+/g, ' ').trim();
    const rawWordCount = Math.max(1, cleanText.split(' ').length);

    let endTime: number;
    if (explicitEnd !== undefined && (nextTime === undefined || explicitEnd <= nextTime)) {
      endTime = Math.max(line.time + 0.4, explicitEnd - 0.04);
    } else if (rawSpan > 8.0) {
      // Long instrumental break before the next verse: cap active line cleanly
      const naturalWindow = Math.min(7.5, Math.max(2.0, rawWordCount * 0.56 + 0.75));
      endTime = line.time + Math.min(rawSpan * 0.85, naturalWindow);
    } else {
      // Normal verse/chorus pacing: span the full interval up to the next line
      const fallbackEnd = line.time + rawSpan * 0.94;
      endTime = nextTime !== undefined ? Math.min(nextTime - 0.04, fallbackEnd) : fallbackEnd;
    }

    // Check for enhanced LRC word tags (<mm:ss.xx>)
    WORD_TAG_RE.lastIndex = 0;
    const tagMatches = Array.from(line.text.matchAll(WORD_TAG_RE));
    if (tagMatches.length > 0) {
      const segments: Array<{ start: number; text: string }> = [];
      const firstIndex = tagMatches[0].index ?? 0;
      const leadText = line.text.slice(0, firstIndex).trim();
      if (leadText) {
        segments.push({ start: line.time, text: leadText });
      }
      for (let i = 0; i < tagMatches.length; i++) {
        const m = tagMatches[i];
        const segStart = parseTagTime(m[1], m[2], m[3]);
        const from = (m.index ?? 0) + m[0].length;
        const to = i + 1 < tagMatches.length ? (tagMatches[i + 1].index ?? line.text.length) : line.text.length;
        const segText = line.text.slice(from, to).trim();
        if (segText) {
          for (const w of segText.split(/\s+/)) {
            segments.push({ start: segStart, text: w });
          }
        }
      }
      const emphSet = pickEmphasisIndices(segments.map((s) => s.text));
      const words: TimedWord[] = segments.map((seg, i) => {
        const nextStart = segments[i + 1]?.start ?? endTime;
        return {
          text: seg.text,
          start: seg.start,
          end: Math.max(seg.start + 0.12, nextStart),
          emphasis: emphSet.has(i),
        };
      });
      return { time: line.time, endTime, text: cleanText, words };
    }

    // Standard line LRC: distribute words proportionally by character weight + punctuation pauses
    const rawWords = cleanText.split(/\s+/).filter(Boolean);
    const emphSet = pickEmphasisIndices(rawWords);
    const singingSpan = Math.max(0.45, (endTime - line.time) * 0.94);
    const weights = rawWords.map((w) => {
      const base = Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length);
      const pause = /[,.;!?]$/.test(w) ? 2.2 : 0;
      return base + pause;
    });
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    let cursor = line.time;
    const words: TimedWord[] = rawWords.map((w, i) => {
      const dur = (weights[i] / totalWeight) * singingSpan;
      const start = cursor;
      const end = i === rawWords.length - 1 ? Math.max(start + dur, endTime) : start + dur;
      cursor = start + dur;
      return { text: w, start, end, emphasis: emphSet.has(i) };
    });

    return { time: line.time, endTime, text: cleanText, words };
  });
}

/**
 * Finds the active lyric line index for the given playback time + user sync nudge offset.
 */
export function findActiveLineIndex(
  lines: Pick<LrcLine, 'time'>[],
  currentTimeSec: number,
  syncOffsetSec: number
): number {
  if (lines.length === 0) return -1;
  const adjusted = currentTimeSec + syncOffsetSec;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= adjusted) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/**
 * Computes active line, active word index, interlude waiting state, and 0..1 progress values at 60 FPS.
 */
export function getActiveLyricState(
  timedLines: TimedLyricLine[],
  currentTimeSec: number,
  syncOffsetSec: number
): ActiveLyricState {
  const adjusted = currentTimeSec + syncOffsetSec;
  const lineIndex = findActiveLineIndex(timedLines, currentTimeSec, syncOffsetSec);
  if (lineIndex < 0) {
    const first = timedLines[0] ?? null;
    return {
      lineIndex: -1,
      wordIndex: -1,
      wordProgress: 0,
      lineProgress: 0,
      activeLine: null,
      prevLine: null,
      nextLine: first,
      waitingForLyrics: Boolean(first),
      nextCueInSec: first ? Math.max(0, first.time - adjusted) : null,
    };
  }

  const activeLine = timedLines[lineIndex];
  const nextLine = lineIndex + 1 < timedLines.length ? timedLines[lineIndex + 1] : null;
  const lineSpan = Math.max(0.2, activeLine.endTime - activeLine.time);
  const lineProgress = Math.max(0, Math.min(1, (adjusted - activeLine.time) / lineSpan));

  // Detect musical interludes (long instrumental gap after a finished line before the next verse)
  const gapAfterLine = nextLine ? nextLine.time - activeLine.endTime : 0;
  const untilNext = nextLine ? nextLine.time - adjusted : null;
  const inInterlude =
    Boolean(nextLine) &&
    gapAfterLine >= 5.5 &&
    adjusted > activeLine.endTime + 1.0 &&
    untilNext !== null &&
    untilNext > 0.35;

  let wordIndex = 0;
  for (let i = 0; i < activeLine.words.length; i++) {
    if (adjusted >= activeLine.words[i].start) {
      wordIndex = i;
    } else {
      break;
    }
  }

  const activeWord = activeLine.words[wordIndex];
  const wordSpan = activeWord ? Math.max(0.08, activeWord.end - activeWord.start) : 1;
  const wordProgress = activeWord
    ? Math.max(0, Math.min(1, (adjusted - activeWord.start) / wordSpan))
    : 0;

  return {
    lineIndex,
    wordIndex,
    wordProgress,
    lineProgress,
    activeLine: inInterlude ? null : activeLine,
    prevLine: lineIndex > 0 ? timedLines[lineIndex - 1] : null,
    nextLine,
    waitingForLyrics: inInterlude,
    nextCueInSec: inInterlude && untilNext !== null ? Math.max(0, untilNext) : null,
  };
}

/** The next lines after the current one. Works before the first line too (lineIndex -1). */
export function getUpcomingLines(
  timedLines: TimedLyricLine[],
  lineIndex: number,
  count = 2
): TimedLyricLine[] {
  return timedLines
    .slice(lineIndex + 1)
    .filter((line) => line.text.trim())
    .slice(0, count);
}

/** Extracts an 11-char YouTube video ID from youtube.com, music.youtube.com, or youtu.be URLs. */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  // Also handle mobile share text containing a URL anywhere inside the pasted string
  const urlMatch = /https?:\/\/[^\s]+/i.exec(trimmed);
  const candidate = urlMatch ? urlMatch[0] : trimmed;
  try {
    const url = new URL(candidate);
    const host = url.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'm.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1] || '')
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** Extracts a 22-char Spotify track ID from open.spotify.com URLs or spotify:track URIs. */
export function extractSpotifyTrackId(input: string): string | null {
  const trimmed = input.trim();
  const uriMatch = /^spotify:track:([a-zA-Z0-9]{22})$/.exec(trimmed);
  if (uriMatch) return uriMatch[1];
  const urlMatch = /https?:\/\/[^\s]+/i.exec(trimmed);
  const candidate = urlMatch ? urlMatch[0] : trimmed;
  try {
    const url = new URL(candidate);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host !== 'open.spotify.com' && host !== 'play.spotify.com') return null;
    const parts = url.pathname.split('/').filter(Boolean);
    const trackIdx = parts.indexOf('track');
    if (trackIdx >= 0 && /^[a-zA-Z0-9]{22}$/.test(parts[trackIdx + 1] || '')) {
      return parts[trackIdx + 1];
    }
  } catch {
    return null;
  }
  return null;
}
