import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Disc3, ListMusic, ListOrdered, Maximize2, Minimize2, Pause, Play, SkipBack, SkipForward, Sparkles, X } from 'lucide-react';
import type { Track } from '../types';

type OverlayMode = 'compact' | 'expanded';

interface DocumentPictureInPicture {
  requestWindow(options: { width: number; height: number; preferInitialWindowPlacement?: boolean }): Promise<Window>;
}

const OVERLAY_SHORTCUT = 'O';
const MODE_SHORTCUT = 'Alt+Shift+M';

function overlaySize(mode: OverlayMode) {
  if (mode === 'compact') return { width: 304, height: 56 };
  return {
    width: Math.min(480, Math.max(240, Math.floor(window.screen.availWidth * 0.23))),
    height: Math.max(280, Math.floor(window.screen.availHeight * 0.48)),
  };
}

function prepareWindow(pip: Window) {
  pip.document.title = 'TV-OS';
  pip.document.documentElement.lang = document.documentElement.lang || 'en';
  pip.document.body.className = 'floating-player-window';
  for (const element of document.querySelectorAll('link[rel="stylesheet"], style')) {
    pip.document.head.appendChild(element.cloneNode(true));
  }
}

export function useFloatingPlayer(onToggleQueue: () => void) {
  const [mode, setMode] = useState<OverlayMode>('compact');
  const [open, setOpen] = useState(false);
  const [surface, setSurface] = useState<Window | null>(null);
  const windowRef = useRef<Window | null>(null);
  const openingRef = useRef(false);

  const close = useCallback(() => {
    const pip = windowRef.current;
    windowRef.current = null;
    if (pip && !pip.closed) pip.close();
    setSurface(null);
    setOpen(false);
  }, []);

  const toggle = useCallback(async () => {
    if (open) {
      close();
      return;
    }
    if (openingRef.current) return;
    openingRef.current = true;
    const api = (window as Window & { documentPictureInPicture?: DocumentPictureInPicture }).documentPictureInPicture;
    try {
      if (api) {
        const pip = await api.requestWindow({ ...overlaySize(mode), preferInitialWindowPlacement: true });
        windowRef.current = pip;
        prepareWindow(pip);
        pip.addEventListener('pagehide', () => {
          if (windowRef.current !== pip) return;
          windowRef.current = null;
          setSurface(null);
          setOpen(false);
        }, { once: true });
        setSurface(pip);
      }
      setOpen(true);
    } catch {
      // Browsers or app-window configurations without Document PiP still get the in-app overlay.
      if (windowRef.current && !windowRef.current.closed) windowRef.current.close();
      windowRef.current = null;
      setSurface(null);
      setOpen(true);
    } finally {
      openingRef.current = false;
    }
  }, [close, mode, open]);

  const toggleMode = useCallback(() => {
    const next = mode === 'compact' ? 'expanded' : 'compact';
    setMode(next);
    if (surface && !surface.closed) {
      const { width, height } = overlaySize(next);
      try {
        surface.resizeTo(width, height);
      } catch {
        // The window remains usable and resizable if its browser restricts this operation.
      }
    }
  }, [mode, surface]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.repeat || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const plain = !event.altKey && !event.shiftKey;
      const overlayModifier = event.altKey && event.shiftKey;
      const letter = event.key.toLowerCase();
      if (letter === 'o' && (plain || overlayModifier)) {
        event.preventDefault();
        void toggle();
      } else if (letter === 'm' && overlayModifier && open) {
        event.preventDefault();
        toggleMode();
      } else if (letter === 'q' && plain) {
        event.preventDefault();
        if (event.currentTarget === surface) window.focus();
        onToggleQueue();
      }
    };
    window.addEventListener('keydown', onKey);
    surface?.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      surface?.removeEventListener('keydown', onKey);
    };
  }, [open, surface, toggle, toggleMode, onToggleQueue]);

  useEffect(() => () => { windowRef.current?.close(); }, []);

  return { mode, open, surface, toggle, toggleMode, close };
}

interface FloatingPlayerProps {
  mode: OverlayMode;
  surface: Window | null;
  track: Track | null;
  artworkUrl: string;
  hotColor: string;
  deepColor: string;
  playing: boolean;
  lyricsStyle: string;
  lyrics: ReactNode;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onLibrary: () => void;
  onQueue: () => void;
  onLyricsStyle: () => void;
  onToggleMode: () => void;
  onClose: () => void;
}

export function FloatingPlayer({ mode, surface, track, artworkUrl, hotColor, deepColor, playing, lyricsStyle, lyrics, onPlayPause, onPrevious, onNext, onLibrary, onQueue, onLyricsStyle, onToggleMode, onClose }: FloatingPlayerProps) {
  const expanded = mode === 'expanded';
  const modeLabel = expanded ? 'Compact overlay' : 'Expand lyrics overlay';
  const modeButton = (
    <button type="button" className="floating-player-button" aria-label={modeLabel} title={`${modeLabel} (${MODE_SHORTCUT})`} onClick={onToggleMode}>
      {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  );
  const closeButton = !surface && (
    <button type="button" className="floating-player-button" aria-label="Close overlay" title={`Close overlay (${OVERLAY_SHORTCUT})`} onClick={onClose}>
      <X size={16} />
    </button>
  );
  const content = (
    <section
      className={`floating-player ${expanded ? 'is-expanded' : 'is-compact'} ${surface ? 'is-detached' : 'is-inline'}`}
      style={{ '--hot': hotColor, '--deep': deepColor } as CSSProperties}
      aria-label={`${expanded ? 'Expanded' : 'Compact'} music overlay`}
    >
      {expanded && (
        <>
          <header className="floating-player-track">
            <div className="floating-player-poster">
              {track && artworkUrl ? <img src={artworkUrl} alt={`${track.title} artwork`} /> : <Disc3 size={30} aria-hidden="true" />}
            </div>
            <div className="floating-player-track-text">
              <h2 title={track?.title}>{track?.title ?? 'Pick a song to play'}</h2>
              <p title={track?.artist}>{track?.artist ?? 'YouTube Music'}</p>
            </div>
          </header>
          <div className="floating-player-lyrics">{lyrics}</div>
        </>
      )}
        <div className="floating-player-controls" role="group" aria-label="Playback and library controls">
          <button type="button" className="floating-player-button" aria-label="Previous track" title="Previous track" disabled={!track} onClick={onPrevious}><SkipBack size={17} fill="currentColor" /></button>
          <button type="button" className="floating-player-button is-play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={onPlayPause}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button>
          <button type="button" className="floating-player-button" aria-label="Next track" title="Next track" disabled={!track} onClick={onNext}><SkipForward size={17} fill="currentColor" /></button>
          <span className="floating-player-divider" aria-hidden="true" />
          <button type="button" className="floating-player-button" data-library-trigger="true" aria-label="Open YouTube Music sidebar" title="YouTube Music" onClick={onLibrary}><ListMusic size={17} /></button>
          <button type="button" className="floating-player-button" data-library-trigger="true" aria-label="Open queue" title="Queue (Q)" onClick={onQueue}><ListOrdered size={17} /></button>
          <button type="button" className="floating-player-button" aria-label={`Switch lyrics style, current style ${lyricsStyle}`} title={`Switch lyrics style · ${lyricsStyle}`} disabled={!track} onClick={onLyricsStyle}><Sparkles size={17} /></button>
          {modeButton}
          {closeButton}
        </div>
    </section>
  );
  return surface ? createPortal(content, surface.document.body) : content;
}
