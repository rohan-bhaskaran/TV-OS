import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  buildSpotifyAuthorizationUrl,
  exchangeSpotifyCode,
  refreshSpotifyToken,
  SPOTIFY_SCOPES,
} from './spotifyOAuth.js';

describe('spotifyOAuth', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds PKCE S256 Spotify authorization URL with loopback redirect and scopes', () => {
    const urlStr = buildSpotifyAuthorizationUrl(
      {
        clientId: 'sp_client_123',
        redirectUri: 'http://127.0.0.1:4174/api/auth/spotify/callback',
      },
      'state_abc',
      'challenge_xyz'
    );
    const u = new URL(urlStr);
    expect(u.origin + u.pathname).toBe('https://accounts.spotify.com/authorize');
    expect(u.searchParams.get('client_id')).toBe('sp_client_123');
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.searchParams.get('code_challenge')).toBe('challenge_xyz');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('state')).toBe('state_abc');
    expect(u.searchParams.get('scope')).toBe(SPOTIFY_SCOPES);
  });

  it('exchanges authorization code without requiring client_secret', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'sp_access_1',
          refresh_token: 'sp_refresh_1',
          expires_in: 3600,
          token_type: 'Bearer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const tokens = await exchangeSpotifyCode(
      { clientId: 'sp_client_123', redirectUri: 'http://127.0.0.1:4174/api/auth/spotify/callback' },
      'auth_code',
      'verifier_123'
    );

    expect(tokens.accessToken).toBe('sp_access_1');
    expect(tokens.refreshToken).toBe('sp_refresh_1');
    expect(tokens.expiresAt).toBeGreaterThan(Date.now());
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('preserves existing refresh token when Spotify omits it on refresh', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'sp_access_2',
          expires_in: 3600,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const tokens = await refreshSpotifyToken(
      { clientId: 'sp_client_123', redirectUri: 'http://127.0.0.1:4174/api/auth/spotify/callback' },
      'orig_refresh'
    );

    expect(tokens.accessToken).toBe('sp_access_2');
    expect(tokens.refreshToken).toBe('orig_refresh');
  });
});
