import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  Disc3,
  Heart,
  Home,
  Library,
  ListEnd,
  ListMusic,
  ListPlus,
  LogIn,
  LogOut,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { MultiAuthStatus, MusicProvider, Playlist, RepeatMode, Track } from '../types';
import { extractSpotifyTrackId, extractYouTubeVideoId } from '../lyrics/lrcParser';
import { LumnSwitch } from './glass/LumnSwitch';

interface LibraryPanelProps {
  open: boolean;
  provider: MusicProvider;
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  auth: MultiAuthStatus;
  spotifyDeviceName: string | null;
  spotifyPlaybackMode: 'connect' | 'fallback';
  currentTrack: Track | null;
  isPlaying: boolean;
  queue: Track[];
  history: Track[];
  radioSuggestions: Track[];
  radioLoading: boolean;
  autoplayEnabled: boolean;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  onSelectTrack: (track: Track, queue?: Track[]) => void;
  onTogglePlay: () => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onClearUpcoming: () => void;
  onStartRadio: (seed: Track) => void;
  onToggleAutoplay: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onConnectProvider: (provider: MusicProvider) => void;
  onDisconnectProvider: (provider: MusicProvider) => void;
  onClose: () => void;
}

export type LibraryTab = 'home' | 'queue' | 'liked' | 'playlists' | 'search';

const MOOD_CHIPS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'for_you', label: 'For You' },
  { id: 'indian', label: 'Indian Hits' },
  { id: 'trending', label: 'Trending' },
  { id: 'chill', label: 'Chill' },
  { id: 'workout', label: 'Workout' },
  { id: 'focus', label: 'Focus' },
  { id: 'party', label: 'Party' },
  { id: 'synthwave', label: 'Synthwave' },
  { id: 'romance', label: 'Romance' },
  { id: 'hiphop', label: 'Hip-Hop' },
];

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function LibraryPanel({
  open,
  provider,
  tab,
  onTabChange: setTab,
  auth,
  spotifyDeviceName,
  spotifyPlaybackMode,
  currentTrack,
  isPlaying,
  queue,
  history,
  radioSuggestions,
  radioLoading,
  autoplayEnabled,
  shuffleEnabled,
  repeatMode,
  onSelectTrack,
  onTogglePlay,
  onPlayNext,
  onAddToQueue,
  onRemoveFromQueue,
  onClearUpcoming,
  onStartRadio,
  onToggleAutoplay,
  onToggleShuffle,
  onCycleRepeat,
  onConnectProvider,
  onDisconnectProvider,
  onClose,
}: LibraryPanelProps) {
  const isSpotify = provider === 'spotify';
  const providerName = isSpotify ? 'Spotify' : 'YouTube Music';
  const activeAuth = isSpotify ? auth.spotify : auth.ytmusic;

  const [activeMood, setActiveMood] = useState<string>('for_you');
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [moodLoading, setMoodLoading] = useState(false);

  const [spotifyRecent, setSpotifyRecent] = useState<Track[]>([]);
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);

  const [searchInput, setSearchInput] = useState('');
  const [autocomplete, setAutocomplete] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [lastQuery, setLastQuery] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const typedQueryRef = useRef('');
  const skipAutocompleteRef = useRef(false);

  // Reset provider-scoped lists cleanly when user switches between YouTube Music and Spotify
  useEffect(() => {
    setLikedTracks([]);
    setPlaylists([]);
    setSelectedPlaylist(null);
    setPlaylistTracks([]);
    setSearchTracks([]);
    setLastQuery('');
    setAutocomplete([]);
    setActiveMood('for_you');
    setError(null);
  }, [provider]);

  // Dismiss sheet when clicking outside
  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-library-trigger="true"]')) return;
      if (sheetRef.current && !sheetRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open, onClose]);

  // Press "/" while the sheet is open to jump straight to search
  useEffect(() => {
    if (!open) return;
    const onSlash = (e: KeyboardEvent) => {
      if (
        e.key !== '/' ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
      setShowSuggestions(true);
    };
    window.addEventListener('keydown', onSlash);
    return () => window.removeEventListener('keydown', onSlash);
  }, [open]);

  // Close autocomplete popover on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  // Live debounced YouTube Music autocomplete (disabled for Spotify mode)
  useEffect(() => {
    if (isSpotify) {
      setAutocomplete([]);
      setActiveSuggestionIdx(-1);
      return;
    }
    if (skipAutocompleteRef.current) {
      skipAutocompleteRef.current = false;
      return;
    }
    const trimmed = searchInput.trim();
    if (!open || trimmed.length < 2 || extractYouTubeVideoId(trimmed)) {
      setAutocomplete([]);
      setActiveSuggestionIdx(-1);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      fetch(`/api/ytmusic/autocomplete?q=${encodeURIComponent(trimmed)}`)
        .then((r) => r.json())
        .then((d: { suggestions?: string[] }) => {
          if (active) {
            setAutocomplete(Array.isArray(d.suggestions) ? d.suggestions : []);
            setActiveSuggestionIdx(-1);
          }
        })
        .catch(() => {
          if (active) {
            setAutocomplete([]);
            setActiveSuggestionIdx(-1);
          }
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, searchInput, isSpotify]);

  // Fetch YouTube Music mood feed when a mood chip is selected
  useEffect(() => {
    if (!open || isSpotify || activeMood === 'for_you') return;
    let active = true;
    setMoodLoading(true);
    setError(null);
    fetch(`/api/ytmusic/explore?mood=${encodeURIComponent(activeMood)}`)
      .then((r) => r.json())
      .then((d: { tracks?: Track[] }) => {
        if (active) setMoodTracks(Array.isArray(d.tracks) ? d.tracks : []);
      })
      .catch(() => {
        if (active) setMoodTracks([]);
      })
      .finally(() => {
        if (active) setMoodLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, activeMood, isSpotify]);

  // Fetch Spotify Recently Played on Home tab
  useEffect(() => {
    if (!open || !isSpotify || !auth.spotify.authenticated) return;
    let active = true;
    fetch('/api/spotify/recent')
      .then((r) => (r.ok ? r.json() : { tracks: [] }))
      .then((d: { tracks?: Track[] }) => {
        if (active) setSpotifyRecent(Array.isArray(d.tracks) ? d.tracks : []);
      })
      .catch(() => {
        if (active) setSpotifyRecent([]);
      });
    return () => {
      active = false;
    };
  }, [open, isSpotify, auth.spotify.authenticated]);

  const loadLiked = useCallback(async () => {
    if (!activeAuth.authenticated) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(isSpotify ? '/api/spotify/liked' : '/api/ytmusic/liked');
      const data = (await res.json()) as { tracks?: Track[]; error?: string };
      if (data.error) throw new Error(data.error);
      setLikedTracks(data.tracks || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load liked songs');
    } finally {
      setBusy(false);
    }
  }, [activeAuth.authenticated, isSpotify]);

  const loadPlaylists = useCallback(async () => {
    if (!activeAuth.authenticated) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(isSpotify ? '/api/spotify/playlists' : '/api/ytmusic/playlists');
      const data = (await res.json()) as { playlists?: Playlist[]; error?: string };
      if (data.error) throw new Error(data.error);
      setPlaylists(data.playlists || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load playlists');
    } finally {
      setBusy(false);
    }
  }, [activeAuth.authenticated, isSpotify]);

  useEffect(() => {
    if (!open || !activeAuth.authenticated) return;
    if (tab === 'liked' && likedTracks.length === 0) {
      void loadLiked();
    } else if (tab === 'playlists' && playlists.length === 0) {
      void loadPlaylists();
    }
  }, [open, activeAuth.authenticated, tab, likedTracks.length, playlists.length, loadLiked, loadPlaylists]);

  const openPlaylist = async (pl: Playlist) => {
    setSelectedPlaylist(pl);
    setBusy(true);
    setError(null);
    try {
      const base = isSpotify ? '/api/spotify/playlist-items' : '/api/ytmusic/playlist-items';
      const res = await fetch(
        `${base}?playlistId=${encodeURIComponent(pl.id)}&title=${encodeURIComponent(pl.title)}`
      );
      const data = (await res.json()) as { tracks?: Track[]; error?: string };
      if (data.error) throw new Error(data.error);
      setPlaylistTracks(data.tracks || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load playlist');
    } finally {
      setBusy(false);
    }
  };

  const runSearchOrUrl = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) return;
    setShowSuggestions(false);
    setError(null);
    setBusy(true);

    if (isSpotify) {
      if (!auth.spotify.authenticated) {
        setError('Connect your Spotify account first to search and play Spotify tracks.');
        setBusy(false);
        return;
      }
      const spTrackId = extractSpotifyTrackId(query);
      if (spTrackId) {
        try {
          const res = await fetch(`/api/spotify/resolve-url?v=${encodeURIComponent(spTrackId)}`);
          const data = (await res.json()) as { track?: Track; error?: string };
          if (!data.track) throw new Error(data.error || 'Spotify track not found');
          onSelectTrack(data.track, [data.track, ...queue.filter((t) => t.id !== data.track!.id)]);
          setSearchInput('');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not resolve Spotify link');
        } finally {
          setBusy(false);
        }
        return;
      }

      setTab('search');
      setLastQuery(query);
      try {
        const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(query)}`);
        const data = (await res.json()) as { tracks?: Track[]; error?: string };
        if (data.error) throw new Error(data.error);
        setSearchTracks(data.tracks || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Spotify search failed');
      } finally {
        setBusy(false);
      }
      return;
    }

    // YouTube Music: direct video URL or 11-char ID
    const directId = extractYouTubeVideoId(query);
    if (directId) {
      try {
        const res = await fetch(`/api/ytmusic/oembed?v=${encodeURIComponent(directId)}`);
        const data = (await res.json()) as { track?: Track; error?: string };
        if (!data.track) throw new Error(data.error || 'Track not found');
        onSelectTrack(data.track, [data.track, ...queue.filter((t) => t.id !== data.track!.id)]);
        setSearchInput('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not resolve YouTube Music link');
      } finally {
        setBusy(false);
      }
      return;
    }

    setTab('search');
    setLastQuery(query);
    try {
      const res = await fetch(`/api/ytmusic/search?q=${encodeURIComponent(query)}`);
      const data = (await res.json()) as { tracks?: Track[]; error?: string };
      if (data.error) throw new Error(data.error);
      setSearchTracks(data.tracks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const chosen =
      showSuggestions && activeSuggestionIdx >= 0 && autocomplete[activeSuggestionIdx]
        ? autocomplete[activeSuggestionIdx]
        : searchInput;
    if (chosen !== searchInput) {
      skipAutocompleteRef.current = true;
      setSearchInput(chosen);
      typedQueryRef.current = chosen;
    }
    setActiveSuggestionIdx(-1);
    void runSearchOrUrl(chosen);
  };

  const playShuffled = (tracks: Track[]) => {
    if (tracks.length === 0) return;
    const copy = [...tracks];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    onSelectTrack(copy[0], copy);
  };

  const currentIdx = useMemo(
    () => (currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1),
    [queue, currentTrack]
  );

  const upcomingTracks = useMemo(() => {
    if (currentIdx < 0) return queue;
    return queue.slice(currentIdx + 1);
  }, [queue, currentIdx]);

  const autoplayPreview = useMemo(() => {
    const queuedIds = new Set(queue.map((t) => t.id));
    if (currentTrack) queuedIds.add(currentTrack.id);
    return radioSuggestions.filter((t) => !queuedIds.has(t.id)).slice(0, 8);
  }, [queue, currentTrack, radioSuggestions]);

  const listenAgainShelf = useMemo(() => {
    if (isSpotify) {
      if (spotifyRecent.length > 0) return spotifyRecent;
      return history.filter((t) => t.provider === 'spotify');
    }
    return history.filter((t) => !t.provider || t.provider === 'ytmusic');
  }, [isSpotify, spotifyRecent, history]);

  if (!open) return null;

  const currentArtSrc = currentTrack?.artworkUrl
    ? `/api/artwork?url=${encodeURIComponent(currentTrack.artworkUrl)}`
    : '';

  const renderSkeletonRows = (count = 5) => (
    <ul className="ytm-track-list" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <li key={i} className="ytm-skeleton-row">
          <div className="ytm-skeleton-thumb" />
          <div className="ytm-skeleton-lines">
            <div className="ytm-skeleton-line is-title" />
            <div className="ytm-skeleton-line is-sub" />
          </div>
        </li>
      ))}
    </ul>
  );

  const renderNowPlayingHero = () => {
    if (!currentTrack) return null;
    return (
      <section className="ytm-hero-card" aria-label="Now playing">
        <div
          className="ytm-hero-backdrop"
          style={{ backgroundImage: currentArtSrc ? `url("${currentArtSrc}")` : undefined }}
          aria-hidden="true"
        />
        <div className="ytm-hero-content">
          <button
            type="button"
            className="ytm-hero-art-btn"
            onClick={onTogglePlay}
            aria-label={isPlaying ? `Pause ${currentTrack.title}` : `Play ${currentTrack.title}`}
          >
            {currentArtSrc && <img src={currentArtSrc} alt="" className="ytm-hero-art" />}
            <span className="ytm-hero-art-overlay" aria-hidden="true">
              {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </span>
          </button>

          <div className="ytm-hero-meta">
            <div className="ytm-hero-eyebrow">
              <span className={`ytm-live-dot ${isPlaying ? 'is-live' : ''}`} />
              <span>
                {isPlaying ? 'Now Playing' : 'Paused'}
                {currentTrack.provider === 'spotify'
                  ? spotifyPlaybackMode === 'connect' && spotifyDeviceName
                    ? ` · ${spotifyDeviceName}`
                    : ' · In-App Audio'
                  : ''}
              </span>
            </div>
            <div className="ytm-hero-title">{currentTrack.title}</div>
            <div className="ytm-hero-sub">
              {currentTrack.artist}
              {currentTrack.album &&
              currentTrack.album !== 'YouTube Music' &&
              currentTrack.album !== 'Spotify'
                ? ` · ${currentTrack.album}`
                : ''}
            </div>
          </div>

          <div className="ytm-hero-actions">
            <button
              type="button"
              className="ytm-hero-play-btn"
              onClick={onTogglePlay}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? (
                <Pause size={15} fill="currentColor" />
              ) : (
                <Play size={15} fill="currentColor" className="play-nudge" />
              )}
            </button>
            <button
              type="button"
              className="ytm-hero-radio-btn"
              onClick={() => onStartRadio(currentTrack)}
              title="Start radio from current track"
              aria-label="Start radio from current track"
            >
              <Radio size={14} />
            </button>
          </div>
        </div>
      </section>
    );
  };

  const renderTrackRow = (
    track: Track,
    sourceList: Track[],
    opts?: { removable?: boolean; isCurrentRow?: boolean }
  ) => {
    const active = opts?.isCurrentRow ?? (currentTrack !== null && track.id === currentTrack.id);
    const durStr = formatDuration(track.duration);

    return (
      <li key={track.id} className={`ytm-row-item ${active ? 'is-active' : ''}`}>
        <button
          type="button"
          className="ytm-row-main"
          onClick={() => (active ? onTogglePlay() : onSelectTrack(track, sourceList))}
        >
          <div className="ytm-thumb-wrap">
            {track.artworkUrl && (
              <img
                src={`/api/artwork?url=${encodeURIComponent(track.artworkUrl)}`}
                alt=""
                className="ytm-thumb"
                loading="lazy"
              />
            )}
            <span className="ytm-thumb-overlay" aria-hidden="true">
              {active && isPlaying ? (
                <span className="ytm-eq-bars">
                  <span />
                  <span />
                  <span />
                </span>
              ) : (
                <Play size={14} fill="currentColor" className="play-nudge" />
              )}
            </span>
          </div>

          <div className="ytm-row-meta">
            <span className="ytm-row-title">{track.title}</span>
            <span className="ytm-row-sub">{track.artist}</span>
          </div>
        </button>

        <div className="ytm-row-tail">
          {durStr && <span className="ytm-row-dur">{durStr}</span>}
          <div className="ytm-row-actions">
            <button
              type="button"
              className="ytm-mini-btn"
              onClick={() => onPlayNext(track)}
              title="Play next"
              aria-label={`Play ${track.title} next`}
            >
              <ListEnd size={14} />
            </button>
            <button
              type="button"
              className="ytm-mini-btn"
              onClick={() => onAddToQueue(track)}
              title="Add to queue"
              aria-label={`Add ${track.title} to queue`}
            >
              <ListPlus size={14} />
            </button>
            <button
              type="button"
              className="ytm-mini-btn"
              onClick={() => onStartRadio(track)}
              title="Start radio mix"
              aria-label={`Start radio from ${track.title}`}
            >
              <Radio size={14} />
            </button>
            {opts?.removable && (
              <button
                type="button"
                className="ytm-mini-btn is-danger"
                onClick={() => onRemoveFromQueue(track.id)}
                title="Remove from queue"
                aria-label={`Remove ${track.title} from queue`}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      </li>
    );
  };

  const renderConnectGate = (icon: React.ReactNode, heading: string, copy: string) => (
    <div className="ytm-auth-empty">
      <span className="ytm-empty-icon">{icon}</span>
      <h4>{heading}</h4>
      <p>{copy}</p>
      {activeAuth.configured ? (
        <button
          type="button"
          className="ytm-cta-btn"
          onClick={() => onConnectProvider(provider)}
        >
          <LogIn size={15} /> Connect {providerName}
        </button>
      ) : (
        <p className="helper-text">
          Add <code>{isSpotify ? 'SPOTIFY_CLIENT_ID' : 'GOOGLE_CLIENT_ID'}</code> to <code>.env</code>{' '}
          with redirect URI{' '}
          <code>
            {activeAuth.redirectUri ||
              (isSpotify
                ? 'http://127.0.0.1:4174/api/auth/spotify/callback'
                : 'http://127.0.0.1:4174/api/auth/callback')}
          </code>
          .
        </p>
      )}
    </div>
  );

  return (
    <aside
      ref={sheetRef}
      className={`ytm-sheet liquid-glass ${isSpotify ? 'is-spotify-theme' : ''}`}
      aria-label={providerName}
    >
      <div className="ytm-ambient-glow" aria-hidden="true" />

      {/* Top Brand + Account Header */}
      <div className="ytm-header">
        <div className="ytm-brand">
          <span className={`ytm-logo-badge ${isSpotify ? 'is-spotify' : ''}`} aria-hidden="true">
            <span className="ytm-logo-ring" />
            <Play size={10} fill="#ffffff" className="play-nudge" />
          </span>
          <div className="ytm-brand-text">
            <span className="ytm-brand-name">{providerName}</span>
            <span className="ytm-brand-status">
              {isSpotify
                ? spotifyDeviceName && spotifyPlaybackMode === 'connect'
                  ? `Spotify Connect · ${spotifyDeviceName}`
                  : activeAuth.authenticated
                    ? 'Connected · Switch player in Settings'
                    : 'Connect account in Settings or here'
                : !currentTrack
                  ? 'Search or pick a mood'
                  : upcomingTracks.length > 0
                    ? `${upcomingTracks.length} up next`
                    : autoplayEnabled
                      ? 'Autoplay radio ready'
                      : 'Ambient library'}
            </span>
          </div>
        </div>

        <div className="ytm-header-right">
          {activeAuth.authenticated && activeAuth.user ? (
            <div className="ytm-user-pill">
              {activeAuth.user.picture && (
                <img
                  src={activeAuth.user.picture}
                  alt=""
                  className="ytm-user-avatar"
                  referrerPolicy="no-referrer"
                />
              )}
              <span className="ytm-user-name">{activeAuth.user.name}</span>
              <button
                type="button"
                className="ytm-user-out"
                onClick={() => onDisconnectProvider(provider)}
                title={`Sign out of ${providerName}`}
                aria-label={`Sign out of ${providerName}`}
              >
                <LogOut size={12} />
              </button>
            </div>
          ) : activeAuth.configured ? (
            <button
              type="button"
              className="ytm-connect-pill"
              onClick={() => onConnectProvider(provider)}
            >
              <LogIn size={13} />
              <span>Connect</span>
            </button>
          ) : null}

          <button
            type="button"
            className="ytm-close-btn"
            onClick={onClose}
            title="Close (Esc)"
            aria-label={`Close ${providerName}`}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Unified Capsule Search & Link Bar */}
      <div className="ytm-search-bar-wrap" ref={searchWrapRef}>
        <form className="ytm-search-form" onSubmit={handleSearchSubmit}>
          <Search size={15} className="ytm-search-icon" aria-hidden="true" />
          <input
            ref={searchInputRef}
            id="ytm-global-search"
            name="ytmSearch"
            type="text"
            role="combobox"
            aria-expanded={!isSpotify && showSuggestions && autocomplete.length > 0}
            aria-controls="ytm-autocomplete-list"
            aria-activedescendant={
              activeSuggestionIdx >= 0 ? `ytm-auto-opt-${activeSuggestionIdx}` : undefined
            }
            autoComplete="off"
            placeholder={
              isSpotify
                ? 'Search Spotify tracks, or paste a track link…'
                : 'Search songs, artists, or paste a link…'
            }
            value={searchInput}
            onFocus={() => setShowSuggestions(true)}
            onKeyDown={(e) => {
              if (!isSpotify && e.key === 'ArrowDown' && autocomplete.length > 0) {
                e.preventDefault();
                setShowSuggestions(true);
                const nextIdx =
                  activeSuggestionIdx < autocomplete.length - 1 ? activeSuggestionIdx + 1 : 0;
                setActiveSuggestionIdx(nextIdx);
                skipAutocompleteRef.current = true;
                setSearchInput(autocomplete[nextIdx]);
              } else if (!isSpotify && e.key === 'ArrowUp' && autocomplete.length > 0) {
                e.preventDefault();
                setShowSuggestions(true);
                if (activeSuggestionIdx === 0) {
                  setActiveSuggestionIdx(-1);
                  skipAutocompleteRef.current = true;
                  setSearchInput(typedQueryRef.current);
                } else {
                  const nextIdx =
                    activeSuggestionIdx < 0 ? autocomplete.length - 1 : activeSuggestionIdx - 1;
                  setActiveSuggestionIdx(nextIdx);
                  skipAutocompleteRef.current = true;
                  setSearchInput(autocomplete[nextIdx]);
                }
              } else if (e.key === 'Escape') {
                setShowSuggestions(false);
                setActiveSuggestionIdx(-1);
                e.currentTarget.blur();
              }
            }}
            onChange={(e) => {
              const nextVal = e.target.value;
              typedQueryRef.current = nextVal;
              setSearchInput(nextVal);
              setActiveSuggestionIdx(-1);
              setShowSuggestions(true);
            }}
          />
          {searchInput ? (
            <button
              type="button"
              className="ytm-clear-input"
              onClick={() => {
                typedQueryRef.current = '';
                setSearchInput('');
                setAutocomplete([]);
                setActiveSuggestionIdx(-1);
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          ) : (
            <kbd className="ytm-kbd-hint" aria-hidden="true">
              /
            </kbd>
          )}
        </form>

        {!isSpotify && showSuggestions && autocomplete.length > 0 && (
          <ul
            id="ytm-autocomplete-list"
            className="ytm-autocomplete"
            role="listbox"
            aria-label="Search suggestions"
          >
            {autocomplete.map((item, idx) => (
              <li
                key={item}
                id={`ytm-auto-opt-${idx}`}
                role="option"
                aria-selected={idx === activeSuggestionIdx}
              >
                <button
                  type="button"
                  className={`ytm-auto-item ${idx === activeSuggestionIdx ? 'is-highlighted' : ''}`}
                  onMouseEnter={() => setActiveSuggestionIdx(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    skipAutocompleteRef.current = true;
                    typedQueryRef.current = item;
                    setSearchInput(item);
                    setActiveSuggestionIdx(-1);
                    void runSearchOrUrl(item);
                  }}
                >
                  <Search size={13} className="ytm-auto-icon" />
                  <span>{item}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Segmented Liquid-Glass Navigation Bar */}
      <div className="ytm-tabs-wrap">
        <nav className="ytm-tabs" aria-label={`${providerName} sections`}>
          <button
            type="button"
            className={`ytm-tab ${tab === 'home' ? 'is-active' : ''}`}
            onClick={() => setTab('home')}
          >
            <Home size={13} />
            <span>Home</span>
          </button>
          <button
            type="button"
            className={`ytm-tab ${tab === 'queue' ? 'is-active' : ''}`}
            onClick={() => setTab('queue')}
          >
            <ListMusic size={13} />
            <span>Queue</span>
            {upcomingTracks.length > 0 && <span className="ytm-badge">{upcomingTracks.length}</span>}
          </button>
          <button
            type="button"
            className={`ytm-tab ${tab === 'liked' ? 'is-active' : ''}`}
            onClick={() => setTab('liked')}
          >
            <Heart size={13} />
            <span>Liked</span>
          </button>
          <button
            type="button"
            className={`ytm-tab ${tab === 'playlists' ? 'is-active' : ''}`}
            onClick={() => {
              setSelectedPlaylist(null);
              setTab('playlists');
            }}
          >
            <Library size={13} />
            <span>Playlists</span>
          </button>
        </nav>
      </div>

      {/* Main Scrollable Content Area */}
      <div className="ytm-body">
        {error && <p className="ytm-error-pill">{error}</p>}

        {/* ==================== HOME TAB ==================== */}
        {tab === 'home' && (
          <div className="ytm-section-stack">
            {!isSpotify && (
              <div className="ytm-mood-strip" role="tablist" aria-label="Moods and genres">
                {MOOD_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={activeMood === chip.id}
                    className={`ytm-mood-chip ${activeMood === chip.id ? 'is-active' : ''}`}
                    onClick={() => setActiveMood(chip.id)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}

            {!isSpotify && activeMood !== 'for_you' ? (
              <section className="ytm-surface-block">
                <div className="ytm-block-head">
                  <div>
                    <span className="ytm-eyebrow">Curated Mix</span>
                    <h3>{MOOD_CHIPS.find((c) => c.id === activeMood)?.label}</h3>
                  </div>
                  {moodTracks.length > 0 && (
                    <div className="ytm-head-actions">
                      <button
                        type="button"
                        className="ytm-pill-action is-accent"
                        onClick={() => onSelectTrack(moodTracks[0], moodTracks)}
                      >
                        <Play size={11} fill="currentColor" /> Play all
                      </button>
                      <button
                        type="button"
                        className="ytm-pill-action"
                        onClick={() => playShuffled(moodTracks)}
                        title="Shuffle mix"
                        aria-label="Shuffle mix"
                      >
                        <Shuffle size={12} />
                      </button>
                    </div>
                  )}
                </div>
                {moodLoading ? (
                  renderSkeletonRows(6)
                ) : moodTracks.length === 0 ? (
                  <p className="helper-text">No tracks returned for this mood right now.</p>
                ) : (
                  <ul className="ytm-track-list">
                    {moodTracks.map((t) => renderTrackRow(t, moodTracks))}
                  </ul>
                )}
              </section>
            ) : isSpotify && !auth.spotify.authenticated ? (
              <>
                {renderNowPlayingHero()}
                {renderConnectGate(
                  <Disc3 size={24} />,
                  'Connect Spotify',
                  'Sign in with Spotify to search tracks, play via Spotify Connect (or in-app audio), and browse your Liked Songs and playlists.'
                )}
              </>
            ) : (
              <>
                {renderNowPlayingHero()}

                {listenAgainShelf.length > 0 && (
                  <section className="ytm-block">
                    <div className="ytm-block-head">
                      <div>
                        <span className="ytm-eyebrow">Recently Played</span>
                        <h3>Listen again</h3>
                      </div>
                    </div>
                    <div className="ytm-card-rail">
                      {listenAgainShelf.slice(0, 10).map((t) => {
                        const isCur = currentTrack !== null && t.id === currentTrack.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className={`ytm-art-card ${isCur ? 'is-active' : ''}`}
                            onClick={() =>
                              isCur ? onTogglePlay() : onSelectTrack(t, listenAgainShelf)
                            }
                          >
                            <div className="ytm-art-card-img-wrap">
                              {t.artworkUrl && (
                                <img
                                  src={`/api/artwork?url=${encodeURIComponent(t.artworkUrl)}`}
                                  alt=""
                                  className="ytm-art-card-img"
                                  loading="lazy"
                                />
                              )}
                              <span className="ytm-card-play" aria-hidden="true">
                                {isCur && isPlaying ? (
                                  <Pause size={12} fill="currentColor" />
                                ) : (
                                  <Play size={12} fill="currentColor" className="play-nudge" />
                                )}
                              </span>
                            </div>
                            <span className="ytm-card-title">{t.title}</span>
                            <span className="ytm-card-sub">{t.artist}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {currentTrack ? (
                  <section className="ytm-surface-block">
                    <div className="ytm-block-head">
                      <div>
                        <span className="ytm-eyebrow">Similar to {currentTrack.title}</span>
                        <h3>Quick picks</h3>
                      </div>
                      <button
                        type="button"
                        className="ytm-pill-action is-accent"
                        onClick={() => onStartRadio(currentTrack)}
                      >
                        <Radio size={12} /> Start radio
                      </button>
                    </div>

                    {radioLoading && radioSuggestions.length === 0 ? (
                      renderSkeletonRows(5)
                    ) : radioSuggestions.length > 0 ? (
                      <ul className="ytm-track-list">
                        {radioSuggestions.slice(0, 8).map((t) => renderTrackRow(t, radioSuggestions))}
                      </ul>
                    ) : (
                      <p className="helper-text">
                        Play any track to generate live {providerName} suggestions.
                      </p>
                    )}
                  </section>
                ) : (
                  <div className="ytm-auth-empty">
                    <span className="ytm-empty-icon">
                      <Disc3 size={24} />
                    </span>
                    <h4>Start listening</h4>
                    <p>
                      {isSpotify
                        ? 'Search Spotify above, paste a Spotify track link, or open your Liked Songs and Playlists.'
                        : 'Search for any song or artist above, paste a YouTube Music link, or pick a mood chip to begin.'}
                    </p>
                    {!isSpotify ? (
                      <button
                        type="button"
                        className="ytm-cta-btn"
                        onClick={() => setActiveMood('trending')}
                      >
                        <Sparkles size={14} /> Explore Trending
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ytm-cta-btn"
                        onClick={() => setTab('liked')}
                      >
                        <Heart size={14} /> Open Liked Songs
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ==================== UP NEXT / QUEUE & AUTOPLAY TAB ==================== */}
        {tab === 'queue' && (
          <div className="ytm-section-stack">
            {renderNowPlayingHero()}

            <div className="ytm-queue-controls">
              <div className="ytm-autoplay-row">
                <div>
                  <div className="ytm-auto-title">
                    <Sparkles size={13} /> Endless Autoplay
                  </div>
                  <div className="ytm-auto-sub">
                    Stream similar {providerName} picks after queue ends
                  </div>
                </div>
                <LumnSwitch
                  checked={autoplayEnabled}
                  onChange={onToggleAutoplay}
                  ariaLabel="Toggle Autoplay"
                />
              </div>

              <div className="ytm-queue-btn-row">
                <button
                  type="button"
                  className={`ytm-mode-btn ${shuffleEnabled ? 'is-active' : ''}`}
                  onClick={onToggleShuffle}
                  title={`Shuffle related ${providerName} tracks`}
                >
                  <Shuffle size={13} />
                  <span>{shuffleEnabled ? 'Shuffled' : 'Shuffle'}</span>
                </button>
                <button
                  type="button"
                  className={`ytm-mode-btn ${repeatMode !== 'off' ? 'is-active' : ''}`}
                  onClick={onCycleRepeat}
                >
                  {repeatMode === 'one' ? <Repeat1 size={13} /> : <Repeat size={13} />}
                  <span>
                    {repeatMode === 'off'
                      ? 'Repeat off'
                      : repeatMode === 'all'
                        ? 'Repeat all'
                        : 'Repeat one'}
                  </span>
                </button>
                <button
                  type="button"
                  className="ytm-mode-btn"
                  disabled={!currentTrack}
                  onClick={() => {
                    if (currentTrack) onStartRadio(currentTrack);
                  }}
                >
                  <Radio size={13} />
                  <span>New radio</span>
                </button>
              </div>
            </div>

            <section className="ytm-surface-block">
              <div className="ytm-block-head">
                <div>
                  <span className="ytm-eyebrow">Queue</span>
                  <h3>Up next · {upcomingTracks.length}</h3>
                </div>
                {upcomingTracks.length > 0 && (
                  <button type="button" className="ytm-text-btn" onClick={onClearUpcoming}>
                    <Trash2 size={12} /> Clear
                  </button>
                )}
              </div>
              {upcomingTracks.length === 0 ? (
                <p className="helper-text">
                  {autoplayEnabled
                    ? 'Queue empty · Autoplay will seamlessly continue with the tracks below.'
                    : 'No upcoming tracks queued. Enable Autoplay or add songs from Home or Search.'}
                </p>
              ) : (
                <ul className="ytm-track-list">
                  {upcomingTracks.map((t) => renderTrackRow(t, queue, { removable: true }))}
                </ul>
              )}
            </section>

            {autoplayEnabled && currentTrack && autoplayPreview.length > 0 && (
              <section className="ytm-surface-block">
                <div className="ytm-block-head">
                  <div>
                    <span className="ytm-eyebrow">Queued automatically</span>
                    <h3>Autoplay · Similar tracks</h3>
                  </div>
                </div>
                <ul className="ytm-track-list">
                  {autoplayPreview.map((t) => renderTrackRow(t, [currentTrack, ...autoplayPreview]))}
                </ul>
              </section>
            )}
          </div>
        )}

        {/* ==================== LIKED SONGS TAB ==================== */}
        {tab === 'liked' && (
          <div className="ytm-section-stack">
            {!activeAuth.authenticated ? (
              renderConnectGate(
                <Heart size={24} />,
                `Connect ${providerName}`,
                isSpotify
                  ? 'Sign in with Spotify to stream your Liked Songs and personal playlists inside TV-OS.'
                  : 'Sign in with Google to stream your Liked Songs and personal playlists inside TV-OS.'
              )
            ) : (
              <section className="ytm-surface-block">
                <div className="ytm-block-head">
                  <div>
                    <span className="ytm-eyebrow">Your Library</span>
                    <h3>Liked Songs · {likedTracks.length}</h3>
                  </div>
                  <div className="ytm-head-actions">
                    {likedTracks.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="ytm-pill-action is-accent"
                          onClick={() => onSelectTrack(likedTracks[0], likedTracks)}
                        >
                          <Play size={11} fill="currentColor" /> Play
                        </button>
                        <button
                          type="button"
                          className="ytm-pill-action"
                          onClick={() => playShuffled(likedTracks)}
                          title="Shuffle liked songs"
                          aria-label="Shuffle liked songs"
                        >
                          <Shuffle size={12} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="ytm-pill-action"
                      onClick={() => void loadLiked()}
                      title="Refresh liked songs"
                      aria-label="Refresh liked songs"
                    >
                      <RefreshCw size={12} />
                    </button>
                  </div>
                </div>
                {busy ? (
                  renderSkeletonRows(6)
                ) : likedTracks.length === 0 ? (
                  <p className="helper-text">No liked tracks found on this account.</p>
                ) : (
                  <ul className="ytm-track-list">
                    {likedTracks.map((t) => renderTrackRow(t, likedTracks))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}

        {/* ==================== PLAYLISTS TAB ==================== */}
        {tab === 'playlists' && (
          <div className="ytm-section-stack">
            {!activeAuth.authenticated ? (
              renderConnectGate(
                <Library size={24} />,
                `Your ${providerName} Playlists`,
                isSpotify
                  ? 'Sign in with Spotify to browse and play all your saved playlists.'
                  : 'Sign in with Google to browse and play all your saved playlists.'
              )
            ) : !selectedPlaylist ? (
              <section className="ytm-block">
                <div className="ytm-block-head">
                  <div>
                    <span className="ytm-eyebrow">Your Library</span>
                    <h3>Playlists</h3>
                  </div>
                  <button
                    type="button"
                    className="ytm-pill-action"
                    onClick={() => void loadPlaylists()}
                    title="Refresh playlists"
                    aria-label="Refresh playlists"
                  >
                    <RefreshCw size={12} />
                  </button>
                </div>
                {busy ? (
                  renderSkeletonRows(5)
                ) : (
                  <div className="ytm-playlist-grid">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        className="ytm-playlist-card"
                        onClick={() => void openPlaylist(pl)}
                      >
                        <div className="ytm-playlist-art-wrap">
                          {pl.artworkUrl ? (
                            <img
                              src={`/api/artwork?url=${encodeURIComponent(pl.artworkUrl)}`}
                              alt=""
                              className="ytm-playlist-art"
                              loading="lazy"
                            />
                          ) : (
                            <div className="ytm-playlist-placeholder">
                              <Disc3 size={26} />
                            </div>
                          )}
                          <span className="ytm-card-play" aria-hidden="true">
                            <Play size={13} fill="currentColor" className="play-nudge" />
                          </span>
                        </div>
                        <span className="ytm-card-title">{pl.title}</span>
                        <span className="ytm-card-sub">{pl.itemCount} tracks</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="ytm-surface-block">
                <button
                  type="button"
                  className="ytm-back-btn"
                  onClick={() => setSelectedPlaylist(null)}
                >
                  <ChevronLeft size={15} /> Back to playlists
                </button>

                <div className="ytm-playlist-hero">
                  <div className="ytm-playlist-hero-art">
                    {selectedPlaylist.artworkUrl ? (
                      <img
                        src={`/api/artwork?url=${encodeURIComponent(selectedPlaylist.artworkUrl)}`}
                        alt=""
                      />
                    ) : (
                      <Disc3 size={26} />
                    )}
                  </div>
                  <div className="ytm-playlist-hero-meta">
                    <span className="ytm-eyebrow">Playlist</span>
                    <h3>{selectedPlaylist.title}</h3>
                    <p>{playlistTracks.length} tracks</p>
                    {playlistTracks.length > 0 && (
                      <div className="ytm-head-actions">
                        <button
                          type="button"
                          className="ytm-pill-action is-accent"
                          onClick={() => onSelectTrack(playlistTracks[0], playlistTracks)}
                        >
                          <Play size={11} fill="currentColor" /> Play
                        </button>
                        <button
                          type="button"
                          className="ytm-pill-action"
                          onClick={() => playShuffled(playlistTracks)}
                        >
                          <Shuffle size={12} /> Shuffle
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {busy ? (
                  renderSkeletonRows(6)
                ) : (
                  <ul className="ytm-track-list">
                    {playlistTracks.map((t) => renderTrackRow(t, playlistTracks))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}

        {/* ==================== SEARCH RESULTS TAB ==================== */}
        {tab === 'search' && (
          <div className="ytm-section-stack">
            {!lastQuery && !busy ? (
              <div className="ytm-auth-empty">
                <span className="ytm-empty-icon">
                  <Search size={24} />
                </span>
                <h4>Search {providerName}</h4>
                <p>
                  Find any song, artist, or album — or paste a {providerName} track link in the bar above.
                </p>
              </div>
            ) : (
              <section className="ytm-surface-block">
                <button
                  type="button"
                  className="ytm-back-btn"
                  onClick={() => setTab('home')}
                >
                  <ChevronLeft size={15} /> Back to Home
                </button>
                <div className="ytm-block-head">
                  <div>
                    <span className="ytm-eyebrow">Search Results</span>
                    <h3>&ldquo;{lastQuery}&rdquo;</h3>
                    <p>{searchTracks.length} playable tracks</p>
                  </div>
                  {searchTracks.length > 0 && (
                    <button
                      type="button"
                      className="ytm-pill-action is-accent"
                      onClick={() => onSelectTrack(searchTracks[0], searchTracks)}
                    >
                      <Play size={11} fill="currentColor" /> Play all
                    </button>
                  )}
                </div>

                {busy ? (
                  renderSkeletonRows(6)
                ) : searchTracks.length === 0 ? (
                  <p className="helper-text">
                    No matching songs found. Try a different title or artist.
                  </p>
                ) : (
                  <ul className="ytm-track-list">
                    {searchTracks.map((t) => renderTrackRow(t, searchTracks))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
