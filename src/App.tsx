import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlignLeft,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AuthStatus,
  type CatalogArtwork,
  type LumnSettings,
  type LyricsResult,
  type RepeatMode,
  type RimPalette,
  type Track,
} from './types';
import { RimOverlay } from './components/RimOverlay';
import { MirroredArtBackdrop } from './components/MirroredArtBackdrop';
import { MotionArtworkView } from './components/MotionArtworkView';
import { LyricsPanel } from './components/LyricsPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { TrayPanel } from './components/TrayPanel';
import { SettingsModal } from './components/SettingsModal';
import { GlassCircleButton } from './components/glass/GlassCircleButton';
import { GlassHoverSlider } from './components/glass/GlassHoverSlider';
import { YouTubePlayer, type PlayerHandle } from './player/YouTubePlayer';
import { FALLBACK_PALETTE, extractPaletteFromImageUrl, rgbToHex } from './rim/dominantColors';
import { BeatDetector } from './audio/beatDetector';

const SETTINGS_KEY = 'lumn-ytmusic-settings-v2';

const DEMO_TRACKS: Track[] = [
  {
    id: 'ApXoWvfEYVU',
    title: 'Sunflower',
    artist: 'Post Malone, Swae Lee',
    album: 'Spider-Man: Into the Spider-Verse',
    duration: 158,
    artworkUrl: 'https://i.ytimg.com/vi/ApXoWvfEYVU/hqdefault.jpg',
  },
  {
    id: '47dtFZ8CFo8',
    title: 'Safe and Sound',
    artist: 'Capital Cities',
    album: 'In a Tidal Wave of Mystery',
    duration: 193,
    artworkUrl: 'https://i.ytimg.com/vi/47dtFZ8CFo8/hqdefault.jpg',
  },
  {
    id: '4NRXx6U8ABQ',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    album: 'After Hours',
    duration: 200,
    artworkUrl: 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg',
  },
  {
    id: 'fHI8X4OXluQ',
    title: 'Midnight City',
    artist: 'M83',
    album: "Hurry Up, We're Dreaming",
    duration: 243,
    artworkUrl: 'https://i.ytimg.com/vi/dX3k_QDnzHE/hqdefault.jpg',
  },
];

function loadSettings(): LumnSettings {
  try {
    const raw =
      localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('lumn-ytmusic-settings-v1');
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<LumnSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function App() {
  const [settings, setSettings] = useState<LumnSettings>(loadSettings);
  const [auth, setAuth] = useState<AuthStatus>({
    configured: false,
    authenticated: false,
    user: null,
  });
  const [authBanner, setAuthBanner] = useState<string | null>(null);

  const [queue, setQueue] = useState<Track[]>(DEMO_TRACKS);
  const [currentTrack, setCurrentTrack] = useState<Track>(DEMO_TRACKS[0]);
  const [autoPlay, setAutoPlay] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DEMO_TRACKS[0].duration);
  const [volume, setVolume] = useState(80);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [playerError, setPlayerError] = useState<string | null>(null);

  const [catalogArt, setCatalogArt] = useState<CatalogArtwork | null>(null);
  const [hasMotionVideo, setHasMotionVideo] = useState(false);
  const [palette, setPalette] = useState<RimPalette>(FALLBACK_PALETTE);

  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Lumn surfaces: Dashboard stage, AlbumExpanded, Fullscreen, LyricsLayer, TrayPanel, SettingsWindow, Library
  const [albumExpanded, setAlbumExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [chromeIdle, setChromeIdle] = useState(false);

  const beatDetector = useMemo(() => new BeatDetector(), []);
  const [audioSyncActive, setAudioSyncActive] = useState(false);
  const [audioSyncError, setAudioSyncError] = useState<string | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);

  const playerRef = useRef<PlayerHandle | null>(null);
  const motionVideoRef = useRef<HTMLVideoElement | null>(null);
  const bloomRef = useRef<number>(0);

  // Persist non-sensitive UI settings
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  // Check BFF OAuth session on load & handle callback query params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error');
    const ok = params.get('auth');
    if (err) {
      setAuthBanner(`Google OAuth error: ${err}`);
      window.history.replaceState({}, '', '/');
    } else if (ok === 'ok') {
      setLibraryOpen(true);
      window.history.replaceState({}, '', '/');
    }

    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((d: AuthStatus) => setAuth(d))
      .catch(() => {
        // Offline / BFF not started yet
      });
  }, []);

  // Track browser fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-fade top chrome during playback when idle
  useEffect(() => {
    if (!isPlaying || settingsOpen || trayOpen || libraryOpen) {
      setChromeIdle(false);
      return;
    }
    let timer = window.setTimeout(() => setChromeIdle(true), 4000);
    const wake = () => {
      setChromeIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setChromeIdle(true), 4000);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [isPlaying, settingsOpen, trayOpen, libraryOpen]);

  // Stop tab audio capture on unmount
  useEffect(() => () => beatDetector.stop(), [beatDetector]);

  // Fetch high-res square catalog cover & Apple Music Motion Artwork
  useEffect(() => {
    let active = true;
    setCatalogArt(null);
    setHasMotionVideo(false);
    const q = new URLSearchParams({
      track: currentTrack.title,
      artist: currentTrack.artist,
    });
    fetch(`/api/artwork/catalog?${q.toString()}`)
      .then((r) => r.json())
      .then((d: CatalogArtwork) => {
        if (active) setCatalogArt(d);
      })
      .catch(() => {
        if (active) setCatalogArt(null);
      });
    return () => {
      active = false;
    };
  }, [currentTrack.id, currentTrack.title, currentTrack.artist]);

  const bestArtworkSource = catalogArt?.artworkUrl || currentTrack.artworkUrl;
  const proxiedArtwork = `/api/artwork?url=${encodeURIComponent(bestArtworkSource)}`;
  const effectiveAlbum =
    currentTrack.album &&
    currentTrack.album !== 'YouTube Music' &&
    currentTrack.album !== 'Liked Music'
      ? currentTrack.album
      : catalogArt?.albumName || currentTrack.album;

  // Extract two dominant rim colors + 3 UI accents whenever artwork updates
  useEffect(() => {
    let active = true;
    extractPaletteFromImageUrl(proxiedArtwork).then((next) => {
      if (active) setPalette(next);
    });
    return () => {
      active = false;
    };
  }, [proxiedArtwork]);

  // Fetch synced lyrics from LRCLIB via BFF whenever current track changes
  useEffect(() => {
    let active = true;
    setLyricsLoading(true);
    setLyrics(null);
    const q = new URLSearchParams({
      track: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      duration: String(currentTrack.duration || 0),
    });
    fetch(`/api/lyrics?${q.toString()}`)
      .then((r) => r.json())
      .then((d: LyricsResult) => {
        if (active) setLyrics(d);
      })
      .catch(() => {
        if (active) setLyrics({ syncedLyrics: null, plainLyrics: null, instrumental: false });
      })
      .finally(() => {
        if (active) setLyricsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentTrack]);

  const updateSettings = useCallback((patch: Partial<LumnSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectTrack = useCallback((track: Track, nextQueue: Track[]) => {
    setPlayerError(null);
    setQueue(nextQueue);
    setCurrentTrack(track);
    setDuration(track.duration);
    setCurrentTime(0);
    setAutoPlay(true);
  }, []);

  const stepTrack = useCallback(
    (delta: number) => {
      if (queue.length === 0) return;
      if (shuffle && queue.length > 1 && delta > 0) {
        const candidates = queue.filter((t) => t.id !== currentTrack.id);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        handleSelectTrack(pick, queue);
        return;
      }
      const idx = queue.findIndex((t) => t.id === currentTrack.id);
      const nextIdx = (idx + delta + queue.length) % queue.length;
      handleSelectTrack(queue[nextIdx], queue);
    },
    [queue, currentTrack.id, shuffle, handleSelectTrack]
  );

  const handleTrackEnded = useCallback(() => {
    if (repeat === 'one') {
      playerRef.current?.seekTo(0);
      playerRef.current?.play();
      setCurrentTime(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (repeat === 'off' && !shuffle && idx === queue.length - 1) {
      setIsPlaying(false);
      return;
    }
    stepTrack(1);
  }, [repeat, queue, currentTrack.id, shuffle, stepTrack]);

  const togglePlay = useCallback(() => {
    setPlayerError(null);
    if (isPlaying) {
      playerRef.current?.pause();
    } else {
      playerRef.current?.play();
    }
  }, [isPlaying]);

  const scrubBy = useCallback(
    (deltaSec: number) => {
      const target = Math.max(0, Math.min(duration || 9999, currentTime + deltaSec));
      playerRef.current?.seekTo(target);
      setCurrentTime(target);
    },
    [currentTime, duration]
  );

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial in restricted contexts
    }
  }, []);

  const handleToggleAudioSync = useCallback(async () => {
    setAudioSyncError(null);
    if (beatDetector.isActive) {
      beatDetector.stop();
      setAudioSyncActive(false);
      setBpm(null);
      return;
    }
    try {
      await beatDetector.startTabAudioCapture();
      setAudioSyncActive(true);
      updateSettings({ animationMode: 'music_sync' });
    } catch (err) {
      setAudioSyncActive(false);
      setAudioSyncError(err instanceof Error ? err.message : 'Audio capture was cancelled.');
    }
  }, [beatDetector, updateSettings]);

  const handleLogout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setAuth((prev) => ({ ...prev, authenticated: false, user: null }));
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        scrubBy(-15);
      } else if (e.code === 'ArrowRight') {
        scrubBy(15);
      } else if (e.key === 'l' || e.key === 'L') {
        setLyricsOpen((v) => !v);
        setAlbumExpanded(false);
        setSettingsOpen(false);
        setTrayOpen(false);
      } else if (e.key === 's' || e.key === 'S') {
        setSettingsOpen((v) => !v);
        setTrayOpen(false);
      } else if (e.key === 't' || e.key === 'T') {
        setTrayOpen((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        setLibraryOpen((v) => !v);
      } else if (e.key === 'e' || e.key === 'E') {
        if (!lyricsOpen) setAlbumExpanded((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else if (trayOpen) setTrayOpen(false);
        else if (libraryOpen) setLibraryOpen(false);
        else if (albumExpanded) setAlbumExpanded(false);
        else if (lyricsOpen) setLyricsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, scrubBy, toggleFullscreen, lyricsOpen, settingsOpen, trayOpen, libraryOpen, albumExpanded]);

  const hotHex = settings.ambientOverride ? settings.ambientColor : rgbToHex(palette.hot);
  const deepHex =
    settings.gradientMode === 'one'
      ? hotHex
      : settings.ambientOverride
        ? settings.ambientColor2
        : rgbToHex(palette.deep);
  const accent1Hex = settings.ambientOverride ? settings.ambientColor : rgbToHex(palette.accents[0]);
  const accent2Hex = settings.ambientOverride
    ? settings.ambientColor2
    : rgbToHex(palette.accents[1]);
  const accent3Hex = rgbToHex(palette.accents[2]);

  const effectiveDuration = duration || currentTrack.duration || 1;
  const showRim = !isFullscreen || settings.showOverFullscreen;
  const backdropDim = lyricsOpen ? 0.54 : albumExpanded ? 0.28 : 0.42;

  const displayTrack: Track = useMemo(
    () => ({ ...currentTrack, album: effectiveAlbum }),
    [currentTrack, effectiveAlbum]
  );

  return (
    <div
      className={`lumn-shell ${albumExpanded ? 'is-expanded' : ''} ${lyricsOpen ? 'is-lyrics' : ''} ${chromeIdle ? 'is-chrome-idle' : ''}`}
      style={
        {
          '--hot': hotHex,
          '--deep': deepHex,
          '--accent-1': accent1Hex,
          '--accent-2': accent2Hex,
          '--accent-3': accent3Hex,
        } as React.CSSProperties
      }
    >
      {/* Full-bleed WebGL2 MirroredArtView flow-field displacement backdrop */}
      <MirroredArtBackdrop
        artworkUrl={proxiedArtwork}
        videoRef={motionVideoRef}
        hasMotionVideo={hasMotionVideo}
        isPlaying={isPlaying}
        motionEnabled={settings.motionArtwork}
        bloomRef={bloomRef}
        dim={backdropDim}
      />

      {/* Exact 1:1 WebGL2 Rim.hlsl click-through screen-edge glow overlay */}
      {showRim && (
        <RimOverlay
          settings={settings}
          palette={palette}
          isPlaying={isPlaying}
          beatDetector={beatDetector}
          bloomRef={bloomRef}
          onBpmChange={setBpm}
        />
      )}

      {/* Hidden YouTube IFrame Player API audio controller */}
      <YouTubePlayer
        videoId={currentTrack.id}
        volume={muted ? 0 : volume}
        autoPlay={autoPlay}
        onReady={(handle) => {
          playerRef.current = handle;
        }}
        onStateChange={setIsPlaying}
        onProgress={(cur, dur) => {
          setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
        }}
        onEnded={handleTrackEnded}
        onError={(code) =>
          setPlayerError(`YouTube playback unavailable for this track (code ${code}).`)
        }
      />

      {/* Minimal Floating Top Chrome (auto-fades during playback) */}
      <header className="floating-chrome">
        <div className="brand-cluster">
          <div className="brand">
            <svg viewBox="0 0 100 100" aria-hidden="true" className="brand-mark">
              <defs>
                <linearGradient id="lumn-grad" x1="42" y1="4" x2="58" y2="96" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="#f95482" />
                  <stop offset="0.55" stopColor="#dc4a74" />
                  <stop offset="1" stopColor="#b33e60" />
                </linearGradient>
              </defs>
              <path d="M65.66,50 L57.83,63.56 L42.17,63.56 L34.34,50 L42.17,36.44 L57.83,36.44 Z" fill="url(#lumn-grad)" />
              <path d="M65.66,19.86 L57.83,33.42 L42.17,33.42 L34.34,19.86 L42.17,6.3 L57.83,6.3 Z" fill="url(#lumn-grad)" />
              <path d="M65.66,80.14 L57.83,93.7 L42.17,93.7 L34.34,80.14 L42.17,66.58 L57.83,66.58 Z" fill="url(#lumn-grad)" />
              <path d="M39.56,34.93 L31.73,48.49 L16.07,48.49 L8.24,34.93 L16.07,21.37 L31.73,21.37 Z" fill="url(#lumn-grad)" />
              <path d="M91.76,34.93 L83.93,48.49 L68.27,48.49 L60.44,34.93 L68.27,21.37 L83.93,21.37 Z" fill="url(#lumn-grad)" />
              <path d="M39.56,65.07 L31.73,78.63 L16.07,78.63 L8.24,65.07 L16.07,51.51 L31.73,51.51 Z" fill="url(#lumn-grad)" />
              <path d="M91.76,65.07 L83.93,78.63 L68.27,78.63 L60.44,65.07 L68.27,51.51 L83.93,51.51 Z" fill="url(#lumn-grad)" />
            </svg>
            <span className="brand-name">lumn</span>
          </div>

          {audioSyncActive && (
            <button
              type="button"
              className="status-chip glass-pill is-live"
              onClick={handleToggleAudioSync}
              title="Audio loopback active — click to stop"
            >
              <Activity size={12} />
              <span>{bpm ? `${bpm} BPM` : 'Beat Sync'}</span>
            </button>
          )}

          {hasMotionVideo && settings.motionArtwork && (
            <span className="status-chip glass-pill" title="Live catalog motion artwork">
              <Sparkles size={11} />
              <span>Motion</span>
            </span>
          )}
        </div>

        <nav className="chrome-actions" aria-label="Workspace controls">
          <GlassCircleButton
            size="sm"
            active={libraryOpen}
            onClick={() => setLibraryOpen((v) => !v)}
            title="YouTube Music Library (M)"
            aria-label="YouTube Music Library"
          >
            <ListMusic size={15} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            active={lyricsOpen}
            onClick={() => {
              setLyricsOpen((v) => !v);
              setAlbumExpanded(false);
              setTrayOpen(false);
            }}
            title="Synced Lyrics (L)"
            aria-label="Synced Lyrics"
          >
            <AlignLeft size={15} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            active={trayOpen}
            data-tray-trigger="true"
            onClick={() => setTrayOpen((v) => !v)}
            title="Quick Rim Controls (T)"
            aria-label="Quick Rim Controls"
          >
            <Sparkles size={15} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            active={settingsOpen}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setTrayOpen(false);
            }}
            title="Lumn Settings (S)"
            aria-label="Lumn Settings"
          >
            <Sliders size={15} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            active={isFullscreen}
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </GlassCircleButton>
        </nav>
      </header>

      {authBanner && (
        <div className="toast-banner" role="alert">
          <span>{authBanner}</span>
          <button type="button" onClick={() => setAuthBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Main Dashboard Stage: either PlayerLayer (Compact/Expanded) or Full-Stage LyricsLayer */}
      <main className="dashboard-stage">
        {lyricsOpen ? (
          <LyricsPanel
            open={lyricsOpen}
            loading={lyricsLoading}
            lyrics={lyrics}
            track={displayTrack}
            artworkUrl={proxiedArtwork}
            motionUrl={catalogArt?.motionUrl ?? null}
            motionEnabled={settings.motionArtwork}
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={effectiveDuration}
            syncOffset={settings.lyricsSyncOffset}
            videoRef={motionVideoRef}
            onMotionReadyChange={setHasMotionVideo}
            onTogglePlay={togglePlay}
            onStepTrack={stepTrack}
            onNudge={(delta) =>
              updateSettings({
                lyricsSyncOffset: Math.round((settings.lyricsSyncOffset + delta) * 100) / 100,
              })
            }
            onResetSync={() => updateSettings({ lyricsSyncOffset: 0 })}
            onSeek={(sec) => {
              setCurrentTime(sec);
              playerRef.current?.seekTo(sec);
            }}
            onClose={() => setLyricsOpen(false)}
          />
        ) : (
          <div className={`player-layer ${albumExpanded ? 'album-expanded' : ''}`}>
            <button
              type="button"
              className="album-box"
              onClick={() => setAlbumExpanded((v) => !v)}
              title={albumExpanded ? 'Collapse artwork (E)' : 'Expand artwork (E)'}
              aria-label={albumExpanded ? 'Collapse artwork' : 'Expand artwork'}
            >
              <MotionArtworkView
                artworkUrl={proxiedArtwork}
                motionUrl={catalogArt?.motionUrl ?? null}
                motionEnabled={settings.motionArtwork}
                isPlaying={isPlaying}
                alt={`${displayTrack.title} cover`}
                videoRef={motionVideoRef}
                onMotionReadyChange={setHasMotionVideo}
              />
              <div className="album-palette-pill" aria-hidden="true">
                <span className="palette-dot" style={{ background: hotHex }} />
                {settings.gradientMode === 'two' && (
                  <span className="palette-dot" style={{ background: deepHex }} />
                )}
              </div>
            </button>

            <div className="player-dock">
              <div className="track-heading">
                <h1>{displayTrack.title}</h1>
                <p>
                  {displayTrack.artist}
                  {displayTrack.album ? ` · ${displayTrack.album}` : ''}
                </p>
              </div>

              {playerError && <p className="error-text center-text">{playerError}</p>}

              <div className="timeline">
                <GlassHoverSlider
                  value={Math.min(currentTime, effectiveDuration)}
                  min={0}
                  max={effectiveDuration}
                  step={0.5}
                  ariaLabel="Seek track position"
                  accentColor={accent1Hex}
                  onChange={(sec) => {
                    setCurrentTime(sec);
                    playerRef.current?.seekTo(sec);
                  }}
                />
                <div className="time-row">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(effectiveDuration)}</span>
                </div>
              </div>

              {/* Full Lumn Transport Controls: Shuffle, -15s, Prev, Play/Pause, Next, +15s, Repeat */}
              <div className="transport">
                <GlassCircleButton
                  size="sm"
                  variant="ghost"
                  active={shuffle}
                  onClick={() => setShuffle((s) => !s)}
                  title="Shuffle"
                  aria-label="Shuffle"
                >
                  <Shuffle size={15} />
                </GlassCircleButton>

                <GlassCircleButton
                  size="sm"
                  variant="ghost"
                  onClick={() => scrubBy(-15)}
                  title="Back 15 seconds (←)"
                  aria-label="Back 15 seconds"
                >
                  <RotateCcw size={17} />
                  <span className="scrub-badge">15</span>
                </GlassCircleButton>

                <GlassCircleButton
                  size="md"
                  variant="glass"
                  onClick={() => stepTrack(-1)}
                  title="Previous track"
                  aria-label="Previous track"
                >
                  <SkipBack size={19} />
                </GlassCircleButton>

                <GlassCircleButton
                  size="lg"
                  variant="solid"
                  onClick={togglePlay}
                  title="Play / Pause (Space)"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <Pause size={24} fill="currentColor" />
                  ) : (
                    <Play size={24} fill="currentColor" />
                  )}
                </GlassCircleButton>

                <GlassCircleButton
                  size="md"
                  variant="glass"
                  onClick={() => stepTrack(1)}
                  title="Next track"
                  aria-label="Next track"
                >
                  <SkipForward size={19} />
                </GlassCircleButton>

                <GlassCircleButton
                  size="sm"
                  variant="ghost"
                  onClick={() => scrubBy(15)}
                  title="Forward 15 seconds (→)"
                  aria-label="Forward 15 seconds"
                >
                  <RotateCw size={17} />
                  <span className="scrub-badge">15</span>
                </GlassCircleButton>

                <GlassCircleButton
                  size="sm"
                  variant="ghost"
                  active={repeat !== 'off'}
                  onClick={cycleRepeat}
                  title={`Repeat: ${repeat}`}
                  aria-label={`Repeat mode ${repeat}`}
                >
                  {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
                </GlassCircleButton>
              </div>

              {/* Bottom Utility Bar: Beat Sync + Volume + Lyrics Quick Toggle */}
              <div className="dock-footer">
                <button
                  type="button"
                  className={`dock-chip glass-pill ${audioSyncActive ? 'is-live' : ''}`}
                  onClick={handleToggleAudioSync}
                  title="Analyze real-time audio beats (no mic)"
                >
                  <Activity size={13} />
                  <span>{audioSyncActive ? (bpm ? `${bpm} BPM` : 'Sync') : 'Beat Sync'}</span>
                </button>

                <div className="volume-cluster">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                  <div className="volume-slider-box">
                    <GlassHoverSlider
                      value={muted ? 0 : volume}
                      min={0}
                      max={100}
                      step={1}
                      ariaLabel="Volume"
                      accentColor="rgba(255,255,255,0.9)"
                      compact
                      onChange={(nextVol) => {
                        setMuted(false);
                        setVolume(Math.round(nextVol));
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="dock-chip glass-pill"
                  onClick={() => {
                    setLyricsOpen(true);
                    setAlbumExpanded(false);
                  }}
                >
                  <AlignLeft size={13} />
                  <span>Lyrics</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Surface 2: Compact TrayPanel quick popover */}
      <TrayPanel
        open={trayOpen}
        track={displayTrack}
        artworkUrl={proxiedArtwork}
        isPlaying={isPlaying}
        settings={settings}
        audioSyncActive={audioSyncActive}
        bpm={bpm}
        onTogglePlay={togglePlay}
        onChange={updateSettings}
        onToggleAudioSync={handleToggleAudioSync}
        onOpenSettings={() => setSettingsOpen(true)}
        onClose={() => setTrayOpen(false)}
      />

      {/* Surface 3: Full SettingsWindow modal with HSV ColorWheel AmbientPicker */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        audioSyncActive={audioSyncActive}
        audioSyncError={audioSyncError}
        bpm={bpm}
        hasMotionVideo={hasMotionVideo}
        onChange={updateSettings}
        onToggleAudioSync={handleToggleAudioSync}
        onClose={() => setSettingsOpen(false)}
      />

      {/* YouTube Music OAuth Library Sheet */}
      <LibraryPanel
        open={libraryOpen}
        auth={auth}
        currentTrackId={currentTrack.id}
        demoTracks={DEMO_TRACKS}
        onSelectTrack={handleSelectTrack}
        onLogout={handleLogout}
        onClose={() => setLibraryOpen(false)}
      />
    </div>
  );
}
