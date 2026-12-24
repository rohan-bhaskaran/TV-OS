export interface SpotifyTrackModel {
  id: string;
  provider: 'spotify';
  uri: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  artworkUrl: string;
}

export interface SpotifyPlaylistModel {
  id: string;
  title: string;
  itemCount: number;
  artworkUrl: string;
}

export interface SpotifyDeviceModel {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  volumePercent: number | null;
}

export interface SpotifyPlaybackStateModel {
  active: boolean;
  isPlaying: boolean;
  progressSec: number;
  durationSec: number;
  volumePercent: number | null;
  device: SpotifyDeviceModel | null;
  track: SpotifyTrackModel | null;
}

export interface SpotifyControlResult {
  mode: 'connect' | 'fallback';
  reason?: 'no_active_device' | 'premium_required' | 'unavailable';
  deviceName?: string;
}

interface RawSpotifyImage {
  url: string;
  width?: number | null;
  height?: number | null;
}

interface RawSpotifyTrack {
  id?: string | null;
  uri?: string;
  name?: string;
  duration_ms?: number;
  is_local?: boolean;
  artists?: Array<{ id?: string; name?: string }>;
  album?: {
    name?: string;
    images?: RawSpotifyImage[];
  };
}

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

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

function pickLargestImage(images?: RawSpotifyImage[]): string {
  if (!images || images.length === 0) return '';
  const sorted = [...images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return sorted[0]?.url || '';
}

export function mapSpotifyTrack(raw?: RawSpotifyTrack | null): SpotifyTrackModel | null {
  if (!raw || !raw.id || !raw.name || raw.is_local) return null;
  const artists = (raw.artists || [])
    .map((a) => a.name?.trim())
    .filter((n): n is string => Boolean(n));
  return {
    id: `sp:${raw.id}`,
    provider: 'spotify',
    uri: raw.uri || `spotify:track:${raw.id}`,
    title: raw.name.trim(),
    artist: artists.join(', ') || 'Spotify',
    album: raw.album?.name?.trim() || 'Spotify',
    duration: Math.round((raw.duration_ms ?? 0) / 1000),
    artworkUrl: pickLargestImage(raw.album?.images),
  };
}

export function stripSpotifyPrefix(id: string): string {
  return id.startsWith('sp:') ? id.slice(3) : id;
}

async function spotifyFetchJson<T>(
  accessToken: string,
  endpoint: string,
  params?: Record<string, string>
): Promise<T> {
  const url = new URL(`${SPOTIFY_API_BASE}/${endpoint.replace(/^\//, '')}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
  }
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Spotify API ${res.status}: ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function searchSpotifyTracks(
  accessToken: string,
  query: string,
  limit = 16
): Promise<SpotifyTrackModel[]> {
  const data = await spotifyFetchJson<{ tracks?: { items?: RawSpotifyTrack[] } }>(
    accessToken,
    'search',
    { q: query, type: 'track', limit: String(limit) }
  );
  return (data.tracks?.items || [])
    .map(mapSpotifyTrack)
    .filter((t): t is SpotifyTrackModel => Boolean(t));
}

export async function fetchSpotifyTrackById(
  accessToken: string,
  trackId: string
): Promise<SpotifyTrackModel | null> {
  const raw = await spotifyFetchJson<RawSpotifyTrack>(
    accessToken,
    `tracks/${encodeURIComponent(stripSpotifyPrefix(trackId))}`
  );
  return mapSpotifyTrack(raw);
}

export async function fetchSpotifyLiked(
  accessToken: string,
  limit = 35
): Promise<SpotifyTrackModel[]> {
  const data = await spotifyFetchJson<{ items?: Array<{ track?: RawSpotifyTrack | null }> }>(
    accessToken,
    'me/tracks',
    { limit: String(limit) }
  );
  return (data.items || [])
    .map((item) => mapSpotifyTrack(item.track))
    .filter((t): t is SpotifyTrackModel => Boolean(t));
}

export async function fetchSpotifyRecentlyPlayed(
  accessToken: string,
  limit = 15
): Promise<SpotifyTrackModel[]> {
  const data = await spotifyFetchJson<{ items?: Array<{ track?: RawSpotifyTrack | null }> }>(
    accessToken,
    'me/player/recently-played',
    { limit: String(limit) }
  );
  const seen = new Set<string>();
  const out: SpotifyTrackModel[] = [];
  for (const item of data.items || []) {
    const track = mapSpotifyTrack(item.track);
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
  }
  return out;
}

export async function fetchSpotifyPlaylists(
  accessToken: string,
  limit = 25
): Promise<SpotifyPlaylistModel[]> {
  interface RawPlaylist {
    id?: string;
    name?: string;
    images?: RawSpotifyImage[];
    tracks?: { total?: number };
  }
  const data = await spotifyFetchJson<{ items?: Array<RawPlaylist | null> }>(
    accessToken,
    'me/playlists',
    { limit: String(limit) }
  );
  return (data.items || [])
    .filter((p): p is RawPlaylist & { id: string; name: string } => Boolean(p?.id && p?.name))
    .map((p) => ({
      id: p.id,
      title: p.name,
      itemCount: p.tracks?.total ?? 0,
      artworkUrl: pickLargestImage(p.images),
    }));
}

export async function fetchSpotifyPlaylistItems(
  accessToken: string,
  playlistId: string,
  playlistTitle: string,
  limit = 35
): Promise<SpotifyTrackModel[]> {
  const data = await spotifyFetchJson<{ items?: Array<{ track?: RawSpotifyTrack | null }> }>(
    accessToken,
    `playlists/${encodeURIComponent(playlistId)}/tracks`,
    { limit: String(limit) }
  );
  return (data.items || [])
    .map((item) => mapSpotifyTrack(item.track))
    .filter((t): t is SpotifyTrackModel => Boolean(t))
    .map((t) => ({ ...t, album: t.album || playlistTitle }));
}

export async function fetchSpotifySuggestions(
  accessToken: string,
  title: string,
  artist: string,
  excludeIds: string[] = [],
  limit = 16
): Promise<SpotifyTrackModel[]> {
  const primaryArtist = artist.split(/[,&]/)[0]?.trim() || '';
  const queries = [
    primaryArtist ? `artist:${primaryArtist}` : '',
    `${primaryArtist} ${title}`.trim(),
  ].filter(Boolean);

  const exclude = new Set(excludeIds);
  const seen = new Set<string>();
  const out: SpotifyTrackModel[] = [];

  for (const q of queries) {
    try {
      const batch = await searchSpotifyTracks(accessToken, q, limit);
      for (const track of batch) {
        if (exclude.has(track.id) || seen.has(track.id)) continue;
        seen.add(track.id);
        out.push(track);
        if (out.length >= limit) return out;
      }
    } catch {
      // Try next query
    }
  }
  return out;
}

export async function fetchSpotifyDevices(accessToken: string): Promise<SpotifyDeviceModel[]> {
  interface RawDevice {
    id?: string | null;
    name?: string;
    type?: string;
    is_active?: boolean;
    volume_percent?: number | null;
  }
  const data = await spotifyFetchJson<{ devices?: RawDevice[] }>(accessToken, 'me/player/devices');
  return (data.devices || [])
    .filter((d): d is RawDevice & { id: string } => Boolean(d.id))
    .map((d) => ({
      id: d.id,
      name: d.name || 'Spotify Device',
      type: d.type || 'Computer',
      isActive: Boolean(d.is_active),
      volumePercent: typeof d.volume_percent === 'number' ? d.volume_percent : null,
    }));
}

export async function fetchSpotifyPlaybackState(
  accessToken: string
): Promise<SpotifyPlaybackStateModel> {
  const res = await fetch(`${SPOTIFY_API_BASE}/me/player`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 204) {
    return {
      active: false,
      isPlaying: false,
      progressSec: 0,
      durationSec: 0,
      volumePercent: null,
      device: null,
      track: null,
    };
  }
  if (!res.ok) {
    throw new Error(`Spotify player state failed (${res.status})`);
  }
  const data = (await res.json()) as {
    is_playing?: boolean;
    progress_ms?: number;
    item?: RawSpotifyTrack | null;
    device?: {
      id?: string;
      name?: string;
      type?: string;
      is_active?: boolean;
      volume_percent?: number | null;
    } | null;
  };
  const track = mapSpotifyTrack(data.item);
  return {
    active: Boolean(data.device?.id),
    isPlaying: Boolean(data.is_playing),
    progressSec: (data.progress_ms ?? 0) / 1000,
    durationSec: track?.duration ?? Math.round((data.item?.duration_ms ?? 0) / 1000),
    volumePercent:
      typeof data.device?.volume_percent === 'number' ? data.device.volume_percent : null,
    device: data.device?.id
      ? {
          id: data.device.id,
          name: data.device.name || 'Spotify Device',
          type: data.device.type || 'Computer',
          isActive: Boolean(data.device.is_active),
          volumePercent:
            typeof data.device.volume_percent === 'number' ? data.device.volume_percent : null,
        }
      : null,
    track,
  };
}

export function classifySpotifyControlFailure(
  status: number,
  bodyText: string
): SpotifyControlResult {
  const upper = bodyText.toUpperCase();
  if (status === 404 || upper.includes('NO_ACTIVE_DEVICE')) {
    return { mode: 'fallback', reason: 'no_active_device' };
  }
  if (status === 403 || upper.includes('PREMIUM_REQUIRED')) {
    return { mode: 'fallback', reason: 'premium_required' };
  }
  return { mode: 'fallback', reason: 'unavailable' };
}

async function resolveTargetDevice(accessToken: string): Promise<SpotifyDeviceModel | null> {
  const devices = await fetchSpotifyDevices(accessToken).catch(() => []);
  return devices.find((d) => d.isActive) ?? devices[0] ?? null;
}

export async function playOnSpotifyConnect(
  accessToken: string,
  uris?: string[],
  positionMs?: number
): Promise<SpotifyControlResult> {
  const device = await resolveTargetDevice(accessToken);
  if (!device) {
    return { mode: 'fallback', reason: 'no_active_device' };
  }

  const url = new URL(`${SPOTIFY_API_BASE}/me/player/play`);
  url.searchParams.set('device_id', device.id);

  const payload: Record<string, unknown> = {};
  if (uris && uris.length > 0) payload.uris = uris;
  if (typeof positionMs === 'number' && positionMs >= 0) {
    payload.position_ms = Math.round(positionMs);
  }

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: Object.keys(payload).length > 0 ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(7000),
  });

  if (res.ok || res.status === 204) {
    return { mode: 'connect', deviceName: device.name };
  }
  const text = await res.text().catch(() => '');
  return classifySpotifyControlFailure(res.status, text);
}

export async function sendSpotifyPlayerCommand(
  accessToken: string,
  command: 'pause' | 'seek' | 'volume' | 'next' | 'previous',
  value?: number
): Promise<SpotifyControlResult> {
  const method = command === 'next' || command === 'previous' ? 'POST' : 'PUT';
  const url = new URL(`${SPOTIFY_API_BASE}/me/player/${command}`);
  if (command === 'seek' && typeof value === 'number') {
    url.searchParams.set('position_ms', String(Math.max(0, Math.round(value * 1000))));
  } else if (command === 'volume' && typeof value === 'number') {
    url.searchParams.set('volume_percent', String(Math.max(0, Math.min(100, Math.round(value)))));
  }

  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(6000),
  });

  if (res.ok || res.status === 204) {
    return { mode: 'connect' };
  }
  const text = await res.text().catch(() => '');
  return classifySpotifyControlFailure(res.status, text);
}
