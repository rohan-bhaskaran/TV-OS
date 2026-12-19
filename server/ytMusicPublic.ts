/**
 * Public YouTube Music discovery helpers:
 *  - Parses ytInitialData for music search results & Up Next / Radio Mix recommendations
 *  - Fetches YouTube autocomplete suggestions
 *  - Works with zero API key / OAuth fallback while keeping exact track durations for LRCLIB sync
 */

export interface PublicYtTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artworkUrl: string;
}

const YT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

export function cleanPublicArtist(raw: string): string {
  return raw
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();
}

export function parseClockDuration(text?: string): number {
  if (!text) return 0;
  const clean = text.trim();
  if (!/^\d+(?::\d{2}){1,2}$/.test(clean)) return 0;
  const parts = clean.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function extractYtInitialData(html: string): unknown | null {
  const markers = [
    'var ytInitialData = ',
    'window["ytInitialData"] = ',
    'ytInitialData = ',
  ];
  for (const marker of markers) {
    const startIdx = html.indexOf(marker);
    if (startIdx < 0) continue;
    const jsonStart = html.indexOf('{', startIdx + marker.length);
    if (jsonStart < 0) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(jsonStart, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function readRunsText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) {
    return rec.runs.map((r) => r.text || '').join('');
  }
  return '';
}

function pickThumb(thumbs?: Array<{ url?: string }>): string {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  const last = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
  return last.startsWith('//') ? `https:${last}` : last;
}

function isLikelyMusicDuration(sec: number): boolean {
  // Skip tiny shorts (<45s) and giant multi-hour compilations (>15m)
  return sec === 0 || (sec >= 45 && sec <= 900);
}

/** Recursively walks a ytInitialData JSON tree collecting video/playlist renderers as clean Track items. */
export function extractTracksFromInitialData(
  root: unknown,
  limit = 16,
  excludeVideoId?: string
): PublicYtTrack[] {
  const results: PublicYtTrack[] = [];
  const seen = new Set<string>();
  if (excludeVideoId) seen.add(excludeVideoId);

  const stack: unknown[] = [root];
  while (stack.length > 0 && results.length < limit) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push(node[i]);
      }
      continue;
    }

    const obj = node as Record<string, unknown>;
    const renderer =
      (obj.playlistPanelVideoRenderer as Record<string, unknown> | undefined) ||
      (obj.compactVideoRenderer as Record<string, unknown> | undefined) ||
      (obj.videoRenderer as Record<string, unknown> | undefined);

    if (renderer && typeof renderer.videoId === 'string') {
      const id = renderer.videoId;
      if (/^[a-zA-Z0-9_-]{11}$/.test(id) && !seen.has(id)) {
        const title = readRunsText(renderer.title).trim();
        const artistRaw =
          readRunsText(renderer.shortBylineText) ||
          readRunsText(renderer.longBylineText) ||
          readRunsText(renderer.ownerText);
        const duration = parseClockDuration(readRunsText(renderer.lengthText));
        const thumbObj = renderer.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined;
        const artworkUrl =
          pickThumb(thumbObj?.thumbnails) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

        if (title && isLikelyMusicDuration(duration)) {
          seen.add(id);
          results.push({
            id,
            title,
            artist: cleanPublicArtist(artistRaw) || 'YouTube Music',
            album: 'YouTube Music',
            duration,
            artworkUrl,
          });
        }
      }
    }

    for (const value of Object.values(obj)) {
      if (value && typeof value === 'object') {
        stack.push(value);
      }
    }
  }

  return results;
}

const searchCache = new Map<string, { tracks: PublicYtTrack[]; expiresAt: number }>();
const radioCache = new Map<string, { tracks: PublicYtTrack[]; expiresAt: number }>();

export async function searchPublicYouTubeMusic(
  query: string,
  limit = 16
): Promise<PublicYtTrack[]> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const cached = searchCache.get(`${normalized}|${limit}`);
  if (cached && cached.expiresAt > Date.now()) return cached.tracks;

  // Bias toward songs/official audio when user searches plain song/artist terms
  const searchTerm = /\b(song|audio|music|lyrics|remix|mix|beats|lofi|playlist)\b/i.test(query)
    ? query.trim()
    : `${query.trim()} official audio`;

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}`;
  const res = await fetch(url, {
    headers: YT_HEADERS,
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return [];
  const html = await res.text();
  const initialData = extractYtInitialData(html);
  if (!initialData) return [];

  const tracks = extractTracksFromInitialData(initialData, limit);
  if (searchCache.size > 60) {
    const oldest = searchCache.keys().next().value;
    if (oldest) searchCache.delete(oldest);
  }
  searchCache.set(`${normalized}|${limit}`, {
    tracks,
    expiresAt: Date.now() + 20 * 60 * 1000,
  });
  return tracks;
}

/**
 * Fetches YouTube Music Radio Mix ("RD<videoId>") & Up Next suggestions for true Autoplay.
 */
export async function fetchYouTubeRadioSuggestions(
  videoId: string,
  title = '',
  artist = '',
  limit = 15
): Promise<PublicYtTrack[]> {
  const cacheKey = `${videoId}|${limit}`;
  const cached = radioCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.tracks;

  let tracks: PublicYtTrack[] = [];

  // 1. Primary: YouTube official Radio Mix playlist (`list=RD<videoId>`)
  if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    try {
      const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&list=RD${encodeURIComponent(videoId)}`;
      const res = await fetch(watchUrl, {
        headers: YT_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (res.ok) {
        const html = await res.text();
        const initialData = extractYtInitialData(html);
        if (initialData) {
          tracks = extractTracksFromInitialData(initialData, limit, videoId);
        }
      }
    } catch {
      tracks = [];
    }
  }

  // 2. Fallback: Related artist / song search if Radio Mix returned too few tracks
  if (tracks.length < 5 && (artist || title)) {
    try {
      const fallbackQuery = artist ? `${artist} top songs mix` : `${title} similar songs`;
      const extra = await searchPublicYouTubeMusic(fallbackQuery, limit);
      const seen = new Set([videoId, ...tracks.map((t) => t.id)]);
      for (const item of extra) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          tracks.push(item);
        }
        if (tracks.length >= limit) break;
      }
    } catch {
      // Keep whatever we have
    }
  }

  if (radioCache.size > 60) {
    const oldest = radioCache.keys().next().value;
    if (oldest) radioCache.delete(oldest);
  }
  radioCache.set(cacheKey, {
    tracks,
    expiresAt: Date.now() + 25 * 60 * 1000,
  });
  return tracks;
}

/** Fetches live YouTube search autocomplete suggestions. */
export async function fetchYouTubeAutocomplete(query: string): Promise<string[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {
    headers: YT_HEADERS,
    signal: AbortSignal.timeout(3500),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as unknown;
  if (!Array.isArray(json) || !Array.isArray(json[1])) return [];
  return (json[1] as unknown[])
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .slice(0, 6);
}

export const MOOD_QUERIES: Record<string, string> = {
  trending: 'top global music hits official audio',
  indian: 'latest tamil hindi hits sai abhyankkar anirudh a r rahman official audio',
  chill: 'chill indie pop night drive music official audio',
  workout: 'high energy workout phonk electronic hits official audio',
  focus: 'lofi hip hop instrumental study beats',
  party: 'dance pop club hits official audio',
  synthwave: 'synthwave retro 80s neon electronic official audio',
  romance: 'romantic acoustic r&b love songs official audio',
  hiphop: 'hip hop rap hits official audio',
};
