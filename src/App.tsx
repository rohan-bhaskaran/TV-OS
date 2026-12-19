import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Lightbulb,
  ListMusic,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  Palette,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AuthStatus,
  type CatalogArtwork,
  type LumnSettings,
  type LyricsResult,
  type RimPalette,
  type Track,
} from './types';
import { RimOverlay } from './components/RimOverlay';
import { MirroredArtBackdrop } from './components/MirroredArtBackdrop';
import { MotionArtworkView } from './components/MotionArtworkView';
import { LyricsPanel } from './components/LyricsPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { MacSettingsPopover } from './components/MacSettingsPopover';
import { GlassCircleButton } from './components/glass/GlassCircleButton';
import { GlassHoverSlider } from './components/glass/GlassHoverSlider';
import { YouTubePlayer, type PlayerHandle } from './player/YouTubePlayer';
import { FALLBACK_PALETTE, extractPaletteFromImageUrl, rgbToHex } from './rim/dominantColors';
import { BeatDetector } from './audio/beatDetector';

const SETTINGS_KEY = 'lumn-ytmusic-settings-v3';

// Verified embeddable YouTube Music tracks starting with Safe and Sound (matches trylumn.xyz demo)
const DEMO_TRACKS: Track[] = [
  {
    id: '47dtFZ8CFo8',
    title: 'Safe and Sound',
    artist: 'Capital Cities',
    album: 'In a Tidal Wave of Mystery',
    duration: 193,
    artworkUrl: 'https://i.ytimg.com/vi/47dtFZ8CFo8/hqdefault.jpg',
  },
  {
    id: 'dX3k_QDnzHE',
    title: 'Midnight City',
    artist: 'M83',
    album: "Hurry Up, We're Dreaming",
    duration: 243,
    artworkUrl: 'https://i.ytimg.com/vi/dX3k_QDnzHE/hqdefault.jpg',
  },
  {
    id: 'fHI8X4OXluQ',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    album: 'After Hours',
    duration: 200,
    artworkUrl: 'https://i.ytimg.com/vi/fHI8X4OXluQ/hqdefault.jpg',
  },
  {
    id: 'a5uQMwRMHcs',
    title: 'Instant Crush',
    artist: 'Daft Punk, Julian Casablancas',
    album: 'Random Access Memories',
    duration: 337,
    artworkUrl: 'https://i.ytimg.com/vi/a5uQMwRMHcs/hqdefault.jpg',
  },
];

function loadSettings(): LumnSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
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
  const [playerError, setPlayerError] = useState<string | null>(null);

  const [catalogArt, setCatalogArt] = useState<CatalogArtwork | null>(null);
  const [hasMotionVideo, setHasMotionVideo] = useState(false);
  const [palette, setPalette] = useState<RimPalette>(FALLBACK_PALETTE);

  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // macOS Lumn UI states
  const [albumExpanded, setAlbumExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);

  const beatDetector = useMemo(() => new BeatDetector(), []);
  const [audioSyncActive, setAudioSyncActive] = useState(false);
  const [audioSyncError, setAudioSyncError] = useState<string | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);

  const playerRef = useRef<PlayerHandle | null>(null);
  const motionVideoRef = useRef<HTMLVideoElement | null>(null);
  const bloomRef = useRef<number>(0);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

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

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => () => beatDetector.stop(), [beatDetector]);

  // Fetch high-res square catalog cover & Apple Music Motion Artwork (with album hint)
  useEffect(() => {
    let active = true;
    setCatalogArt(null);
    setHasMotionVideo(false);
    const q = new URLSearchParams({
      track: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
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
  }, [currentTrack.id, currentTrack.title, currentTrack.artist, currentTrack.album]);

  const bestArtworkSource = catalogArt?.artworkUrl || currentTrack.artworkUrl;
  const proxiedArtwork = `/api/artwork?url=${encodeURIComponent(bestArtworkSource)}`;
  const effectiveAlbum =
    currentTrack.album &&
    currentTrack.album !== 'YouTube Music' &&
    currentTrack.album !== 'Liked Music'
      ? currentTrack.album
      : catalogArt?.albumName || currentTrack.album;

  useEffect(() => {
    let active = true;
    extractPaletteFromImageUrl(proxiedArtwork).then((next) => {
      if (active) setPalette(next);
    });
    return () => {
      active = false;
    };
  }, [proxiedArtwork]);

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
      const idx = queue.findIndex((t) => t.id === currentTrack.id);
      const nextIdx = (idx + delta + queue.length) % queue.length;
      handleSelectTrack(queue[nextIdx], queue);
    },
    [queue, currentTrack.id, handleSelectTrack]
  );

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

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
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
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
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
        setVolumeOpen(false);
      } else if (e.key === 's' || e.key === 'S') {
        setSettingsOpen((v) => !v);
        setVolumeOpen(false);
      } else if (e.key === 'm' || e.key === 'M') {
        setLibraryOpen((v) => !v);
      } else if (e.key === 'e' || e.key === 'E') {
        if (!lyricsOpen) setAlbumExpanded((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (volumeOpen) setVolumeOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (libraryOpen) setLibraryOpen(false);
        else if (albumExpanded) setAlbumExpanded(false);
        else if (lyricsOpen) setLyricsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, scrubBy, toggleFullscreen, lyricsOpen, settingsOpen, libraryOpen, albumExpanded, volumeOpen]);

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
  const showRim = settings.rimEnabled && (!isFullscreen || settings.showOverFullscreen);
  const backdropVisible = albumExpanded || lyricsOpen;
  const backdropDim = albumExpanded ? 0.04 : 0.6;

  const displayTrack: Track = useMemo(
    () => ({ ...currentTrack, album: effectiveAlbum }),
    [currentTrack, effectiveAlbum]
  );

  return (
    <div
      className={`lumn-shell ${albumExpanded ? 'is-expanded' : ''} ${lyricsOpen ? 'is-lyrics' : ''}`}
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
      {/* Full-bleed MirroredArtView backdrop (crisp & vivid in Expanded Mode, subtle in Lyrics) */}
      <MirroredArtBackdrop
        artworkUrl={proxiedArtwork}
        videoRef={motionVideoRef}
        hasMotionVideo={hasMotionVideo}
        isPlaying={isPlaying}
        motionEnabled={settings.motionArtwork}
        fullBleed={albumExpanded}
        visible={backdropVisible}
        bloomRef={bloomRef}
        dim={backdropDim}
      />

      {/* Screen-edge Rim.hlsl glow overlay */}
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
        onEnded={() => stepTrack(1)}
        onError={(code) => {
          if (code === 150 && window.location.hostname === '127.0.0.1') {
            setPlayerError(
              'YouTube blocks embeds on 127.0.0.1. Open http://localhost:5173 for playback.'
            );
          } else {
            setPlayerError(`YouTube playback unavailable for this track (code ${code}).`);
          }
        }}
      />

      {authBanner && (
        <div className="toast-banner" role="alert">
          <span>{authBanner}</span>
          <button type="button" onClick={() => setAuthBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Main Stage: Borderless macOS Dashboard, Expanded Full-Bleed Mode, or Split Lyrics */}
      <main
        className={`dashboard-stage ${albumExpanded ? 'is-full-bleed-stage' : ''}`}
        onClick={(e) => {
          if (albumExpanded && e.target === e.currentTarget) {
            setAlbumExpanded(false);
          }
        }}
      >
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
          <div className={`mac-dashboard ${albumExpanded ? 'is-expanded' : ''}`}>
            {/* Double-ring translucent bezel around centered square cover (hidden in Full-Bleed mode) */}
            {!albumExpanded && (
              <button
                type="button"
                className="mac-art-bezel"
                onClick={() => setAlbumExpanded(true)}
                title="Expand full-bleed artwork (E)"
                aria-label="Expand full-bleed artwork"
              >
                <div className="mac-art-inner">
                  <MotionArtworkView
                    artworkUrl={proxiedArtwork}
                    motionUrl={catalogArt?.motionUrl ?? null}
                    motionEnabled={settings.motionArtwork}
                    isPlaying={isPlaying}
                    alt={`${displayTrack.title} cover`}
                    videoRef={motionVideoRef}
                    onMotionReadyChange={setHasMotionVideo}
                  />
                </div>
              </button>
            )}

            {/* Borderless floating Track Metadata, 5 Frosted Transport Circles, Lyrics Pill & Hover Scrubber */}
            <div className="mac-controls-stack">
              <div className="mac-track-heading">
                <h1>{displayTrack.title}</h1>
                <p>{displayTrack.artist}</p>
              </div>

              {playerError && <p className="error-text center-text">{playerError}</p>}

              <div className="mac-transport">
                <GlassCircleButton
                  size="sm"
                  variant="glass"
                  onClick={() => scrubBy(-15)}
                  title="Back 15 seconds (←)"
                  aria-label="Back 15 seconds"
                >
                  <RotateCcw size={15} />
                  <span className="scrub-badge">15</span>
                </GlassCircleButton>

                <GlassCircleButton
                  size="md"
                  variant="glass"
                  onClick={() => stepTrack(-1)}
                  title="Previous track"
                  aria-label="Previous track"
                >
                  <SkipBack size={17} fill="currentColor" />
                </GlassCircleButton>

                <GlassCircleButton
                  size="lg"
                  variant="glass"
                  className="mac-play-circle"
                  onClick={togglePlay}
                  title="Play / Pause (Space)"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? (
                    <Pause size={21} fill="currentColor" />
                  ) : (
                    <Play size={21} fill="currentColor" className="play-nudge" />
                  )}
                </GlassCircleButton>

                <GlassCircleButton
                  size="md"
                  variant="glass"
                  onClick={() => stepTrack(1)}
                  title="Next track"
                  aria-label="Next track"
                >
                  <SkipForward size={17} fill="currentColor" />
                </GlassCircleButton>

                <GlassCircleButton
                  size="sm"
                  variant="glass"
                  onClick={() => scrubBy(15)}
                  title="Forward 15 seconds (→)"
                  aria-label="Forward 15 seconds"
                >
                  <RotateCw size={15} />
                  <span className="scrub-badge">15</span>
                </GlassCircleButton>
              </div>

              {/* Centered Lyrics pill (matches macOS Default Dashboard; hidden in Full-Bleed mode) */}
              {!albumExpanded && (
                <button
                  type="button"
                  className="mac-lyrics-pill"
                  onClick={() => {
                    setLyricsOpen(true);
                    setSettingsOpen(false);
                    setVolumeOpen(false);
                  }}
                >
                  <MessageSquareQuote size={13} />
                  <span>Lyrics</span>
                </button>
              )}

              {/* Hover-reveal ultra-slim timeline scrubber */}
              <div className="mac-hover-timeline">
                <span className="mac-time-mini">{formatTime(currentTime)}</span>
                <div className="mac-time-slider">
                  <GlassHoverSlider
                    value={Math.min(currentTime, effectiveDuration)}
                    min={0}
                    max={effectiveDuration}
                    step={0.5}
                    ariaLabel="Seek track position"
                    accentColor="rgba(255,255,255,0.88)"
                    compact
                    onChange={(sec) => {
                      setCurrentTime(sec);
                      playerRef.current?.seekTo(sec);
                    }}
                  />
                </div>
                <span className="mac-time-mini">{formatTime(effectiveDuration)}</span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom-Center 7-Button macOS Utility Dock (visible on Dashboard & Full-Bleed Mode) */}
      {!lyricsOpen && (
        <nav className="mac-bottom-dock" aria-label="Lumn dock controls">
          <GlassCircleButton
            size="sm"
            variant="glass"
            active={settings.ambientOverride}
            data-settings-trigger="true"
            onClick={() => {
              setSettingsOpen(true);
              setVolumeOpen(false);
            }}
            title="Colors & Override"
            aria-label="Open color settings"
          >
            <Palette size={15} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={audioSyncActive}
            onClick={handleToggleAudioSync}
            title={audioSyncActive ? (bpm ? `Beat Sync (${bpm} BPM)` : 'Beat Sync On') : 'Toggle Live Beat Sync'}
            aria-label="Toggle live beat sync"
          >
            <AudioLines size={15} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={settings.rimEnabled}
            onClick={() => updateSettings({ rimEnabled: !settings.rimEnabled })}
            title={settings.rimEnabled ? 'Turn Rim Glow Off' : 'Turn Rim Glow On'}
            aria-label={settings.rimEnabled ? 'Turn Rim Glow Off' : 'Turn Rim Glow On'}
          >
            <Lightbulb size={15} />
          </GlassCircleButton>

          <button
            type="button"
            data-settings-trigger="true"
            className={`mac-settings-pill ${settingsOpen ? 'is-active' : ''}`}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setVolumeOpen(false);
            }}
          >
            Settings
          </button>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={libraryOpen}
            onClick={() => {
              setLibraryOpen((v) => !v);
              setVolumeOpen(false);
            }}
            title="YouTube Music Library (M)"
            aria-label="YouTube Music Library"
          >
            <ListMusic size={15} />
          </GlassCircleButton>

          <div className="mac-volume-anchor">
            {volumeOpen && (
              <div className="mac-volume-popover" role="dialog" aria-label="Volume">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                <div className="mac-volume-slider-wrap">
                  <GlassHoverSlider
                    value={muted ? 0 : volume}
                    min={0}
                    max={100}
                    step={1}
                    ariaLabel="Volume"
                    accentColor="var(--apple-blue)"
                    compact
                    onChange={(nextVol) => {
                      setMuted(false);
                      setVolume(Math.round(nextVol));
                    }}
                  />
                </div>
              </div>
            )}
            <GlassCircleButton
              size="sm"
              variant="glass"
              active={volumeOpen}
              onClick={() => {
                setVolumeOpen((v) => !v);
                setSettingsOpen(false);
              }}
              title="Volume"
              aria-label="Volume"
            >
              {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </GlassCircleButton>
          </div>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={albumExpanded}
            onClick={() => setAlbumExpanded((v) => !v)}
            title={albumExpanded ? 'Compact Dashboard (E)' : 'Full-Bleed Artwork (E)'}
            aria-label={albumExpanded ? 'Exit full-bleed artwork' : 'Expand full-bleed artwork'}
          >
            {albumExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </GlassCircleButton>
        </nav>
      )}

      {/* Single Narrow Vertical macOS Vibrancy Settings Popover */}
      <MacSettingsPopover
        open={settingsOpen}
        settings={settings}
        paletteBalance={palette.balance}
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
