import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Columns2,
  Disc3,
  Images,
  ListMusic,
  MicVocal,
  MessageSquareQuote,
  Orbit,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Rows3,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type ArtworkCandidate,
  type BackdropStyle,
  type CatalogArtwork,
  type LumnSettings,
  type LyricsFont,
  type LyricsResult,
  type LyricsStyle,
  type MultiAuthStatus,
  type MusicProvider,
  type RepeatMode,
  type RimPalette,
  type RimStyle,
  type Track,
} from './types';
import { desktop, focusMain, type UpdateStatus } from './desktop';
import { RimOverlay } from './components/RimOverlay';
import { ScreenRim } from './components/ScreenRim';
import { MirroredArtBackdrop } from './components/MirroredArtBackdrop';
import { MotionArtworkView } from './components/MotionArtworkView';
import { VerciLyricsOverlay } from './components/VerciLyricsOverlay';
import { LibraryPanel, type LibraryTab } from './components/LibraryPanel';
import { FloatingPlayer, useFloatingPlayer } from './components/FloatingPlayer';
import { MacSettingsPopover } from './components/MacSettingsPopover';
import { UpdatePrompt } from './components/UpdatePrompt';
import { GlassCircleButton } from './components/glass/GlassCircleButton';
import { GlassHoverSlider } from './components/glass/GlassHoverSlider';
import { VerticalVolumePill } from './components/glass/VerticalVolumePill';
import { YouTubePlayer, type PlayerHandle } from './player/YouTubePlayer';
import { SpotifyConnectPlayer } from './player/SpotifyConnectPlayer';
import { FALLBACK_PALETTE, extractPaletteFromImageUrl, rgbToHex } from './rim/dominantColors';
import { chooseSmartRimStyle, RIM_STYLE_LABELS } from './rim/smartRimStyle';
import {
  BACKDROP_STYLE_LABELS,
  BACKDROP_STYLE_ORDER,
  chooseSmartBackdropStyle,
} from './backdrop/smartBackdropStyle';
import { deduplicateArtworksVisually } from './backdrop/artworkDedupe';
import {
  chooseSmartLyricsFont,
  chooseSmartLyricsStyle,
  FUTURE_LYRICS_STYLES,
  toFutureLyricsStyle,
  VERCI_STYLES,
  VERCI_STYLE_LABELS,
} from './lyrics/verciCatalog';
import { parseLrc } from './lyrics/lrcParser';
import { BeatDetector } from './audio/beatDetector';

const RIM_STYLE_ORDER: RimStyle[] = [
  'ambient',
  'orbit',
  'dual_orbit',
  'pulse',
  'sides',
  'wave',
  'aurora',
  'prism',
  'corners',
  'horizon',
];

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

function loadSettings(): LumnSettings {
  try {
    const raw =
      localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('lumn-ytmusic-settings-v3');
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LumnSettings>;
    // Never restore manual rimStyle or backdropStyle overrides across reloads
    const rest = { ...parsed };
    delete rest.rimStyle;
    delete rest.backdropStyle;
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

const EMPTY_AUTH: MultiAuthStatus = {
  ytmusic: { configured: false, authenticated: false, user: null },
  spotify: { configured: false, authenticated: false, user: null },
};

export function App() {
  const [settings, setSettings] = useState<LumnSettings>(loadSettings);
  const [auth, setAuth] = useState<MultiAuthStatus>(EMPTY_AUTH);
  const [authBanner, setAuthBanner] = useState<string | null>(null);
  const [spotifyDeviceName, setSpotifyDeviceName] = useState<string | null>(null);
  const [spotifyPlaybackMode, setSpotifyPlaybackMode] = useState<'connect' | 'fallback'>('connect');
  const [resolvedSpotifyVideoId, setResolvedSpotifyVideoId] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' });
  const [updateDismissed, setUpdateDismissed] = useState(false);

  const [history, setHistory] = useState<Track[]>(loadHistory);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(() => history[0] ?? null);
  const [queue, setQueue] = useState<Track[]>(() => (history[0] ? [history[0]] : []));
  const [autoPlay, setAutoPlay] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [radioSuggestions, setRadioSuggestions] = useState<Track[]>([]);
  const [radioLoading, setRadioLoading] = useState(false);
  const [shufflePool, setShufflePool] = useState<Track[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() => history[0]?.duration ?? 0);
  const [volume, setVolume] = useState(80);
  const [muted, setMuted] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const [catalogArt, setCatalogArt] = useState<CatalogArtwork | null>(null);
  const [distinctArtworks, setDistinctArtworks] = useState<ArtworkCandidate[] | null>(null);
  const [artworkIndex, setArtworkIndex] = useState(0);
  const [hasMotionVideo, setHasMotionVideo] = useState(false);
  const [palette, setPalette] = useState<RimPalette>(FALLBACK_PALETTE);

  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Ephemeral manual overrides (never saved to localStorage; reset on song change)
  const [manualRimStyle, setManualRimStyle] = useState<RimStyle | null>(null);
  const [manualBackdropStyle, setManualBackdropStyle] = useState<BackdropStyle | null>(null);
  const [pickedLyricsStyle, setManualLyricsStyle] = useState<LyricsStyle | null>(null);
  const [manualLyricsFont, setManualLyricsFont] = useState<LyricsFont | null>(null);

  // macOS Lumn UI surfaces
  const [albumExpanded, setAlbumExpanded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('home');
  const openLibrary = useCallback((tab: LibraryTab) => {
    setLibraryTab(tab);
    setLibraryOpen(true);
    setSettingsOpen(false);
  }, []);
  const openQueue = useCallback(() => openLibrary('queue'), [openLibrary]);
  const toggleLibrary = useCallback(() => {
    if (libraryOpen) setLibraryOpen(false);
    else openQueue();
  }, [libraryOpen, openQueue]);
  const floating = useFloatingPlayer(openQueue);
  const [mainHidden, setMainHidden] = useState(false);
  useEffect(() => desktop?.onMainHidden(setMainHidden), []);
  const [styleToast, setStyleToast] = useState<string | null>(null);
  const styleToastTimerRef = useRef<number | null>(null);

  const beatDetector = useMemo(() => new BeatDetector(), []);
  const [audioSyncActive, setAudioSyncActive] = useState(false);
  const [audioSyncError, setAudioSyncError] = useState<string | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);

  const ytPlayerRef = useRef<PlayerHandle | null>(null);
  const spotifyPlayerRef = useRef<PlayerHandle | null>(null);
  const motionVideoRef = useRef<HTMLVideoElement | null>(null);
  const bloomRef = useRef<number>(0);
  const lyricsFetchedTrackRef = useRef<string | null>(null);
  const lyricsFetchedDurationRef = useRef<number>(0);
  const hasSyncedLyricsRef = useRef<boolean>(false);
  const lyricsTrackDurationRef = useRef<number | null>(null);
  const playedShuffleIdsRef = useRef<string[]>(history[0] ? [history[0].id] : []);

  const isSpotifyTrack = currentTrack?.provider === 'spotify';
  const useSpotifyConnect = Boolean(
    isSpotifyTrack && auth.spotify.authenticated && spotifyPlaybackMode === 'connect'
  );
  const activeYouTubeVideoId = !currentTrack
    ? null
    : isSpotifyTrack
      ? useSpotifyConnect
        ? null
        : (currentTrack.playbackVideoId ?? resolvedSpotifyVideoId)
      : currentTrack.id;

  const getActivePlayer = useCallback(
    (): PlayerHandle | null => (useSpotifyConnect ? spotifyPlayerRef.current : ytPlayerRef.current),
    [useSpotifyConnect]
  );

  const refreshAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      if (!res.ok) return;
      const data = (await res.json()) as MultiAuthStatus;
      if (data.ytmusic && data.spotify) setAuth(data);
    } catch {
      // Offline / BFF not started yet
    }
  }, []);

  useEffect(() => {
    try {
      const toPersist = { ...settings } as Partial<LumnSettings>;
      delete toPersist.rimStyle;
      delete toPersist.backdropStyle;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(toPersist));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  // Reset ephemeral manual style & artwork overrides whenever the song changes
  useEffect(() => {
    setManualRimStyle(null);
    setManualBackdropStyle(null);
    setManualLyricsStyle(null);
    setManualLyricsFont(null);
    setArtworkIndex(0);
    if (currentTrack?.id) {
      playedShuffleIdsRef.current = [
        currentTrack.id,
        ...playedShuffleIdsRef.current.filter((id) => id !== currentTrack.id),
      ].slice(0, 45);
    }
  }, [currentTrack?.id]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('auth_error');
    const ok = params.get('auth');
    const providerParam = params.get('provider');
    if (err) {
      const label = providerParam === 'spotify' ? 'Spotify' : 'Google';
      setAuthBanner(`${label} OAuth error: ${err}`);
      window.history.replaceState({}, '', '/');
    } else if (ok === 'ok') {
      if (providerParam === 'spotify' || providerParam === 'ytmusic') {
        setSettings((prev) => ({ ...prev, musicProvider: providerParam }));
      }
      setLibraryOpen(true);
      window.history.replaceState({}, '', '/');
    }

    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  // Listen for desktop (.exe) system-browser OAuth handoff and auto-update status events
  useEffect(() => {
    if (!desktop) return;
    const offAuth = desktop.onAuthHandoff(({ token, provider }) => {
      void fetch(`/api/auth/finish?mode=json&token=${encodeURIComponent(token)}`, {
        headers: { Accept: 'application/json' },
      })
        .then((r) => r.json())
        .then(async (res: { ok?: boolean }) => {
          if (res.ok) {
            await refreshAuthStatus();
            setSettings((prev) => ({ ...prev, musicProvider: provider }));
            setLibraryOpen(true);
            setStyleToast(provider === 'spotify' ? 'Spotify connected' : 'YouTube Music connected');
            if (styleToastTimerRef.current !== null) window.clearTimeout(styleToastTimerRef.current);
            styleToastTimerRef.current = window.setTimeout(() => setStyleToast(null), 2200);
          }
        })
        .catch(() => {
          setAuthBanner('Could not complete desktop sign-in handoff.');
        });
    });

    const offUpdate = desktop.onUpdateStatus((next) => {
      setUpdateStatus(next);
      if (next.state === 'available' || next.state === 'downloaded') {
        setUpdateDismissed(false);
      }
    });

    return () => {
      offAuth();
      offUpdate();
    };
  }, [refreshAuthStatus]);

  // Resolve in-app audio stream automatically whenever a Spotify track runs in fallback mode
  useEffect(() => {
    if (!currentTrack || currentTrack.provider !== 'spotify' || useSpotifyConnect) {
      setResolvedSpotifyVideoId(null);
      return;
    }
    if (currentTrack.playbackVideoId) {
      setResolvedSpotifyVideoId(currentTrack.playbackVideoId);
      return;
    }
    let active = true;
    setResolvedSpotifyVideoId(null);
    const q = new URLSearchParams({
      title: currentTrack.title,
      artist: currentTrack.artist,
      duration: String(currentTrack.duration || 0),
    });
    fetch(`/api/spotify/resolve-audio?${q.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { videoId?: string } | null) => {
        if (!active) return;
        if (d?.videoId) {
          setResolvedSpotifyVideoId(d.videoId);
        } else {
          setPlayerError('Could not find an in-app audio match. Open Spotify for Spotify Connect.');
        }
      })
      .catch(() => {
        if (active) setPlayerError('Audio fallback unavailable for this Spotify track.');
      });
    return () => {
      active = false;
    };
  }, [currentTrack, useSpotifyConnect]);

  // Pause the inactive playback engine whenever switching between YouTube IFrame and Spotify Connect
  useEffect(() => {
    if (useSpotifyConnect) {
      ytPlayerRef.current?.pause();
    } else {
      spotifyPlayerRef.current?.pause();
    }
  }, [useSpotifyConnect]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => () => beatDetector.stop(), [beatDetector]);

  useEffect(() => {
    if (!currentTrack) {
      setCatalogArt(null);
      setHasMotionVideo(false);
      return;
    }
    let active = true;
    setCatalogArt(null);
    setHasMotionVideo(false);
    const q = new URLSearchParams({
      track: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      v: currentTrack.id,
      ytArt: currentTrack.artworkUrl,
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
  }, [currentTrack]);

  const rawArtworkCandidates: ArtworkCandidate[] = useMemo(() => {
    if (!currentTrack) return [];
    const base: ArtworkCandidate[] =
      catalogArt?.artworks && catalogArt.artworks.length > 0
        ? [...catalogArt.artworks]
        : currentTrack.artworkUrl
          ? [{ url: currentTrack.artworkUrl, source: 'ytmusic', label: 'YouTube Music' }]
          : [];
    if (currentTrack.preferArtwork && currentTrack.artworkUrl) {
      const idx = base.findIndex((c) => c.url === currentTrack.artworkUrl);
      if (idx > 0) {
        const [picked] = base.splice(idx, 1);
        base.unshift(picked);
      } else if (idx < 0) {
        base.unshift({ url: currentTrack.artworkUrl, source: 'ytmusic', label: 'YouTube Music' });
      }
    }
    return base;
  }, [currentTrack, catalogArt]);

  // Collapse visually identical covers across sites in the background using tiny thumbnails
  useEffect(() => {
    setDistinctArtworks(null);
    if (rawArtworkCandidates.length <= 1) return;

    const controller = new AbortController();
    void deduplicateArtworksVisually(rawArtworkCandidates, controller.signal).then((deduped) => {
      if (controller.signal.aborted) return;
      setDistinctArtworks(deduped);
      setArtworkIndex((prevIdx) => {
        if (prevIdx <= 0) return 0;
        const prevUrl = rawArtworkCandidates[prevIdx % rawArtworkCandidates.length]?.url;
        const keptIdx = prevUrl ? deduped.findIndex((c) => c.url === prevUrl) : -1;
        return keptIdx >= 0 ? keptIdx : 0;
      });
    });
    return () => controller.abort();
  }, [rawArtworkCandidates]);

  const artworkCandidates = distinctArtworks ?? rawArtworkCandidates;

  const safeArtworkIndex =
    artworkCandidates.length > 0 ? artworkIndex % artworkCandidates.length : 0;
  const activeArtwork = artworkCandidates[safeArtworkIndex] ?? null;
  const bestArtworkSource = activeArtwork?.url || currentTrack?.artworkUrl || '';
  const allowMotionForActiveArtwork =
    Boolean(catalogArt?.motionUrl) && (safeArtworkIndex === 0 || activeArtwork?.source === 'apple');
  const proxiedArtwork = bestArtworkSource
    ? `/api/artwork?url=${encodeURIComponent(bestArtworkSource)}`
    : '';
  const effectiveAlbum = currentTrack
    ? currentTrack.album &&
      currentTrack.album !== 'YouTube Music' &&
      currentTrack.album !== 'Liked Music'
      ? currentTrack.album
      : catalogArt?.albumName || currentTrack.album
    : '';

  useEffect(() => {
    if (!proxiedArtwork) {
      setPalette(FALLBACK_PALETTE);
      return;
    }
    let active = true;
    extractPaletteFromImageUrl(proxiedArtwork).then((next) => {
      if (active) setPalette(next);
    });
    return () => {
      active = false;
    };
  }, [proxiedArtwork]);

  const lyricsDurationHint = currentTrack
    ? currentTrack.duration > 0
      ? Math.round(currentTrack.duration)
      : duration >= 10
        ? Math.round(duration)
        : 0
    : 0;

  useEffect(() => {
    if (!currentTrack) {
      lyricsFetchedTrackRef.current = null;
      lyricsFetchedDurationRef.current = 0;
      hasSyncedLyricsRef.current = false;
      lyricsTrackDurationRef.current = null;
      setLyrics(null);
      setLyricsLoading(false);
      return;
    }
    const isNewTrack = lyricsFetchedTrackRef.current !== currentTrack.id;
    const fetchedWithZeroDuration =
      !isNewTrack &&
      lyricsFetchedDurationRef.current === 0 &&
      lyricsDurationHint >= 10;
    const fetchedDurationMismatched =
      fetchedWithZeroDuration &&
      (lyricsTrackDurationRef.current === null ||
        Math.abs(lyricsTrackDurationRef.current - lyricsDurationHint) > 2.5);

    if (!isNewTrack && hasSyncedLyricsRef.current && !fetchedDurationMismatched) return;
    if (!isNewTrack && !fetchedWithZeroDuration && lyricsFetchedDurationRef.current === lyricsDurationHint) {
      return;
    }

    let active = true;
    lyricsFetchedTrackRef.current = currentTrack.id;
    lyricsFetchedDurationRef.current = lyricsDurationHint;
    if (isNewTrack) {
      hasSyncedLyricsRef.current = false;
      lyricsTrackDurationRef.current = null;
      setLyricsLoading(true);
      setLyrics(null);
    }

    const q = new URLSearchParams({
      track: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album,
      duration: String(lyricsDurationHint || 0),
    });
    fetch(`/api/lyrics?${q.toString()}`)
      .then((r) => r.json())
      .then((d: LyricsResult) => {
        if (!active) return;
        if (d.syncedLyrics) hasSyncedLyricsRef.current = true;
        lyricsTrackDurationRef.current = typeof d.trackDuration === 'number' ? d.trackDuration : null;
        setLyrics(d);
      })
      .catch(() => {
        if (active && isNewTrack) {
          setLyrics({ syncedLyrics: null, plainLyrics: null, instrumental: false });
        }
      })
      .finally(() => {
        if (active) setLyricsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    currentTrack,
    lyricsDurationHint,
  ]);

  const updateSettings = useCallback((patch: Partial<LumnSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleOrientation = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      controlOrientation: prev.controlOrientation === 'horizontal' ? 'vertical' : 'horizontal',
    }));
  }, []);

  // Persist recent Listen Again history
  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

  // Fetch live radio suggestions whenever active track changes
  useEffect(() => {
    if (!currentTrack) {
      setRadioSuggestions([]);
      setRadioLoading(false);
      return;
    }
    let active = true;
    setRadioLoading(true);
    const useSpotifyApi = currentTrack.provider === 'spotify' && auth.spotify.authenticated;
    const q = new URLSearchParams({
      v: currentTrack.id,
      title: currentTrack.title,
      artist: currentTrack.artist,
      exclude: currentTrack.id,
    });
    const endpoint = useSpotifyApi ? '/api/spotify/suggestions' : '/api/ytmusic/suggestions';
    fetch(`${endpoint}?${q.toString()}`)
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
  }, [currentTrack, auth.spotify.authenticated]);

  // Pre-fetch related shuffle tracks when Shuffle is enabled
  useEffect(() => {
    if (!currentTrack || !shuffleEnabled) {
      if (!shuffleEnabled) setShufflePool([]);
      return;
    }
    let active = true;
    const useSpotifyApi = currentTrack.provider === 'spotify' && auth.spotify.authenticated;
    const q = new URLSearchParams({
      v: currentTrack.id,
      title: currentTrack.title,
      artist: currentTrack.artist,
      exclude: playedShuffleIdsRef.current.slice(0, 40).join(','),
    });
    const endpoint = useSpotifyApi ? '/api/spotify/suggestions' : '/api/ytmusic/shuffle';
    fetch(`${endpoint}?${q.toString()}`)
      .then((r) => r.json())
      .then((d: { tracks?: Track[] }) => {
        if (!active) return;
        const incoming = Array.isArray(d.tracks) ? d.tracks : [];
        if (incoming.length > 0) setShufflePool(incoming);
      })
      .catch(() => {
        // Keep existing shuffle pool on transient network error
      });
    return () => {
      active = false;
    };
  }, [currentTrack, shuffleEnabled, auth.spotify.authenticated]);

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
      if (track.provider === 'spotify') {
        setSpotifyPlaybackMode(
          auth.spotify.authenticated && auth.spotify.user?.product !== 'free'
            ? 'connect'
            : 'fallback'
        );
      }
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
    [recordHistory, auth.spotify.authenticated, auth.spotify.user?.product]
  );

  const handlePlayNext = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        const filtered = prev.filter((t) => t.id !== track.id);
        const curIdx = currentTrack ? filtered.findIndex((t) => t.id === currentTrack.id) : -1;
        const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
        return [...filtered.slice(0, insertAt), track, ...filtered.slice(insertAt)];
      });
      showNotice(`Up next · ${track.title}`);
    },
    [currentTrack, showNotice]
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
      if (!currentTrack) return [];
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
        const useSpotifyApi = seed.provider === 'spotify' && auth.spotify.authenticated;
        const q = new URLSearchParams({
          v: seed.id,
          title: seed.title,
          artist: seed.artist,
          exclude: seed.id,
        });
        const endpoint = useSpotifyApi ? '/api/spotify/suggestions' : '/api/ytmusic/suggestions';
        const res = await fetch(`${endpoint}?${q.toString()}`);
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
    [handleSelectTrack, showNotice, auth.spotify.authenticated]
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

  const advanceToShuffledRelatedTrack = useCallback(async () => {
    if (!currentTrack) return false;
    const recentSet = new Set(playedShuffleIdsRef.current);
    const curArtist = currentTrack.artist.split(/[,&]/)[0].trim().toLowerCase();

    const pickBest = (pool: Track[]): Track | null => {
      const fresh = pool.filter((t) => t.id !== currentTrack.id && !recentSet.has(t.id));
      if (fresh.length === 0) return null;
      const diffArtist = fresh.find(
        (t) => t.artist.split(/[,&]/)[0].trim().toLowerCase() !== curArtist
      );
      return diffArtist ?? fresh[0];
    };

    // Prefer fresh YouTube Music Related shuffle pool, then radio suggestions, then unplayed queue
    let chosen = pickBest(shufflePool) ?? pickBest(radioSuggestions) ?? pickBest(queue);

    if (!chosen) {
      try {
        const q = new URLSearchParams({
          v: currentTrack.id,
          title: currentTrack.title,
          artist: currentTrack.artist,
          exclude: playedShuffleIdsRef.current.slice(0, 40).join(','),
        });
        const res = await fetch(`/api/ytmusic/shuffle?${q.toString()}`);
        const data = (await res.json()) as { tracks?: Track[] };
        const freshList = (data.tracks || []).filter((t) => t.id !== currentTrack.id);
        if (freshList.length > 0) {
          chosen = freshList[0];
          setShufflePool(freshList.slice(1));
        }
      } catch {
        // Fall back to any non-current queue track below
      }
    } else {
      setShufflePool((prev) => prev.filter((t) => t.id !== chosen!.id));
    }

    if (!chosen) {
      const fallback = queue.filter((t) => t.id !== currentTrack.id);
      if (fallback.length === 0) return false;
      chosen = fallback[Math.floor(Math.random() * fallback.length)];
    }

    const nextQueue = queue.some((t) => t.id === chosen!.id)
      ? queue
      : (() => {
          const idx = queue.findIndex((t) => t.id === currentTrack.id);
          const insertAt = idx >= 0 ? idx + 1 : queue.length;
          return [...queue.slice(0, insertAt), chosen!, ...queue.slice(insertAt)];
        })();

    handleSelectTrack(chosen, nextQueue);
    showNotice(`Shuffle · ${chosen.title}`);
    return true;
  }, [currentTrack, shufflePool, radioSuggestions, queue, handleSelectTrack, showNotice]);

  const stepTrack = useCallback(
    (delta: number) => {
      if (!currentTrack || queue.length === 0) return;
      const idx = queue.findIndex((t) => t.id === currentTrack.id);

      if (delta > 0 && shuffleEnabled) {
        void advanceToShuffledRelatedTrack();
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
      currentTrack,
      shuffleEnabled,
      settings.autoplayEnabled,
      advanceToShuffledRelatedTrack,
      advanceToAutoplayTrack,
      handleSelectTrack,
    ]
  );

  const handleTrackEnded = useCallback(() => {
    if (!currentTrack) return;
    if (repeatMode === 'one') {
      getActivePlayer()?.seekTo(0);
      getActivePlayer()?.play();
      setCurrentTime(0);
      return;
    }

    if (shuffleEnabled) {
      void advanceToShuffledRelatedTrack();
      return;
    }

    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (idx >= 0 && idx + 1 < queue.length) {
      handleSelectTrack(queue[idx + 1], queue);
      return;
    }

    // End of queue: pull fresh recommendations when Autoplay is ON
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
    currentTrack,
    settings.autoplayEnabled,
    advanceToShuffledRelatedTrack,
    advanceToAutoplayTrack,
    handleSelectTrack,
    getActivePlayer,
  ]);

  const togglePlay = useCallback(() => {
    if (!currentTrack) {
      openLibrary('home');
      return;
    }
    setPlayerError(null);
    if (isPlaying) {
      getActivePlayer()?.pause();
    } else {
      getActivePlayer()?.play();
    }
  }, [currentTrack, isPlaying, openLibrary, getActivePlayer]);

  const scrubBy = useCallback(
    (deltaSec: number) => {
      const target = Math.max(0, Math.min(duration || 9999, currentTime + deltaSec));
      getActivePlayer()?.seekTo(target);
      setCurrentTime(target);
    },
    [currentTime, duration, getActivePlayer]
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

  const desktopAutoSyncAttemptedRef = useRef(false);

  const handleToggleAudioSync = useCallback(async () => {
    setAudioSyncError(null);
    if (beatDetector.isActive) {
      beatDetector.stop();
      setAudioSyncActive(false);
      setBpm(null);
      return;
    }
    try {
      await beatDetector.startTabAudioCapture(() => {
        setAudioSyncActive(false);
        setBpm(null);
      });
      setAudioSyncActive(true);
      updateSettings({ animationMode: 'music_sync' });
    } catch (err) {
      setAudioSyncActive(false);
      setAudioSyncError(err instanceof Error ? err.message : 'Audio capture was cancelled.');
    }
  }, [beatDetector, updateSettings]);

  // In the Electron desktop shell, system audio loopback is granted silently without a picker
  useEffect(() => {
    if (
      !desktop ||
      !isPlaying ||
      settings.animationMode !== 'music_sync' ||
      beatDetector.isActive ||
      desktopAutoSyncAttemptedRef.current
    ) {
      return;
    }
    desktopAutoSyncAttemptedRef.current = true;
    void beatDetector
      .startTabAudioCapture(() => {
        setAudioSyncActive(false);
        setBpm(null);
      })
      .then(() => {
        setAudioSyncActive(true);
      })
      .catch(() => {
        // Fall back gracefully to song-clock synced pulse if loopback is unavailable
      });
  }, [isPlaying, settings.animationMode, beatDetector]);

  const handleSelectProvider = useCallback(
    (provider: MusicProvider) => {
      updateSettings({ musicProvider: provider });
      showNotice(provider === 'spotify' ? 'Player · Spotify' : 'Player · YouTube Music');
    },
    [updateSettings, showNotice]
  );

  const handleConnectProvider = useCallback(
    (provider: MusicProvider) => {
      if (desktop) {
        desktop.openAuthLogin(provider);
        showNotice(`Opening browser for ${provider === 'spotify' ? 'Spotify' : 'YouTube Music'}…`);
        return;
      }
      window.location.assign(
        provider === 'spotify' ? '/api/auth/spotify/login' : '/api/auth/ytmusic/login'
      );
    },
    [showNotice]
  );

  const handleDisconnectProvider = useCallback(
    async (provider: MusicProvider) => {
      await fetch(provider === 'spotify' ? '/api/auth/spotify/logout' : '/api/auth/ytmusic/logout', {
        method: 'POST',
      });
      setAuth((prev) => ({
        ...prev,
        [provider]: { ...prev[provider], authenticated: false, user: null },
      }));
      if (provider === 'spotify') {
        setSpotifyDeviceName(null);
        setSpotifyPlaybackMode('fallback');
      }
      showNotice(`Signed out of ${provider === 'spotify' ? 'Spotify' : 'YouTube Music'}`);
    },
    [showNotice]
  );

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

  const effectiveDuration = duration || currentTrack?.duration || 1;
  const showScreenRim = settings.rimEnabled && floating.open && mainHidden;
  const showRim = !showScreenRim && settings.rimEnabled && (!isFullscreen || settings.showOverFullscreen);
  const showLyricsOverlay = Boolean(currentTrack) && albumExpanded && settings.lyricsEnabled;
  const backdropVisible = Boolean(currentTrack) && albumExpanded;
  const backdropDim = showLyricsOverlay ? 0.24 : 0.04;
  const isVerticalRail = settings.controlOrientation === 'vertical';

  const displayTrack: Track | null = useMemo(
    () => (currentTrack ? { ...currentTrack, album: effectiveAlbum } : null),
    [currentTrack, effectiveAlbum]
  );

  // Smartly choose rim style from song tempo, energy cues, and artwork palette
  const smartRim = useMemo(
    () =>
      displayTrack
        ? chooseSmartRimStyle({
            track: displayTrack,
            palette,
            bpm,
            instrumental: Boolean(lyrics?.instrumental),
          })
        : { style: 'ambient' as RimStyle, reason: 'Calm ambient glow' },
    [displayTrack, palette, bpm, lyrics?.instrumental]
  );

  // Smartly auto-pick Verci lyrics style across all 13 Mac & Windows styles
  const pickedSmartLyrics = useMemo(
    () =>
      displayTrack
        ? chooseSmartLyricsStyle({
            track: displayTrack,
            palette,
            bpm,
            lyricsSample: lyrics?.syncedLyrics || lyrics?.plainLyrics || '',
            instrumental: Boolean(lyrics?.instrumental),
          })
        : { style: 'ship' as LyricsStyle, font: 'sf_pro' as LyricsFont, reason: 'Ready for lyrics' },
    [displayTrack, palette, bpm, lyrics?.syncedLyrics, lyrics?.plainLyrics, lyrics?.instrumental]
  );

  // Future lyrics only works in some styles. Swap the others here, without changing what the
  // user picked, so their style comes back when they turn it off.
  const { futureLyrics } = settings;
  const manualLyricsStyle =
    pickedLyricsStyle && futureLyrics ? toFutureLyricsStyle(pickedLyricsStyle) : pickedLyricsStyle;
  const smartLyrics = useMemo(() => {
    const style = toFutureLyricsStyle(pickedSmartLyrics.style);
    if (!futureLyrics || !displayTrack || style === pickedSmartLyrics.style) return pickedSmartLyrics;
    return {
      style,
      font: chooseSmartLyricsFont(style, displayTrack, palette, bpm),
      reason: 'Closest style with future lyrics',
    };
  }, [futureLyrics, pickedSmartLyrics, displayTrack, palette, bpm]);

  // Smartly auto-pick studio Artwork FX from song cues, tempo, palette, and motion video state
  const activeHasMotionVideo = hasMotionVideo && allowMotionForActiveArtwork;
  const smartBackdrop = useMemo(
    () =>
      displayTrack
        ? chooseSmartBackdropStyle({
            track: displayTrack,
            palette,
            bpm,
            instrumental: Boolean(lyrics?.instrumental),
            hasMotionVideo: activeHasMotionVideo,
          })
        : { style: 'liquid_wave' as BackdropStyle, reason: 'Balanced studio liquid motion' },
    [displayTrack, palette, bpm, lyrics?.instrumental, activeHasMotionVideo]
  );

  const lyricCueTimes = useMemo(() => {
    if (!lyrics?.syncedLyrics) return [] as number[];
    return parseLrc(lyrics.syncedLyrics)
      .filter((l) => l.text.trim().length > 0)
      .map((l) => l.time);
  }, [lyrics?.syncedLyrics]);

  const estimatedTrackBpm = useMemo(() => {
    if (bpm !== null && bpm >= 55 && bpm <= 220) return bpm;
    if (lyricCueTimes.length >= 6) {
      const gaps: number[] = [];
      for (let i = 1; i < lyricCueTimes.length; i++) {
        const g = lyricCueTimes[i] - lyricCueTimes[i - 1];
        if (g >= 1.2 && g <= 6.0) gaps.push(g);
      }
      if (gaps.length >= 4) {
        gaps.sort((a, b) => a - b);
        const medianGap = gaps[Math.floor(gaps.length / 2)];
        // Typical 4-beat or 8-beat phrase duration mapped cleanly into 82..142 BPM
        let derived = Math.round((4 * 60) / medianGap);
        while (derived > 144) derived = Math.round(derived / 2);
        while (derived < 78) derived = Math.round(derived * 2);
        return Math.max(78, Math.min(144, derived));
      }
    }
    const text = displayTrack ? `${displayTrack.title} ${displayTrack.artist} ${displayTrack.album}` : '';
    if (/\b(acoustic|piano|ballad|ambient|lofi|slow|lullaby|rain|nocturne)\b/i.test(text)) return 86;
    if (/\b(remix|club|rave|dance|hyper|turbo|synth|electric|disco|funk|blinding|party)\b/i.test(text)) return 126;
    return 112;
  }, [bpm, lyricCueTimes, displayTrack]);

  const effectiveBackdropStyle = manualBackdropStyle ?? smartBackdrop.style;
  const effectiveLyricsStyle = manualLyricsStyle ?? smartLyrics.style;
  const effectiveLyricsFont = manualLyricsFont ?? smartLyrics.font;
  const getPlaybackTime = useCallback(() => getActivePlayer()?.getTime() ?? null, [getActivePlayer]);

  const cycleRimStyle = useCallback(() => {
    let nextManual: RimStyle | null;
    if (manualRimStyle === null) {
      const smartIdx = RIM_STYLE_ORDER.indexOf(smartRim.style);
      nextManual = RIM_STYLE_ORDER[(smartIdx + 1) % RIM_STYLE_ORDER.length];
    } else {
      const curIdx = RIM_STYLE_ORDER.indexOf(manualRimStyle);
      const nextIdx = (curIdx + 1) % RIM_STYLE_ORDER.length;
      nextManual = RIM_STYLE_ORDER[nextIdx] === smartRim.style ? null : RIM_STYLE_ORDER[nextIdx];
    }
    setManualRimStyle(nextManual);
    if (!settings.rimEnabled) updateSettings({ rimEnabled: true });

    const label = nextManual
      ? `Rim · ${RIM_STYLE_LABELS[nextManual]}`
      : `Rim · Auto (${RIM_STYLE_LABELS[smartRim.style]})`;
    showNotice(label);
  }, [manualRimStyle, smartRim.style, settings.rimEnabled, updateSettings, showNotice]);

  const cycleLyricsStyle = useCallback((showInMain = true) => {
    if (!currentTrack) return;
    const order = VERCI_STYLES.map((s) => s.id).filter(
      (id) => !futureLyrics || FUTURE_LYRICS_STYLES.includes(id)
    );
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
      ? `Lyrics · ${VERCI_STYLE_LABELS[nextManual]}`
      : `Lyrics · Auto (${VERCI_STYLE_LABELS[smartLyrics.style]})`;
    showNotice(label);
  }, [
    currentTrack,
    futureLyrics,
    manualLyricsStyle,
    smartLyrics.style,
    albumExpanded,
    settings.lyricsEnabled,
    updateSettings,
    showNotice,
  ]);

  const toggleFutureLyrics = useCallback((showInMain = true) => {
    const next = !futureLyrics;
    if (next && showInMain) {
      setAlbumExpanded(true);
      updateSettings({ futureLyrics: next, lyricsEnabled: true });
    } else {
      updateSettings({ futureLyrics: next });
    }
    const current = pickedLyricsStyle ?? pickedSmartLyrics.style;
    const shown = next ? toFutureLyricsStyle(current) : current;
    showNotice(`Future lyrics ${next ? 'on' : 'off'} · ${VERCI_STYLE_LABELS[shown]}`);
  }, [futureLyrics, pickedLyricsStyle, pickedSmartLyrics.style, updateSettings, showNotice]);

  const cycleBackdropStyle = useCallback(() => {
    let nextManual: BackdropStyle | null;
    if (manualBackdropStyle === null) {
      const smartIdx = BACKDROP_STYLE_ORDER.indexOf(smartBackdrop.style);
      nextManual = BACKDROP_STYLE_ORDER[(smartIdx + 1) % BACKDROP_STYLE_ORDER.length];
    } else {
      const curIdx = BACKDROP_STYLE_ORDER.indexOf(manualBackdropStyle);
      const nextIdx = (curIdx + 1) % BACKDROP_STYLE_ORDER.length;
      nextManual =
        BACKDROP_STYLE_ORDER[nextIdx] === smartBackdrop.style
          ? null
          : BACKDROP_STYLE_ORDER[nextIdx];
    }
    setManualBackdropStyle(nextManual);
    if (!settings.motionArtwork) updateSettings({ motionArtwork: true });
    if (currentTrack && !albumExpanded) setAlbumExpanded(true);

    const label = nextManual
      ? `Artwork FX · ${BACKDROP_STYLE_LABELS[nextManual]}`
      : `Artwork FX · Auto (${BACKDROP_STYLE_LABELS[smartBackdrop.style]})`;
    showNotice(label);
  }, [
    manualBackdropStyle,
    smartBackdrop.style,
    settings.motionArtwork,
    currentTrack,
    albumExpanded,
    updateSettings,
    showNotice,
  ]);

  const cycleArtwork = useCallback(() => {
    if (!currentTrack) return;
    if (artworkCandidates.length <= 1) {
      showNotice(`Artwork · ${artworkCandidates[0]?.label || 'YouTube Music'}`);
      return;
    }
    const nextIdx = (safeArtworkIndex + 1) % artworkCandidates.length;
    setArtworkIndex(nextIdx);
    const chosen = artworkCandidates[nextIdx];
    showNotice(`Artwork · ${chosen.label} (${nextIdx + 1}/${artworkCandidates.length})`);
  }, [currentTrack, artworkCandidates, safeArtworkIndex, showNotice]);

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
        if (currentTrack) scrubBy(-15);
      } else if (e.code === 'ArrowRight') {
        if (currentTrack) scrubBy(15);
      } else if (e.key === 'l' || e.key === 'L') {
        if (!currentTrack) return;
        if (!albumExpanded) {
          setAlbumExpanded(true);
          updateSettings({ lyricsEnabled: true });
        } else {
          updateSettings({ lyricsEnabled: !settings.lyricsEnabled });
        }
      } else if (e.key === 's' || e.key === 'S') {
        setSettingsOpen((v) => {
          if (!v) setLibraryOpen(false);
          return !v;
        });
      } else if (e.key === 'm' || e.key === 'M') {
        toggleLibrary();
      } else if (e.key.toLowerCase() === 'o' && e.shiftKey) {
        toggleOrientation();
      } else if (e.key === 'e' || e.key === 'E') {
        if (currentTrack) setAlbumExpanded((v) => !v);
      } else if (e.key === 'r' || e.key === 'R') {
        cycleRimStyle();
      } else if (e.key === 'y' || e.key === 'Y') {
        if (currentTrack) cycleLyricsStyle();
      } else if (e.key === 'n' || e.key === 'N') {
        if (currentTrack) toggleFutureLyrics();
      } else if (e.key === 'b' || e.key === 'B') {
        if (currentTrack) cycleBackdropStyle();
      } else if (e.key === 'a' || e.key === 'A') {
        if (currentTrack) cycleArtwork();
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else if (libraryOpen) setLibraryOpen(false);
        else if (albumExpanded) setAlbumExpanded(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    currentTrack,
    togglePlay,
    scrubBy,
    toggleFullscreen,
    toggleOrientation,
    toggleLibrary,
    cycleRimStyle,
    cycleLyricsStyle,
    toggleFutureLyrics,
    cycleBackdropStyle,
    cycleArtwork,
    updateSettings,
    settings.lyricsEnabled,
    settingsOpen,
    libraryOpen,
    albumExpanded,
  ]);

  const openFloatingLibrary = (tab: LibraryTab) => {
    openLibrary(tab);
    if (floating.surface) focusMain();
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
      backdropStyle: effectiveBackdropStyle,
    }),
    [settings, manualRimStyle, smartRim.style, effectiveBackdropStyle]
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
        hasMotionVideo={hasMotionVideo && allowMotionForActiveArtwork}
        isPlaying={isPlaying}
        motionEnabled={settings.motionArtwork}
        backdropStyle={effectiveBackdropStyle}
        fullBleed={albumExpanded}
        visible={backdropVisible}
        bloomRef={bloomRef}
        dim={backdropDim}
      />

      {/* Full-Screen Verci Synced Lyrics Overlay directly over full-screen artwork */}
      {displayTrack && (
        <VerciLyricsOverlay
          visible={showLyricsOverlay}
          futureLyrics={futureLyrics}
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
      )}

      {/* Screen-edge WebGL2 Rim.hlsl Overlay with Smart Song-Driven Style */}
      {showRim && (
        <RimOverlay
          settings={effectiveRimSettings}
          palette={palette}
          isPlaying={isPlaying}
          beatDetector={beatDetector}
          bloomRef={bloomRef}
          getPlaybackTime={getPlaybackTime}
          lyricCueTimes={lyricCueTimes}
          estimatedBpm={estimatedTrackBpm}
          onBpmChange={setBpm}
        />
      )}

      {showScreenRim && (
        <ScreenRim
          settings={effectiveRimSettings}
          palette={palette}
          isPlaying={isPlaying}
          beatDetector={beatDetector}
          bloomRef={bloomRef}
          getPlaybackTime={getPlaybackTime}
          lyricCueTimes={lyricCueTimes}
          estimatedBpm={estimatedTrackBpm}
          onBpmChange={setBpm}
        />
      )}

      {/* Hidden YouTube IFrame Player API audio controller (YT Music + Spotify in-app fallback) */}
      <YouTubePlayer
        videoId={activeYouTubeVideoId}
        volume={muted ? 0 : volume}
        autoPlay={autoPlay}
        onReady={(handle) => {
          ytPlayerRef.current = handle;
        }}
        onStateChange={(playing) => {
          if (!useSpotifyConnect) setIsPlaying(playing);
        }}
        onProgress={(cur, dur) => {
          if (useSpotifyConnect) return;
          setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
        }}
        onEnded={() => {
          if (!useSpotifyConnect) handleTrackEnded();
        }}
        onError={(code) => {
          if (useSpotifyConnect) return;
          if (code === 150 && window.location.hostname === '127.0.0.1') {
            setPlayerError(
              'YouTube blocks embeds on 127.0.0.1. Open http://localhost:5173 for playback.'
            );
          } else {
            setPlayerError(`Playback unavailable for this track (code ${code}).`);
          }
        }}
      />

      {/* Headless Spotify Connect controller (falls back to in-app audio if no device or Free) */}
      <SpotifyConnectPlayer
        active={useSpotifyConnect}
        track={isSpotifyTrack ? currentTrack : null}
        volume={muted ? 0 : volume}
        autoPlay={autoPlay}
        onReady={(handle) => {
          spotifyPlayerRef.current = handle;
        }}
        onStateChange={(playing) => {
          if (useSpotifyConnect) setIsPlaying(playing);
        }}
        onProgress={(cur, dur) => {
          if (!useSpotifyConnect) return;
          setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
        }}
        onEnded={() => {
          if (useSpotifyConnect) handleTrackEnded();
        }}
        onDeviceChange={setSpotifyDeviceName}
        onFallbackNeeded={(_track, reason) => {
          setSpotifyPlaybackMode('fallback');
          showNotice(
            reason === 'premium_required'
              ? 'Spotify Free · Playing in-app audio'
              : 'Playing in-app · Open Spotify for Connect'
          );
        }}
      />

      <UpdatePrompt
        status={updateStatus}
        dismissed={updateDismissed}
        onDownload={() => desktop?.downloadUpdate()}
        onInstall={() => desktop?.installUpdate()}
        onDismiss={() => setUpdateDismissed(true)}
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

      {/* MacBook Lockscreen Vertical Two-Column Liquid-Glass Control Rail (stays mounted for bottom-to-side spring glide) */}
      {displayTrack && (
        <aside
          className={`mac-lockscreen-rail ${isVerticalRail ? 'is-visible' : ''}`}
          aria-label="Vertical playback controls"
          aria-hidden={!isVerticalRail}
          inert={!isVerticalRail}
        >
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
              active={Boolean(manualBackdropStyle)}
              onClick={cycleBackdropStyle}
              title={`Switch Artwork FX (${manualBackdropStyle ? BACKDROP_STYLE_LABELS[manualBackdropStyle] : `Auto: ${BACKDROP_STYLE_LABELS[smartBackdrop.style]}`}) (B)`}
              aria-label="Switch artwork FX"
            >
              <Aperture size={20} />
            </GlassCircleButton>

            <GlassCircleButton
              size="sm"
              variant="glass"
              active={Boolean(manualRimStyle)}
              onClick={cycleRimStyle}
              title={`Switch Rim Style (${manualRimStyle ? RIM_STYLE_LABELS[manualRimStyle] : `Auto: ${RIM_STYLE_LABELS[smartRim.style]}`}) (R)`}
              aria-label="Toggle rim style"
            >
              <Orbit size={18} />
            </GlassCircleButton>
          </div>
        </aside>
      )}

      {/* Main Stage */}
      <main
        className={`dashboard-stage ${albumExpanded && displayTrack ? 'is-full-bleed-stage' : ''}`}
        onClick={(e) => {
          if (albumExpanded && e.target === e.currentTarget) {
            setAlbumExpanded(false);
          }
        }}
      >
        {!displayTrack ? (
          <button
            type="button"
            className="mac-empty-minicard liquid-glass"
            data-library-trigger="true"
            onClick={() => openLibrary('home')}
            aria-label="Pick a song to play"
          >
            <div className="mac-empty-aurora" aria-hidden="true" />
            <div className="mac-empty-disc" aria-hidden="true">
              <span className="mac-empty-disc-ring" />
              <Disc3 size={36} strokeWidth={1.6} />
            </div>
            <div className="mac-empty-copy">
              <h1>Pick a song to play</h1>
              <p>
                {settings.musicProvider === 'spotify'
                  ? 'Search Spotify, browse your library, or paste any Spotify track link'
                  : 'Search YouTube Music, explore moods, or paste any track link'}
              </p>
            </div>
            <span className="mac-empty-cta">
              <Search size={14} />
              <span>
                {settings.musicProvider === 'spotify' ? 'Open Spotify' : 'Open YouTube Music'}
              </span>
              <kbd>M</kbd>
            </span>
          </button>
        ) : (
        <div className={`mac-dashboard ${albumExpanded ? 'is-expanded' : ''}`}>
          {/* Large Commanding Double-Ring Liquid-Glass Album Cover (kept mounted offscreen in full-bleed so motion video stays live) */}
          <button
            type="button"
            className={`mac-art-bezel ${isPlaying ? 'is-playing' : ''} ${albumExpanded ? 'is-hidden-source' : ''}`}
            onClick={(e) => {
              e.currentTarget.blur();
              setAlbumExpanded(true);
            }}
            title="Expand full-bleed artwork (E)"
            aria-label="Expand full-bleed artwork"
            aria-hidden={albumExpanded}
            inert={albumExpanded}
            tabIndex={albumExpanded ? -1 : 0}
          >
            <div className="mac-art-inner">
              <MotionArtworkView
                artworkUrl={proxiedArtwork}
                motionUrl={allowMotionForActiveArtwork ? (catalogArt?.motionUrl ?? null) : null}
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

            <div
              className={`mac-transport-wrap ${isVerticalRail ? 'is-docked-side' : ''}`}
              aria-hidden={isVerticalRail}
              inert={isVerticalRail}
            >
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
            </div>

            {!albumExpanded && (
              <button
                type="button"
                className="mac-lyrics-pill liquid-glass-pill"
                onClick={() => {
                  setAlbumExpanded(true);
                  updateSettings({ lyricsEnabled: true });
                  setSettingsOpen(false);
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
                    getActivePlayer()?.seekTo(sec);
                  }}
                />
              </div>
              <span className="mac-time-mini">{formatTime(effectiveDuration)}</span>
            </div>
          </div>
        </div>
        )}
      </main>

      {/* Bottom-Center 7-Button Liquid-Glass TV-OS Dock */}
      <nav className="mac-bottom-dock" aria-label="TV-OS dock controls">
          <GlassCircleButton
            size="sm"
            variant="glass"
            className="mac-orientation-button"
            active={isVerticalRail}
            onClick={toggleOrientation}
            title={
              isVerticalRail
                ? 'Switch to Horizontal Controls (Shift+O)'
                : 'Switch to MacBook Lockscreen Vertical Controls (Shift+O)'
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
            active={futureLyrics}
            disabled={!currentTrack}
            onClick={() => toggleFutureLyrics()}
            title={`Future lyrics: ${futureLyrics ? 'on' : 'off'} (N)`}
            aria-label="Show future lyrics"
            aria-pressed={futureLyrics}
          >
            <MicVocal size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={Boolean(manualBackdropStyle)}
            onClick={cycleBackdropStyle}
            title={`Switch Artwork FX (${manualBackdropStyle ? BACKDROP_STYLE_LABELS[manualBackdropStyle] : `Auto: ${BACKDROP_STYLE_LABELS[smartBackdrop.style]}`}) (B)`}
            aria-label="Switch artwork FX"
          >
            <Aperture size={18} />
          </GlassCircleButton>

          <button
            type="button"
            data-settings-trigger="true"
            className={`mac-settings-pill liquid-glass-pill ${settingsOpen ? 'is-active' : ''}`}
            onClick={() => {
              setSettingsOpen((v) => {
                if (!v) setLibraryOpen(false);
                return !v;
              });
            }}
          >
            Settings
          </button>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={libraryOpen}
            data-library-trigger="true"
            onClick={toggleLibrary}
            title={settings.musicProvider === 'spotify' ? 'Spotify (M)' : 'YouTube Music (M)'}
            aria-label={
              settings.musicProvider === 'spotify' ? 'Spotify Library' : 'YouTube Music Library'
            }
          >
            <ListMusic size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={safeArtworkIndex > 0}
            onClick={cycleArtwork}
            title={
              activeArtwork
                ? `Switch Artwork (${activeArtwork.label} · ${safeArtworkIndex + 1}/${artworkCandidates.length}) (A)`
                : 'Switch Artwork (A)'
            }
            aria-label="Switch artwork source"
          >
            <Images size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={floating.open}
            onClick={() => void floating.toggle()}
            title="Floating overlay (O)"
            aria-label="Toggle floating player overlay"
            aria-pressed={floating.open}
          >
            <PictureInPicture2 size={18} />
          </GlassCircleButton>

          <GlassCircleButton
            size="sm"
            variant="glass"
            active={Boolean(manualRimStyle)}
            onClick={cycleRimStyle}
            title={`Switch Rim Style (${manualRimStyle ? RIM_STYLE_LABELS[manualRimStyle] : `Auto: ${RIM_STYLE_LABELS[smartRim.style]}`}) (R)`}
            aria-label="Toggle rim style"
          >
            <Orbit size={18} />
          </GlassCircleButton>
        </nav>

      {/* Narrow Vertical Apple Liquid-Glass Settings Popover */}
      <MacSettingsPopover
        open={settingsOpen}
        settings={effectiveRimSettings}
        auth={auth}
        spotifyDeviceName={spotifyDeviceName}
        appVersion={desktop?.appVersion ?? null}
        updateStatus={updateStatus}
        smartRim={smartRim}
        manualRimStyle={manualRimStyle}
        smartBackdrop={smartBackdrop}
        manualBackdropStyle={manualBackdropStyle}
        smartLyrics={smartLyrics}
        manualLyricsStyle={manualLyricsStyle}
        manualLyricsFont={manualLyricsFont}
        paletteBalance={palette.balance}
        audioSyncActive={audioSyncActive}
        audioSyncError={audioSyncError}
        bpm={bpm}
        hasMotionVideo={hasMotionVideo && allowMotionForActiveArtwork}
        volume={volume}
        muted={muted}
        onChangeVolume={(nextVol) => {
          setMuted(false);
          setVolume(Math.round(nextVol));
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onChange={updateSettings}
        onSelectProvider={handleSelectProvider}
        onConnectProvider={handleConnectProvider}
        onDisconnectProvider={handleDisconnectProvider}
        onCheckForUpdates={() => desktop?.checkForUpdates()}
        onDownloadUpdate={() => desktop?.downloadUpdate()}
        onInstallUpdate={() => desktop?.installUpdate()}
        onSelectRimStyle={(choice) => setManualRimStyle(choice === 'auto' ? null : choice)}
        onSelectBackdropStyle={(choice) => {
          setManualBackdropStyle(choice === 'auto' ? null : choice);
          if (!settings.motionArtwork) updateSettings({ motionArtwork: true });
        }}
        onSelectLyricsStyle={(choice) => setManualLyricsStyle(choice === 'auto' ? null : choice)}
        onSelectLyricsFont={(choice) => setManualLyricsFont(choice === 'auto' ? null : choice)}
        onToggleAudioSync={handleToggleAudioSync}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Sleek Embedded Music Library Liquid-Glass Sheet (YouTube Music / Spotify) */}
      <LibraryPanel
        open={libraryOpen}
        provider={settings.musicProvider}
        tab={libraryTab}
        onTabChange={setLibraryTab}
        auth={auth}
        spotifyDeviceName={spotifyDeviceName}
        spotifyPlaybackMode={spotifyPlaybackMode}
        currentTrack={displayTrack}
        isPlaying={isPlaying}
        queue={queue}
        history={history}
        radioSuggestions={radioSuggestions}
        radioLoading={radioLoading}
        autoplayEnabled={settings.autoplayEnabled}
        shuffleEnabled={shuffleEnabled}
        repeatMode={repeatMode}
        onSelectTrack={handleSelectTrack}
        onTogglePlay={togglePlay}
        onPlayNext={handlePlayNext}
        onAddToQueue={handleAddToQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        onClearUpcoming={handleClearUpcoming}
        onStartRadio={handleStartRadio}
        onToggleAutoplay={() => updateSettings({ autoplayEnabled: !settings.autoplayEnabled })}
        onToggleShuffle={() =>
          setShuffleEnabled((v) => {
            const next = !v;
            showNotice(
              next
                ? `Shuffle · Related ${settings.musicProvider === 'spotify' ? 'Spotify' : 'YouTube Music'}`
                : 'Shuffle · Off'
            );
            return next;
          })
        }
        onCycleRepeat={() =>
          setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
        }
        onConnectProvider={handleConnectProvider}
        onDisconnectProvider={handleDisconnectProvider}
        onClose={() => setLibraryOpen(false)}
      />

      {floating.open && (
        <FloatingPlayer
          mode={floating.mode}
          surface={floating.surface}
          track={displayTrack}
          artworkUrl={proxiedArtwork}
          hotColor={rgbToHex(palette.hot)}
          deepColor={rgbToHex(palette.deep)}
          playing={isPlaying}
          lyricsStyle={VERCI_STYLE_LABELS[effectiveLyricsStyle]}
          onPlayPause={() => displayTrack ? togglePlay() : openFloatingLibrary('home')}
          onPrevious={() => stepTrack(-1)}
          onNext={() => stepTrack(1)}
          onLibrary={() => openFloatingLibrary('queue')}
          volume={volume}
          muted={muted}
          rimEnabled={settings.rimEnabled}
          onVolume={(nextVol) => {
            setMuted(false);
            setVolume(nextVol);
          }}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleRim={() => updateSettings({ rimEnabled: !settings.rimEnabled })}
          onLyricsStyle={() => cycleLyricsStyle(false)}
          futureLyrics={futureLyrics}
          onToggleFutureLyrics={() => toggleFutureLyrics(false)}
          onToggleMode={floating.toggleMode}
          onClose={floating.close}
          lyrics={displayTrack ? (
            <VerciLyricsOverlay
              visible
              compact
              futureLyrics={futureLyrics}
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
          ) : null}
        />
      )}
    </div>
  );
}
