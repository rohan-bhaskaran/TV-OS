import { useEffect, useRef } from 'react';
import {
  Activity,
  ChevronsUpDown,
  Download,
  LogIn,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AnimationMode,
  type BackdropStyle,
  type GradientMode,
  type LumnSettings,
  type LyricsFont,
  type LyricsStyle,
  type MultiAuthStatus,
  type MusicProvider,
  type RimStyle,
} from '../types';
import type { UpdateStatus } from '../desktop';
import { RIM_STYLE_LABELS, type SmartRimDecision } from '../rim/smartRimStyle';
import {
  BACKDROP_STYLE_LABELS,
  BACKDROP_STYLE_ORDER,
  type SmartBackdropDecision,
} from '../backdrop/smartBackdropStyle';
import {
  LYRICS_FONTS,
  LYRICS_FONT_LABELS,
  VERCI_STYLES,
  VERCI_STYLE_LABELS,
  VERCI_STYLE_MAP,
  type SmartLyricsDecision,
} from '../lyrics/verciCatalog';
import { GlassHoverSlider } from './glass/GlassHoverSlider';
import { LumnSwitch } from './glass/LumnSwitch';
import { DualColorWheels } from './glass/DualColorWheels';

interface MacSettingsPopoverProps {
  open: boolean;
  settings: LumnSettings;
  auth: MultiAuthStatus;
  spotifyDeviceName: string | null;
  appVersion: string | null;
  updateStatus: UpdateStatus;
  smartRim: SmartRimDecision;
  manualRimStyle: RimStyle | null;
  smartBackdrop: SmartBackdropDecision;
  manualBackdropStyle: BackdropStyle | null;
  smartLyrics: SmartLyricsDecision;
  manualLyricsStyle: LyricsStyle | null;
  manualLyricsFont: LyricsFont | null;
  paletteBalance: number;
  audioSyncActive: boolean;
  audioSyncError: string | null;
  bpm: number | null;
  hasMotionVideo: boolean;
  volume: number;
  muted: boolean;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChange: (patch: Partial<LumnSettings>) => void;
  onSelectProvider: (provider: MusicProvider) => void;
  onConnectProvider: (provider: MusicProvider) => void;
  onDisconnectProvider: (provider: MusicProvider) => void;
  onCheckForUpdates: () => void;
  onDownloadUpdate: () => void;
  onInstallUpdate: () => void;
  onSelectRimStyle: (style: RimStyle | 'auto') => void;
  onSelectBackdropStyle: (style: BackdropStyle | 'auto') => void;
  onSelectLyricsStyle: (style: LyricsStyle | 'auto') => void;
  onSelectLyricsFont: (font: LyricsFont | 'auto') => void;
  onToggleAudioSync: () => void;
  onClose: () => void;
}

/**
 * Narrow vertical Apple Liquid-Glass vibrancy popover modeled after Lumn for Mac.
 */
export function MacSettingsPopover({
  open,
  settings,
  auth,
  spotifyDeviceName,
  appVersion,
  updateStatus,
  smartRim,
  manualRimStyle,
  smartBackdrop,
  manualBackdropStyle,
  smartLyrics,
  manualLyricsStyle,
  manualLyricsFont,
  paletteBalance,
  audioSyncActive,
  audioSyncError,
  bpm,
  hasMotionVideo,
  volume,
  muted,
  onChangeVolume,
  onToggleMute,
  onChange,
  onSelectProvider,
  onConnectProvider,
  onDisconnectProvider,
  onCheckForUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onSelectRimStyle,
  onSelectBackdropStyle,
  onSelectLyricsStyle,
  onSelectLyricsFont,
  onToggleAudioSync,
  onClose,
}: MacSettingsPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-settings-trigger="true"]')) return;
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    return () => window.removeEventListener('mousedown', onMouseDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedStyleValue = manualRimStyle ?? 'auto';
  const smartLabel = RIM_STYLE_LABELS[smartRim.style];
  const selectedBackdropValue = manualBackdropStyle ?? 'auto';
  const smartBackdropLabel = BACKDROP_STYLE_LABELS[smartBackdrop.style];
  const selectedLyricsValue = manualLyricsStyle ?? 'auto';
  const selectedFontValue = manualLyricsFont ?? 'auto';
  const effectiveLyricsStyle = manualLyricsStyle ?? smartLyrics.style;
  const smartLyricsLabel = VERCI_STYLE_LABELS[smartLyrics.style];
  const smartFontLabel = LYRICS_FONT_LABELS[smartLyrics.font];
  const isNativeLyricsStyle = VERCI_STYLE_MAP[effectiveLyricsStyle].usesNativeColors;

  const editorialStyles = VERCI_STYLES.filter((s) => s.family === 'editorial');
  const kineticStyles = VERCI_STYLES.filter((s) => s.family === 'kinetic');
  const motionStyles = VERCI_STYLES.filter((s) => s.family === 'motion');

  const nudgeSync = (delta: number) => {
    onChange({
      lyricsSyncOffset: Math.round((settings.lyricsSyncOffset + delta) * 100) / 100,
    });
  };

  const renderAccountRow = (
    provider: MusicProvider,
    label: string,
    accentClass: string,
    status: MultiAuthStatus[MusicProvider],
    extraSub?: string
  ) => (
    <div className={`mac-account-card ${settings.musicProvider === provider ? 'is-selected' : ''}`}>
      <div className="mac-account-left">
        <span className={`mac-provider-dot ${accentClass}`} aria-hidden="true" />
        <div className="mac-account-meta">
          <div className="mac-account-name">{label}</div>
          <div className="mac-account-sub">
            {status.authenticated && status.user
              ? extraSub
                ? `${status.user.name} · ${extraSub}`
                : status.user.name
              : status.configured
                ? 'Not connected'
                : 'Client ID needed in .env'}
          </div>
        </div>
      </div>

      {status.authenticated ? (
        <button
          type="button"
          className="mac-account-btn is-muted"
          onClick={() => onDisconnectProvider(provider)}
          title={`Disconnect ${label}`}
        >
          <LogOut size={11} />
          <span>Sign out</span>
        </button>
      ) : (
        <button
          type="button"
          className="mac-account-btn"
          disabled={!status.configured}
          onClick={() => onConnectProvider(provider)}
          title={
            status.configured
              ? `Connect ${label}`
              : `Configure ${provider === 'ytmusic' ? 'GOOGLE_CLIENT_ID' : 'SPOTIFY_CLIENT_ID'}`
          }
        >
          <LogIn size={11} />
          <span>Connect</span>
        </button>
      )}
    </div>
  );

  return (
    <aside
      ref={popoverRef}
      className="mac-popover liquid-glass"
      role="dialog"
      aria-label="TV-OS Settings"
    >
      <div className="mac-popover-header">
        <span className="mac-popover-title">TV-OS</span>
        <span className="mac-version-tag">
          Ambient · {settings.musicProvider === 'spotify' ? 'Spotify' : 'YTM'}
        </span>
      </div>

      <div className="mac-popover-body">
        <div className="mac-provider-section">
          <div className="mac-row">
            <span className="mac-subhead">Music Player (M)</span>
            <span className="mac-sublabel">Active source</span>
          </div>

          <div className="mac-provider-segment" role="radiogroup" aria-label="Music player source">
            <button
              type="button"
              role="radio"
              aria-checked={settings.musicProvider === 'ytmusic'}
              className={`mac-provider-seg-btn ${settings.musicProvider === 'ytmusic' ? 'is-active is-ytm' : ''}`}
              onClick={() => onSelectProvider('ytmusic')}
            >
              YouTube Music
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={settings.musicProvider === 'spotify'}
              className={`mac-provider-seg-btn ${settings.musicProvider === 'spotify' ? 'is-active is-spotify' : ''}`}
              onClick={() => onSelectProvider('spotify')}
            >
              Spotify
            </button>
          </div>

          <div className="mac-account-stack">
            {renderAccountRow('ytmusic', 'YouTube Music', 'is-ytm', auth.ytmusic)}
            {renderAccountRow(
              'spotify',
              'Spotify',
              'is-spotify',
              auth.spotify,
              spotifyDeviceName
                ? `Connect: ${spotifyDeviceName}`
                : auth.spotify.user?.product === 'premium'
                  ? 'Premium'
                  : auth.spotify.authenticated
                    ? 'In-app audio'
                    : undefined
            )}
          </div>
        </div>

        <div className="mac-divider" />

        <div className="mac-style-block">
          <div className="mac-row">
            <label className="mac-label" htmlFor="mac-style-select">
              Rim Style
            </label>
            <div className="mac-select-wrap">
              <select
                id="mac-style-select"
                name="rimStyle"
                className="mac-select"
                value={selectedStyleValue}
                onChange={(e) => onSelectRimStyle(e.target.value as RimStyle | 'auto')}
              >
                <option value="auto">Auto ({smartLabel})</option>
                <option value="ambient">Ambient</option>
                <option value="aurora">Aurora</option>
                <option value="prism">Prism</option>
                <option value="horizon">Horizon Glow</option>
                <option value="corners">Corner Halos</option>
                <option value="orbit">Orbit</option>
                <option value="dual_orbit">Dual Orbit</option>
                <option value="pulse">Pulse</option>
                <option value="sides">Side Curtains</option>
                <option value="wave">Wave</option>
              </select>
              <ChevronsUpDown size={13} className="mac-select-chevron" aria-hidden="true" />
            </div>
          </div>
          <div className="mac-sublabel">
            {manualRimStyle
              ? 'Manual for this song · not saved'
              : `Smart pick · ${smartRim.reason}`}
          </div>
        </div>

        <div className="mac-row">
          <label className="mac-label" htmlFor="mac-gradient-select">
            Gradient
          </label>
          <div className="mac-select-wrap">
            <select
              id="mac-gradient-select"
              name="gradientMode"
              className="mac-select"
              value={settings.gradientMode}
              onChange={(e) => onChange({ gradientMode: e.target.value as GradientMode })}
            >
              <option value="two">2 Colors</option>
              <option value="one">1 Color</option>
            </select>
            <ChevronsUpDown size={13} className="mac-select-chevron" aria-hidden="true" />
          </div>
        </div>

        <div className="mac-row">
          <label className="mac-label" htmlFor="mac-animation-select">
            Animation
          </label>
          <div className="mac-select-wrap">
            <select
              id="mac-animation-select"
              name="animationMode"
              className="mac-select"
              value={settings.animationMode}
              onChange={(e) => onChange({ animationMode: e.target.value as AnimationMode })}
            >
              <option value="music_sync">Music Sync</option>
              <option value="default">Default</option>
              <option value="idle">Idle</option>
              <option value="off">No Animation</option>
            </select>
            <ChevronsUpDown size={13} className="mac-select-chevron" aria-hidden="true" />
          </div>
        </div>

        <div className="mac-row">
          <span className="mac-label">Rim glow</span>
          <LumnSwitch
            checked={settings.rimEnabled}
            onChange={(rimEnabled) => onChange({ rimEnabled })}
            ariaLabel="Toggle rim glow"
          />
        </div>

        <div className="mac-slider-block">
          <div className="mac-row">
            <span className="mac-label">Thickness</span>
            <span className="mac-value">{settings.rimThickness.toFixed(2)}x</span>
          </div>
          <GlassHoverSlider
            value={settings.rimThickness}
            min={0.15}
            max={2.5}
            step={0.05}
            ariaLabel="Thickness"
            accentColor="var(--apple-blue)"
            compact
            onChange={(rimThickness) => onChange({ rimThickness })}
          />
        </div>

        <div className="mac-slider-block">
          <div className="mac-row">
            <span className="mac-label">Glow</span>
            <span className="mac-value">{settings.rimGlow.toFixed(2)}</span>
          </div>
          <GlassHoverSlider
            value={settings.rimGlow}
            min={0}
            max={3.0}
            step={0.05}
            ariaLabel="Glow"
            accentColor="var(--apple-blue)"
            compact
            onChange={(rimGlow) => onChange({ rimGlow })}
          />
        </div>

        <div className="mac-divider" />

        <div className="mac-row">
          <span className="mac-label">Override album color</span>
          <LumnSwitch
            checked={settings.ambientOverride}
            onChange={(ambientOverride) => onChange({ ambientOverride })}
            ariaLabel="Override album color"
          />
        </div>

        <div className={settings.ambientOverride ? 'mac-wheels-wrap' : 'mac-wheels-wrap is-dimmed'}>
          <DualColorWheels
            gradientMode={settings.gradientMode}
            primaryHex={settings.ambientColor}
            secondaryHex={settings.ambientColor2}
            balance={paletteBalance}
            onChangePrimary={(ambientColor) => onChange({ ambientColor, ambientOverride: true })}
            onChangeSecondary={(ambientColor2) =>
              onChange({ ambientColor2, ambientOverride: true })
            }
          />
        </div>

        <div className="mac-divider" />

        <div className="mac-lyrics-section">
          <span className="mac-subhead">Lyrics Overlay</span>

          <div className="mac-row">
            <div>
              <div className="mac-label">Show over artwork</div>
              <div className="mac-sublabel">Overlay synced lyrics in full-screen</div>
            </div>
            <LumnSwitch
              checked={settings.lyricsEnabled}
              onChange={(lyricsEnabled) => onChange({ lyricsEnabled })}
              ariaLabel="Show lyrics over full-screen artwork"
            />
          </div>

          <div className="mac-row">
            <div>
              <div className="mac-label">Future lyrics</div>
              <div className="mac-sublabel">Show the next two lines to sing along</div>
            </div>
            <LumnSwitch
              checked={settings.futureLyrics}
              onChange={(futureLyrics) => onChange({ futureLyrics })}
              ariaLabel="Show future lyrics"
            />
          </div>

          <div className="mac-style-block">
            <div className="mac-row">
              <label className="mac-label" htmlFor="mac-lyrics-style-select">
                Style
              </label>
              <div className="mac-select-wrap">
                <select
                  id="mac-lyrics-style-select"
                  name="lyricsStyle"
                  className="mac-select mac-select-wide"
                  value={selectedLyricsValue}
                  onChange={(e) => onSelectLyricsStyle(e.target.value as LyricsStyle | 'auto')}
                >
                  <option value="auto">Auto ({smartLyricsLabel})</option>
                  <optgroup label="Aesthetic &amp; Cinema">
                    {editorialStyles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Kinetic Type">
                    {kineticStyles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Motion Scenes">
                    {motionStyles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <ChevronsUpDown size={13} className="mac-select-chevron" aria-hidden="true" />
              </div>
            </div>
            <div className="mac-sublabel">
              {manualLyricsStyle
                ? 'Manual for this song · not saved'
                : `Smart pick · ${smartLyrics.reason}`}
            </div>
          </div>

          <div className="mac-row">
            <label className="mac-label" htmlFor="mac-lyrics-font-select">
              Font
            </label>
            <div className="mac-select-wrap">
              <select
                id="mac-lyrics-font-select"
                name="lyricsFont"
                className="mac-select mac-select-wide"
                disabled={isNativeLyricsStyle}
                value={isNativeLyricsStyle ? 'sf_pro' : selectedFontValue}
                onChange={(e) => onSelectLyricsFont(e.target.value as LyricsFont | 'auto')}
              >
                <option value="auto">Auto ({smartFontLabel})</option>
                {LYRICS_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
              <ChevronsUpDown size={13} className="mac-select-chevron" aria-hidden="true" />
            </div>
          </div>

          <div className="mac-slider-block">
            <div className="mac-row">
              <span className="mac-label">Text size</span>
              <span className="mac-value">{Math.round(settings.lyricsSize * 100)}%</span>
            </div>
            <GlassHoverSlider
              value={settings.lyricsSize}
              min={0.75}
              max={1.55}
              step={0.05}
              ariaLabel="Lyrics text size"
              accentColor="var(--apple-blue)"
              compact
              onChange={(lyricsSize) => onChange({ lyricsSize })}
            />
          </div>

          <div className="mac-row">
            <div>
              <div className="mac-label">Match album cover</div>
              <div className="mac-sublabel">
                {isNativeLyricsStyle
                  ? 'Theme styles keep their own colors'
                  : 'Colors follow what is playing'}
              </div>
            </div>
            <LumnSwitch
              checked={settings.lyricsMatchAlbumColor}
              onChange={(lyricsMatchAlbumColor) => onChange({ lyricsMatchAlbumColor })}
              ariaLabel="Match lyrics color to album cover"
            />
          </div>

          {!settings.lyricsMatchAlbumColor && !isNativeLyricsStyle && (
            <div className="mac-lyrics-colors">
              <label className="mac-color-well">
                <span>Text</span>
                <input
                  type="color"
                  value={settings.lyricsTextColor}
                  onChange={(e) => onChange({ lyricsTextColor: e.target.value })}
                />
              </label>
              <label className="mac-color-well">
                <span>Highlight</span>
                <input
                  type="color"
                  value={settings.lyricsHighlightColor}
                  onChange={(e) => onChange({ lyricsHighlightColor: e.target.value })}
                />
              </label>
              <label className="mac-color-well">
                <span>Secondary</span>
                <input
                  type="color"
                  value={settings.lyricsSecondaryColor}
                  onChange={(e) => onChange({ lyricsSecondaryColor: e.target.value })}
                />
              </label>
              <button
                type="button"
                className="mac-mini-reset"
                onClick={() =>
                  onChange({
                    lyricsTextColor: DEFAULT_SETTINGS.lyricsTextColor,
                    lyricsHighlightColor: DEFAULT_SETTINGS.lyricsHighlightColor,
                    lyricsSecondaryColor: DEFAULT_SETTINGS.lyricsSecondaryColor,
                  })
                }
              >
                Reset
              </button>
            </div>
          )}

          <div className="mac-row">
            <span className="mac-label">
              Timing{' '}
              <span className="mac-value">
                {settings.lyricsSyncOffset === 0
                  ? '0.00s'
                  : `${settings.lyricsSyncOffset > 0 ? '+' : ''}${settings.lyricsSyncOffset.toFixed(2)}s`}
              </span>
            </span>
            <div className="sync-actions">
              <button
                type="button"
                className="nudge-btn"
                onClick={(e) => nudgeSync(e.shiftKey ? -1.0 : -0.25)}
                title="Lyrics earlier (-0.25s, Shift for -1s)"
                aria-label="Lyrics earlier"
              >
                <Minus size={12} />
              </button>
              <button
                type="button"
                className="nudge-btn"
                onClick={(e) => nudgeSync(e.shiftKey ? 1.0 : 0.25)}
                title="Lyrics later (+0.25s, Shift for +1s)"
                aria-label="Lyrics later"
              >
                <Plus size={12} />
              </button>
              <button
                type="button"
                className="nudge-btn"
                onClick={() => onChange({ lyricsSyncOffset: 0 })}
                disabled={settings.lyricsSyncOffset === 0}
                title="Reset sync offset"
                aria-label="Reset sync offset"
              >
                <RotateCcw size={11} />
              </button>
            </div>
          </div>
        </div>

        <div className="mac-divider" />

        <div className="mac-row">
          <div>
            <div className="mac-label">Motion artwork</div>
            <div className="mac-sublabel">
              {hasMotionVideo ? 'Live animated cover active' : 'Studio-grade animated backdrop'}
            </div>
          </div>
          <LumnSwitch
            checked={settings.motionArtwork}
            onChange={(motionArtwork) => onChange({ motionArtwork })}
            ariaLabel="Toggle motion artwork"
          />
        </div>

        <div className="mac-style-block">
          <div className="mac-row">
            <label className="mac-label" htmlFor="mac-backdrop-style-select">
              Artwork FX
            </label>
            <div className="mac-select-wrap">
              <select
                id="mac-backdrop-style-select"
                name="backdropStyle"
                className="mac-select mac-select-wide"
                disabled={!settings.motionArtwork}
                value={selectedBackdropValue}
                onChange={(e) => onSelectBackdropStyle(e.target.value as BackdropStyle | 'auto')}
              >
                <option value="auto">Auto ({smartBackdropLabel})</option>
                {BACKDROP_STYLE_ORDER.map((styleId) => (
                  <option key={styleId} value={styleId}>
                    {BACKDROP_STYLE_LABELS[styleId]}
                  </option>
                ))}
              </select>
              <ChevronsUpDown size={13} className="mac-select-chevron" aria-hidden="true" />
            </div>
          </div>
          <div className="mac-sublabel">
            {manualBackdropStyle
              ? 'Manual for this song · not saved'
              : `Smart pick · ${smartBackdrop.reason}`}
          </div>
        </div>

        <div className="mac-row">
          <div>
            <div className="mac-label">Show in fullscreen</div>
            <div className="mac-sublabel">Keep rim active while fullscreen</div>
          </div>
          <LumnSwitch
            checked={settings.showOverFullscreen}
            onChange={(showOverFullscreen) => onChange({ showOverFullscreen })}
            ariaLabel="Show rim in fullscreen"
          />
        </div>

        <div className="mac-slider-block">
          <div className="mac-row">
            <span className="mac-label">Volume</span>
            <div className="mac-volume-inline">
              <button
                type="button"
                className="mac-mute-btn"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
                title={muted ? 'Unmute' : 'Mute'}
              >
                {muted || volume === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>
              <span className="mac-value">{muted ? '0%' : `${volume}%`}</span>
            </div>
          </div>
          <GlassHoverSlider
            value={muted ? 0 : volume}
            min={0}
            max={100}
            step={1}
            ariaLabel="Volume"
            accentColor="var(--apple-blue)"
            compact
            onChange={onChangeVolume}
          />
        </div>

        <div className="mac-beat-row">
          <button
            type="button"
            className={`mac-action-pill ${audioSyncActive ? 'is-active' : ''}`}
            onClick={onToggleAudioSync}
          >
            <Activity size={15} />
            <span>
              {audioSyncActive
                ? bpm
                  ? `Beat Sync · ${bpm} BPM`
                  : 'Beat Sync Active'
                : 'Enable Live Beat Sync'}
            </span>
          </button>
          {audioSyncError && <p className="error-text">{audioSyncError}</p>}
        </div>

        {appVersion && (
          <>
            <div className="mac-divider" />
            <div className="mac-update-footer">
              <div>
                <div className="mac-label">TV-OS v{appVersion}</div>
                <div className="mac-sublabel">
                  {updateStatus.state === 'checking'
                    ? 'Checking for updates…'
                    : updateStatus.state === 'available'
                      ? `v${updateStatus.version} available`
                      : updateStatus.state === 'downloading'
                        ? `Downloading · ${Math.round(updateStatus.percent)}%`
                        : updateStatus.state === 'downloaded'
                          ? `v${updateStatus.version} ready to install`
                          : updateStatus.state === 'not-available'
                            ? 'Up to date'
                            : updateStatus.state === 'error'
                              ? updateStatus.message
                              : 'Auto-updates enabled'}
                </div>
              </div>

              {updateStatus.state === 'available' ? (
                <button type="button" className="mac-account-btn" onClick={onDownloadUpdate}>
                  <Download size={11} />
                  <span>Update</span>
                </button>
              ) : updateStatus.state === 'downloaded' ? (
                <button type="button" className="mac-account-btn" onClick={onInstallUpdate}>
                  <RefreshCw size={11} />
                  <span>Restart</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="mac-account-btn is-muted"
                  disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
                  onClick={onCheckForUpdates}
                >
                  <RefreshCw size={11} />
                  <span>Check</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
