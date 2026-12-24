export type GradientMode = 'one' | 'two';
export type AnimationMode = 'default' | 'music_sync' | 'idle' | 'off';
export type RimStyle =
  | 'ambient'
  | 'orbit'
  | 'dual_orbit'
  | 'pulse'
  | 'sides'
  | 'wave'
  | 'aurora'
  | 'prism'
  | 'corners'
  | 'horizon';
export type BackdropStyle =
  | 'liquid_wave'
  | 'aurora_silk'
  | 'vinyl_pulse'
  | 'prism_glass'
  | 'cinema_flare'
  | 'velvet_bokeh'
  | 'noir_halo'
  | 'pure_crisp';
export type ControlOrientation = 'horizontal' | 'vertical';
export type RepeatMode = 'off' | 'all' | 'one';
export type PlayerPreference = 'music_first' | 'music_only' | 'any';
export type MusicProvider = 'ytmusic' | 'spotify';

export type LyricsStyle =
  | 'karaoke_glass'
  | 'cinema_sub'
  | 'liquid_glow'
  | 'vinyl_sleeve'
  | 'ship'
  | 'fisheye'
  | 'visual'
  | 'fisheye_visual'
  | 'codestyle'
  | 'codestyle_visual'
  | 'branches'
  | 'web'
  | 'constellation'
  | 'native_messages'
  | 'native_money'
  | 'native_notifications';

export type LyricsFont =
  | 'sf_pro'
  | 'sf_rounded'
  | 'new_york'
  | 'helvetica_neue'
  | 'avenir_next'
  | 'futura'
  | 'didot';

export type RgbTuple = [number, number, number]; // normalized 0..1

export interface RimPalette {
  hot: RgbTuple;
  deep: RgbTuple;
  balance: number; // 0.15..0.85
  accents: [RgbTuple, RgbTuple, RgbTuple]; // AccentColor1, AccentColor2, AccentColor3
}

export interface LumnSettings {
  rimEnabled: boolean;
  rimStyle: RimStyle;
  controlOrientation: ControlOrientation;
  gradientMode: GradientMode;
  animationMode: AnimationMode;
  rimThickness: number; // 0.15..2.50 (default 0.85)
  rimGlow: number; // 0.0..3.0 (default 2.15)
  cornerRadius: number; // 0..32 pt (default 16)
  ambientOverride: boolean;
  ambientColor: string; // hex #rrggbb
  ambientColor2: string; // hex #rrggbb
  lyricsEnabled: boolean;
  futureLyrics: boolean; // show the next lines under the current one
  lyricsFont: LyricsFont;
  lyricsSize: number; // 0.70..1.45 (default 1.0)
  lyricsMatchAlbumColor: boolean;
  lyricsTextColor: string;
  lyricsHighlightColor: string;
  lyricsSecondaryColor: string;
  lyricsSyncOffset: number; // seconds, e.g. -2.0..+2.0
  motionArtwork: boolean;
  backdropStyle: BackdropStyle;
  autoplayEnabled: boolean;
  playerPreference: PlayerPreference;
  musicProvider: MusicProvider;
  showOverFullscreen: boolean;
}

export const DEFAULT_SETTINGS: LumnSettings = {
  rimEnabled: true,
  rimStyle: 'ambient',
  controlOrientation: 'horizontal',
  gradientMode: 'two',
  animationMode: 'music_sync',
  rimThickness: 0.85,
  rimGlow: 2.15,
  cornerRadius: 16,
  ambientOverride: false,
  ambientColor: '#ff3d33',
  ambientColor2: '#7333e6',
  lyricsEnabled: true,
  futureLyrics: false,
  lyricsFont: 'sf_pro',
  lyricsSize: 1.15,
  lyricsMatchAlbumColor: true,
  lyricsTextColor: '#e5e5e0',
  lyricsHighlightColor: '#e89f96',
  lyricsSecondaryColor: '#fbf9f5',
  lyricsSyncOffset: 0,
  motionArtwork: true,
  backdropStyle: 'liquid_wave',
  autoplayEnabled: true,
  playerPreference: 'music_first',
  musicProvider: 'ytmusic',
  showOverFullscreen: true,
};

export interface Track {
  id: string; // 11-char YouTube videoId or 'sp:<spotifyTrackId>'
  provider?: MusicProvider;
  uri?: string; // e.g. 'spotify:track:...'
  playbackVideoId?: string; // Resolved YT videoId for Spotify in-app fallback
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds (0 if unknown until loaded)
  artworkUrl: string;
  preferArtwork?: boolean;
}

export interface ArtworkCandidate {
  url: string;
  source: 'apple' | 'itunes' | 'ytmusic' | 'coverartarchive' | 'youtube_still';
  label: string;
}

export interface CatalogArtwork {
  artworkUrl: string | null;
  motionUrl: string | null;
  albumName: string | null;
  source: 'apple' | 'fallback';
  artworks?: ArtworkCandidate[];
}

export interface Playlist {
  id: string;
  title: string;
  itemCount: number;
  artworkUrl: string;
}

export interface AuthStatus {
  configured: boolean;
  authenticated: boolean;
  user: {
    name: string;
    picture?: string;
    product?: string;
  } | null;
  redirectUri?: string;
}

export interface MultiAuthStatus {
  ytmusic: AuthStatus;
  spotify: AuthStatus;
}

export interface LrcLine {
  time: number; // seconds
  text: string;
}

export interface LyricsResult {
  syncedLyrics: string | null;
  plainLyrics: string | null;
  instrumental: boolean;
  trackDuration?: number | null;
}
