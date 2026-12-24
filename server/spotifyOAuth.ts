import type { OAuthConfig, TokenSet } from './oauth.js';

export const SPOTIFY_AUTH_ENDPOINT = 'https://accounts.spotify.com/authorize';
export const SPOTIFY_TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token';
export const SPOTIFY_ME_ENDPOINT = 'https://api.spotify.com/v1/me';

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-recently-played',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
].join(' ');

export function buildSpotifyAuthorizationUrl(
  config: OAuthConfig,
  state: string,
  codeChallenge: string
): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: config.redirectUri,
    scope: SPOTIFY_SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    show_dialog: 'true',
  });
  return `${SPOTIFY_AUTH_ENDPOINT}?${params.toString()}`;
}

interface SpotifyTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeSpotifyCode(
  config: OAuthConfig,
  code: string,
  codeVerifier: string
): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.redirectUri,
    code_verifier: codeVerifier,
  });
  if (config.clientSecret) {
    body.set('client_secret', config.clientSecret);
  }

  const res = await fetch(SPOTIFY_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = (await res.json()) as SpotifyTokenResponse;
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `Spotify token exchange failed (${res.status})`);
  }

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope,
    tokenType: json.token_type,
  };
}

export async function refreshSpotifyToken(
  config: OAuthConfig,
  refreshToken: string
): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  if (config.clientSecret) {
    body.set('client_secret', config.clientSecret);
  }

  const res = await fetch(SPOTIFY_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = (await res.json()) as SpotifyTokenResponse;
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || `Spotify token refresh failed (${res.status})`);
  }

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? refreshToken,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope,
    tokenType: json.token_type,
  };
}

export async function fetchSpotifyUserProfile(
  accessToken: string
): Promise<{ name: string; picture?: string; product?: string }> {
  const res = await fetch(SPOTIFY_ME_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return { name: 'Spotify User' };
  }
  const data = (await res.json()) as {
    display_name?: string;
    id?: string;
    product?: string;
    images?: Array<{ url?: string }>;
  };
  return {
    name: data.display_name || data.id || 'Spotify User',
    picture: data.images?.[0]?.url,
    product: data.product,
  };
}
