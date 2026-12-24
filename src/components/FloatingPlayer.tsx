import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Disc3, Check, ListMusic, Maximize2, MicVocal, Minimize2, Orbit, PanelTopOpen, Pause, Play, SkipBack, SkipForward, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { desktop, focusMain, openDesktopSurface } from '../desktop';
import type { Track } from '../types';

type OverlayMode = 'compact' | 'expanded';

interface DocumentPictureInPicture {
  requestWindow(options: { width: number; height: number; preferInitialWindowPlacement?: boolean }): Promise<Window>;
}

const OVERLAY_SHORTCUT = 'O';
const MODE_SHORTCUT = 'Alt+Shift+M';

// The desktop shell has no title bar; the overlay draws this strip in its own colour instead.
const STRIP_HEIGHT = desktop ? 28 : 0;

function overlaySize(mode: OverlayMode) {
  if (mode === 'compact') return { width: 344, height: (desktop ? 56 : 66) + STRIP_HEIGHT };
  return {
    width: Math.min(480, Math.max(240, Math.floor(window.screen.availWidth * 0.23))),
    height: Math.max(280, Math.floor(window.screen.availHeight * 0.48)) + STRIP_HEIGHT,
  };
}

function resizePiPWindow(pip: Window, { width, height }: { width: number; height: number }) {
  if (pip.closed) return;
  try {
    if (desktop) {
      desktop.resizeOverlay(width, height);
      return;
    }
    // resizeTo takes outer window size, so add the Document PiP chrome delta
    const chromeW = Math.max(0, pip.outerWidth - pip.innerWidth);
    const chromeH = Math.max(0, pip.outerHeight - pip.innerHeight);
    pip.resizeTo(width + chromeW, height + chromeH);
  } catch {
    // The window remains usable and resizable if its browser restricts this operation.
  }
}

function prepareWindow(pip: Window) {
  pip.document.title = 'TV-OS';
  pip.document.documentElement.lang = document.documentElement.lang || 'en';
  pip.document.body.className = 'floating-player-window';
  for (const element of document.querySelectorAll('link[rel="stylesheet"], style')) {
    pip.document.head.appendChild(element.cloneNode(true));
  }
}

export function useFloatingPlayer(onOpenLibrary: () => void) {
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
      if (desktop || api) {
        const size = overlaySize(mode);
        const pip = desktop
          ? openDesktopSurface('tvos-overlay', size)
          : await api!.requestWindow({ ...size, preferInitialWindowPlacement: true });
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
      resizePiPWindow(surface, overlaySize(next));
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
      } else if (letter === 'm' && plain && event.currentTarget === surface) {
        // The main window handles its own M key; this covers the detached overlay.
        event.preventDefault();
        focusMain();
        onOpenLibrary();
      }
    };
    window.addEventListener('keydown', onKey);
    surface?.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      surface?.removeEventListener('keydown', onKey);
    };
  }, [open, surface, toggle, toggleMode, onOpenLibrary]);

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
  volume: number;
  muted: boolean;
  rimEnabled: boolean;
  lyricsStyle: string;
  lyrics: ReactNode;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onLibrary: () => void;
  onVolume: (volume: number) => void;
  onToggleMute: () => void;
  onToggleRim: () => void;
  onLyricsStyle: () => void;
  futureLyrics: boolean;
  onToggleFutureLyrics: () => void;
  onToggleMode: () => void;
  onClose: () => void;
}

export function FloatingPlayer({ mode, surface, track, artworkUrl, hotColor, deepColor, playing, volume, muted, rimEnabled, lyricsStyle, lyrics, onPlayPause, onPrevious, onNext, onLibrary, onVolume, onToggleMute, onToggleRim, onLyricsStyle, futureLyrics, onToggleFutureLyrics, onToggleMode, onClose }: FloatingPlayerProps) {
  const expanded = mode === 'expanded';
  const [volumeOpen, setVolumeOpen] = useState(false);
  const level = muted ? 0 : volume;
  const frameless = Boolean(desktop && surface);
  const iconSize = frameless ? 14 : 17;
  const VolumeIcon = level === 0 ? VolumeX : Volume2;
  const small = frameless ? 'is-small' : '';
  const soundButtons = (
    <>
      <button type="button" className={`floating-player-button ${small}`} aria-label="Volume" aria-expanded={volumeOpen} title={`Volume · ${level}%`} onClick={() => setVolumeOpen((v) => !v)}><VolumeIcon size={iconSize} /></button>
      <button type="button" className={`floating-player-button ${small} ${rimEnabled ? 'is-on' : ''}`} aria-label="Rim light" aria-pressed={rimEnabled} title={rimEnabled ? 'Rim light: on' : 'Rim light: off'} onClick={onToggleRim}><Orbit size={iconSize} /></button>
    </>
  );
  const modeLabel = expanded ? 'Compact overlay' : 'Expand lyrics overlay';
  const modeButton = (
    <button type="button" className="floating-player-button" aria-label={modeLabel} title={`${modeLabel} (${MODE_SHORTCUT})`} onClick={onToggleMode}>
      {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  );
  // Chrome draws its own back and close buttons above a detached overlay.
  const backButton = (
    <button type="button" className="floating-player-button is-small" aria-label="Back to TV-OS" title="Back to TV-OS" onClick={focusMain}>
      <PanelTopOpen size={14} />
    </button>
  );
  const closeButton = (
    <button type="button" className="floating-player-button is-small" aria-label="Close overlay" title={`Close overlay (${OVERLAY_SHORTCUT})`} onClick={onClose}>
      <X size={14} />
    </button>
  );
  const content = (
    <section
      className={`floating-player ${expanded ? 'is-expanded' : 'is-compact'} ${surface ? 'is-detached' : 'is-inline'} ${frameless ? 'is-frameless' : ''}`}
      style={{ '--hot': hotColor, '--deep': deepColor } as CSSProperties}
      aria-label={`${expanded ? 'Expanded' : 'Compact'} music overlay`}
    >
      {frameless && (
        <div className="floating-player-strip">
          {soundButtons}
          <span className="floating-player-strip-gap" />
          {backButton}
          {closeButton}
        </div>
      )}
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
      {volumeOpen ? (
        <div
          className="floating-player-controls"
          role="group"
          aria-label="Volume controls"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            setVolumeOpen(false);
          }}
        >
          <button type="button" className="floating-player-button" aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'} onClick={onToggleMute}><VolumeIcon size={17} /></button>
          <input type="range" className="floating-player-volume" min={0} max={100} value={level} aria-label="Volume" autoFocus onChange={(event) => onVolume(Number(event.target.value))} />
          <span className="floating-player-volume-value">{level}%</span>
          <button type="button" className="floating-player-button" aria-label="Back to controls" title="Back to controls (Esc)" onClick={() => setVolumeOpen(false)}><Check size={17} /></button>
        </div>
      ) : (
        <div className="floating-player-controls" role="group" aria-label="Playback and library controls">
          <button type="button" className="floating-player-button" aria-label="Previous track" title="Previous track" disabled={!track} onClick={onPrevious}><SkipBack size={17} fill="currentColor" /></button>
          <button type="button" className="floating-player-button is-play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={onPlayPause}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button>
          <button type="button" className="floating-player-button" aria-label="Next track" title="Next track" disabled={!track} onClick={onNext}><SkipForward size={17} fill="currentColor" /></button>
          <span className="floating-player-divider" aria-hidden="true" />
          <button type="button" className="floating-player-button" data-library-trigger="true" aria-label="Open YouTube Music sidebar" title="YouTube Music queue (M)" onClick={onLibrary}><ListMusic size={17} /></button>
          {!frameless && soundButtons}
          <button type="button" className="floating-player-button" aria-label={`Switch lyrics style, current style ${lyricsStyle}`} title={`Switch lyrics style · ${lyricsStyle}`} disabled={!track} onClick={onLyricsStyle}><Sparkles size={17} /></button>
          {expanded && (
            <button type="button" className={`floating-player-button ${futureLyrics ? 'is-on' : ''}`} aria-label="Show future lyrics" aria-pressed={futureLyrics} title={`Future lyrics: ${futureLyrics ? 'on' : 'off'}`} disabled={!track} onClick={onToggleFutureLyrics}><MicVocal size={17} /></button>
          )}
          {modeButton}
          {!surface && closeButton}
        </div>
      )}
    </section>
  );
  return surface ? createPortal(content, surface.document.body) : content;
}
