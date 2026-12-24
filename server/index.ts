import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAuthorizationUrl,
  deriveCodeChallenge,
  exchangeAuthorizationCode,
  fetchUserProfile,
  generateCodeVerifier,
  generateState,
  refreshAccessToken,
  revokeToken,
  timingSafeEqualStr,
  type OAuthConfig,
  type TokenSet,
} from './oauth.js';
import { EncryptedSessionStore, type SessionUser, type UserSession } from './tokenStore.js';
import {
  cleanTrackTitle,
  fetchMotionMp4,
  isAllowedMediaUrl,
  resolveCatalogArtwork,
  scoreCatalogMatch,
} from './motionArtwork.js';
import {
  fetchYouTubeMusicAutocomplete,
  fetchYouTubeMusicRadio,
  fetchYouTubeMusicRelatedShuffle,
  MOOD_QUERIES,
  searchYouTubeMusicSongs,
} from './ytMusicPublic.js';

const SESSION_COOKIE = 'lumn_sid';

export interface ServerOptions {
  port?: number;
  appOrigin?: string;
  dataDir?: string;
  distDir?: string;
  envOverrides?: Record<string, string | undefined>;
  onDesktopAuthHandoff?: (handoffToken: string) => void;
}

export interface ServerHandle {
  server: http.Server;
  port: number;
  close: () => Promise<void>;
}

// Parse ISO 8601 duration (PT3M42S) -> seconds
export function parseIsoDuration(iso?: string): number {
  if (!iso) return 0;
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

// Clean YouTube Music channel names ("Artist - Topic" -> "Artist")
export function cleanArtistName(channelTitle: string): string {
  return channelTitle.replace(/\s*-\s*Topic$/i, '').trim();
}

function pickBestThumbnail(
  thumbs?: Record<string, { url: string; width?: number; height?: number }>
): string {
  if (!thumbs) return '';
  return (
    thumbs.maxres?.url ||
    thumbs.standard?.url ||
    thumbs.high?.url ||
    thumbs.medium?.url ||
    thumbs.default?.url ||
    ''
  );
}

function isLoopbackOrigin(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

function desktopAuthResultHtml(ok: boolean, providerLabel: string, detail?: string): string {
  const heading = ok ? `${providerLabel} connected` : `${providerLabel} sign-in failed`;
  const sub = ok
    ? 'TV-OS has received your session. You can close this browser tab.'
    : detail || 'Return to TV-OS and try again.';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>TV-OS</title>
<style>
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#09090b; color:#f5f5f7;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
  .card { padding:28px 32px; border-radius:20px; background:rgba(255,255,255,0.06);
    border:1px solid rgba(255,255,255,0.14); max-width:380px; text-align:center; }
  h1 { margin:0 0 10px; font-size:20px; font-weight:600; }
  p { margin:0; font-size:14px; color:rgba(245,245,247,0.72); line-height:1.45; }
</style>
</head>
<body><div class="card"><h1>${heading}</h1><p>${sub}</p></div></body>
</html>`;
}

// ---------- LRCLIB Synced Lyrics helpers ----------

interface LrcLibRecord {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
}

const LRC_LINE_TS_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Rejects malformed/collapsed LRCLIB synced submissions where all timestamps are
 * crammed into a few seconds or heavily duplicated relative to track duration.
 */
function isValidSyncedLyrics(syncedLyrics: string | null | undefined, expectedDurationSec: number): boolean {
  if (!syncedLyrics) return false;
  const times: number[] = [];
  for (const rawLine of syncedLyrics.split(/\r?\n/)) {
    LRC_LINE_TS_RE.lastIndex = 0;
    const lineTimes: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = LRC_LINE_TS_RE.exec(rawLine)) !== null) {
      const f = m[3] || '0';
      lineTimes.push(Number(m[1]) * 60 + Number(m[2]) + Number(f) / Math.pow(10, f.length));
    }
    if (lineTimes.length === 0) continue;
    const text = rawLine.replace(LRC_LINE_TS_RE, '').trim();
    if (!text) continue;
    for (const t of lineTimes) times.push(t);
  }
  if (times.length < 3) return false;
  times.sort((a, b) => a - b);
  const first = times[0];
  const last = times[times.length - 1];
  const span = last - first;

  if (expectedDurationSec >= 45) {
    const minSpan = Math.max(15, Math.min(35, expectedDurationSec * 0.25));
    if (span < minSpan) return false;
    if (first > expectedDurationSec * 0.8) return false;
  } else if (span < 5) {
    return false;
  }

  if (times.length >= 8) {
    let collapsed = 0;
    for (let i = 1; i < times.length; i++) {
      if (times[i] - times[i - 1] < 0.25) collapsed++;
    }
    if (collapsed / (times.length - 1) > 0.35) return false;
  }

  return true;
}

function pickBestLrcRecord(
  list: LrcLibRecord[],
  track: string,
  artist: string,
  album: string,
  durationSec: number
): LrcLibRecord | null {
  if (list.length === 0) return null;
  const scored = list.map((rec) => {
    const refDuration = durationSec > 0 ? durationSec : typeof rec.duration === 'number' ? rec.duration : 0;
    const hasValidSynced = isValidSyncedLyrics(rec.syncedLyrics, refDuration);
    const sanitized: LrcLibRecord =
      rec.syncedLyrics && !hasValidSynced ? { ...rec, syncedLyrics: null } : rec;

    let score = scoreCatalogMatch(
      track,
      artist,
      sanitized.trackName ?? '',
      sanitized.artistName ?? '',
      album,
      sanitized.albumName ?? ''
    );
    if (hasValidSynced) score += 55;
    else if (rec.syncedLyrics) score -= 40;
    if (durationSec > 0 && typeof sanitized.duration === 'number' && sanitized.duration > 0) {
      const diff = Math.abs(sanitized.duration - durationSec);
      if (diff <= 1.5) score += 60;
      else if (diff <= 3.5) score += 45;
      else if (diff <= 7) score += 22;
      else if (diff <= 14) score += 4;
      else score -= Math.min(70, Math.round(diff * 1.25));
    }
    return { rec: sanitized, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.rec ?? null;
}

export function createServerApp(options: ServerOptions = {}) {
  const readEnv = (key: string): string =>
    (options.envOverrides?.[key] ?? process.env[key] ?? '').trim();

  const PORT = options.port ?? Number(readEnv('PORT') || 4174);
  const APP_ORIGIN = (options.appOrigin || readEnv('APP_ORIGIN') || 'http://localhost:5173').replace(/\/$/, '');
  const OAUTH_REDIRECT_URI =
    readEnv('OAUTH_REDIRECT_URI') || `http://127.0.0.1:${PORT}/api/auth/callback`;
  const DATA_DIR = options.dataDir || readEnv('TVOS_DATA_DIR') || path.resolve(process.cwd(), '.data');
  const DIST_DIR = options.distDir || path.resolve(process.cwd(), 'dist');

  const googleOAuthConfig: OAuthConfig = {
    clientId: readEnv('GOOGLE_CLIENT_ID'),
    clientSecret: readEnv('GOOGLE_CLIENT_SECRET') || undefined,
    redirectUri: OAUTH_REDIRECT_URI,
  };

  const isGoogleConfigured = (): boolean =>
    Boolean(googleOAuthConfig.clientId && !googleOAuthConfig.clientId.startsWith('your-google-client-id'));

  const sessionStore = new EncryptedSessionStore(DATA_DIR, readEnv('TOKEN_ENCRYPTION_KEY') || undefined);

  // Short-lived pending PKCE challenges (10-minute TTL, single-use)
  const pendingAuth = new Map<
    string,
    { verifier: string; returnOrigin: string; desktop: boolean; createdAt: number }
  >();
  // Single-use 60-second handoff tokens (bridges 127.0.0.1 callback or external desktop browser -> app origin)
  const pendingHandoff = new Map<
    string,
    { tokens: TokenSet; user: SessionUser; createdAt: number }
  >();

  // Simple in-memory cache
  const lyricsCache = new Map<string, { value: unknown; expiresAt: number }>();

  function cleanupPendingAuth(): void {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [k, v] of pendingAuth.entries()) {
      if (v.createdAt < cutoff) pendingAuth.delete(k);
    }
    const handoffCutoff = Date.now() - 60 * 1000;
    for (const [k, v] of pendingHandoff.entries()) {
      if (v.createdAt < handoffCutoff) pendingHandoff.delete(k);
    }
  }

  function resolveReturnOrigin(req: Request): string {
    const referer = typeof req.headers.referer === 'string' ? req.headers.referer : '';
    if (referer) {
      try {
        const origin = new URL(referer).origin;
        if (isLoopbackOrigin(origin)) return origin;
      } catch {
        // Fall through
      }
    }
    const host = typeof req.headers.host === 'string' ? req.headers.host : '';
    if (host) {
      const candidate = `http://${host}`;
      if (isLoopbackOrigin(candidate)) return candidate;
    }
    return APP_ORIGIN;
  }

  async function getValidSession(req: Request): Promise<UserSession | null> {
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessionStore.get(sid);
    if (!session) return null;

    // Refresh 60 seconds before expiry
    if (session.tokens.expiresAt - Date.now() < 60_000) {
      if (!session.tokens.refreshToken || !isGoogleConfigured()) {
        sessionStore.delete(session.id);
        return null;
      }
      try {
        const refreshed = await refreshAccessToken(googleOAuthConfig, session.tokens.refreshToken);
        sessionStore.updateTokens(session.id, refreshed);
        return { ...session, tokens: refreshed };
      } catch {
        sessionStore.delete(session.id);
        return null;
      }
    }
    return session;
  }

  function setSessionCookie(res: Response, sessionId: string): void {
    res.cookie(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: false, // loopback over HTTP per RFC 8252
      path: '/',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }

  function assertLoopbackOrigin(req: Request, res: Response): boolean {
    const origin = req.headers.origin;
    if (origin && !isLoopbackOrigin(origin) && origin !== APP_ORIGIN) {
      res.status(403).json({ error: 'forbidden_origin' });
      return false;
    }
    return true;
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false, // YouTube IFrame API loads scripts/iframes from youtube.com
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '64kb' }));

  // ---------- Auth Endpoints (YouTube Music / Google OAuth 2.0 + PKCE) ----------

  app.get('/api/auth/status', async (req: Request, res: Response) => {
    const session = await getValidSession(req);
    res.json({
      configured: isGoogleConfigured(),
      authenticated: Boolean(session),
      user: session?.user ?? null,
      redirectUri: OAUTH_REDIRECT_URI,
    });
  });

  function handleOAuthLogin(req: Request, res: Response): void {
    if (!isGoogleConfigured()) {
      res.status(503).json({
        error: 'oauth_not_configured',
        message: 'Set GOOGLE_CLIENT_ID in .env to enable Google OAuth 2.0 + PKCE for YouTube Music.',
      });
      return;
    }

    cleanupPendingAuth();
    const state = generateState();
    const verifier = generateCodeVerifier();
    const challenge = deriveCodeChallenge(verifier);
    const desktop = req.query.desktop === '1';
    const returnOrigin = resolveReturnOrigin(req);
    pendingAuth.set(state, { verifier, returnOrigin, desktop, createdAt: Date.now() });

    const url = buildAuthorizationUrl(googleOAuthConfig, state, challenge);
    res.redirect(url);
  }

  app.get('/api/auth/login', (req: Request, res: Response) => handleOAuthLogin(req, res));
  app.get('/api/auth/ytmusic/login', (req: Request, res: Response) => handleOAuthLogin(req, res));

  app.get('/api/auth/callback', async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const label = 'YouTube Music';

    let matchedKey: string | null = null;
    for (const key of pendingAuth.keys()) {
      if (timingSafeEqualStr(key, state)) {
        matchedKey = key;
        break;
      }
    }

    const entry = matchedKey ? pendingAuth.get(matchedKey)! : null;
    const returnOrigin = entry?.returnOrigin || APP_ORIGIN;
    const isDesktop = Boolean(entry?.desktop);

    if (oauthError) {
      if (matchedKey) pendingAuth.delete(matchedKey);
      if (isDesktop) {
        res.status(400).type('html').send(desktopAuthResultHtml(false, label, oauthError));
      } else {
        res.redirect(`${returnOrigin}/?auth_error=${encodeURIComponent(oauthError)}`);
      }
      return;
    }

    if (!code || !matchedKey || !entry) {
      if (isDesktop) {
        res.status(400).type('html').send(desktopAuthResultHtml(false, label, 'Invalid or expired sign-in state.'));
      } else {
        res.redirect(`${returnOrigin}/?auth_error=invalid_state`);
      }
      return;
    }

    pendingAuth.delete(matchedKey);

    if (Date.now() - entry.createdAt > 10 * 60 * 1000) {
      if (isDesktop) {
        res.status(400).type('html').send(desktopAuthResultHtml(false, label, 'Sign-in link expired.'));
      } else {
        res.redirect(`${returnOrigin}/?auth_error=state_expired`);
      }
      return;
    }

    try {
      const tokens = await exchangeAuthorizationCode(googleOAuthConfig, code, entry.verifier);
      const user = await fetchUserProfile(tokens.accessToken);

      // Desktop (.exe) external browser flow: deliver single-use handoff token to Electron via IPC
      if (isDesktop && options.onDesktopAuthHandoff) {
        const handoffToken = generateState();
        pendingHandoff.set(handoffToken, { tokens, user, createdAt: Date.now() });
        options.onDesktopAuthHandoff(handoffToken);
        res.status(200).type('html').send(desktopAuthResultHtml(true, label));
        return;
      }

      const callbackHost = (req.headers.host || '').split(':')[0].toLowerCase();
      const returnHost = new URL(returnOrigin).hostname.toLowerCase();

      if (callbackHost && returnHost && callbackHost !== returnHost) {
        // Cross-loopback handoff (127.0.0.1 callback -> localhost:5173 app) binds cookie on app host
        const handoffToken = generateState();
        pendingHandoff.set(handoffToken, { tokens, user, createdAt: Date.now() });
        res.redirect(`${returnOrigin}/api/auth/finish?token=${encodeURIComponent(handoffToken)}`);
        return;
      }

      const session = sessionStore.create(tokens, user);
      setSessionCookie(res, session.id);
      res.redirect(`${returnOrigin}/?auth=ok`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'token_exchange_failed';
      if (isDesktop) {
        res.status(502).type('html').send(desktopAuthResultHtml(false, label, msg));
      } else {
        res.redirect(`${returnOrigin}/?auth_error=${encodeURIComponent(msg)}`);
      }
    }
  });

  app.get('/api/auth/finish', (req: Request, res: Response) => {
    cleanupPendingAuth();
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const wantsJson = req.query.mode === 'json' || req.headers.accept?.includes('application/json');

    let matchedKey: string | null = null;
    for (const key of pendingHandoff.keys()) {
      if (timingSafeEqualStr(key, token)) {
        matchedKey = key;
        break;
      }
    }
    if (!matchedKey) {
      if (wantsJson) {
        res.status(400).json({ ok: false, error: 'handoff_expired' });
      } else {
        res.redirect('/?auth_error=handoff_expired');
      }
      return;
    }
    const entry = pendingHandoff.get(matchedKey)!;
    pendingHandoff.delete(matchedKey);

    const session = sessionStore.create(entry.tokens, entry.user);
    setSessionCookie(res, session.id);

    if (wantsJson) {
      res.json({ ok: true });
    } else {
      res.redirect('/?auth=ok');
    }
  });

  async function handleLogout(req: Request, res: Response): Promise<void> {
    if (!assertLoopbackOrigin(req, res)) return;
    const sid = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const session = sessionStore.get(sid);
    if (session) {
      await revokeToken(session.tokens.refreshToken || session.tokens.accessToken);
      sessionStore.delete(session.id);
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  }

  app.post('/api/auth/logout', (req: Request, res: Response) => void handleLogout(req, res));
  app.post('/api/auth/ytmusic/logout', (req: Request, res: Response) => void handleLogout(req, res));

  // ---------- YouTube Music Data API v3 Proxy ----------

  async function ytFetch<T>(accessToken: string, endpoint: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`YouTube API ${res.status}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  interface YtVideoItem {
    id: string;
    snippet: {
      title: string;
      channelTitle: string;
      categoryId?: string;
      thumbnails?: Record<string, { url: string }>;
    };
    contentDetails?: { duration?: string };
  }

  app.get('/api/ytmusic/liked', async (req: Request, res: Response) => {
    const session = await getValidSession(req);
    if (!session) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    try {
      const data = await ytFetch<{ items?: YtVideoItem[] }>(session.tokens.accessToken, 'videos', {
        myRating: 'like',
        part: 'snippet,contentDetails',
        maxResults: '50',
      });
      const allItems = data.items || [];
      const musicItems = allItems.filter((item) => item.snippet.categoryId === '10');
      const chosen = musicItems.length > 0 ? musicItems : allItems;
      const tracks = chosen.slice(0, 35).map((item) => ({
        id: item.id,
        title: item.snippet.title,
        artist: cleanArtistName(item.snippet.channelTitle),
        album: 'Liked Music',
        duration: parseIsoDuration(item.contentDetails?.duration),
        artworkUrl: pickBestThumbnail(item.snippet.thumbnails),
      }));
      res.json({ tracks });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'ytmusic_error' });
    }
  });

  app.get('/api/ytmusic/playlists', async (req: Request, res: Response) => {
    const session = await getValidSession(req);
    if (!session) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    try {
      interface YtPlaylist {
        id: string;
        snippet: { title: string; thumbnails?: Record<string, { url: string }> };
        contentDetails?: { itemCount?: number };
      }
      const data = await ytFetch<{ items?: YtPlaylist[] }>(session.tokens.accessToken, 'playlists', {
        mine: 'true',
        part: 'snippet,contentDetails',
        maxResults: '25',
      });
      const playlists = (data.items || []).map((p) => ({
        id: p.id,
        title: p.snippet.title,
        itemCount: p.contentDetails?.itemCount ?? 0,
        artworkUrl: pickBestThumbnail(p.snippet.thumbnails),
      }));
      res.json({ playlists });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'ytmusic_error' });
    }
  });

  app.get('/api/ytmusic/playlist-items', async (req: Request, res: Response) => {
    const session = await getValidSession(req);
    if (!session) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    const playlistId = typeof req.query.playlistId === 'string' ? req.query.playlistId.trim() : '';
    const playlistTitle = typeof req.query.title === 'string' ? req.query.title.trim() : 'Playlist';
    if (!playlistId) {
      res.status(400).json({ error: 'missing_playlist_id' });
      return;
    }
    try {
      interface YtPlaylistItem {
        snippet: {
          title: string;
          videoOwnerChannelTitle?: string;
          channelTitle: string;
          resourceId?: { videoId?: string };
          thumbnails?: Record<string, { url: string }>;
        };
      }
      const data = await ytFetch<{ items?: YtPlaylistItem[] }>(
        session.tokens.accessToken,
        'playlistItems',
        {
          playlistId,
          part: 'snippet',
          maxResults: '35',
        }
      );
      const items = (data.items || []).filter(
        (i) =>
          i.snippet.resourceId?.videoId &&
          i.snippet.title !== 'Deleted video' &&
          i.snippet.title !== 'Private video'
      );
      const ids = items.map((i) => i.snippet.resourceId!.videoId!).join(',');
      const durations = new Map<string, number>();
      if (ids) {
        const details = await ytFetch<{ items?: YtVideoItem[] }>(
          session.tokens.accessToken,
          'videos',
          { id: ids, part: 'contentDetails' }
        );
        for (const v of details.items || []) {
          durations.set(v.id, parseIsoDuration(v.contentDetails?.duration));
        }
      }
      const tracks = items.map((i) => {
        const id = i.snippet.resourceId!.videoId!;
        return {
          id,
          title: i.snippet.title,
          artist: cleanArtistName(i.snippet.videoOwnerChannelTitle || i.snippet.channelTitle),
          album: playlistTitle,
          duration: durations.get(id) ?? 0,
          artworkUrl: pickBestThumbnail(i.snippet.thumbnails),
        };
      });
      res.json({ tracks });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'ytmusic_error' });
    }
  });

  app.get('/api/ytmusic/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ tracks: [] });
      return;
    }
    try {
      const tracks = await searchYouTubeMusicSongs(q, 16);
      res.json({ tracks, source: 'ytmusic' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'search_failed' });
    }
  });

  app.get('/api/ytmusic/autocomplete', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.json({ suggestions: [] });
      return;
    }
    try {
      const suggestions = await fetchYouTubeMusicAutocomplete(q);
      res.json({ suggestions });
    } catch {
      res.json({ suggestions: [] });
    }
  });

  app.get('/api/ytmusic/suggestions', async (req: Request, res: Response) => {
    const videoId = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    try {
      const tracks = await fetchYouTubeMusicRadio(videoId, title, artist, 18);
      res.json({ tracks });
    } catch {
      res.json({ tracks: [] });
    }
  });

  app.get('/api/ytmusic/shuffle', async (req: Request, res: Response) => {
    const videoId = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const excludeRaw = typeof req.query.exclude === 'string' ? req.query.exclude : '';
    const excludeIds = excludeRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 60);
    try {
      const tracks = await fetchYouTubeMusicRelatedShuffle(videoId, title, artist, excludeIds, 18);
      res.json({ tracks });
    } catch {
      res.json({ tracks: [] });
    }
  });

  app.get('/api/ytmusic/explore', async (req: Request, res: Response) => {
    const moodRaw = typeof req.query.mood === 'string' ? req.query.mood.trim().toLowerCase() : 'trending';
    const query = MOOD_QUERIES[moodRaw] || MOOD_QUERIES.trending;
    try {
      const tracks = await searchYouTubeMusicSongs(query, 16, 720);
      res.json({ mood: moodRaw, tracks });
    } catch {
      res.json({ mood: moodRaw, tracks: [] });
    }
  });

  app.get('/api/ytmusic/oembed', async (req: Request, res: Response) => {
    const videoId = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.status(400).json({ error: 'invalid_video_id' });
      return;
    }
    try {
      const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`
      );
      if (!oembedRes.ok) {
        res.status(404).json({ error: 'track_not_found' });
        return;
      }
      const data = (await oembedRes.json()) as {
        title: string;
        author_name: string;
        thumbnail_url: string;
      };

      let duration = 0;
      try {
        const watchRes = await fetch(watchUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(3500),
        });
        if (watchRes.ok) {
          const html = await watchRes.text();
          const lenMatch = /"lengthSeconds":"(\d+)"/.exec(html);
          if (lenMatch) duration = Number(lenMatch[1]) || 0;
        }
      } catch {
        // Keep duration 0 if watch lookup times out
      }

      res.json({
        track: {
          id: videoId,
          title: data.title,
          artist: cleanArtistName(data.author_name),
          album: 'YouTube Music',
          duration,
          artworkUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        },
      });
    } catch {
      res.status(502).json({ error: 'oembed_failed' });
    }
  });

  // ---------- LRCLIB Synced Lyrics Proxy ----------

  app.get('/api/lyrics', async (req: Request, res: Response) => {
    const rawTrack = typeof req.query.track === 'string' ? req.query.track.trim() : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const album = typeof req.query.album === 'string' ? req.query.album.trim() : '';
    const durationRaw = typeof req.query.duration === 'string' ? req.query.duration.trim() : '';
    const durationNum = durationRaw && Number(durationRaw) > 0 ? Math.round(Number(durationRaw)) : 0;

    if (!rawTrack) {
      res.status(400).json({ error: 'missing_track' });
      return;
    }

    const track = cleanTrackTitle(rawTrack) || rawTrack;
    const cacheKey = `${track.toLowerCase()}|${artist.toLowerCase()}|${durationNum}`;
    const cached = lyricsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.value);
      return;
    }

    const headers = { 'User-Agent': 'LumnYTMusic/1.0 (+http://localhost)' };

    try {
      let result: LrcLibRecord | null = null;

      if (durationNum > 0) {
        const getUrl = new URL('https://lrclib.net/api/get');
        getUrl.searchParams.set('track_name', track);
        if (artist) getUrl.searchParams.set('artist_name', artist);
        if (album && album !== 'YouTube Music' && album !== 'Liked Music') {
          getUrl.searchParams.set('album_name', album);
        }
        getUrl.searchParams.set('duration', String(durationNum));
        const directRes = await fetch(getUrl, { headers });
        if (directRes.ok) {
          const direct = (await directRes.json()) as LrcLibRecord;
          const refDur = durationNum || (typeof direct.duration === 'number' ? direct.duration : 0);
          if (direct.syncedLyrics && !isValidSyncedLyrics(direct.syncedLyrics, refDur)) {
            result = { ...direct, syncedLyrics: null };
          } else {
            result = direct;
          }
        }
      }

      if (!result?.syncedLyrics) {
        const searchUrl = new URL('https://lrclib.net/api/search');
        searchUrl.searchParams.set('track_name', track);
        if (artist) searchUrl.searchParams.set('artist_name', artist);
        const searchRes = await fetch(searchUrl, { headers });
        if (searchRes.ok) {
          const list = (await searchRes.json()) as LrcLibRecord[];
          const picked = pickBestLrcRecord(list, track, artist, album, durationNum);
          if (picked && (picked.syncedLyrics || !result?.plainLyrics)) {
            result = picked;
          }
        }
      }

      if (!result?.syncedLyrics && !result?.plainLyrics) {
        const broadUrl = new URL('https://lrclib.net/api/search');
        broadUrl.searchParams.set('q', `${artist} ${track}`.trim());
        const broadRes = await fetch(broadUrl, { headers });
        if (broadRes.ok) {
          const list = (await broadRes.json()) as LrcLibRecord[];
          result = pickBestLrcRecord(list, track, artist, album, durationNum);
        }
      }

      const payload = {
        syncedLyrics: result?.syncedLyrics ?? null,
        plainLyrics: result?.plainLyrics ?? null,
        instrumental: Boolean(result?.instrumental),
        trackDuration: typeof result?.duration === 'number' ? result.duration : null,
      };
      lyricsCache.set(cacheKey, { value: payload, expiresAt: Date.now() + 60 * 60 * 1000 });
      res.json(payload);
    } catch {
      res.json({
        syncedLyrics: null,
        plainLyrics: null,
        instrumental: false,
        trackDuration: null,
      });
    }
  });

  // ---------- Catalog Art & Motion Artwork Proxy ----------

  app.get('/api/artwork/catalog', async (req: Request, res: Response) => {
    const track = typeof req.query.track === 'string' ? req.query.track.trim() : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const album = typeof req.query.album === 'string' ? req.query.album.trim() : '';
    const rawId = typeof req.query.v === 'string' ? req.query.v.trim() : '';
    const videoId = /^[a-zA-Z0-9_-]{11}$/.test(rawId) ? rawId : '';
    const ytArt = typeof req.query.ytArt === 'string' ? req.query.ytArt.trim() : '';
    if (!track) {
      res.status(400).json({ error: 'missing_track' });
      return;
    }
    try {
      const data = await resolveCatalogArtwork(track, artist, album, videoId, ytArt);
      res.json(data);
    } catch {
      res.json({
        artworkUrl: null,
        motionUrl: null,
        albumName: null,
        source: 'fallback',
        artworks: [],
      });
    }
  });

  app.get('/api/artwork/motion-mp4', async (req: Request, res: Response) => {
    const raw = typeof req.query.url === 'string' ? req.query.url : '';
    if (!isAllowedMediaUrl(raw)) {
      res.status(403).end();
      return;
    }
    try {
      const mp4 = await fetchMotionMp4(raw);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.send(mp4);
    } catch {
      res.status(502).end();
    }
  });

  // ---------- CORS-safe Album Art Proxy for Canvas Dominant Color Extraction ----------

  app.get('/api/artwork', async (req: Request, res: Response) => {
    const raw = typeof req.query.url === 'string' ? req.query.url : '';
    if (!isAllowedMediaUrl(raw)) {
      res.status(403).end();
      return;
    }

    try {
      let imgRes: globalThis.Response | null = null;
      const ytHqMatch = /^https:\/\/i\.ytimg\.com\/vi\/([a-zA-Z0-9_-]{11})\/hqdefault\.jpg$/i.exec(raw);
      if (ytHqMatch) {
        const hiResUrl = `https://i.ytimg.com/vi/${ytHqMatch[1]}/maxresdefault.jpg`;
        const probe = await fetch(hiResUrl);
        if (probe.ok && (probe.headers.get('content-type') || '').startsWith('image/')) {
          imgRes = probe;
        }
      }
      if (!imgRes) {
        imgRes = await fetch(raw);
      }
      if (!imgRes.ok) {
        res.status(imgRes.status).end();
        return;
      }
      if (imgRes.url && !isAllowedMediaUrl(imgRes.url)) {
        res.status(403).end();
        return;
      }
      const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // Serve built frontend in production mode
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  return { app, port: PORT, isGoogleConfigured };
}

export async function startServer(options: ServerOptions = {}): Promise<ServerHandle> {
  const { app, port, isGoogleConfigured } = createServerApp(options);
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      console.log(
        `TV-OS BFF listening on http://127.0.0.1:${port} (Google OAuth configured: ${isGoogleConfigured()})`
      );
      resolve({
        server,
        port,
        close: () =>
          new Promise<void>((resClose) => {
            server.close(() => resClose());
          }),
      });
    });
    server.on('error', reject);
  });
}

// Auto-start only when executed directly (npm run dev / npm start), not when imported by Electron or tests
const isMainModule = (() => {
  try {
    const entry = process.argv[1];
    if (!entry || typeof import.meta?.url !== 'string') return false;
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMainModule) {
  void startServer();
}
