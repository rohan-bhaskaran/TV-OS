import { describe, expect, it } from 'vitest';
import {
  cleanTrackTitle,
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

  it('strictly allowlists only HTTPS YouTube and Apple media hosts', () => {
    expect(isAllowedMediaUrl('https://is1-ssl.mzstatic.com/image/thumb/1000x1000bb.jpg')).toBe(true);
    expect(isAllowedMediaUrl('https://mvod.itunes.apple.com/itunes-assets/video.m3u8')).toBe(true);
    expect(isAllowedMediaUrl('https://i.ytimg.com/vi/ApXoWvfEYVU/hqdefault.jpg')).toBe(true);
    expect(isAllowedMediaUrl('http://is1-ssl.mzstatic.com/insecure.jpg')).toBe(false);
    expect(isAllowedMediaUrl('https://evil.example.com/ssrf.jpg')).toBe(false);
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
