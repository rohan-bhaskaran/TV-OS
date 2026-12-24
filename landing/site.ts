import type { BackdropStyle, LyricsFont, LyricsStyle, RimStyle, Track } from '../src/types';

/** Placeholder product name. Change it here and the whole page follows. */
export const NAME = 'Rimlit';

/** Leave empty until the installer exists: the button then says so instead of downloading. */
export const DOWNLOAD_URL = '';

export interface DemoSong extends Track {
  audio: string;
  lrc: string;
  /** Page color below the demo. */
  ground: string;
  rim: RimStyle;
  lyrics: LyricsStyle;
  font: LyricsFont;
  backdrop: BackdropStyle;
}

/** Spreads lines evenly over the song, as timestamped lyrics the app can read. */
const timed = (start: number, step: number, lines: string[]) =>
  lines.map((line, i) => {
    const t = start + i * step;
    return `[${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}] ${line}`;
  }).join('\n');

// The songs, words and pictures were all made for this page.
export const SONGS: DemoSong[] = [
  {
    id: 'blue-hour', title: 'Blue Hour', artist: 'Demo song', album: '', duration: 38.12,
    artworkUrl: '/art/blue-hour.webp', audio: '/audio/song-1.wav', ground: '#123246',
    rim: 'ambient', lyrics: 'karaoke_glass', font: 'sf_pro', backdrop: 'liquid_wave',
    lrc: timed(0.6, 4.6, [
      'Leave a light on by the water', 'I’ll be walking up the shore',
      'All the mountains hold their breath now', 'Till the moon is at the door',
      'Let the whole lake fill with silver', 'Let the cold air do the talking',
      'Every window that you left on', 'Is a road that I’ve been walking',
    ]),
  },
  {
    id: 'copper-dunes', title: 'Copper Dunes', artist: 'Demo song', album: '', duration: 46.91,
    artworkUrl: '/art/copper-dunes.webp', audio: '/audio/song-2.wav', ground: '#1b403c',
    rim: 'aurora', lyrics: 'cinema_sub', font: 'new_york', backdrop: 'aurora_silk',
    lrc: timed(0.6, 5.7, [
      'We followed the heat to the edge of the day', 'Four shadows long on the sand',
      'The wind drew a map and then wiped it away', 'So we steered by the sun in your hand',
      'Carry the evening, carry it slow', 'There’s copper in everything now',
      'Nobody asked us how far we would go', 'We only remember somehow',
    ]),
  },
];
