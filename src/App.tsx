import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Lightbulb,
  ListMusic,
  ListOrdered,
  Maximize2,
  MessageSquareQuote,
  Minimize2,
  PictureInPicture2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Rows3,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AuthStatus,
  type CatalogArtwork,
  type LumnSettings,
  type LyricsFont,
  type LyricsResult,
  type LyricsStyle,
  type RepeatMode,
  type RimPalette,
  type RimStyle,
  type Track,
} from './types';
import { RimOverlay } from './components/RimOverlay';
import { MirroredArtBackdrop } from './components/MirroredArtBackdrop';
import { MotionArtworkView } from './components/MotionArtworkView';
import { VerciLyricsOverlay } from './components/VerciLyricsOverlay';
import { LibraryPanel, type LibraryTab } from './components/LibraryPanel';
import { FloatingPlayer, useFloatingPlayer } from './components/FloatingPlayer';
import { MacSettingsPopover } from './components/MacSettingsPopover';
import { GlassCircleButton } from './components/glass/GlassCircleButton';
import { GlassHoverSlider } from './components/glass/GlassHoverSlider';
import { VerticalVolumePill } from './components/glass/VerticalVolumePill';
import { YouTubePlayer, type PlayerHandle } from './player/YouTubePlayer';
import { FALLBACK_PALETTE, extractPaletteFromImageUrl, rgbToHex } from './rim/dominantColors';
import { chooseSmartRimStyle } from './rim/smartRimStyle';
import { chooseSmartLyricsStyle, VERCI_STYLES, VERCI_STYLE_LABELS } from './lyrics/verciCatalog';
import { BeatDetector } from './audio/beatDetector';

const SETTINGS_KEY = 'lumn-ytmusic-settings-v4';
const HISTORY_KEY = 'lumn-ytmusic-history-v1';

function loadHistory(): Track[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is Track => Boolean(t && typeof t === 'object' && typeof (t as Track).id === 'string'))
      .slice(0, 12);
  } catch {
    return [];
  }
}

// Studio-master YouTube Music official audio IDs aligned 1:1 with LRCLIB timestamps
const DEMO_TRACKS: Track[] = [
  {
    id: 'rWZr2F0qohA',
    title: 'Safe and Sound',
    artist: 'Capital Cities',
    album: 'In a Tidal Wave of Mystery',
    duration: 193,
    artworkUrl: 'https://i.ytimg.com/vi/rWZr2F0qohA/hqdefault.jpg',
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
    duration: 203,
    artworkUrl: 'https://i.ytimg.com/vi/fHI8X4OXluQ/hqdefault.jpg',
  },
  {
    id: 'a5uQMwRMHcs',
    title: 'Instant Crush',
    artist: 'Daft Punk, Julian Casablancas',
    album: 'Random Access Memories',
    duration: 340,
    artworkUrl: 'https://i.ytimg.com/vi/a5uQMwRMHcs/hqdefault.jpg',
  },
  {
    id: 'F2OGz6KtnIk',
    title: 'FA FA FA',
    artist: 'Sai Abhyankkar',
    album: 'FA FA FA (From "O.M: Operation Mole") - Single',
    duration: 176,
    artworkUrl:
      'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f0/d3/90/f0d390bf-d444-902c-90c0-2d4c3c8aa391/1200220458684.jpg/1000x1000bb.jpg',
    preferArtwork: true,
  },
];

function loadSettings(): LumnSettings {
  try {
    const raw =
      localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('lumn-ytmusic-settings-v3');
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LumnSettings>;
    // Never restore a manual rimStyle override across reloads
    const rest = { ...parsed };
    delete rest.rimStyle;
    return { ...DEFAULT_SETTINGS, ...rest };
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
  const [history, setHistory] = useState<Track[]>(loadHistory);
  const [currentTrack, setCurrentTrack] = useState<Track>(DEMO_TRACKS[0]);
  const [autoPlay, setAutoPlay] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [radioSuggestions, setRadioSuggestions] = useState<Track[]>([]);
  const [radioLoading, setRadioLoading] = useState(false);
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

  // Ephemeral manual overrides (never saved to localStorage; reset on song change)
  const [manualRimStyle, setManualRimStyle] = useState<RimStyle | null>(null);
  const [manualLyricsStyle, setManualLyricsStyle] = useState<LyricsStyle | null>(null);
  const [manualLyricsFont, setManualLyricsFont] = useState<LyricsFont | null>(null);

  // macOS Lumn UI surfaces
  const [albumExpanded, setAlbumExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('home');
  const floating = useFloatingPlayer();
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [styleToast, setStyleToast] = useState<string | null>(null);
  const styleToastTimerRef = useRef<number | null>(null);

  const beatDetector = useMemo(() => new BeatDetector(), []);
  const [audioSyncActive, setAudioSyncActive] = useState(false);
  const [audioSyncError, setAudioSyncError] = useState<string | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);

  const playerRef = useRef<PlayerHandle | null>(null);
  const motionVideoRef = useRef<HTMLVideoElement | null>(null);
  const bloomRef = useRef<number>(0);

  useEffect(() => {
    try {
      const toPersist = { ...settings } as Partial<LumnSettings>;
      delete toPersist.rimStyle;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(toPersist));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  // Reset ephemeral manual style overrides whenever the song changes
  useEffect(() => {
    setManualRimStyle(null);
    setManualLyricsStyle(null);
    setManualLyricsFont(null);
  }, [currentTrack.id]);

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

  const bestArtworkSource = currentTrack.preferArtwork
    ? currentTrack.artworkUrl
    : catalogArt?.artworkUrl || currentTrack.artworkUrl;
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

  const lyricsDurationHint = currentTrack.duration > 0 ? currentTrack.duration : Math.round(duration);

  useEffect(() => {
    let active = true;
    setLyricsLoading(true);
    setLyrics(null);
    const q = new URLSearchParams({
      track: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      duration: String(lyricsDurationHint || 0),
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
  }, [currentTrack, lyricsDurationHint]);

  const updateSettings = useCallback((patch: Partial<LumnSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleOrientation = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      controlOrientation: prev.controlOrientation === 'horizontal' ? 'vertical' : 'horizontal',
    }));
    setVolumeOpen(false);
  }, []);

  // Persist recent Listen Again history
  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

  // Fetch live YouTube Music Up Next / Radio suggestions whenever active track changes
  useEffect(() => {
    let active = true;
    setRadioLoading(true);
    const q = new URLSearchParams({
      v: currentTrack.id,
      title: currentTrack.title,
      artist: currentTrack.artist,
    });
    fetch(`/api/ytmusic/suggestions?${q.toString()}`)
      .then((r) => r.json())
      .then((d: { tracks?: Track[] }) => {
        if (active) setRadioSuggestions(Array.isArray(d.tracks) ? d.tracks : []);
      })
      .catch(() => {
        if (active) setRadioSuggestions([]);
      })
      .finally(() => {
        if (active) setRadioLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentTrack.id, currentTrack.title, currentTrack.artist]);

  const showNotice = useCallback((msg: string) => {
    setStyleToast(msg);
    if (styleToastTimerRef.current !== null) window.clearTimeout(styleToastTimerRef.current);
    styleToastTimerRef.current = window.setTimeout(() => setStyleToast(null), 1850);
  }, []);

  const recordHistory = useCallback((track: Track) => {
    setHistory((prev) => [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 12));
  }, []);

  const handleSelectTrack = useCallback(
    (track: Track, nextQueue?: Track[]) => {
      setPlayerError(null);
      if (nextQueue && nextQueue.length > 0) {
        setQueue(nextQueue);
      } else {
        setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [track, ...prev]));
      }
      setCurrentTrack(track);
      recordHistory(track);
      setDuration(track.duration);
      setCurrentTime(0);
      setAutoPlay(true);
    },
    [recordHistory]
  );

  const handlePlayNext = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        const filtered = prev.filter((t) => t.id !== track.id);
        const curIdx = filtered.findIndex((t) => t.id === currentTrack.id);
        const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
        return [...filtered.slice(0, insertAt), track, ...filtered.slice(insertAt)];
      });
      showNotice(`Up next · ${track.title}`);
    },
    [currentTrack.id, showNotice]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      showNotice(`Queued · ${track.title}`);
    },
    [showNotice]
  );

  const handleRemoveFromQueue = useCallback((trackId: string) => {
    setQueue((prev) => prev.filter((t) => t.id !== trackId));
  }, []);

  const handleClearUpcoming = useCallback(() => {
    setQueue((prev) => {
      const idx = prev.findIndex((t) => t.id === currentTrack.id);
      return idx >= 0 ? prev.slice(0, idx + 1) : [currentTrack];
    });
    showNotice('Cleared upcoming queue');
  }, [currentTrack, showNotice]);

  const handleStartRadio = useCallback(
    async (seed: Track) => {
      handleSelectTrack(seed, [seed]);
      showNotice(`Radio · ${seed.title}`);
      try {
        const q = new URLSearchParams({ v: seed.id, title: seed.title, artist: seed.artist });
        const res = await fetch(`/api/ytmusic/suggestions?${q.toString()}`);
        const data = (await res.json()) as { tracks?: Track[] };
        const recs = (data.tracks || []).filter((t) => t.id !== seed.id);
        if (recs.length > 0) {
          setQueue([seed, ...recs]);
          setRadioSuggestions(recs);
        }
      } catch {
        // Keep seed playing even if radio fetch fails
      }
    },
    [handleSelectTrack, showNotice]
  );

  const advanceToAutoplayTrack = useCallback(() => {
    const existingIds = new Set(queue.map((t) => t.id));
    const fresh = radioSuggestions.filter((t) => !existingIds.has(t.id));
    if (fresh.length > 0) {
      const next = fresh[0];
      const nextQueue = [...queue, ...fresh.slice(0, 8)];
      handleSelectTrack(next, nextQueue);
      showNotice(`Autoplay · ${next.title}`);
      return true;
    }
    return false;
  }, [queue, radioSuggestions, handleSelectTrack, showNotice]);

  const stepTrack = useCallback(
    (delta: number) => {
      if (queue.length === 0) return;
      const idx = queue.findIndex((t) => t.id === currentTrack.id);

      if (delta > 0 && shuffleEnabled && queue.length > 1) {
        const candidates = queue.filter((t) => t.id !== currentTrack.id);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        handleSelectTrack(pick, queue);
        return;
      }

      if (delta > 0 && idx >= queue.length - 1) {
        if (settings.autoplayEnabled && advanceToAutoplayTrack()) {
          return;
        }
      }

      const nextIdx = (idx + delta + queue.length) % queue.length;
      handleSelectTrack(queue[nextIdx], queue);
    },
    [
      queue,
      currentTrack.id,
      shuffleEnabled,
      settings.autoplayEnabled,
      advanceToAutoplayTrack,
      handleSelectTrack,
    ]
  );

  const handleTrackEnded = useCallback(() => {
    if (repeatMode === 'one') {
      playerRef.current?.seekTo(0);
      playerRef.current?.play();
      setCurrentTime(0);
      return;
    }

    if (shuffleEnabled && queue.length > 1) {
      const candidates = queue.filter((t) => t.id !== currentTrack.id);
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      handleSelectTrack(pick, queue);
      return;
    }

    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (idx >= 0 && idx + 1 < queue.length) {
      handleSelectTrack(queue[idx + 1], queue);
      return;
    }

    // End of queue: pull fresh YouTube Music Radio recommendations when Autoplay is ON
    if (settings.autoplayEnabled && advanceToAutoplayTrack()) {
      return;
    }

    if (repeatMode === 'all' && queue.length > 0) {
      handleSelectTrack(queue[0], queue);
    }
  }, [
    repeatMode,
    shuffleEnabled,
    queue,
    currentTrack.id,
    settings.autoplayEnabled,
    advanceToAutoplayTrack,
    handleSelectTrack,
  ]);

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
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
        if (!albumExpanded) {
          setAlbumExpanded(true);
          updateSettings({ lyricsEnabled: true });
        } else {
          updateSettings({ lyricsEnabled: !settings.lyricsEnabled });
        }
        setVolumeOpen(false);
      } else if (e.key === 's' || e.key === 'S') {
        setSettingsOpen((v) => !v);
        setVolumeOpen(false);
      } else if (e.key === 'm' || e.key === 'M') {
        setLibraryOpen((v) => !v);
      } else if (e.key === 'o' || e.key === 'O') {
        toggleOrientation();
      } else if (e.key === 'e' || e.key === 'E') {
        setAlbumExpanded((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (volumeOpen) setVolumeOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (libraryOpen) setLibraryOpen(false);
        else if (albumExpanded) setAlbumExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    togglePlay,
    scrubBy,
    toggleFullscreen,
    toggleOrientation,
    updateSettings,
    settings.lyricsEnabled,
    settingsOpen,
    libraryOpen,
    albumExpanded,
    volumeOpen,
  ]);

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
  const showLyricsOverlay = albumExpanded && settings.lyricsEnabled;
  const backdropVisible = albumExpanded;
  const backdropDim = showLyricsOverlay ? 0.24 : 0.04;
  const isVerticalRail = settings.controlOrientation === 'vertical';

  const displayTrack: Track = useMemo(
    () => ({ ...currentTrack, album: effectiveAlbum }),
    [currentTrack, effectiveAlbum]
  );

  // Smartly choose rim style from song tempo, energy cues, and artwork palette
  const smartRim = useMemo(
    () =>
      chooseSmartRimStyle({
        track: displayTrack,
        palette,
        bpm,
        instrumental: Boolean(lyrics?.instrumental),
      }),
    [displayTrack, palette, bpm, lyrics?.instrumental]
  );

  // Smartly auto-pick Verci lyrics style across all 13 Mac & Windows styles
  const smartLyrics = useMemo(
    () =>
      chooseSmartLyricsStyle({
        track: displayTrack,
        palette,
        bpm,
        lyricsSample: lyrics?.syncedLyrics || lyrics?.plainLyrics || '',
        instrumental: Boolean(lyrics?.instrumental),
      }),
    [displayTrack, palette, bpm, lyrics?.syncedLyrics, lyrics?.plainLyrics, lyrics?.instrumental]
  );

  const effectiveLyricsStyle = manualLyricsStyle ?? smartLyrics.style;
  const effectiveLyricsFont = manualLyricsFont ?? smartLyrics.font;
  const getPlaybackTime = useCallback(() => playerRef.current?.getTime() ?? null, []);

  const cycleLyricsStyle = useCallback((showInMain = true) => {
    const order = VERCI_STYLES.map((s) => s.id);
    let nextManual: LyricsStyle | null;
    if (manualLyricsStyle === null) {
      const smartIdx = order.indexOf(smartLyrics.style);
      nextManual = order[(smartIdx + 1) % order.length];
    } else {
      const curIdx = order.indexOf(manualLyricsStyle);
      const nextIdx = (curIdx + 1) % order.length;
      nextManual = order[nextIdx] === smartLyrics.style ? null : order[nextIdx];
    }
    setManualLyricsStyle(nextManual);
    if (showInMain) {
      if (!albumExpanded) setAlbumExpanded(true);
      if (!settings.lyricsEnabled) updateSettings({ lyricsEnabled: true });
    }

    const label = nextManual
      ? VERCI_STYLE_LABELS[nextManual]
      : `Auto · ${VERCI_STYLE_LABELS[smartLyrics.style]}`;
    setStyleToast(label);
    if (styleToastTimerRef.current !== null) window.clearTimeout(styleToastTimerRef.current);
    styleToastTimerRef.current = window.setTimeout(() => setStyleToast(null), 1700);
  }, [manualLyricsStyle, smartLyrics.style, albumExpanded, settings.lyricsEnabled, updateSettings]);

  const openFloatingLibrary = (tab: LibraryTab) => {
    setLibraryTab(tab);
    setLibraryOpen(true);
    setSettingsOpen(false);
    setVolumeOpen(false);
    if (floating.surface) window.focus();
  };

  useEffect(() => {
    return () => {
      if (styleToastTimerRef.current !== null) window.clearTimeout(styleToastTimerRef.current);
    };
  }, []);

  const effectiveRimSettings: LumnSettings = useMemo(
    () => ({
      ...settings,
      rimStyle: manualRimStyle ?? smartRim.style,
    }),
    [settings, manualRimStyle, smartRim.style]
  );

  return (
    <div
      className={`lumn-shell ${albumExpanded ? 'is-expanded' : ''} ${showLyricsOverlay ? 'has-lyrics-overlay' : ''} ${isVerticalRail ? 'is-vertical-rail' : ''}`}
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
      {/* Full-bleed MirroredArtView backdrop */}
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

      {/* Full-Screen Verci Synced Lyrics Overlay directly over full-screen artwork */}
      <VerciLyricsOverlay
        visible={showLyricsOverlay}
        loading={lyricsLoading}
        lyrics={lyrics}
        track={displayTrack}
        palette={palette}
        style={effectiveLyricsStyle}
        font={effectiveLyricsFont}
        size={settings.lyricsSize}
        matchAlbumColor={settings.lyricsMatchAlbumColor}
        textColor={settings.lyricsTextColor}
        highlightColor={settings.lyricsHighlightColor}
        secondaryColor={settings.lyricsSecondaryColor}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={effectiveDuration}
        syncOffset={settings.lyricsSyncOffset}
        getPlaybackTime={getPlaybackTime}
      />

      {/* Screen-edge WebGL2 Rim.hlsl Overlay with Smart Song-Driven Style */}
      {showRim && (
        <RimOverlay
          settings={effectiveRimSettings}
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

      {styleToast && (
        <div className="style-cycle-toast liquid-glass-pill" role="status" aria-live="polite">
          <Sparkles size={13} />
          <span>{styleToast}</span>
        </div>
      )}

      {/* MacBook Lockscreen Vertical Two-Column Liquid-Glass Control Rail */}
      {isVerticalRail && (
        <aside className="mac-lockscreen-rail" aria-label="Vertical playback controls">
          <div className="mac-rail-col">
            <GlassCircleButton
              size="sm"
              variant="glass"
              onClick={() => scrubBy(-15)}
              title="Back 15 seconds (←)"
              aria-label="Back 15 seconds"
            >
              <RotateCcw size={18} />
              <span className="scrub-badge">15</span>
            </GlassCircleButton>

            <GlassCircleButton
              size="md"
              variant="glass"
              onClick={() => stepTrack(-1)}
              title="Previous track"
              aria-label="Previous track"
            >
              <SkipBack size={20} fill="currentColor" />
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
                <Pause size={25} fill="currentColor" />
              ) : (
                <Play size={25} fill="currentColor" className="play-nudge" />
              )}
            </GlassCircleButton>

            <GlassCircleButton
              size="md"
              variant="glass"
              onClick={() => stepTrack(1)}
              title="Next track"
              aria-label="Next track"
            >
              <SkipForward size={20} fill="currentColor" />
            </GlassCircleButton>

            <GlassCircleButton
              size="sm"
              variant="glass"
              onClick={() => scrubBy(15)}
              title="Forward 15 seconds (→)"
              aria-label="Forward 15 seconds"
            >
              <RotateCw size={18} />
              <span className="scrub-badge">15</span>
            </GlassCircleButton>
          </div>

          <div className="mac-rail-col mac-rail-aux">
            <VerticalVolumePill
              volume={volume}
              muted={muted}
              onChangeVolume={(nextVol) => {
                setMuted(false);
                setVolume(nextVol);
              }}
              onToggleMute={() => setMuted((m) => !m)}
            />

            <GlassCircleButton
              size="md"
              variant="glass"
              className={settings.rimEnabled ? 'mac-rail-solid-active' : ''}
              onClick={() => updateSettings({ rimEnabled: !settings.rimEnabled })}
              title={settings.rimEnabled ? 'Rim Light On — click to toggle' : 'Rim Light Off'}
              aria-label="Toggle rim light"
            >
              <Lightbulb size={20} />
            </GlassCircleButton>

            <GlassCircleButton
              size="sm"
              variant="glass"
              onClick={() => setAlbumExpanded((v) => !v)}
              title={albumExpanded ? 'Compact Dashboard (E)' : 'Full-Bleed Artwork (E)'}
              aria-label={albumExpanded ? 'Exit full-bleed artwork' : 'Expand full-bleed artwork'}
            >
              {albumExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </GlassCircleButton>
          </div>
        </aside>
      )}

      {/* Main Stage */}
      <main
        className={`dashboard-stage ${albumExpanded ? 'is-full-bleed-stage' : ''}`}
        onClick={(e) => {
          if (albumExpanded && e.target === e.currentTarget) {
            setAlbumExpanded(false);
          }
        }}
      >
        <div className={`mac-dashboard ${albumExpanded ? 'is-expanded' : ''}`}>
          {/* Large Commanding Double-Ring Liquid-Glass Album Cover (kept mounted offscreen in full-bleed so motion video stays live) */}
          <button
            type="button"
            className={`mac-art-bezel ${albumExpanded ? 'is-hidden-source' : ''}`}
            onClick={() => setAlbumExpanded(true)}
            title="Expand full-bleed artwork (E)"
            aria-label="Expand full-bleed artwork"
            aria-hidden={albumExpanded}
            tabIndex={albumExpanded ? -1 : 0}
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

          {/* Track Title + Horizontal Controls (when not in Vertical Lockscreen orientation) */}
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
                  <RotateCcw size={18} />
                  <span className="scrub-badge">15</span>
                </GlassCircleButton>

                <GlassCircleButton
                  size="md"
                  variant="glass"
                  onClick={() => stepTrack(-1)}
                  title="Previous track"
                  aria-label="Previous track"
                >
                  <SkipBack size={20} fill="currentColor" />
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
                    <Pause size={25} fill="currentColor" />
                  ) : (
                    <Play size={25} fill="currentColor" className="play-nudge" />
                  )}
                </GlassCircleButton>

                <GlassCircleButton
                  size="md"
                  variant="glass"
                  onClick={() => stepTrack(1)}
                  title="Next track"
                  aria-label="Next track"
                >
                  <SkipForward size={20} fill="currentColor" />
                </GlassCircleButton>

                <GlassCircleButton
                  size="sm"
                  variant="glass"
                  onClick={() => scrubBy(15)}
                  title="Forward 15 seconds (→)"
                  aria-label="Forward 15 seconds"
                >
                  <RotateCw size={18} />
                  <span className="scrub-badge">15</span>
                </GlassCircleButton>
            </div>

            {!albumExpanded && (
              <button
                type="button"
                className="mac-lyrics-pill liquid-glass-pill"
                onClick={() => {
                  setAlbumExpanded(true);
                  updateSettings({ lyricsEnabled: true });
                  setSettingsOpen(false);
                  setVolumeOpen(false);
                }}
              >
                <MessageSquareQuote size={16} />
                <span>Lyrics</span>
              </button>
            )}

            <div className="mac-hover-timeline">
              <span className="mac-time-mini">{formatTime(currentTime)}</span>
              <div className="mac-time-slider">
                <GlassHoverSlider
                  value={Math.min(currentTime, effectiveDuration)}
                  min={0}
                  max={effectiveDuration}
                  step={0.5}
                  ariaLabel="Seek track position"
                  accentColor="rgba(255,255,255,0.9)"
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
      </main>

      {/* Bottom-Center 7-Button Liquid-Glass macOS Dock (button 1 toggles Vertical Lockscreen orientation) */}
      <nav className="mac-bottom-dock" aria-label="Lumn dock controls">
          <GlassCircleButton
            size="sm"
            variant="glass"
            className="mac-orientation-button"
            active={isVerticalRail}
            onClick={toggleOrientation}
            title={
              isVerticalRail
                ? 'Switch to Horizontal Controls (O)'
                : 'Switch to MacBook Lockscreen Vertical Controls (O)'
            }
            aria-label="Toggle control orientation"
          >
            {isVerticalRail ? <Rows3 size={18} /> : <Columns2 size={18} />}
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={Boolean(manualLyricsStyle)}
            onClick={() => cycleLyricsStyle()}
            title={`Switch Lyrics Style (${manualLyricsStyle ? VERCI_STYLE_LABELS[manualLyricsStyle] : `Auto: ${VERCI_STYLE_LABELS[smartLyrics.style]}`})`}
            aria-label="Change lyrics style"
          >
            <Sparkles size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={settings.rimEnabled}
            onClick={() => updateSettings({ rimEnabled: !settings.rimEnabled })}
            title={settings.rimEnabled ? 'Turn Rim Glow Off' : 'Turn Rim Glow On'}
            aria-label={settings.rimEnabled ? 'Turn Rim Glow Off' : 'Turn Rim Glow On'}
          >
            <Lightbulb size={18} />
          </GlassCircleButton>

          <button
            type="button"
            data-settings-trigger="true"
            className={`mac-settings-pill liquid-glass-pill ${settingsOpen ? 'is-active' : ''}`}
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
            active={libraryOpen && libraryTab !== 'queue'}
            onClick={() => {
              if (libraryOpen && libraryTab === 'queue') setLibraryTab('home');
              else setLibraryOpen((v) => !v);
              setVolumeOpen(false);
            }}
            title="YouTube Music Library (M)"
            aria-label="YouTube Music Library"
          >
            <ListMusic size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={libraryOpen && libraryTab === 'queue'}
            onClick={() => {
              if (libraryOpen && libraryTab === 'queue') setLibraryOpen(false);
              else openFloatingLibrary('queue');
            }}
            title="Playback queue"
            aria-label="Open playback queue"
          >
            <ListOrdered size={18} />
          </GlassCircleButton>

          <div className="mac-volume-anchor">
            {volumeOpen && (
              <div className="mac-volume-popover liquid-glass" role="dialog" aria-label="Volume">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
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
              {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </GlassCircleButton>
          </div>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={floating.open}
            onClick={() => void floating.toggle()}
            title="Floating overlay (Alt+Shift+O)"
            aria-label="Toggle floating player overlay"
            aria-pressed={floating.open}
          >
            <PictureInPicture2 size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={albumExpanded}
            onClick={() => setAlbumExpanded((v) => !v)}
            title={albumExpanded ? 'Compact Dashboard (E)' : 'Full-Bleed Artwork (E)'}
            aria-label={albumExpanded ? 'Exit full-bleed artwork' : 'Expand full-bleed artwork'}
          >
            {albumExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </GlassCircleButton>
        </nav>

      {/* Narrow Vertical Apple Liquid-Glass Settings Popover */}
      <MacSettingsPopover
        open={settingsOpen}
        settings={effectiveRimSettings}
        smartRim={smartRim}
        manualRimStyle={manualRimStyle}
        smartLyrics={smartLyrics}
        manualLyricsStyle={manualLyricsStyle}
        manualLyricsFont={manualLyricsFont}
        paletteBalance={palette.balance}
        audioSyncActive={audioSyncActive}
        audioSyncError={audioSyncError}
        bpm={bpm}
        hasMotionVideo={hasMotionVideo}
        onChange={updateSettings}
        onSelectRimStyle={(choice) => setManualRimStyle(choice === 'auto' ? null : choice)}
        onSelectLyricsStyle={(choice) => setManualLyricsStyle(choice === 'auto' ? null : choice)}
        onSelectLyricsFont={(choice) => setManualLyricsFont(choice === 'auto' ? null : choice)}
        onToggleAudioSync={handleToggleAudioSync}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Sleek Embedded YouTube Music Liquid-Glass Sheet */}
      <LibraryPanel
        open={libraryOpen}
        tab={libraryTab}
        onTabChange={setLibraryTab}
        auth={auth}
        currentTrack={displayTrack}
        isPlaying={isPlaying}
        queue={queue}
        history={history}
        radioSuggestions={radioSuggestions}
        radioLoading={radioLoading}
        demoTracks={DEMO_TRACKS}
        autoplayEnabled={settings.autoplayEnabled}
        shuffleEnabled={shuffleEnabled}
        repeatMode={repeatMode}
        onSelectTrack={handleSelectTrack}
        onPlayNext={handlePlayNext}
        onAddToQueue={handleAddToQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        onClearUpcoming={handleClearUpcoming}
        onStartRadio={handleStartRadio}
        onToggleAutoplay={() => updateSettings({ autoplayEnabled: !settings.autoplayEnabled })}
        onToggleShuffle={() => setShuffleEnabled((v) => !v)}
        onCycleRepeat={() =>
          setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
        }
        onLogout={handleLogout}
        onClose={() => setLibraryOpen(false)}
      />

      {floating.open && (
        <FloatingPlayer
          mode={floating.mode}
          surface={floating.surface}
          track={displayTrack}
          artworkUrl={proxiedArtwork}
          playing={isPlaying}
          lyricsStyle={VERCI_STYLE_LABELS[effectiveLyricsStyle]}
          onPlayPause={togglePlay}
          onPrevious={() => stepTrack(-1)}
          onNext={() => stepTrack(1)}
          onLibrary={() => openFloatingLibrary('home')}
          onQueue={() => openFloatingLibrary('queue')}
          onLyricsStyle={() => cycleLyricsStyle(false)}
          onToggleMode={floating.toggleMode}
          onClose={floating.close}
          lyrics={
            <VerciLyricsOverlay
              visible
              compact
              loading={lyricsLoading}
              lyrics={lyrics}
              track={displayTrack}
              palette={palette}
              style={effectiveLyricsStyle}
              font={effectiveLyricsFont}
              size={1}
              matchAlbumColor={settings.lyricsMatchAlbumColor}
              textColor={settings.lyricsTextColor}
              highlightColor={settings.lyricsHighlightColor}
              secondaryColor={settings.lyricsSecondaryColor}
              isPlaying={isPlaying}
              currentTime={currentTime}
              duration={effectiveDuration}
              syncOffset={settings.lyricsSyncOffset}
              getPlaybackTime={getPlaybackTime}
            />
          }
        />
      )}
    </div>
  );
}
