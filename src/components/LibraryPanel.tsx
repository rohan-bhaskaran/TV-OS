import { useEffect, useState, type FormEvent } from 'react';
import {
  Heart,
  Link2,
  ListMusic,
  LogIn,
  LogOut,
  Music2,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AuthStatus, Playlist, Track } from '../types';
import { extractYouTubeVideoId } from '../lyrics/lrcParser';

interface LibraryPanelProps {
  open: boolean;
  auth: AuthStatus;
  currentTrackId: string | null;
  demoTracks: Track[];
  onSelectTrack: (track: Track, queue: Track[]) => void;
  onLogout: () => void;
  onClose: () => void;
}

type Tab = 'liked' | 'playlists' | 'search' | 'quick';

export function LibraryPanel({
  open,
  auth,
  currentTrackId,
  demoTracks,
  onSelectTrack,
  onLogout,
  onClose,
}: LibraryPanelProps) {
  const [tab, setTab] = useState<Tab>(auth.authenticated ? 'liked' : 'quick');
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [playlistTracks, setPlaylistTracks] = useState<Track[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (auth.authenticated && tab === 'quick') {
      setTab('liked');
    }
  }, [auth.authenticated, tab]);

  useEffect(() => {
    if (!open || !auth.authenticated) return;
    if (tab === 'liked' && likedTracks.length === 0) {
      setBusy(true);
      setError(null);
      fetch('/api/ytmusic/liked')
        .then((r) => r.json())
        .then((d: { tracks?: Track[]; error?: string }) => {
          if (d.error) throw new Error(d.error);
          setLikedTracks(d.tracks || []);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load liked songs'))
        .finally(() => setBusy(false));
    } else if (tab === 'playlists' && playlists.length === 0) {
      setBusy(true);
      setError(null);
      fetch('/api/ytmusic/playlists')
        .then((r) => r.json())
        .then((d: { playlists?: Playlist[]; error?: string }) => {
          if (d.error) throw new Error(d.error);
          setPlaylists(d.playlists || []);
        })
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load playlists'))
        .finally(() => setBusy(false));
    }
  }, [open, auth.authenticated, tab, likedTracks.length, playlists.length]);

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

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/ytmusic/search?q=${encodeURIComponent(searchQuery.trim())}`);
      const data = (await res.json()) as { tracks?: Track[]; error?: string };
      if (data.error) throw new Error(data.error);
      setSearchTracks(data.tracks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePasteUrl = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const id = extractYouTubeVideoId(urlInput);
    if (!id) {
      setError('Paste a valid YouTube Music or YouTube URL (or 11-character video ID).');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/ytmusic/oembed?v=${encodeURIComponent(id)}`);
      const data = (await res.json()) as { track?: Track; error?: string };
      if (!data.track) throw new Error(data.error || 'Track not found');
      onSelectTrack(data.track, [data.track, ...demoTracks]);
      setUrlInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resolve track');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const renderTrackList = (tracks: Track[]) => (
    <ul className="track-list">
      {tracks.map((t) => (
        <li key={t.id}>
          <button
            type="button"
            className={t.id === currentTrackId ? 'track-row active' : 'track-row'}
            onClick={() => onSelectTrack(t, tracks)}
          >
            <img
              src={`/api/artwork?url=${encodeURIComponent(t.artworkUrl)}`}
              alt=""
              className="track-thumb"
              loading="lazy"
            />
            <div className="track-meta">
              <span className="track-title">{t.title}</span>
              <span className="track-artist">{t.artist}</span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <aside className="side-drawer side-drawer-left" aria-label="YouTube Music Library">
      <div className="drawer-header">
        <div className="drawer-title">
          <Music2 size={16} />
          <span>YouTube Music</span>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close library">
          <X size={16} />
        </button>
      </div>

      {/* Secure OAuth 2.0 PKCE Card */}
      <div className="oauth-card">
        <div className="oauth-header">
          <ShieldCheck size={15} className="accent-icon" />
          <span>OAuth 2.0 + PKCE (S256)</span>
        </div>

        {auth.authenticated && auth.user ? (
          <div className="oauth-user-row">
            <div className="oauth-user-info">
              {auth.user.picture && (
                <img src={auth.user.picture} alt="" className="avatar" referrerPolicy="no-referrer" />
              )}
              <div>
                <div className="oauth-name">{auth.user.name}</div>
                <div className="oauth-sub">Encrypted server session · youtube.readonly</div>
              </div>
            </div>
            <button type="button" className="chip-btn" onClick={onLogout} title="Sign out and revoke token">
              <LogOut size={13} /> Sign out
            </button>
          </div>
        ) : auth.configured ? (
          <div>
            <p className="helper-text">
              Tokens stay encrypted on the local server (AES-256-GCM) via HttpOnly cookie.
            </p>
            <a href="/api/auth/login" className="action-btn primary-link">
              <LogIn size={15} /> Connect YouTube Music
            </a>
          </div>
        ) : (
          <div>
            <p className="helper-text">
              Add <code>GOOGLE_CLIENT_ID</code> to <code>.env</code> with redirect URI{' '}
              <code>{auth.redirectUri || 'http://127.0.0.1:4174/api/auth/callback'}</code> to connect your
              YouTube Music library.
            </p>
          </div>
        )}
      </div>

      <div className="drawer-tabs">
        <button
          type="button"
          className={tab === 'quick' ? 'tab-btn active' : 'tab-btn'}
          onClick={() => setTab('quick')}
        >
          <Link2 size={13} /> Quick Play
        </button>
        <button
          type="button"
          className={tab === 'liked' ? 'tab-btn active' : 'tab-btn'}
          disabled={!auth.authenticated}
          onClick={() => setTab('liked')}
        >
          <Heart size={13} /> Liked
        </button>
        <button
          type="button"
          className={tab === 'playlists' ? 'tab-btn active' : 'tab-btn'}
          disabled={!auth.authenticated}
          onClick={() => {
            setSelectedPlaylist(null);
            setTab('playlists');
          }}
        >
          <ListMusic size={13} /> Playlists
        </button>
        <button
          type="button"
          className={tab === 'search' ? 'tab-btn active' : 'tab-btn'}
          disabled={!auth.authenticated}
          onClick={() => setTab('search')}
        >
          <Search size={13} /> Search
        </button>
      </div>

      <div className="drawer-body">
        {error && <p className="error-text">{error}</p>}

        {tab === 'quick' && (
          <>
            <form className="inline-form" onSubmit={handlePasteUrl}>
              <input
                id="ytm-paste-url"
                name="trackUrl"
                type="text"
                placeholder="Paste music.youtube.com or youtube.com link…"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
              />
              <button type="submit" className="chip-btn" disabled={busy}>
                Play
              </button>
            </form>
            <div className="section-caption">Featured YouTube Music Tracks</div>
            {renderTrackList(demoTracks)}
          </>
        )}

        {tab === 'liked' && (
          <>
            {busy && <p className="helper-text">Loading liked music…</p>}
            {!busy && likedTracks.length === 0 && <p className="helper-text">No liked tracks found.</p>}
            {renderTrackList(likedTracks)}
          </>
        )}

        {tab === 'playlists' && !selectedPlaylist && (
          <ul className="track-list">
            {busy && <p className="helper-text">Loading playlists…</p>}
            {playlists.map((pl) => (
              <li key={pl.id}>
                <button type="button" className="track-row" onClick={() => openPlaylist(pl)}>
                  {pl.artworkUrl && (
                    <img
                      src={`/api/artwork?url=${encodeURIComponent(pl.artworkUrl)}`}
                      alt=""
                      className="track-thumb"
                    />
                  )}
                  <div className="track-meta">
                    <span className="track-title">{pl.title}</span>
                    <span className="track-artist">{pl.itemCount} tracks</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}

        {tab === 'playlists' && selectedPlaylist && (
          <>
            <button type="button" className="back-link" onClick={() => setSelectedPlaylist(null)}>
              ← Back to playlists ({selectedPlaylist.title})
            </button>
            {busy ? <p className="helper-text">Loading tracks…</p> : renderTrackList(playlistTracks)}
          </>
        )}

        {tab === 'search' && (
          <>
            <form className="inline-form" onSubmit={handleSearch}>
              <input
                id="ytm-search-query"
                name="searchQuery"
                type="text"
                placeholder="Search songs or artists on YouTube Music…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" className="chip-btn" disabled={busy}>
                Go
              </button>
            </form>
            {busy && <p className="helper-text">Searching…</p>}
            {renderTrackList(searchTracks)}
          </>
        )}
      </div>
    </aside>
  );
}
