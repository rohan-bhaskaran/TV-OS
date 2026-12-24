import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Aperture, Link, ListMusic, MicVocal, Orbit, Pause, PictureInPicture2, Play, RotateCcw, RotateCw,
  Search, SkipBack, SkipForward, Sparkles, Volume2, VolumeX,
} from 'lucide-react';
import '../src/styles.css';
import './style.css';
import { BACKDROP_STYLE_LABELS, BACKDROP_STYLE_ORDER } from '../src/backdrop/smartBackdropStyle';
import { FloatingPlayer, useFloatingPlayer } from '../src/components/FloatingPlayer';
import { GlassCircleButton } from '../src/components/glass/GlassCircleButton';
import { GlassHoverSlider } from '../src/components/glass/GlassHoverSlider';
import { MirroredArtBackdrop } from '../src/components/MirroredArtBackdrop';
import { RimOverlay } from '../src/components/RimOverlay';
import { VerciLyricsOverlay } from '../src/components/VerciLyricsOverlay';
import { FUTURE_LYRICS_STYLES, LYRICS_FONTS, toFutureLyricsStyle, VERCI_STYLES, VERCI_STYLE_LABELS } from '../src/lyrics/verciCatalog';
import { extractPaletteFromImageUrl, FALLBACK_PALETTE, rgbToHex } from '../src/rim/dominantColors';
import { RIM_STYLE_LABELS } from '../src/rim/smartRimStyle';
import { DEFAULT_SETTINGS, type BackdropStyle, type LyricsFont, type LyricsStyle, type RimPalette, type RimStyle } from '../src/types';
import { DOWNLOAD_URL, NAME, SONGS } from './site';
import { SongBeat } from './songBeat';

const RIM_STYLES = Object.keys(RIM_STYLE_LABELS) as RimStyle[];
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const after = <T,>(list: readonly T[], item: T) => list[(list.indexOf(item) + 1) % list.length];
const count = (what: 'visit' | 'download') =>
  fetch(`/api/count/${what}`, { method: 'POST', keepalive: true }).catch(() => undefined);

/** True while the element is on screen, so off-screen previews stop drawing. */
function useOnScreen(ref: RefObject<Element | null>) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => setOn(entry.isIntersecting), { rootMargin: '80px' });
    if (ref.current) watch.observe(ref.current);
    return () => watch.disconnect();
  }, [ref]);
  return on;
}

function Logo() {
  return <img className="logo" src="/logo.svg" alt="" />;
}

function Download({ className = 'main' }: { className?: string }) {
  const [note, setNote] = useState('');
  return (
    <span className="download">
      <button
        type="button"
        className={className}
        data-download
        onClick={() => {
          void count('download');
          if (DOWNLOAD_URL) location.href = DOWNLOAD_URL;
          else setNote(`${NAME} for Windows isn’t ready yet. It will download from here when it is.`);
        }}
      >
        Download for Windows
      </button>
      <span className="note" role="status" data-note>{note}</span>
    </span>
  );
}

function OpenApp() {
  const [shown, setShown] = useState(false);
  const [label, setLabel] = useState('Open the app');
  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((c: { canOpenApp?: boolean }) => setShown(Boolean(c.canOpenApp))).catch(() => undefined);
  }, []);
  if (!shown) return null;
  return (
    <button
      type="button"
      className="soft"
      id="open-app"
      onClick={async () => {
        setLabel('Opening…');
        const ok = await fetch('/api/open-app', { method: 'POST' }).then((r) => r.ok, () => false);
        setLabel(ok ? 'Opened in its own window' : 'Didn’t open. Try your shortcut');
        setTimeout(() => setLabel('Open the app'), 4000);
      }}
    >
      {label}
    </button>
  );
}

function Chips<T extends string>({ label, items, value, onPick }: { label: string; items: ReadonlyArray<{ id: T; label: string; off?: boolean }>; value: T; onPick: (id: T) => void }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} type="button" data-chip={item.id} aria-pressed={item.id === value} className={item.off ? 'is-off' : ''} onClick={() => onPick(item.id)}>{item.label}</button>
      ))}
    </div>
  );
}

function App() {
  // ---------- Player ----------
  const audio = useMemo(() => Object.assign(new Audio(), { preload: 'none' }), []);
  const beat = useMemo(() => new SongBeat(), []);
  const bloom = useRef(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState(0);
  const [volume, setVolume] = useState(70);
  const [muted, setMuted] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const song = SONGS[index];

  // ---------- Look ----------
  const [palettes, setPalettes] = useState<Record<string, RimPalette>>({});
  const [lyricsStyle, setLyricsStyle] = useState<LyricsStyle>(song.lyrics);
  const [font, setFont] = useState<LyricsFont>(song.font);
  const [future, setFuture] = useState(true);
  const [backdrop, setBackdrop] = useState<BackdropStyle>(song.backdrop);
  const [rimStyle, setRimStyle] = useState<RimStyle>(song.rim);
  const [rimOn, setRimOn] = useState(true);
  const palette = palettes[song.id] ?? FALLBACK_PALETTE;
  const hot = rgbToHex(palette.hot);
  const deep = rgbToHex(palette.deep);
  const lyrics = useMemo(() => ({ syncedLyrics: song.lrc, plainLyrics: null, instrumental: false }), [song]);
  const style = future ? toFutureLyricsStyle(lyricsStyle) : lyricsStyle;

  useEffect(() => {
    // The same color picker the app uses on album covers.
    for (const s of SONGS) {
      extractPaletteFromImageUrl(s.artworkUrl).then((p) => setPalettes((all) => ({ ...all, [s.id]: p })), () => undefined);
    }
    void count('visit');
  }, []);
  useEffect(() => {
    document.documentElement.style.setProperty('--hot', hot);
    document.documentElement.style.setProperty('--deep', deep);
    document.documentElement.style.setProperty('--ground', song.ground);
  }, [hot, deep, song]);

  const say = useCallback((text: string) => setNotice(text), []);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(''), 1800);
    return () => clearTimeout(id);
  }, [notice]);

  const play = useCallback(async () => {
    try {
      await beat.connect(audio);
      await audio.play();
    } catch (error) {
      if ((error as DOMException).name !== 'AbortError') say('This song could not be played');
    }
  }, [audio, beat, say]);
  const toggle = useCallback(() => (audio.paused ? void play() : audio.pause()), [audio, play]);

  const loaded = useRef('');
  if (loaded.current !== song.id) {
    loaded.current = song.id;
    audio.src = song.audio;
  }
  const step = useCallback((by: number) => {
    const resume = !audio.paused || audio.ended;
    const next = (SONGS.indexOf(song) + by + SONGS.length) % SONGS.length;
    const s = SONGS[next];
    setIndex(next);
    setTime(0);
    // Each song starts with its own look, like the app's automatic picks.
    setLyricsStyle(s.lyrics);
    setFont(s.font);
    setBackdrop(s.backdrop);
    setRimStyle(s.rim);
    loaded.current = s.id;
    audio.src = s.audio;
    if (resume) void play();
  }, [audio, play, song]);

  useEffect(() => {
    const on = (event: string, run: () => void) => {
      audio.addEventListener(event, run);
      return () => audio.removeEventListener(event, run);
    };
    const offs = [
      on('play', () => { setPlaying(true); setStarted(true); }),
      on('pause', () => { if (!audio.ended) setPlaying(false); }),
      on('ended', () => step(1)),
      on('timeupdate', () => setTime(audio.currentTime)),
    ];
    return () => offs.forEach((off) => off());
  }, [audio, step]);
  useEffect(() => {
    audio.volume = volume / 100;
    audio.muted = muted;
  }, [audio, volume, muted]);

  const seek = (sec: number) => {
    const to = Math.max(0, Math.min(song.duration - 0.5, sec));
    audio.currentTime = to;
    setTime(to);
  };
  const getTime = useCallback(() => audio.currentTime, [audio]);

  // ---------- The app's one-button controls ----------
  const pickLyrics = (id: LyricsStyle) => {
    setLyricsStyle(id);
    if (!FUTURE_LYRICS_STYLES.includes(id)) setFuture(false);
  };
  const nextLyrics = () => {
    const next = after(future ? FUTURE_LYRICS_STYLES : VERCI_STYLES.map((s) => s.id), style);
    setLyricsStyle(next);
    say(`Lyrics · ${VERCI_STYLE_LABELS[next]}`);
  };
  const toggleFuture = () => {
    const shown = future ? lyricsStyle : toFutureLyricsStyle(lyricsStyle);
    setFuture(!future);
    say(`Future lyrics ${future ? 'off' : 'on'} · ${VERCI_STYLE_LABELS[shown]}`);
  };
  const nextBackdrop = () => {
    const next = after(BACKDROP_STYLE_ORDER, backdrop);
    setBackdrop(next);
    say(`Artwork · ${BACKDROP_STYLE_LABELS[next]}`);
  };
  const pickRim = (next: RimStyle) => {
    setRimStyle(next);
    setRimOn(true);
    say(`Rim · ${RIM_STYLE_LABELS[next]}`);
  };
  const toggleRim = () => {
    bloom.current = 0;
    setRimOn(!rimOn);
    say(`Rim light ${rimOn ? 'off' : 'on'}`);
  };
  const toMusic = useCallback(() => document.querySelector('#music')?.scrollIntoView(), []);
  const floating = useFloatingPlayer(toMusic);
  useEffect(() => {
    if (floating.surface) floating.surface.document.title = NAME;
  }, [floating.surface]);

  const hero = useRef<HTMLElement>(null);
  const heroOn = useOnScreen(hero);
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || !heroOn) return;
    if (e.target.closest('input, [role=slider]')) return;
    const run = { y: nextLyrics, n: toggleFuture, b: nextBackdrop, r: () => pickRim(after(RIM_STYLES, rimStyle)) }[e.key.toLowerCase()];
    if (run) run();
    else if (e.key === ' ' && !e.target.closest('button, a, summary')) {
      e.preventDefault();
      toggle();
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  // ---------- Previews further down the page run on their own clock ----------
  const words = useRef<HTMLDivElement>(null);
  const wordsOn = useOnScreen(words);
  const art = useRef<HTMLElement>(null);
  const artOn = useOnScreen(art);
  const desk = useRef<HTMLDivElement>(null);
  const deskOn = useOnScreen(desk);
  const [deskMode, setDeskMode] = useState<'compact' | 'expanded'>(innerWidth < 700 ? 'compact' : 'expanded');
  const previewTime = useCallback(() => 1.6 + ((performance.now() / 1000) % (song.duration - 3)), [song]);

  const lyricsProps = {
    futureLyrics: future, loading: false, lyrics, track: song, palette, style, font, matchAlbumColor: true,
    textColor: DEFAULT_SETTINGS.lyricsTextColor, highlightColor: DEFAULT_SETTINGS.lyricsHighlightColor,
    secondaryColor: DEFAULT_SETTINGS.lyricsSecondaryColor, duration: song.duration, syncOffset: 0,
  };
  const live = { ...lyricsProps, isPlaying: playing, currentTime: time, getPlaybackTime: getTime };
  const preview = { ...lyricsProps, isPlaying: true, currentTime: 1.6, getPlaybackTime: previewTime, size: 1, compact: true };
  const player = (mode: 'compact' | 'expanded', surface: Window | null, onMode: () => void, onClose: () => void, shown: ReactNode) => (
    <FloatingPlayer
      mode={mode} surface={surface} track={song} artworkUrl={song.artworkUrl} hotColor={hot} deepColor={deep}
      playing={playing} volume={volume} muted={muted} rimEnabled={rimOn} lyricsStyle={VERCI_STYLE_LABELS[style]} lyrics={shown}
      onPlayPause={toggle} onPrevious={() => step(-1)} onNext={() => step(1)} onLibrary={toMusic}
      onVolume={(v) => { setMuted(false); setVolume(v); }} onToggleMute={() => setMuted((m) => !m)} onToggleRim={toggleRim}
      onLyricsStyle={nextLyrics} futureLyrics={future} onToggleFutureLyrics={toggleFuture} onToggleMode={onMode} onClose={onClose}
    />
  );
  const VolumeIcon = muted || volume === 0 ? VolumeX : Volume2;

  return (
    <>
      {playing && rimOn && (
        <RimOverlay
          settings={{ ...DEFAULT_SETTINGS, rimStyle, animationMode: calm ? 'idle' : 'music_sync' }}
          palette={palette} isPlaying={playing} beatDetector={beat} bloomRef={bloom}
        />
      )}
      {notice && <div className="toast liquid-glass-pill" role="status">{notice}</div>}

      <section className={`hero ${started ? 'is-started' : ''}`} id="top" ref={hero}>
        <MirroredArtBackdrop
          artworkUrl={song.artworkUrl} hasMotionVideo={false} isPlaying={playing} motionEnabled={!calm} backdropStyle={backdrop}
          fullBleed visible={heroOn} bloomRef={bloom} dim={started ? 0.3 : 0.16}
        />
        <header>
          <a className="brand" href="#top"><Logo />{NAME}</a>
          <nav aria-label="Page">
            <a href="#lyrics">Features</a><a href="#music">Music apps</a><a href="#yours">Make it yours</a><a href="#faq">FAQ</a>
          </nav>
        </header>

        {started ? <VerciLyricsOverlay visible={heroOn} {...live} size={1} /> : (
          <div className="pitch">
            <h1><Logo />{NAME}</h1>
            <p>A music player that fills your screen with the artwork, the lyrics and light that moves with the beat.</p>
            <div className="actions"><Download /><OpenApp /></div>
          </div>
        )}

        <div className="controls">
          <div className="mac-track-heading"><h2>{song.title}</h2><p>{started ? song.artist : 'Press play to try it here'}</p></div>
          <div className="mac-transport">
            <GlassCircleButton size="sm" variant="glass" onClick={() => seek(time - 15)} aria-label="Back 15 seconds" title="Back 15 seconds"><RotateCcw size={18} /><span className="scrub-badge">15</span></GlassCircleButton>
            <GlassCircleButton size="md" variant="glass" onClick={() => step(-1)} aria-label="Previous track" title="Previous track"><SkipBack size={20} fill="currentColor" /></GlassCircleButton>
            <GlassCircleButton size="lg" variant="glass" className="mac-play-circle" id="play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} title="Play / Pause (Space)">
              {playing ? <Pause size={25} fill="currentColor" /> : <Play size={25} fill="currentColor" className="play-nudge" />}
            </GlassCircleButton>
            <GlassCircleButton size="md" variant="glass" onClick={() => step(1)} aria-label="Next track" title="Next track"><SkipForward size={20} fill="currentColor" /></GlassCircleButton>
            <GlassCircleButton size="sm" variant="glass" onClick={() => seek(time + 15)} aria-label="Forward 15 seconds" title="Forward 15 seconds"><RotateCw size={18} /><span className="scrub-badge">15</span></GlassCircleButton>
          </div>
          <div className="timeline">
            <span className="mac-time-mini" id="time">{clock(time)}</span>
            <div className="mac-time-slider"><GlassHoverSlider value={Math.min(time, song.duration)} min={0} max={song.duration} step={0.5} ariaLabel="Song position" accentColor="rgba(255,255,255,0.9)" compact onChange={seek} /></div>
            <span className="mac-time-mini">{clock(song.duration)}</span>
          </div>
          <div className="dock" role="group" aria-label="Look and sound">
            <GlassCircleButton size="sm" variant="glass" onClick={nextLyrics} aria-label="Change lyrics style" title={`Lyrics style: ${VERCI_STYLE_LABELS[style]} (Y)`}><Sparkles size={18} /></GlassCircleButton>
            <GlassCircleButton size="sm" variant="glass" active={future} aria-pressed={future} onClick={toggleFuture} aria-label="Show future lyrics" title="Future lyrics (N)"><MicVocal size={18} /></GlassCircleButton>
            <GlassCircleButton size="sm" variant="glass" onClick={nextBackdrop} aria-label="Change artwork effect" title={`Artwork: ${BACKDROP_STYLE_LABELS[backdrop]} (B)`}><Aperture size={18} /></GlassCircleButton>
            <a className="mac-settings-pill liquid-glass-pill" href="#lyrics">Explore</a>
            <div className="mac-volume-anchor">
              {volumeOpen && (
                <div className="mac-volume-popover liquid-glass" role="group" aria-label="Volume">
                  <button type="button" className="icon-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'}><VolumeIcon size={16} /></button>
                  <div className="mac-volume-slider-wrap"><GlassHoverSlider value={muted ? 0 : volume} min={0} max={100} step={1} ariaLabel="Volume" accentColor="var(--hot)" compact onChange={(v) => { setMuted(false); setVolume(Math.round(v)); }} /></div>
                </div>
              )}
              <GlassCircleButton size="sm" variant="glass" active={volumeOpen} aria-expanded={volumeOpen} onClick={() => setVolumeOpen((v) => !v)} aria-label="Volume" title="Volume"><VolumeIcon size={18} /></GlassCircleButton>
            </div>
            <GlassCircleButton size="sm" variant="glass" active={floating.open} aria-pressed={floating.open} onClick={() => void floating.toggle()} aria-label="Floating player" title="Floating player (O)"><PictureInPicture2 size={18} /></GlassCircleButton>
            <GlassCircleButton size="sm" variant="glass" active={rimOn} aria-pressed={rimOn} onClick={toggleRim} aria-label="Rim light" title="Rim light"><Orbit size={18} /></GlassCircleButton>
          </div>
        </div>
      </section>

      {floating.open && player(floating.mode, floating.surface, floating.toggleMode, floating.close,
        <VerciLyricsOverlay visible {...live} compact size={0.9} />)}

      <main>
        <section className="lyrics gut" id="lyrics">
          <div className="intro">
            <h2>Lyrics you can sing along to</h2>
            <p>The line being sung lights up word by word. Turn on future lyrics and the next two lines wait underneath, so you always know what’s coming.</p>
          </div>
          <div className="stage" ref={words}>
            <img src={song.artworkUrl} alt="" crossOrigin="anonymous" />
            <div className="zoom"><VerciLyricsOverlay visible={wordsOn} {...preview} /></div>
          </div>
          <div className="pick">
            <button type="button" className="switch" role="switch" aria-checked={future} onClick={toggleFuture}><i />Future lyrics</button>
            <Chips label="Lyrics style" value={style} onPick={pickLyrics} items={VERCI_STYLES.map((s) => ({ id: s.id, label: s.label, off: future && !FUTURE_LYRICS_STYLES.includes(s.id) }))} />
          </div>
        </section>

        <section className="wide" id="artwork" ref={art}>
          <MirroredArtBackdrop artworkUrl={song.artworkUrl} hasMotionVideo={false} isPlaying={artOn} motionEnabled={!calm} backdropStyle={backdrop} fullBleed visible={artOn} bloomRef={bloom} dim={0} />
          <div className="over gut">
            <div><h2>The cover becomes the room</h2><p>Square album art stretches across a widescreen and keeps moving, softly, with the music.</p></div>
            <Chips label="Artwork effect" value={backdrop} onPick={setBackdrop} items={BACKDROP_STYLE_ORDER.map((id) => ({ id, label: BACKDROP_STYLE_LABELS[id] }))} />
          </div>
        </section>

        <section className="split gut" id="rim">
          <div><h2>Light around the edge of your screen</h2><p>The rim takes its colors from the cover and pulses on the beat. Pick a style and this page lights up right away.</p></div>
          <Chips label="Rim style" value={rimStyle} onPick={(id) => { pickRim(id); if (audio.paused) void play(); }} items={RIM_STYLES.map((id) => ({ id, label: RIM_STYLE_LABELS[id] }))} />
        </section>

        <section className="split back gut" id="background">
          <div>
            <h2>Keep it playing while you do something else</h2>
            <p>A small player floats above your other windows with the lyrics, volume and rim switch on it. Close the main window and the light moves to your whole screen. Your clicks go straight through it.</p>
            <button type="button" className="soft" id="pop" onClick={() => { void floating.toggle(); if (audio.paused) void play(); }}>{floating.open ? 'Close the floating player' : 'Try the floating player'}</button>
          </div>
          <div className="desk" ref={desk}>
            <div className="doc" aria-hidden="true"><b /><i /><i /><i /><i /><i /><i /></div>
            {player(deskMode, null, () => setDeskMode((m) => (m === 'compact' ? 'expanded' : 'compact')), () => setDeskMode('compact'),
              <VerciLyricsOverlay visible={deskOn} {...preview} size={0.9} />)}
          </div>
        </section>

        <section className="music gut" id="music">
          <div className="intro"><h2>Your YouTube Music, straight in</h2><p>There’s no library to rebuild. Find a song any of these three ways and it plays.</p></div>
          <ul>
            <li><Search aria-hidden="true" /><h3>Search</h3><p>Look up any song, artist or mood mix without leaving the player.</p></li>
            <li><Link aria-hidden="true" /><h3>Paste a link</h3><p>Drop in a YouTube or YouTube Music link and it opens there.</p></li>
            <li><ListMusic aria-hidden="true" /><h3>Sign in with Google</h3><p>See your liked songs and playlists. Access is read-only, so nothing in your account changes.</p></li>
          </ul>
        </section>

        <section className="yours gut" id="yours">
          <div className="intro"><h2>Make it yours, or let it choose</h2><p>{NAME} picks a look for every song. Change anything you like, and the next song starts fresh.</p></div>
          <dl>
            <div><dt>{VERCI_STYLES.length}</dt><dd>lyric styles</dd></div>
            <div><dt>{LYRICS_FONTS.length}</dt><dd>lyric fonts</dd></div>
            <div><dt>{BACKDROP_STYLE_ORDER.length}</dt><dd>artwork effects</dd></div>
            <div><dt>{RIM_STYLES.length}</dt><dd>rim styles</dd></div>
          </dl>
          <Chips label="Lyrics font" value={font} onPick={(id) => { setFont(id); say(`Font · ${LYRICS_FONTS.find((f) => f.id === id)!.label}`); }} items={LYRICS_FONTS} />
          <p className="also">You can also set lyric size, timing and colors, rim thickness and glow, and put the controls along the bottom or down the side.</p>
        </section>

        <section className="split faq gut" id="faq">
          <h2>Questions</h2>
          <div>
            <details open><summary>Does it work with Spotify or Apple Music?</summary><p>Not yet. Music plays from YouTube Music.</p></details>
            <details><summary>Where do the lyrics come from?</summary><p>LRCLIB, an open lyrics library. If a song isn’t in it, the artwork and rim still play.</p></details>
            <details><summary>Does it listen to my microphone?</summary><p>No. Beat sync reads the sound your computer is already playing. The microphone is never used.</p></details>
            <details><summary>Which computers will it run on?</summary><p>Windows first. A Mac version may follow.</p></details>
            <details><summary>What does this page record?</summary><p>How many people visit and how many press Download. It sets no cookies and never stores your IP address.</p></details>
          </div>
        </section>

        <section className="end gut"><h2>Put a song on and look up</h2><Download /></section>
      </main>
      <footer className="gut"><span className="brand"><Logo />{NAME}</span><span>Not affiliated with YouTube or Google</span></footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
