import { describe, expect, it } from 'vitest';
import {
  cleanPublicArtist,
  extractYtmRelatedBrowseId,
  parseClockDuration,
  parseYtmRadioTracks,
  parseYtmSearchTracks,
  parseYtmSuggestions,
  shuffleTracksWithVariety,
  upscaleYtmThumb,
} from './ytMusicPublic.js';
import { isAllowedMediaUrl } from './motionArtwork.js';

describe('Pure YouTube Music (music.youtube.com WEB_REMIX) parsers', () => {
  it('parses durations, cleans artists, upscales square thumbs, and allows yt3.googleusercontent.com', () => {
    expect(parseClockDuration('2:57')).toBe(177);
    expect(parseClockDuration('1:02:10')).toBe(3730);
    expect(cleanPublicArtist('Sai Abhyankkar - Topic')).toBe('Sai Abhyankkar');
    const upscaled = upscaleYtmThumb(
      'https://yt3.googleusercontent.com/abc123=w120-h120-l90-rj'
    );
    expect(upscaled).toBe('https://yt3.googleusercontent.com/abc123=w1200-h1200-l95-rj');
    expect(isAllowedMediaUrl(upscaled)).toBe(true);
  });

  it('parses Songs-only musicResponsiveListItemRenderer nodes from search', () => {
    const mockSearch = {
      contents: [
        {
          musicResponsiveListItemRenderer: {
            playlistItemData: { videoId: 'slL2-2sNW_E' },
            flexColumns: [
              {
                musicResponsiveListItemFlexColumnRenderer: {
                  text: { runs: [{ text: 'FA FA FA (From "O.M: Operation Mole")' }] },
                },
              },
              {
                musicResponsiveListItemFlexColumnRenderer: {
                  text: {
                    runs: [
                      {
                        text: 'Sai Abhyankkar & Thamizh Aadhavan • FA FA FA (From "O.M: Operation Mole") • 2:57',
                      },
                    ],
                  },
                },
              },
            ],
            thumbnail: {
              musicThumbnailRenderer: {
                thumbnail: {
                  thumbnails: [
                    { url: 'https://yt3.googleusercontent.com/test=w120-h120-l90-rj' },
                  ],
                },
              },
            },
          },
        },
      ],
    };

    const tracks = parseYtmSearchTracks(mockSearch, 10);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toEqual({
      id: 'slL2-2sNW_E',
      title: 'FA FA FA (From "O.M: Operation Mole")',
      artist: 'Sai Abhyankkar & Thamizh Aadhavan',
      album: 'FA FA FA (From "O.M: Operation Mole")',
      duration: 177,
      artworkUrl: 'https://yt3.googleusercontent.com/test=w1200-h1200-l95-rj',
    });

    // maxDurationSec filters out multi-hour compilation mixes
    expect(parseYtmSearchTracks(mockSearch, 10, 120)).toHaveLength(0);
    expect(parseYtmSearchTracks(mockSearch, 10, 720)).toHaveLength(1);
  });

  it('parses RDAMVM Up Next Radio playlistPanelVideoRenderer tracks and search suggestions', () => {
    const mockNext = {
      contents: [
        {
          playlistPanelVideoRenderer: {
            videoId: 'F2OGz6KtnIk',
            title: { runs: [{ text: 'FA FA FA' }] },
            longBylineText: { runs: [{ text: 'Sai Abhyankkar • O.M • 2026' }] },
            lengthText: { runs: [{ text: '2:57' }] },
          },
        },
        {
          playlistPanelVideoRenderer: {
            videoId: 'wkz07LzGpcY',
            title: { runs: [{ text: 'Veezha Veera' }] },
            longBylineText: { runs: [{ text: 'Sai Abhyankkar & Tippu • O.M • 2026' }] },
            lengthText: { runs: [{ text: '3:57' }] },
            thumbnail: {
              thumbnails: [
                { url: 'https://yt3.googleusercontent.com/veezha=w544-h544-l90-rj' },
              ],
            },
          },
        },
      ],
    };

    const radio = parseYtmRadioTracks(mockNext, 10, 'F2OGz6KtnIk');
    expect(radio).toHaveLength(1);
    expect(radio[0]).toEqual({
      id: 'wkz07LzGpcY',
      title: 'Veezha Veera',
      artist: 'Sai Abhyankkar & Tippu',
      album: 'O.M',
      duration: 237,
      artworkUrl: 'https://yt3.googleusercontent.com/veezha=w1200-h1200-l95-rj',
    });

    const mockSug = {
      contents: [
        {
          searchSuggestionRenderer: {
            navigationEndpoint: { searchEndpoint: { query: 'sai abhyankkar songs' } },
          },
        },
      ],
    };
    expect(parseYtmSuggestions(mockSug)).toEqual(['sai abhyankkar songs']);
  });

  it('extracts Related tab browseId and shuffles tracks with artist variety', () => {
    const mockNextTabs = {
      tabs: [
        { tabRenderer: { title: 'Up next' } },
        {
          tabRenderer: {
            title: 'Related',
            endpoint: { browseEndpoint: { browseId: 'MPTRt_4U7yfKKFZLv-1' } },
          },
        },
      ],
    };
    expect(extractYtmRelatedBrowseId(mockNextTabs)).toBe('MPTRt_4U7yfKKFZLv-1');

    const tracks = [
      { id: 'aaaaaaaaaaa', title: 'A1', artist: 'The Weeknd', album: 'X', duration: 200, artworkUrl: '' },
      { id: 'bbbbbbbbbbb', title: 'A2', artist: 'The Weeknd', album: 'X', duration: 200, artworkUrl: '' },
      { id: 'ccccccccccc', title: 'B1', artist: 'Dua Lipa', album: 'Y', duration: 200, artworkUrl: '' },
      { id: 'ddddddddddd', title: 'C1', artist: 'Daft Punk', album: 'Z', duration: 200, artworkUrl: '' },
    ];
    const shuffled = shuffleTracksWithVariety(tracks, () => 0.1);
    expect(shuffled).toHaveLength(4);
    for (let i = 1; i < shuffled.length; i++) {
      expect(shuffled[i].artist).not.toBe(shuffled[i - 1].artist);
    }
  });
});
