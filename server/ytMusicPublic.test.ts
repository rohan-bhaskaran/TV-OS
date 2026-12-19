import { describe, expect, it } from 'vitest';
import {
  cleanPublicArtist,
  extractTracksFromInitialData,
  extractYtInitialData,
  parseClockDuration,
} from './ytMusicPublic.js';

describe('Public YouTube Music parser helpers', () => {
  it('parses mm:ss and hh:mm:ss durations and cleans Topic/VEVO channel suffixes', () => {
    expect(parseClockDuration('2:56')).toBe(176);
    expect(parseClockDuration('1:02:10')).toBe(3730);
    expect(parseClockDuration('LIVE')).toBe(0);
    expect(cleanPublicArtist('Sai Abhyankkar - Topic')).toBe('Sai Abhyankkar');
    expect(cleanPublicArtist('TheWeekndVEVO')).toBe('TheWeeknd');
  });

  it('extracts ytInitialData JSON from YouTube HTML and collects deduplicated music tracks', () => {
    const mockData = {
      contents: [
        {
          playlistPanelVideoRenderer: {
            videoId: 'F2OGz6KtnIk',
            title: { simpleText: 'FA FA FA' },
            shortBylineText: { runs: [{ text: 'Sai Abhyankkar - Topic' }] },
            lengthText: { simpleText: '2:56' },
            thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/F2OGz6KtnIk/hqdefault.jpg' }] },
          },
        },
        {
          compactVideoRenderer: {
            videoId: 'dX3k_QDnzHE',
            title: { runs: [{ text: 'Midnight City' }] },
            longBylineText: { runs: [{ text: 'M83' }] },
            lengthText: { simpleText: '4:03' },
            thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/dX3k_QDnzHE/hqdefault.jpg' }] },
          },
        },
        {
          // Duplicate & non-music 2-hour compilation should be skipped
          videoRenderer: {
            videoId: 'abcDEF12345',
            title: { simpleText: '3 Hour Study Stream' },
            ownerText: { runs: [{ text: 'LongStream' }] },
            lengthText: { simpleText: '3:00:00' },
          },
        },
      ],
    };

    const html = `<html><script>var ytInitialData = ${JSON.stringify(mockData)};</script></html>`;
    const parsed = extractYtInitialData(html);
    expect(parsed).not.toBeNull();

    const tracks = extractTracksFromInitialData(parsed, 10, 'F2OGz6KtnIk');
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toEqual({
      id: 'dX3k_QDnzHE',
      title: 'Midnight City',
      artist: 'M83',
      album: 'YouTube Music',
      duration: 243,
      artworkUrl: 'https://i.ytimg.com/vi/dX3k_QDnzHE/hqdefault.jpg',
    });
  });
});
