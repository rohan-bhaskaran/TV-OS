/**
 * High-resolution catalog artwork & Apple Music editorial motion artwork resolver.
 * Mirrors Lumn.Core's MotionArtworkClient + MotionVideoDownloader:
 *  - Cleans YouTube Music titles for accurate catalog matching
 *  - Resolves anonymous Apple Music storefront token & editorialVideo (motionDetailSquare/Tall)
 *  - Falls back reliably to iTunes Search API for crisp 1000x1000 square covers
 *  - Parses HLS master/media playlists (selecting universal avc1 H.264) and assembles
 *    init + CMAF segments into a standard MP4 for zero-dependency cross-browser <video> playback
 */

export interface ArtworkCandidate {
  url: string;
  source: 'apple' | 'itunes' | 'ytmusic' | 'coverartarchive' | 'youtube_still';
  label: string;
}

export interface CatalogArtworkResult {
  artworkUrl: string | null;
  motionUrl: string | null;
  albumName: string | null;
  source: 'apple' | 'fallback';
  artworks: ArtworkCandidate[];
}

export interface HlsVariant {
  url: string;
  bandwidth: number;
  width: number;
  height: number;
  codecs: string;
}

export interface HlsSegment {
  url: string;
  byteRange?: { length: number; offset: number };
}

export interface HlsMediaPlaylist {
  initSegment: HlsSegment | null;
  segments: HlsSegment[];
}

const ALLOWED_STATIC_HOSTS = new Set([
  'i.ytimg.com',
  'img.youtube.com',
  'lh3.googleusercontent.com',
  'yt3.googleusercontent.com',
  'yt3.ggpht.com',
  'mvod.itunes.apple.com',
  'coverartarchive.org',
  'i.scdn.co',
  'mosaic.scdn.co',
]);

export function isAllowedMediaUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  if (ALLOWED_STATIC_HOSTS.has(host)) return true;
  if (/^is\d+-ssl\.mzstatic\.com$/.test(host)) return true;
  if (/^[a-z0-9-]+\.mzstatic\.com$/.test(host)) return true;
  if (/^[a-z0-9-]+\.itunes\.apple\.com$/.test(host)) return true;
  if (/^(?:[a-z0-9-]+\.)*archive\.org$/.test(host)) return true;
  if (/^[a-z0-9-]+\.(?:scdn\.co|spotifycdn\.com)$/.test(host)) return true;
  return false;
}

/** Normalizes artwork URLs to detect duplicate Apple/iTunes/YTM image assets across CDN shards. */
export function artworkAssetKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host.endsWith('.mzstatic.com')) {
      // Strip trailing size segment (/2000x2000bb.jpg or /2000x2000.jpg) and shard number
      const base = u.pathname.replace(/\/[^/]+$/, '').toLowerCase();
      // Catch identical studio catalog asset IDs uploaded under different UUID folders (e.g. Clean/Explicit)
      const assetFile = base.split('/').pop() || '';
      if (
        /^[a-z0-9_-]{8,}\.(?:rgb\.)?(?:jpe?g|png|tif)$/i.test(assetFile) &&
        !/^(?:source|cover|image|artwork|front)\./i.test(assetFile)
      ) {
        return `mzid:${assetFile}`;
      }
      return `mz:${base}`;
    }
    if (host.endsWith('googleusercontent.com') || host.endsWith('ggpht.com')) {
      return `ytm:${u.pathname.replace(/=w\d+-h\d+.*$/i, '')}`;
    }
    return `${host}${u.pathname}`.toLowerCase();
  } catch {
    return rawUrl.toLowerCase();
  }
}

export function deduplicateAndRankArtworks(candidates: ArtworkCandidate[]): ArtworkCandidate[] {
  const seen = new Set<string>();
  const out: ArtworkCandidate[] = [];
  for (const c of candidates) {
    if (!c.url || !isAllowedMediaUrl(c.url)) continue;
    const key = artworkAssetKey(c.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** Strips common YouTube video suffixes like "(Official Music Video)" or "[Lyrics]". */
export function cleanTrackTitle(raw: string): string {
  return raw
    .replace(/\s*[([][^)\]]*(?:official|video|audio|lyric|visualizer|hd|4k|remaster|mv|prod\.|explicit)[^)\]]*[)\]]/gi, '')
    .replace(/\s*(?:ft\.|feat\.|featuring)\s+.+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function scoreCatalogMatch(
  queryTitle: string,
  queryArtist: string,
  candTitle: string,
  candArtist: string,
  queryAlbum = '',
  candAlbum = ''
): number {
  const qt = normalizeText(cleanTrackTitle(queryTitle));
  const qa = normalizeText(queryArtist);
  const ct = normalizeText(cleanTrackTitle(candTitle));
  const ca = normalizeText(candArtist);

  let score = 0;
  if (qt && ct === qt) score += 60;
  else if (qt && (ct.includes(qt) || qt.includes(ct))) score += 38;

  const qaTokens = qa.split(' ').filter((w) => w.length > 1);
  if (qa && ca === qa) score += 45;
  else if (qa && (ca.includes(qa) || qa.includes(ca))) score += 30;
  else if (qaTokens.length > 0) {
    const matched = qaTokens.filter((w) => ca.includes(w)).length;
    score += Math.round((matched / qaTokens.length) * 28);
  }

  const qAlb = normalizeText(queryAlbum);
  const cAlb = normalizeText(candAlbum);
  if (
    qAlb &&
    qAlb !== 'youtube music' &&
    qAlb !== 'liked music' &&
    cAlb &&
    (cAlb.includes(qAlb) || qAlb.includes(cAlb))
  ) {
    score += 24;
  }
  return score;
}

/** Parses an HLS master playlist and picks the best universal avc1 H.264 variant. */
export function parseMasterPlaylist(m3u8: string, baseUrl: string): HlsVariant[] {
  const lines = m3u8.split(/\r?\n/).map((l) => l.trim());
  const variants: HlsVariant[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const attrs = line.slice('#EXT-X-STREAM-INF:'.length);
    const nextUrl = lines.slice(i + 1).find((l) => l.length > 0 && !l.startsWith('#'));
    if (!nextUrl) continue;

    const bwMatch = /BANDWIDTH=(\d+)/.exec(attrs);
    const resMatch = /RESOLUTION=(\d+)x(\d+)/.exec(attrs);
    const codecsMatch = /CODECS="([^"]+)"/.exec(attrs);

    try {
      const resolved = new URL(nextUrl, baseUrl).toString();
      variants.push({
        url: resolved,
        bandwidth: bwMatch ? Number(bwMatch[1]) : 0,
        width: resMatch ? Number(resMatch[1]) : 0,
        height: resMatch ? Number(resMatch[2]) : 0,
        codecs: codecsMatch ? codecsMatch[1] : '',
      });
    } catch {
      // Skip malformed variant URI
    }
  }
  return variants;
}

export function pickBestVariant(variants: HlsVariant[]): HlsVariant | null {
  if (variants.length === 0) return null;
  // Prefer H.264 (avc1/avc3) which decodes universally in Chrome/Edge/Firefox/Safari
  const avc = variants.filter((v) => /avc[13]/i.test(v.codecs));
  const pool = avc.length > 0 ? avc : variants;

  // Prefer crisp 720..1080px without excessive 4K download weight
  const ideal = pool
    .filter((v) => v.width <= 1280 && v.height <= 1280)
    .sort((a, b) => b.bandwidth - a.bandwidth);
  if (ideal.length > 0) return ideal[0];

  return [...pool].sort((a, b) => a.bandwidth - b.bandwidth)[0];
}

/** Parses an HLS media playlist extracting #EXT-X-MAP init segment and media segments. */
export function parseMediaPlaylist(m3u8: string, baseUrl: string): HlsMediaPlaylist {
  const lines = m3u8.split(/\r?\n/).map((l) => l.trim());
  let initSegment: HlsSegment | null = null;
  const segments: HlsSegment[] = [];
  let pendingRange: { length: number; offset: number } | undefined;
  let runningOffset = 0;

  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('#EXT-X-MAP:')) {
      const uriMatch = /URI="([^"]+)"/.exec(line);
      const rangeMatch = /BYTERANGE="(\d+)(?:@(\d+))?"/.exec(line);
      if (uriMatch) {
        const url = new URL(uriMatch[1], baseUrl).toString();
        const byteRange = rangeMatch
          ? { length: Number(rangeMatch[1]), offset: rangeMatch[2] ? Number(rangeMatch[2]) : 0 }
          : undefined;
        initSegment = { url, byteRange };
      }
      continue;
    }
    if (line.startsWith('#EXT-X-BYTERANGE:')) {
      const m = /^#EXT-X-BYTERANGE:(\d+)(?:@(\d+))?/.exec(line);
      if (m) {
        const length = Number(m[1]);
        const offset = m[2] !== undefined ? Number(m[2]) : runningOffset;
        pendingRange = { length, offset };
        runningOffset = offset + length;
      }
      continue;
    }
    if (line.startsWith('#')) continue;
    try {
      const url = new URL(line, baseUrl).toString();
      segments.push({ url, byteRange: pendingRange });
      pendingRange = undefined;
    } catch {
      pendingRange = undefined;
    }
  }

  return { initSegment, segments };
}

// ---------- Apple Music Web Token & Catalog Resolver ----------

let cachedAppleToken: { token: string; expiresAt: number } | null = null;

async function getAppleDeveloperToken(): Promise<string | null> {
  if (cachedAppleToken && cachedAppleToken.expiresAt > Date.now()) {
    return cachedAppleToken.token;
  }
  try {
    const browseRes = await fetch('https://music.apple.com/us/browse', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(5000),
    });
    if (!browseRes.ok) return null;
    const html = await browseRes.text();
    const jsMatch = /src="(\/assets\/index~[^"]+\.js|\/assets\/index-[^"]+\.js)"/.exec(html);
    if (!jsMatch) return null;
    const jsUrl = new URL(jsMatch[1], 'https://music.apple.com').toString();
    const jsRes = await fetch(jsUrl, { signal: AbortSignal.timeout(6000) });
    if (!jsRes.ok) return null;
    const jsText = await jsRes.text();
    const jwtMatch = /eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6[^"'`\s]+/.exec(jsText);
    if (!jwtMatch) return null;

    cachedAppleToken = {
      token: jwtMatch[0],
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    };
    return jwtMatch[0];
  } catch {
    return null;
  }
}

const catalogCache = new Map<string, { value: CatalogArtworkResult; expiresAt: number }>();

async function lookupAppleCatalog(
  track: string,
  artist: string,
  album = ''
): Promise<CatalogArtworkResult | null> {
  const token = await getAppleDeveloperToken();
  if (!token) return null;

  const cleanTitle = cleanTrackTitle(track);
  const term = `${artist} ${cleanTitle}`.trim();
  const headers = {
    Authorization: `Bearer ${token}`,
    Origin: 'https://music.apple.com',
    Referer: 'https://music.apple.com/',
  };

  interface AppleSong {
    id: string;
    attributes?: {
      name?: string;
      artistName?: string;
      albumName?: string;
      artwork?: { url?: string };
    };
    relationships?: {
      albums?: { data?: Array<{ id: string }> };
    };
  }

  const searchUrl = new URL('https://amp-api.music.apple.com/v1/catalog/us/search');
  searchUrl.searchParams.set('term', term);
  searchUrl.searchParams.set('types', 'songs');
  searchUrl.searchParams.set('limit', '10');

  const searchRes = await fetch(searchUrl, { headers, signal: AbortSignal.timeout(5000) });
  if (!searchRes.ok) return null;
  const searchJson = (await searchRes.json()) as {
    results?: { songs?: { data?: AppleSong[] } };
  };
  const songs = searchJson.results?.songs?.data ?? [];
  if (songs.length === 0) return null;

  const ranked = songs
    .map((s) => ({
      song: s,
      score: scoreCatalogMatch(
        track,
        artist,
        s.attributes?.name ?? '',
        s.attributes?.artistName ?? '',
        album,
        s.attributes?.albumName ?? ''
      ),
    }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  if (!best || best.score < 35) return null;

  const rawArt = best.song.attributes?.artwork?.url;
  let artworkUrl = rawArt ? rawArt.replace('{w}', '2000').replace('{h}', '2000') : null;
  let motionUrl: string | null = null;
  const albumName = best.song.attributes?.albumName ?? null;

  // Fetch album details with editorialVideo for animated motion artwork
  const songDetailUrl = new URL(
    `https://amp-api.music.apple.com/v1/catalog/us/songs/${encodeURIComponent(best.song.id)}`
  );
  songDetailUrl.searchParams.set('include', 'albums');
  const detailRes = await fetch(songDetailUrl, { headers, signal: AbortSignal.timeout(5000) });
  let albumId: string | null = best.song.relationships?.albums?.data?.[0]?.id ?? null;
  if (detailRes.ok) {
    const detailJson = (await detailRes.json()) as {
      data?: AppleSong[];
    };
    albumId = detailJson.data?.[0]?.relationships?.albums?.data?.[0]?.id ?? albumId;
  }

  if (albumId) {
    const albumUrl = new URL(
      `https://amp-api.music.apple.com/v1/catalog/us/albums/${encodeURIComponent(albumId)}`
    );
    albumUrl.searchParams.set('extend', 'editorialVideo');
    const albumRes = await fetch(albumUrl, { headers, signal: AbortSignal.timeout(5000) });
    if (albumRes.ok) {
      const albumJson = (await albumRes.json()) as {
        data?: Array<{
          attributes?: {
            artwork?: { url?: string };
            editorialVideo?: {
              motionDetailSquare?: { video?: string };
              motionSquareVideo1x1?: { video?: string };
              motionDetailTall?: { video?: string };
            };
          };
        }>;
      };
      const attrs = albumJson.data?.[0]?.attributes;
      if (attrs?.artwork?.url) {
        artworkUrl = attrs.artwork.url.replace('{w}', '2000').replace('{h}', '2000');
      }
      const ev = attrs?.editorialVideo;
      const candidateVideo =
        ev?.motionDetailSquare?.video ||
        ev?.motionSquareVideo1x1?.video ||
        ev?.motionDetailTall?.video ||
        null;
      if (candidateVideo && isAllowedMediaUrl(candidateVideo)) {
        motionUrl = candidateVideo;
      }
    }
  }

  return {
    artworkUrl: artworkUrl && isAllowedMediaUrl(artworkUrl) ? artworkUrl : null,
    motionUrl,
    albumName,
    source: 'apple',
    artworks:
      artworkUrl && isAllowedMediaUrl(artworkUrl)
        ? [{ url: artworkUrl, source: 'apple', label: 'Apple Music' }]
        : [],
  };
}

interface ItunesMultiResult {
  albumName: string | null;
  artworks: ArtworkCandidate[];
}

async function lookupItunesArtworks(
  track: string,
  artist: string,
  album = ''
): Promise<ItunesMultiResult> {
  try {
    const term = `${artist} ${cleanTrackTitle(track)} ${album && album !== 'YouTube Music' && album !== 'Liked Music' ? album : ''}`.trim();
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term);
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '10');

    const res = await fetch(url, { signal: AbortSignal.timeout(2600) });
    if (!res.ok) return { albumName: null, artworks: [] };
    const data = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
      }>;
    };
    const items = data.results ?? [];
    const ranked = items
      .map((item) => ({
        item,
        score: scoreCatalogMatch(
          track,
          artist,
          item.trackName ?? '',
          item.artistName ?? '',
          album,
          item.collectionName ?? ''
        ),
      }))
      .filter((r) => r.score >= 42 && Boolean(r.item.artworkUrl100))
      .sort((a, b) => b.score - a.score);

    const seen = new Set<string>();
    const artworks: ArtworkCandidate[] = [];
    for (const r of ranked) {
      const hiRes = r.item.artworkUrl100!.replace(/\/\d+x\d+bb\./, '/2000x2000bb.');
      if (!isAllowedMediaUrl(hiRes)) continue;
      const key = artworkAssetKey(hiRes);
      if (seen.has(key)) continue;
      seen.add(key);
      const col = (r.item.collectionName || '').trim();
      const shortCol = col.length > 26 ? `${col.slice(0, 24)}…` : col;
      artworks.push({
        url: hiRes,
        source: 'itunes',
        label: artworks.length === 0 ? 'iTunes Master' : shortCol ? `Edition · ${shortCol}` : 'iTunes Edition',
      });
      if (artworks.length >= 3) break;
    }

    return {
      albumName: ranked[0]?.item.collectionName ?? null,
      artworks,
    };
  } catch {
    return { albumName: null, artworks: [] };
  }
}

async function lookupCoverArtArchive(
  track: string,
  artist: string,
  album = ''
): Promise<ArtworkCandidate | null> {
  try {
    const cleanTitle = cleanTrackTitle(track);
    const hasRealAlbum =
      Boolean(album) && album !== 'YouTube Music' && album !== 'Liked Music' && album.length >= 2;
    const queryParts: string[] = [];
    if (hasRealAlbum) {
      queryParts.push(`release:"${album.replace(/"/g, '')}"`);
    } else if (cleanTitle) {
      queryParts.push(`release:"${cleanTitle.replace(/"/g, '')}"`);
    }
    if (artist && artist !== 'YouTube Music') {
      queryParts.push(`artist:"${artist.replace(/"/g, '')}"`);
    }
    if (queryParts.length === 0) return null;

    const mbUrl = new URL('https://musicbrainz.org/ws/2/release/');
    mbUrl.searchParams.set('query', queryParts.join(' AND '));
    mbUrl.searchParams.set('fmt', 'json');
    mbUrl.searchParams.set('limit', '3');

    const mbRes = await fetch(mbUrl, {
      headers: { 'User-Agent': 'LumnYTMusic/1.0 (+http://localhost)' },
      signal: AbortSignal.timeout(1900),
    });
    if (!mbRes.ok) return null;
    const mbJson = (await mbRes.json()) as {
      releases?: Array<{ id?: string; score?: number }>;
    };
    const topRelease = (mbJson.releases ?? []).find(
      (r) => typeof r.id === 'string' && (r.score ?? 0) >= 82
    );
    if (!topRelease?.id) return null;

    const caaUrl = `https://coverartarchive.org/release/${encodeURIComponent(topRelease.id)}/front-1200`;
    const headRes = await fetch(caaUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(1800),
    });
    if (!headRes.ok) return null;
    const ct = headRes.headers.get('content-type') || '';
    if (!ct.startsWith('image/')) return null;

    return {
      url: caaUrl,
      source: 'coverartarchive',
      label: 'Cover Art Archive',
    };
  } catch {
    return null;
  }
}

async function probeYouTubeMaxres(videoId = '', ytArtworkUrl = ''): Promise<ArtworkCandidate | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  const maxresUrl = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  if (ytArtworkUrl && artworkAssetKey(ytArtworkUrl) === artworkAssetKey(maxresUrl)) return null;
  try {
    const res = await fetch(maxresUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    if (!(res.headers.get('content-type') || '').startsWith('image/')) return null;
    return {
      url: maxresUrl,
      source: 'youtube_still',
      label: 'YouTube Video Frame',
    };
  } catch {
    return null;
  }
}

export async function resolveCatalogArtwork(
  track: string,
  artist: string,
  album = '',
  videoId = '',
  ytArtworkUrl = ''
): Promise<CatalogArtworkResult> {
  const key = `${normalizeText(cleanTrackTitle(track))}|${normalizeText(artist)}|${normalizeText(album)}|${videoId}`;
  const cached = catalogCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  // Query all artwork sources concurrently with bounded timeouts so playback never stalls
  const [appleRes, itunesRes, caaRes, ytStillRes] = await Promise.allSettled([
    lookupAppleCatalog(track, artist, album),
    lookupItunesArtworks(track, artist, album),
    lookupCoverArtArchive(track, artist, album),
    probeYouTubeMaxres(videoId, ytArtworkUrl),
  ]);

  const apple = appleRes.status === 'fulfilled' ? appleRes.value : null;
  const itunes =
    itunesRes.status === 'fulfilled' ? itunesRes.value : { albumName: null, artworks: [] };
  const caa = caaRes.status === 'fulfilled' ? caaRes.value : null;
  const ytStill = ytStillRes.status === 'fulfilled' ? ytStillRes.value : null;

  const isYtmSquare =
    Boolean(ytArtworkUrl) &&
    (ytArtworkUrl.includes('yt3.googleusercontent.com') ||
      ytArtworkUrl.includes('lh3.googleusercontent.com'));

  // Studio-quality priority order:
  // 1. Apple Music 2000px master  2. Primary iTunes 2000px  3. YouTube Music 1200px square
  // 4. Cover Art Archive 1200px   5. Alternate iTunes editions  6. YouTube video still
  const rawList: ArtworkCandidate[] = [];
  if (apple?.artworkUrl) {
    rawList.push({ url: apple.artworkUrl, source: 'apple', label: 'Apple Music' });
  }
  if (itunes.artworks[0]) {
    rawList.push(itunes.artworks[0]);
  }
  if (ytArtworkUrl && isAllowedMediaUrl(ytArtworkUrl)) {
    rawList.push({
      url: ytArtworkUrl,
      source: isYtmSquare ? 'ytmusic' : 'youtube_still',
      label: isYtmSquare ? 'YouTube Music' : 'YouTube Cover',
    });
  }
  if (caa) {
    rawList.push(caa);
  }
  for (const alt of itunes.artworks.slice(1)) {
    rawList.push(alt);
  }
  if (ytStill) {
    rawList.push(ytStill);
  }

  const artworks = deduplicateAndRankArtworks(rawList);
  const bestDefault = artworks[0]?.url ?? null;

  const finalResult: CatalogArtworkResult = {
    artworkUrl: bestDefault,
    motionUrl: apple?.motionUrl ?? null,
    albumName: apple?.albumName ?? itunes.albumName ?? null,
    source: apple?.artworkUrl || itunes.artworks.length > 0 ? 'apple' : 'fallback',
    artworks,
  };

  if (catalogCache.size >= 120) {
    const oldest = catalogCache.keys().next().value;
    if (oldest) catalogCache.delete(oldest);
  }
  catalogCache.set(key, {
    value: finalResult,
    expiresAt: Date.now() + 6 * 60 * 60 * 1000,
  });
  return finalResult;
}

// ---------- HLS-to-MP4 Motion Video Assembler (LRU cache) ----------

const MAX_MP4_BYTES = 12 * 1024 * 1024;
const mp4Cache = new Map<string, { buf: Buffer; expiresAt: number }>();

async function fetchSegmentBytes(seg: HlsSegment): Promise<Buffer> {
  if (!isAllowedMediaUrl(seg.url)) {
    throw new Error('disallowed_segment_host');
  }
  const headers: Record<string, string> = {};
  if (seg.byteRange) {
    const end = seg.byteRange.offset + seg.byteRange.length - 1;
    headers.Range = `bytes=${seg.byteRange.offset}-${end}`;
  }
  const res = await fetch(seg.url, { headers, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`segment_http_${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Downloads an Apple Music HLS editorialVideo and stitches CMAF fMP4 init + segments into one MP4. */
export async function fetchMotionMp4(masterUrl: string): Promise<Buffer> {
  if (!isAllowedMediaUrl(masterUrl)) {
    throw new Error('disallowed_motion_host');
  }
  const cached = mp4Cache.get(masterUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.buf;
  }

  const masterRes = await fetch(masterUrl, { signal: AbortSignal.timeout(6000) });
  if (!masterRes.ok) throw new Error(`master_http_${masterRes.status}`);
  const masterText = await masterRes.text();

  let mediaUrl = masterUrl;
  let mediaText = masterText;

  if (masterText.includes('#EXT-X-STREAM-INF:')) {
    const variants = parseMasterPlaylist(masterText, masterUrl);
    const chosen = pickBestVariant(variants);
    if (!chosen || !isAllowedMediaUrl(chosen.url)) {
      throw new Error('no_valid_variant');
    }
    mediaUrl = chosen.url;
    const mediaRes = await fetch(mediaUrl, { signal: AbortSignal.timeout(6000) });
    if (!mediaRes.ok) throw new Error(`media_http_${mediaRes.status}`);
    mediaText = await mediaRes.text();
  }

  const playlist = parseMediaPlaylist(mediaText, mediaUrl);
  if (!playlist.initSegment || playlist.segments.length === 0) {
    throw new Error('non_cmaf_playlist');
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  const initBuf = await fetchSegmentBytes(playlist.initSegment);
  chunks.push(initBuf);
  totalBytes += initBuf.length;

  for (const seg of playlist.segments.slice(0, 12)) {
    const buf = await fetchSegmentBytes(seg);
    totalBytes += buf.length;
    if (totalBytes > MAX_MP4_BYTES) {
      throw new Error('motion_video_too_large');
    }
    chunks.push(buf);
  }

  const assembled = Buffer.concat(chunks, totalBytes);
  if (mp4Cache.size >= 8) {
    const oldestKey = mp4Cache.keys().next().value;
    if (oldestKey) mp4Cache.delete(oldestKey);
  }
  mp4Cache.set(masterUrl, { buf: assembled, expiresAt: Date.now() + 60 * 60 * 1000 });
  return assembled;
}
