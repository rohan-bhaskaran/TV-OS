import { describe, expect, it } from 'vitest';
import {
  artworkAssetKey,
  cleanTrackTitle,
  deduplicateAndRankArtworks,
  isAllowedMediaUrl,
  parseMasterPlaylist,
  parseMediaPlaylist,
  pickBestVariant,
  scoreCatalogMatch,
} from './motionArtwork.js';

describe('Motion artwork & catalog matcher', () => {
  it('cleans YouTube video suffixes from track titles', () => {
    expect(cleanTrackTitle('Blinding Lights (Official Audio)')).toBe('Blinding Lights');
    expect(cleanTrackTitle('Sunflower [Official Music Video] ft. Swae Lee')).toBe('Sunflower');
  });

  it('scores matching songs higher than unrelated results and boosts album matches', () => {
    const exact = scoreCatalogMatch('Blinding Lights', 'The Weeknd', 'Blinding Lights', 'The Weeknd');
    const wrong = scoreCatalogMatch('Blinding Lights', 'The Weeknd', 'Starboy', 'Daft Punk');
    const rightAlbum = scoreCatalogMatch(
      'Sunflower',
      'Post Malone',
      'Sunflower',
      'Post Malone',
      'Spider-Man: Into the Spider-Verse',
      'Spider-Man: Into the Spider-Verse (Soundtrack)'
    );
    const otherAlbum = scoreCatalogMatch(
      'Sunflower',
      'Post Malone',
      'Sunflower',
      'Post Malone',
      'Spider-Man: Into the Spider-Verse',
      "Hollywood's Bleeding"
    );
    expect(exact).toBeGreaterThan(90);
    expect(wrong).toBeLessThan(35);
    expect(rightAlbum).toBeGreaterThan(otherAlbum);
  });

  it('strictly allowlists only HTTPS YouTube, Apple, Cover Art Archive, and Spotify media hosts', () => {
    expect(isAllowedMediaUrl('https://is1-ssl.mzstatic.com/image/thumb/1000x1000bb.jpg')).toBe(true);
    expect(isAllowedMediaUrl('https://mvod.itunes.apple.com/itunes-assets/video.m3u8')).toBe(true);
    expect(isAllowedMediaUrl('https://i.ytimg.com/vi/ApXoWvfEYVU/hqdefault.jpg')).toBe(true);
    expect(isAllowedMediaUrl('https://coverartarchive.org/release/abc/front-1200')).toBe(true);
    expect(isAllowedMediaUrl('https://ia803202.us.archive.org/30/items/mbid/thumb1200.jpg')).toBe(true);
    expect(isAllowedMediaUrl('https://i.scdn.co/image/ab67616d0000b273123456')).toBe(true);
    expect(isAllowedMediaUrl('https://image-cdn-ak.spotifycdn.com/image/abc')).toBe(true);
    expect(isAllowedMediaUrl('http://is1-ssl.mzstatic.com/insecure.jpg')).toBe(false);
    expect(isAllowedMediaUrl('http://i.scdn.co/insecure.jpg')).toBe(false);
    expect(isAllowedMediaUrl('https://evil.example.com/ssrf.jpg')).toBe(false);
  });

  it('deduplicates Apple/iTunes CDN shards while keeping distinct multi-source covers', () => {
    const apple = 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/61/e7/3f/20UM1IM11629.rgb.jpg/2000x2000.jpg';
    const itunesSame = 'https://is2-ssl.mzstatic.com/image/thumb/Music115/v4/61/e7/3f/20UM1IM11629.rgb.jpg/2000x2000bb.jpg';
    const itunesSameAssetDiffFolder = 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/7d/e7/44/20UM1IM11629.rgb.jpg/2000x2000bb.jpg';
    const itunesDeluxe = 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/6f/bc/e6/20UMGIM12176.rgb.jpg/2000x2000bb.jpg';
    const ytm = 'https://yt3.googleusercontent.com/cover123=w1200-h1200-l95-rj';
    const caa = 'https://coverartarchive.org/release/87bc8a40-1073-43b4-8cd0-80c74cee2110/front-1200';

    expect(artworkAssetKey(apple)).toBe(artworkAssetKey(itunesSame));
    expect(artworkAssetKey(apple)).toBe(artworkAssetKey(itunesSameAssetDiffFolder));
    const ranked = deduplicateAndRankArtworks([
      { url: apple, source: 'apple', label: 'Apple Music' },
      { url: itunesSame, source: 'itunes', label: 'iTunes Master' },
      { url: itunesSameAssetDiffFolder, source: 'itunes', label: 'Edition · Clean' },
      { url: ytm, source: 'ytmusic', label: 'YouTube Music' },
      { url: caa, source: 'coverartarchive', label: 'Cover Art Archive' },
      { url: itunesDeluxe, source: 'itunes', label: 'Edition · Deluxe' },
    ]);
    expect(ranked.map((r) => r.label)).toEqual([
      'Apple Music',
      'YouTube Music',
      'Cover Art Archive',
      'Edition · Deluxe',
    ]);
  });

  it('parses HLS master playlists and prefers universal avc1 H.264 variants', () => {
    const master = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=4200000,RESOLUTION=1080x1080,CODECS="hvc1.1.6.L120.90"',
      'hevc/prog.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1080x1080,CODECS="avc1.640028"',
      'h264/prog.m3u8',
    ].join('\n');

    const variants = parseMasterPlaylist(master, 'https://mvod.itunes.apple.com/base/master.m3u8');
    expect(variants).toHaveLength(2);
    const chosen = pickBestVariant(variants);
    expect(chosen?.codecs).toContain('avc1');
    expect(chosen?.url).toBe('https://mvod.itunes.apple.com/base/h264/prog.m3u8');
  });

  it('parses CMAF media playlists with #EXT-X-MAP and byte ranges', () => {
    const media = [
      '#EXTM3U',
      '#EXT-X-MAP:URI="seg.mp4",BYTERANGE="720@0"',
      '#EXTINF:4.0,',
      '#EXT-X-BYTERANGE:100000@720',
      'seg.mp4',
      '#EXTINF:4.0,',
      '#EXT-X-BYTERANGE:95000',
      'seg.mp4',
    ].join('\n');

    const parsed = parseMediaPlaylist(media, 'https://mvod.itunes.apple.com/base/prog.m3u8');
    expect(parsed.initSegment?.byteRange).toEqual({ length: 720, offset: 0 });
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0].byteRange).toEqual({ length: 100000, offset: 720 });
    expect(parsed.segments[1].byteRange).toEqual({ length: 95000, offset: 100720 });
  });
});
