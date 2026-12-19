import { Activity, Monitor, Palette, Sliders, Sparkles, X } from 'lucide-react';
import type { AnimationMode, GradientMode, LumnSettings, PlayerPreference } from '../types';
import { GlassSegmented } from './glass/GlassSegmented';
import { GlassHoverSlider } from './glass/GlassHoverSlider';
import { LumnSwitch } from './glass/LumnSwitch';
import { AmbientPicker } from './glass/AmbientPicker';
import { GlassCircleButton } from './glass/GlassCircleButton';

interface SettingsModalProps {
  open: boolean;
  settings: LumnSettings;
  audioSyncActive: boolean;
  audioSyncError: string | null;
  bpm: number | null;
  hasMotionVideo: boolean;
  onChange: (patch: Partial<LumnSettings>) => void;
  onToggleAudioSync: () => void;
  onClose: () => void;
}

const GRADIENT_MODES: Array<{ id: GradientMode; label: string }> = [
  { id: 'one', label: '1 Color' },
  { id: 'two', label: '2 Colors' },
];

const ANIMATION_MODES: Array<{ id: AnimationMode; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'music_sync', label: 'Music Sync' },
  { id: 'idle', label: 'Idle' },
  { id: 'off', label: 'No Animation' },
];

const PLAYER_PREFS: Array<{ id: PlayerPreference; label: string }> = [
  { id: 'music_first', label: 'Music first' },
  { id: 'music_only', label: 'Music only' },
  { id: 'any', label: 'Any' },
];

/**
 * Full Lumn settings modal modeled after Lumn.UI's SettingsWindow.axaml.
 */
export function SettingsModal({
  open,
  settings,
  audioSyncActive,
  audioSyncError,
  bpm,
  hasMotionVideo,
  onChange,
  onToggleAudioSync,
  onClose,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="settings-window glass-surface" role="dialog" aria-label="Lumn Settings">
        <header className="settings-header">
          <div className="drawer-title">
            <Sliders size={16} />
            <span>Lumn Settings</span>
          </div>
          <GlassCircleButton size="sm" variant="ghost" onClick={onClose} aria-label="Close settings">
            <X size={15} />
          </GlassCircleButton>
        </header>

        <div className="settings-grid">
          <div className="settings-col">
            <div className="settings-group">
              <div className="settings-group-title">Rim Light</div>

              <div className="control-group">
                <span className="control-label">Gradient</span>
                <GlassSegmented
                  options={GRADIENT_MODES}
                  value={settings.gradientMode}
                  onChange={(gradientMode) => onChange({ gradientMode })}
                  ariaLabel="Gradient mode"
                />
              </div>

              <div className="control-group">
                <span className="control-label">Animation</span>
                <GlassSegmented
                  options={ANIMATION_MODES}
                  value={settings.animationMode}
                  onChange={(animationMode) => onChange({ animationMode })}
                  ariaLabel="Animation mode"
                />
              </div>

              <div className="control-group">
                <div className="control-row">
                  <span className="control-label">Thickness</span>
                  <span className="control-val">{settings.rimThickness.toFixed(2)}x</span>
                </div>
                <GlassHoverSlider
                  value={settings.rimThickness}
                  min={0.15}
                  max={2.5}
                  step={0.05}
                  ariaLabel="Rim thickness"
                  onChange={(rimThickness) => onChange({ rimThickness })}
                />
              </div>

              <div className="control-group">
                <div className="control-row">
                  <span className="control-label">Glow</span>
                  <span className="control-val">{settings.rimGlow.toFixed(2)}</span>
                </div>
                <GlassHoverSlider
                  value={settings.rimGlow}
                  min={0}
                  max={3.0}
                  step={0.05}
                  ariaLabel="Rim glow"
                  onChange={(rimGlow) => onChange({ rimGlow })}
                />
              </div>

              <div className="control-group">
                <div className="control-row">
                  <span className="control-label">Corner Radius</span>
                  <span className="control-val">{settings.cornerRadius} pt</span>
                </div>
                <GlassHoverSlider
                  value={settings.cornerRadius}
                  min={0}
                  max={32}
                  step={1}
                  ariaLabel="Screen corner radius"
                  onChange={(cornerRadius) => onChange({ cornerRadius: Math.round(cornerRadius) })}
                />
              </div>
            </div>

            <div className="settings-group">
              <div className="settings-group-title">
                <Activity size={13} />
                <span>Audio &amp; Motion</span>
              </div>

              <div className="control-row">
                <div>
                  <div className="control-label inline-icon">
                    <Sparkles size={13} /> Motion artwork
                  </div>
                  <div className="helper-text">
                    {hasMotionVideo
                      ? 'Animated catalog video active for this track'
                      : 'Plays animated covers and liquid backdrop warp'}
                  </div>
                </div>
                <LumnSwitch
                  checked={settings.motionArtwork}
                  onChange={(motionArtwork) => onChange({ motionArtwork })}
                  ariaLabel="Toggle motion artwork"
                />
              </div>

              <div className="control-row">
                <div>
                  <div className="control-label">Live Beat Detection</div>
                  <div className="helper-text">
                    Tab or system audio loopback via Web Audio FFT. Never uses microphone.
                  </div>
                </div>
                {bpm && <span className="bpm-badge">{bpm} BPM</span>}
              </div>

              <button
                type="button"
                className={audioSyncActive ? 'action-btn active' : 'action-btn'}
                onClick={onToggleAudioSync}
              >
                {audioSyncActive ? 'Stop Audio Loopback' : 'Capture Tab / System Audio'}
              </button>
              {audioSyncError && <p className="error-text">{audioSyncError}</p>}
            </div>
          </div>

          <div className="settings-col">
            <div className="settings-group">
              <div className="control-row">
                <div>
                  <div className="settings-group-title inline-only">
                    <Palette size={13} />
                    <span>Override album color</span>
                  </div>
                  <div className="helper-text">Use fixed colors instead of the artwork palette</div>
                </div>
                <LumnSwitch
                  checked={settings.ambientOverride}
                  onChange={(ambientOverride) => onChange({ ambientOverride })}
                  ariaLabel="Override album color"
                />
              </div>

              <div className={settings.ambientOverride ? 'picker-wrap' : 'picker-wrap is-dimmed'}>
                <AmbientPicker
                  gradientMode={settings.gradientMode}
                  primaryHex={settings.ambientColor}
                  secondaryHex={settings.ambientColor2}
                  onChangePrimary={(ambientColor) =>
                    onChange({ ambientColor, ambientOverride: true })
                  }
                  onChangeSecondary={(ambientColor2) =>
                    onChange({ ambientColor2, ambientOverride: true })
                  }
                />
              </div>
            </div>

            <div className="settings-group">
              <div className="settings-group-title">
                <Monitor size={13} />
                <span>Displays &amp; Media</span>
              </div>

              <div className="display-chips">
                <span className="display-chip is-selected">Primary Display (Web)</span>
                <span className="display-chip is-disabled" title="Requires native desktop host">
                  All Displays
                </span>
              </div>

              <div className="control-group">
                <span className="control-label">Player preference</span>
                <GlassSegmented
                  options={PLAYER_PREFS}
                  value={settings.playerPreference}
                  onChange={(playerPreference) => onChange({ playerPreference })}
                  ariaLabel="Player preference"
                />
              </div>

              <div className="control-row">
                <div>
                  <div className="control-label">Show rim in fullscreen</div>
                  <div className="helper-text">Keep screen-edge glow visible during fullscreen stage</div>
                </div>
                <LumnSwitch
                  checked={settings.showOverFullscreen}
                  onChange={(showOverFullscreen) => onChange({ showOverFullscreen })}
                  ariaLabel="Show rim in fullscreen"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
