import { describe, expect, it } from 'vitest';
import {
  classifySpotifyControlFailure,
  extractSpotifyTrackId,
  mapSpotifyTrack,
} from './spotifyApi.js';

describe('spotifyApi helpers', () => {
  it('extracts Spotify track IDs from web URLs, share text, and URIs', () => {
    expect(
      extractSpotifyTrackId('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc123')
    ).toBe('4cOdK2wGLETKBW3PvgPWqT');
    expect(
      extractSpotifyTrackId('https://open.spotify.com/intl-en/track/4cOdK2wGLETKBW3PvgPWqT')
    ).toBe('4cOdK2wGLETKBW3PvgPWqT');
    expect(extractSpotifyTrackId('spotify:track:4cOdK2wGLETKBW3PvgPWqT')).toBe(
      '4cOdK2wGLETKBW3PvgPWqT'
    );
    expect(extractSpotifyTrackId('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('maps Spotify track objects cleanly and skips local files', () => {
    const mapped = mapSpotifyTrack({
      id: '4cOdK2wGLETKBW3PvgPWqT',
      uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT',
      name: 'Never Gonna Give You Up',
      duration_ms: 213573,
      artists: [{ name: 'Rick Astley' }],
      album: {
        name: 'Whenever You Need Somebody',
        images: [
          { url: 'https://i.scdn.co/image/small', width: 64 },
          { url: 'https://i.scdn.co/image/large', width: 640 },
        ],
      },
    });

    expect(mapped).toEqual({
      id: 'sp:4cOdK2wGLETKBW3PvgPWqT',
      provider: 'spotify',
      uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT',
      title: 'Never Gonna Give You Up',
      artist: 'Rick Astley',
      album: 'Whenever You Need Somebody',
      duration: 214,
      artworkUrl: 'https://i.scdn.co/image/large',
    });

    expect(mapSpotifyTrack({ id: 'abc', name: 'Local', is_local: true })).toBeNull();
  });

  it('classifies Spotify Connect failures for seamless in-app fallback', () => {
    expect(classifySpotifyControlFailure(404, '{"error":{"reason":"NO_ACTIVE_DEVICE"}}')).toEqual({
      mode: 'fallback',
      reason: 'no_active_device',
    });
    expect(classifySpotifyControlFailure(403, '{"error":{"reason":"PREMIUM_REQUIRED"}}')).toEqual({
      mode: 'fallback',
      reason: 'premium_required',
    });
    expect(classifySpotifyControlFailure(503, 'service unavailable')).toEqual({
      mode: 'fallback',
      reason: 'unavailable',
    });
  });
});
