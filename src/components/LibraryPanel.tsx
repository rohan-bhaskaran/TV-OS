import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  Heart,
  Home,
  Library,
  ListEnd,
  ListMusic,
  ListPlus,
  LogIn,
  LogOut,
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
import type { AuthStatus, Playlist, RepeatMode, Track } from '../types';
import { extractYouTubeVideoId } from '../lyrics/lrcParser';
import { LumnSwitch } from './glass/LumnSwitch';

interface LibraryPanelProps {
  open: boolean;
  auth: AuthStatus;
  currentTrack: Track;
  isPlaying: boolean;
  queue: Track[];
  history: Track[];
  radioSuggestions: Track[];
  radioLoading: boolean;
  demoTracks: Track[];
  autoplayEnabled: boolean;
  shuffleEnabled: boolean;
  repeatMode: RepeatMode;
  onSelectTrack: (track: Track, queue?: Track[]) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onClearUpcoming: () => void;
  onStartRadio: (seed: Track) => void;
  onToggleAutoplay: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onLogout: () => void;
  onClose: () => void;
}

type Tab = 'home' | 'queue' | 'liked' | 'playlists' | 'search';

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
  auth,
  currentTrack,
  isPlaying,
  queue,
  history,
  radioSuggestions,
  radioLoading,
  demoTracks,
  autoplayEnabled,
  shuffleEnabled,
  repeatMode,
  onSelectTrack,
  onPlayNext,
  onAddToQueue,
  onRemoveFromQueue,
  onClearUpcoming,
  onStartRadio,
  onToggleAutoplay,
  onToggleShuffle,
  onCycleRepeat,
  onLogout,
  onClose,
}: LibraryPanelProps) {
  const [tab, setTab] = useState<Tab>('home');
  const [activeMood, setActiveMood] = useState<string>('for_you');
  const [moodTracks, setMoodTracks] = useState<Track[]>([]);
  const [moodLoading, setMoodLoading] = useState(false);

  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);

  const [searchInput, setSearchInput] = useState('');
  const [autocomplete, setAutocomplete] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [lastQuery, setLastQuery] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  // Dismiss sheet when clicking outside (matching Settings popover behavior)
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

  // Live debounced YouTube search autocomplete
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!open || trimmed.length < 2 || extractYouTubeVideoId(trimmed)) {
      setAutocomplete([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      fetch(`/api/ytmusic/autocomplete?q=${encodeURIComponent(trimmed)}`)
        .then((r) => r.json())
        .then((d: { suggestions?: string[] }) => {
          if (active) setAutocomplete(Array.isArray(d.suggestions) ? d.suggestions : []);
        })
        .catch(() => {
          if (active) setAutocomplete([]);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, searchInput]);

  // Fetch mood / genre feed when user taps a mood chip
  useEffect(() => {
    if (!open || activeMood === 'for_you') return;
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
  }, [open, activeMood]);

  const loadLiked = useCallback(async () => {
    if (!auth.authenticated) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/ytmusic/liked');
      const data = (await res.json()) as { tracks?: Track[]; error?: string };
      if (data.error) throw new Error(data.error);
      setLikedTracks(data.tracks || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load liked songs');
    } finally {
      setBusy(false);
    }
  }, [auth.authenticated]);

  const loadPlaylists = useCallback(async () => {
    if (!auth.authenticated) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/ytmusic/playlists');
      const data = (await res.json()) as { playlists?: Playlist[]; error?: string };
      if (data.error) throw new Error(data.error);
      setPlaylists(data.playlists || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load playlists');
    } finally {
      setBusy(false);
    }
  }, [auth.authenticated]);

  useEffect(() => {
    if (!open || !auth.authenticated) return;
    if (tab === 'liked' && likedTracks.length === 0) {
      void loadLiked();
    } else if (tab === 'playlists' && playlists.length === 0) {
      void loadPlaylists();
    }
  }, [open, auth.authenticated, tab, likedTracks.length, playlists.length, loadLiked, loadPlaylists]);

  const openPlaylist = async (pl: Playlist) => {
    setSelectedPlaylist(pl);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/ytmusic/playlist-items?playlistId=${encodeURIComponent(pl.id)}&title=${encodeURIComponent(pl.title)}`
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

    // 1. Direct YouTube / YouTube Music link or 11-char video ID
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

    // 2. Full YouTube Music search (works with or without Google OAuth)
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
    void runSearchOrUrl(searchInput);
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
    () => queue.findIndex((t) => t.id === currentTrack.id),
    [queue, currentTrack.id]
  );

  const upcomingTracks = useMemo(() => {
    if (currentIdx < 0) return queue;
    return queue.slice(currentIdx + 1);
  }, [queue, currentIdx]);

  const autoplayPreview = useMemo(() => {
    const queuedIds = new Set(queue.map((t) => t.id));
    queuedIds.add(currentTrack.id);
    return radioSuggestions.filter((t) => !queuedIds.has(t.id)).slice(0, 8);
  }, [queue, currentTrack.id, radioSuggestions]);

  if (!open) return null;

  const renderTrackRow = (
    track: Track,
    sourceList: Track[],
    opts?: { removable?: boolean; isCurrentRow?: boolean }
  ) => {
    const active = opts?.isCurrentRow ?? track.id === currentTrack.id;
    const durStr = formatDuration(track.duration);

    return (
      <li key={track.id} className={`ytm-row-item ${active ? 'is-active' : ''}`}>
        <button
          type="button"
          className="ytm-row-main"
          onClick={() => onSelectTrack(track, sourceList)}
        >
          <div className="ytm-thumb-wrap">
            <img
              src={`/api/artwork?url=${encodeURIComponent(track.artworkUrl)}`}
              alt=""
              className="ytm-thumb"
              loading="lazy"
            />
            <span className="ytm-thumb-overlay" aria-hidden="true">
              {active && isPlaying ? (
                <span className="ytm-eq-bars">
                  <span />
                  <span />
                  <span />
                </span>
              ) : (
                <Play size={14} fill="currentColor" />
              )}
            </span>
          </div>

          <div className="ytm-row-meta">
            <span className="ytm-row-title">{track.title}</span>
            <span className="ytm-row-sub">
              {track.artist}
              {durStr ? ` · ${durStr}` : ''}
            </span>
          </div>
        </button>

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
      </li>
    );
  };

  return (
    <aside ref={sheetRef} className="ytm-sheet liquid-glass" aria-label="YouTube Music">
      {/* Top Brand + Account Header */}
      <div className="ytm-header">
        <div className="ytm-brand">
          <span className="ytm-logo-badge" aria-hidden="true">
            <Play size={11} fill="#ffffff" />
          </span>
          <span className="ytm-brand-name">YouTube Music</span>
        </div>

        <div className="ytm-header-right">
          {auth.authenticated && auth.user ? (
            <div className="ytm-user-pill">
              {auth.user.picture && (
                <img
                  src={auth.user.picture}
                  alt=""
                  className="ytm-user-avatar"
                  referrerPolicy="no-referrer"
                />
              )}
              <span className="ytm-user-name">{auth.user.name}</span>
              <button
                type="button"
                className="ytm-user-out"
                onClick={onLogout}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut size={13} />
              </button>
            </div>
          ) : auth.configured ? (
            <a href="/api/auth/login" className="ytm-connect-pill">
              <LogIn size={13} />
              <span>Connect</span>
            </a>
          ) : null}

          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close YouTube Music">
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Unified Instant Search & Link Bar with Live Autocomplete */}
      <div className="ytm-search-bar-wrap" ref={searchWrapRef}>
        <form className="ytm-search-form" onSubmit={handleSearchSubmit}>
          <Search size={15} className="ytm-search-icon" aria-hidden="true" />
          <input
            id="ytm-global-search"
            name="ytmSearch"
            type="text"
            autoComplete="off"
            placeholder="Search songs, artists, or paste a YouTube Music link…"
            value={searchInput}
            onFocus={() => setShowSuggestions(true)}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setShowSuggestions(true);
            }}
          />
          {searchInput && (
            <button
              type="button"
              className="ytm-clear-input"
              onClick={() => {
                setSearchInput('');
                setAutocomplete([]);
              }}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </form>

        {showSuggestions && autocomplete.length > 0 && (
          <ul className="ytm-autocomplete" role="listbox" aria-label="Search suggestions">
            {autocomplete.map((item) => (
              <li key={item}>
                <button
                  type="button"
                  className="ytm-auto-item"
                  onClick={() => {
                    setSearchInput(item);
                    void runSearchOrUrl(item);
                  }}
                >
                  <Search size={13} />
                  <span>{item}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 5-Tab YouTube Music Navigation Bar */}
      <nav className="ytm-tabs" aria-label="YouTube Music sections">
        <button
          type="button"
          className={`ytm-tab ${tab === 'home' ? 'is-active' : ''}`}
          onClick={() => setTab('home')}
        >
          <Home size={14} />
          <span>Home</span>
        </button>
        <button
          type="button"
          className={`ytm-tab ${tab === 'queue' ? 'is-active' : ''}`}
          onClick={() => setTab('queue')}
        >
          <ListMusic size={14} />
          <span>Up Next</span>
          <span className="ytm-badge">{upcomingTracks.length}</span>
        </button>
        <button
          type="button"
          className={`ytm-tab ${tab === 'liked' ? 'is-active' : ''}`}
          onClick={() => setTab('liked')}
        >
          <Heart size={14} />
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
          <Library size={14} />
          <span>Playlists</span>
        </button>
        <button
          type="button"
          className={`ytm-tab ${tab === 'search' ? 'is-active' : ''}`}
          onClick={() => setTab('search')}
        >
          <Search size={14} />
          <span>Search</span>
        </button>
      </nav>

      {/* Main Scrollable Content Area */}
      <div className="ytm-body">
        {error && <p className="error-text">{error}</p>}

        {/* ==================== HOME TAB ==================== */}
        {tab === 'home' && (
          <div className="ytm-section-stack">
            {/* Horizontal Mood / Genre Chips */}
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

            {activeMood !== 'for_you' ? (
              <section className="ytm-block">
                <div className="ytm-block-head">
                  <div>
                    <h3>{MOOD_CHIPS.find((c) => c.id === activeMood)?.label} Mix</h3>
                    <p>Live YouTube Music picks</p>
                  </div>
                  {moodTracks.length > 0 && (
                    <div className="ytm-head-actions">
                      <button
                        type="button"
                        className="ytm-pill-action"
                        onClick={() => onSelectTrack(moodTracks[0], moodTracks)}
                      >
                        <Play size={12} fill="currentColor" /> Play all
                      </button>
                      <button
                        type="button"
                        className="ytm-pill-action"
                        onClick={() => playShuffled(moodTracks)}
                      >
                        <Shuffle size={12} />
                      </button>
                    </div>
                  )}
                </div>
                {moodLoading ? (
                  <p className="helper-text">Loading {activeMood} mix…</p>
                ) : moodTracks.length === 0 ? (
                  <p className="helper-text">No tracks returned for this mood right now.</p>
                ) : (
                  <ul className="ytm-track-list">
                    {moodTracks.map((t) => renderTrackRow(t, moodTracks))}
                  </ul>
                )}
              </section>
            ) : (
              <>
                {/* Listen Again Horizontal Shelf */}
                {history.length > 0 && (
                  <section className="ytm-block">
                    <div className="ytm-block-head">
                      <h3>Listen again</h3>
                    </div>
                    <div className="ytm-card-rail">
                      {history.slice(0, 8).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className={`ytm-art-card ${t.id === currentTrack.id ? 'is-active' : ''}`}
                          onClick={() => onSelectTrack(t, history)}
                        >
                          <div className="ytm-art-card-img-wrap">
                            <img
                              src={`/api/artwork?url=${encodeURIComponent(t.artworkUrl)}`}
                              alt=""
                              className="ytm-art-card-img"
                              loading="lazy"
                            />
                            <span className="ytm-card-play">
                              <Play size={13} fill="currentColor" />
                            </span>
                          </div>
                          <span className="ytm-card-title">{t.title}</span>
                          <span className="ytm-card-sub">{t.artist}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Quick Picks / Live Radio Suggestions from Current Track */}
                <section className="ytm-block">
                  <div className="ytm-block-head">
                    <div>
                      <h3>Quick picks</h3>
                      <p>Similar to {currentTrack.title}</p>
                    </div>
                    <button
                      type="button"
                      className="ytm-pill-action"
                      onClick={() => onStartRadio(currentTrack)}
                    >
                      <Radio size={12} /> Start radio
                    </button>
                  </div>

                  {radioLoading && radioSuggestions.length === 0 ? (
                    <p className="helper-text">Finding similar tracks on YouTube Music…</p>
                  ) : radioSuggestions.length > 0 ? (
                    <ul className="ytm-track-list">
                      {radioSuggestions.slice(0, 8).map((t) => renderTrackRow(t, radioSuggestions))}
                    </ul>
                  ) : (
                    <p className="helper-text">Play any track to generate live YouTube Music suggestions.</p>
                  )}
                </section>

                {/* Featured Mix */}
                <section className="ytm-block">
                  <div className="ytm-block-head">
                    <div>
                      <h3>Featured mix</h3>
                      <p>Studio-master tracks with instant synced lyrics</p>
                    </div>
                    <button
                      type="button"
                      className="ytm-pill-action"
                      onClick={() => playShuffled(demoTracks)}
                    >
                      <Shuffle size={12} /> Shuffle
                    </button>
                  </div>
                  <ul className="ytm-track-list">
                    {demoTracks.map((t) => renderTrackRow(t, demoTracks))}
                  </ul>
                </section>
              </>
            )}
          </div>
        )}

        {/* ==================== UP NEXT / QUEUE & AUTOPLAY TAB ==================== */}
        {tab === 'queue' && (
          <div className="ytm-section-stack">
            <div className="ytm-queue-controls">
              <div className="ytm-autoplay-row">
                <div>
                  <div className="ytm-auto-title">
                    <Sparkles size={13} /> Autoplay
                  </div>
                  <div className="ytm-auto-sub">Keep playing similar tracks when queue ends</div>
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
                >
                  <Shuffle size={13} />
                  <span>Shuffle</span>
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
                  onClick={() => onStartRadio(currentTrack)}
                >
                  <Radio size={13} />
                  <span>New radio</span>
                </button>
              </div>
            </div>

            <section className="ytm-block">
              <div className="ytm-block-head">
                <h3>Now playing</h3>
              </div>
              <ul className="ytm-track-list">
                {renderTrackRow(currentTrack, queue, { isCurrentRow: true })}
              </ul>
            </section>

            <section className="ytm-block">
              <div className="ytm-block-head">
                <h3>Up next · {upcomingTracks.length}</h3>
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

            {autoplayEnabled && autoplayPreview.length > 0 && (
              <section className="ytm-block">
                <div className="ytm-block-head">
                  <div>
                    <h3>Autoplay · Similar tracks</h3>
                    <p>Queued automatically when Up Next finishes</p>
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
            {!auth.authenticated ? (
              <div className="ytm-auth-empty">
                <Heart size={28} />
                <h4>Connect YouTube Music</h4>
                <p>
                  Sign in with Google to stream your Liked Songs and personal playlists directly inside
                  the app.
                </p>
                {auth.configured ? (
                  <a href="/api/auth/login" className="action-btn primary-link">
                    <LogIn size={15} /> Connect YouTube Music
                  </a>
                ) : (
                  <p className="helper-text">
                    Add <code>GOOGLE_CLIENT_ID</code> to <code>.env</code> with redirect URI{' '}
                    <code>{auth.redirectUri || 'http://127.0.0.1:4174/api/auth/callback'}</code>.
                  </p>
                )}
              </div>
            ) : (
              <section className="ytm-block">
                <div className="ytm-block-head">
                  <div>
                    <h3>Liked Music</h3>
                    <p>{likedTracks.length} tracks from your account</p>
                  </div>
                  <div className="ytm-head-actions">
                    {likedTracks.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="ytm-pill-action"
                          onClick={() => onSelectTrack(likedTracks[0], likedTracks)}
                        >
                          <Play size={12} fill="currentColor" /> Play
                        </button>
                        <button
                          type="button"
                          className="ytm-pill-action"
                          onClick={() => playShuffled(likedTracks)}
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
                {busy && <p className="helper-text">Loading liked music…</p>}
                {!busy && likedTracks.length === 0 && (
                  <p className="helper-text">No liked music tracks found on this account.</p>
                )}
                <ul className="ytm-track-list">
                  {likedTracks.map((t) => renderTrackRow(t, likedTracks))}
                </ul>
              </section>
            )}
          </div>
        )}

        {/* ==================== PLAYLISTS TAB ==================== */}
        {tab === 'playlists' && (
          <div className="ytm-section-stack">
            {!auth.authenticated ? (
              <div className="ytm-auth-empty">
                <Library size={28} />
                <h4>Your YouTube Music Playlists</h4>
                <p>Sign in with Google to browse and play all your saved playlists.</p>
                {auth.configured && (
                  <a href="/api/auth/login" className="action-btn primary-link">
                    <LogIn size={15} /> Connect YouTube Music
                  </a>
                )}
              </div>
            ) : !selectedPlaylist ? (
              <section className="ytm-block">
                <div className="ytm-block-head">
                  <h3>Your playlists</h3>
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
                {busy && <p className="helper-text">Loading playlists…</p>}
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
                            <ListMusic size={22} />
                          </div>
                        )}
                      </div>
                      <span className="ytm-card-title">{pl.title}</span>
                      <span className="ytm-card-sub">{pl.itemCount} tracks</span>
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <section className="ytm-block">
                <button
                  type="button"
                  className="ytm-back-btn"
                  onClick={() => setSelectedPlaylist(null)}
                >
                  <ChevronLeft size={15} /> Back to playlists
                </button>
                <div className="ytm-block-head">
                  <div>
                    <h3>{selectedPlaylist.title}</h3>
                    <p>{playlistTracks.length} tracks</p>
                  </div>
                  {playlistTracks.length > 0 && (
                    <div className="ytm-head-actions">
                      <button
                        type="button"
                        className="ytm-pill-action"
                        onClick={() => onSelectTrack(playlistTracks[0], playlistTracks)}
                      >
                        <Play size={12} fill="currentColor" /> Play
                      </button>
                      <button
                        type="button"
                        className="ytm-pill-action"
                        onClick={() => playShuffled(playlistTracks)}
                      >
                        <Shuffle size={12} />
                      </button>
                    </div>
                  )}
                </div>
                {busy ? (
                  <p className="helper-text">Loading playlist tracks…</p>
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
            <section className="ytm-block">
              <div className="ytm-block-head">
                <div>
                  <h3>{lastQuery ? `Results for "${lastQuery}"` : 'Search YouTube Music'}</h3>
                  <p>
                    {lastQuery
                      ? `${searchTracks.length} playable tracks`
                      : 'Type any song, artist, movie soundtrack, or paste a link above'}
                  </p>
                </div>
                {searchTracks.length > 0 && (
                  <button
                    type="button"
                    className="ytm-pill-action"
                    onClick={() => onSelectTrack(searchTracks[0], searchTracks)}
                  >
                    <Play size={12} fill="currentColor" /> Play all
                  </button>
                )}
              </div>

              {busy ? (
                <p className="helper-text">Searching YouTube Music…</p>
              ) : searchTracks.length === 0 && lastQuery ? (
                <p className="helper-text">No matching songs found. Try a different title or artist.</p>
              ) : (
                <ul className="ytm-track-list">
                  {searchTracks.map((t) => renderTrackRow(t, searchTracks))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}
