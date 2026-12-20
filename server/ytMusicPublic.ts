/**
 * Pure YouTube Music (music.youtube.com WEB_REMIX InnerTube) discovery client:
 *  - Songs-only Search (`youtubei/v1/search` with Songs filter)
 *  - True YouTube Music Up Next / Autoplay Radio (`youtubei/v1/next` with `RDAMVM<videoId>`)
 *  - Music-only Search Autocomplete (`youtubei/v1/music/get_search_suggestions`)
 *  - Curated Mood & Genre feeds powered by YouTube Music Songs search
 *
 * Returns official studio audio tracks with square album art, real album names,
 * clean artists, and exact durations aligned with LRCLIB lyrics.
 */

export interface PublicYtTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artworkUrl: string;
}

const YTM_CLIENT_VERSION = '1.20250101.01.00';
const YTM_SONGS_FILTER_PARAMS = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';

const YTM_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: YTM_CLIENT_VERSION,
    hl: 'en',
    gl: 'US',
  },
};

const YTM_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Origin: 'https://music.youtube.com',
  Referer: 'https://music.youtube.com/',
  'X-YouTube-Client-Name': '67',
  'X-YouTube-Client-Version': YTM_CLIENT_VERSION,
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

export function upscaleYtmThumb(url: string): string {
  if (!url) return '';
  const normalized = url.startsWith('//') ? `https:${url}` : url;
  // Upgrade small 60x60 / 120x120 YouTube Music square thumbs to ultra-crisp 1200x1200 square album art
  return normalized.replace(/=w\d+-h\d+[^&\s]*/i, '=w1200-h1200-l95-rj');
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

function collectByKey(root: unknown, key: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    const rec = node as Record<string, unknown>;
    if (key in rec && rec[key] && typeof rec[key] === 'object') {
      out.push(rec[key] as Record<string, unknown>);
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }
  return out;
}

function parseMetadataSegments(line: string): { artist: string; album: string; duration: number } {
  const parts = line
    .split(/\s*•\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  let duration = 0;
  const nonDuration: string[] = [];
  for (const part of parts) {
    const parsedDur = parseClockDuration(part);
    if (parsedDur > 0 && duration === 0) {
      duration = parsedDur;
    } else if (!/^\d{4}$/.test(part) && !/^song$/i.test(part) && !/plays$/i.test(part)) {
      nonDuration.push(part);
    }
  }

  const artist = cleanPublicArtist(nonDuration[0] || '') || 'YouTube Music';
  const album = nonDuration[1] || 'YouTube Music';
  return { artist, album, duration };
}

/** Parses `musicResponsiveListItemRenderer` nodes returned by `music.youtube.com/youtubei/v1/search`. */
export function parseYtmSearchTracks(
  root: unknown,
  limit = 16,
  maxDurationSec = 0
): PublicYtTrack[] {
  const nodes = collectByKey(root, 'musicResponsiveListItemRenderer');
  const tracks: PublicYtTrack[] = [];
  const seen = new Set<string>();

  for (const item of nodes) {
    if (tracks.length >= limit) break;
    const playlistData = item.playlistItemData as { videoId?: string } | undefined;
    const overlay = item.overlay as
      | {
          musicItemThumbnailOverlayRenderer?: {
            content?: {
              musicPlayButtonRenderer?: {
                playNavigationEndpoint?: { watchEndpoint?: { videoId?: string } };
              };
            };
          };
        }
      | undefined;

    const videoId =
      playlistData?.videoId ||
      overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
        ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      '';

    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

    const flexCols = Array.isArray(item.flexColumns) ? item.flexColumns : [];
    const colTexts = flexCols.map((c) =>
      readRunsText((c as { musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } })?.musicResponsiveListItemFlexColumnRenderer?.text)
    );
    const title = (colTexts[0] || '').trim();
    if (!title) continue;

    const meta = parseMetadataSegments(colTexts[1] || '');
    const fixedCols = Array.isArray(item.fixedColumns) ? item.fixedColumns : [];
    let duration = meta.duration;
    if (duration === 0) {
      for (const fc of fixedCols) {
        const d = parseClockDuration(
          readRunsText(
            (fc as { musicResponsiveListItemFixedColumnRenderer?: { text?: unknown } })
              ?.musicResponsiveListItemFixedColumnRenderer?.text
          )
        );
        if (d > 0) {
          duration = d;
          break;
        }
      }
    }

    if (maxDurationSec > 0 && duration > maxDurationSec) continue;

    const thumbList = (
      item.thumbnail as {
        musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } };
      }
    )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
    const rawThumb = thumbList?.[thumbList.length - 1]?.url || '';
    const artworkUrl =
      upscaleYtmThumb(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    seen.add(videoId);
    tracks.push({
      id: videoId,
      title,
      artist: meta.artist,
      album: meta.album,
      duration,
      artworkUrl,
    });
  }

  return tracks;
}

/** Parses `playlistPanelVideoRenderer` nodes returned by `music.youtube.com/youtubei/v1/next` (RDAMVM Radio). */
export function parseYtmRadioTracks(
  root: unknown,
  limit = 18,
  excludeVideoId?: string
): PublicYtTrack[] {
  const nodes = collectByKey(root, 'playlistPanelVideoRenderer');
  const tracks: PublicYtTrack[] = [];
  const seen = new Set<string>();
  if (excludeVideoId) seen.add(excludeVideoId);

  for (const item of nodes) {
    if (tracks.length >= limit) break;
    const videoId = typeof item.videoId === 'string' ? item.videoId : '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;

    const title = readRunsText(item.title).trim();
    if (!title) continue;

    const byline = readRunsText(item.longBylineText) || readRunsText(item.shortBylineText);
    const meta = parseMetadataSegments(byline);
    const duration = parseClockDuration(readRunsText(item.lengthText)) || meta.duration;

    const thumbList = (item.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)
      ?.thumbnails;
    const rawThumb = thumbList?.[thumbList.length - 1]?.url || '';
    const artworkUrl =
      upscaleYtmThumb(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    seen.add(videoId);
    tracks.push({
      id: videoId,
      title,
      artist: meta.artist,
      album: meta.album,
      duration,
      artworkUrl,
    });
  }

  return tracks;
}

/** Extracts the YouTube Music "Related" tab browseId (`MPTRt_...`) from a `next` response. */
export function extractYtmRelatedBrowseId(root: unknown): string | null {
  const tabs = collectByKey(root, 'tabRenderer');
  for (const tab of tabs) {
    const title = typeof tab.title === 'string' ? tab.title.trim().toLowerCase() : '';
    const browseId = (
      tab.endpoint as { browseEndpoint?: { browseId?: string } } | undefined
    )?.browseEndpoint?.browseId;
    if (browseId && (title === 'related' || browseId.startsWith('MPTRt_'))) {
      return browseId;
    }
  }
  return null;
}

/** Shuffles tracks while avoiding consecutive songs by the same primary artist when possible. */
export function shuffleTracksWithVariety(
  tracks: PublicYtTrack[],
  rng: () => number = Math.random
): PublicYtTrack[] {
  const pool = [...tracks];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const result: PublicYtTrack[] = [];
  const remaining = [...pool];
  while (remaining.length > 0) {
    const lastArtist = result[result.length - 1]?.artist.split(/[,&]/)[0].trim().toLowerCase() || '';
    const diffIdx = lastArtist
      ? remaining.findIndex(
          (t) => t.artist.split(/[,&]/)[0].trim().toLowerCase() !== lastArtist
        )
      : 0;
    const pickIdx = diffIdx >= 0 ? diffIdx : 0;
    result.push(remaining.splice(pickIdx, 1)[0]);
  }
  return result;
}

/** Parses `searchSuggestionRenderer` items returned by `music/get_search_suggestions`. */
export function parseYtmSuggestions(root: unknown): string[] {
  const nodes = collectByKey(root, 'searchSuggestionRenderer');
  const out: string[] = [];
  const seen = new Set<string>();

  for (const item of nodes) {
    const query =
      (
        item.navigationEndpoint as {
          searchEndpoint?: { query?: string };
        }
      )?.searchEndpoint?.query || readRunsText(item.suggestion);
    const clean = query.trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
    if (out.length >= 6) break;
  }
  return out;
}

async function postYtmInnerTube(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs = 7000
): Promise<unknown | null> {
  const res = await fetch(
    `https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`,
    {
      method: 'POST',
      headers: YTM_HEADERS,
      body: JSON.stringify({ context: YTM_CONTEXT, ...payload }),
      signal: AbortSignal.timeout(timeoutMs),
    }
  );
  if (!res.ok) return null;
  return (await res.json()) as unknown;
}

const searchCache = new Map<string, { tracks: PublicYtTrack[]; expiresAt: number }>();
const radioCache = new Map<string, { tracks: PublicYtTrack[]; expiresAt: number }>();
const relatedPoolCache = new Map<string, { tracks: PublicYtTrack[]; expiresAt: number }>();

/** Pure YouTube Music Songs-only search via `music.youtube.com/youtubei/v1/search`. */
export async function searchYouTubeMusicSongs(
  query: string,
  limit = 16,
  maxDurationSec = 0
): Promise<PublicYtTrack[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const cacheKey = `${trimmed.toLowerCase()}|${limit}|${maxDurationSec}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.tracks;

  const json = await postYtmInnerTube('search', {
    query: trimmed,
    params: YTM_SONGS_FILTER_PARAMS,
  });
  const tracks = json ? parseYtmSearchTracks(json, limit, maxDurationSec) : [];

  if (tracks.length > 0) {
    if (searchCache.size > 80) {
      const oldest = searchCache.keys().next().value;
      if (oldest) searchCache.delete(oldest);
    }
    searchCache.set(cacheKey, {
      tracks,
      expiresAt: Date.now() + 20 * 60 * 1000,
    });
  }
  return tracks;
}

/**
 * Pure YouTube Music Up Next & Autoplay Radio (`RDAMVM<videoId>`) via `music.youtube.com/youtubei/v1/next`.
 */
export async function fetchYouTubeMusicRadio(
  videoId: string,
  title = '',
  artist = '',
  limit = 18
): Promise<PublicYtTrack[]> {
  const cacheKey = `${videoId}|${limit}`;
  const cached = radioCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.tracks;

  let tracks: PublicYtTrack[] = [];

  if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    try {
      const json = await postYtmInnerTube('next', {
        videoId,
        playlistId: `RDAMVM${videoId}`,
        isAudioOnly: true,
        enablePersistentPlaylistPanel: true,
        tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
      });
      if (json) {
        tracks = parseYtmRadioTracks(json, limit, videoId);
      }
    } catch {
      tracks = [];
    }
  }

  // Fallback strictly within YouTube Music Songs search if RDAMVM returned fewer than 5 tracks
  if (tracks.length < 5 && (artist || title)) {
    try {
      const extra = await searchYouTubeMusicSongs(artist || title, limit);
      const seen = new Set([videoId, ...tracks.map((t) => t.id)]);
      for (const item of extra) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          tracks.push(item);
        }
        if (tracks.length >= limit) break;
      }
    } catch {
      // Keep existing radio items
    }
  }

  if (tracks.length > 0) {
    if (radioCache.size > 80) {
      const oldest = radioCache.keys().next().value;
      if (oldest) radioCache.delete(oldest);
    }
    radioCache.set(cacheKey, {
      tracks,
      expiresAt: Date.now() + 25 * 60 * 1000,
    });
  }
  return tracks;
}

/**
 * YouTube Music Shuffle Discovery:
 * Combines YouTube Music's official "Related" tab (`youtubei/v1/browse` via `MPTRt_...`)
 * with `RDAMVM<videoId>` Up Next radio, excludes recently played IDs, and shuffles with
 * artist-variety spacing so Shuffle plays genuinely different related songs.
 */
export async function fetchYouTubeMusicRelatedShuffle(
  videoId: string,
  title = '',
  artist = '',
  excludeIds: string[] = [],
  limit = 18
): Promise<PublicYtTrack[]> {
  const excluded = new Set(excludeIds.filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id)));
  if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) excluded.add(videoId);

  let pool: PublicYtTrack[] = [];
  const cached = videoId ? relatedPoolCache.get(videoId) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    pool = cached.tracks;
  } else {
    const seen = new Set<string>();
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) seen.add(videoId);

    let radioTracks: PublicYtTrack[] = [];
    let relatedTracks: PublicYtTrack[] = [];

    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      try {
        const nextJson = await postYtmInnerTube('next', {
          videoId,
          playlistId: `RDAMVM${videoId}`,
          isAudioOnly: true,
          enablePersistentPlaylistPanel: true,
          tunerSettingValue: 'AUTOMIX_SETTING_NORMAL',
        });
        if (nextJson) {
          radioTracks = parseYtmRadioTracks(nextJson, 22, videoId);
          const relatedBrowseId = extractYtmRelatedBrowseId(nextJson);
          if (relatedBrowseId) {
            const relJson = await postYtmInnerTube('browse', { browseId: relatedBrowseId }, 5500);
            if (relJson) {
              relatedTracks = parseYtmSearchTracks(relJson, 20, 720);
            }
          }
        }
      } catch {
        // Fall through to search fallback below if InnerTube fails
      }
    }

    // Prioritize official YouTube Music "Related" tab songs first, then Up Next radio songs
    for (const item of [...relatedTracks, ...radioTracks]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        pool.push(item);
      }
    }

    // Fallback within YouTube Music Songs search if pool is sparse
    if (pool.length < 8 && (artist || title)) {
      try {
        const extra = await searchYouTubeMusicSongs(`${artist} ${title}`.trim(), 16, 720);
        for (const item of extra) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            pool.push(item);
          }
        }
      } catch {
        // Keep existing pool
      }
    }

    if (videoId && pool.length > 0) {
      if (relatedPoolCache.size > 80) {
        const oldest = relatedPoolCache.keys().next().value;
        if (oldest) relatedPoolCache.delete(oldest);
      }
      relatedPoolCache.set(videoId, {
        tracks: pool,
        expiresAt: Date.now() + 20 * 60 * 1000,
      });
    }
  }

  const fresh = pool.filter((t) => !excluded.has(t.id));
  const chosen = fresh.length > 0 ? fresh : pool.filter((t) => t.id !== videoId);
  return shuffleTracksWithVariety(chosen).slice(0, limit);
}

/** Pure YouTube Music search autocomplete via `music.youtube.com/youtubei/v1/music/get_search_suggestions`. */
export async function fetchYouTubeMusicAutocomplete(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const json = await postYtmInnerTube('music/get_search_suggestions', { input: trimmed }, 3500);
  return json ? parseYtmSuggestions(json) : [];
}

export const MOOD_QUERIES: Record<string, string> = {
  trending: 'The Weeknd Billie Eilish Sabrina Carpenter Dua Lipa',
  indian: 'Sai Abhyankkar Anirudh A R Rahman Tamil Hindi hits',
  chill: 'chill indie night drive',
  workout: 'Fred again Calvin Harris Skrillex Disclosure electronic',
  focus: 'Nujabes Jinsang Idealism Kupla lofi',
  party: 'Dua Lipa Calvin Harris Daft Punk Kaytranada dance',
  synthwave: 'The Midnight Kavinsky Timecop1983 Gunship synthwave',
  romance: 'Frank Ocean SZA Daniel Caesar Giveon r&b',
  hiphop: 'Kendrick Lamar Travis Scott Metro Boomin Future',
};
