import { useEffect, useRef } from 'react';
import { Activity, Check, ChevronsUpDown, Monitor } from 'lucide-react';
import type { AnimationMode, GradientMode, LumnSettings, RimStyle } from '../types';
import { RIM_STYLE_LABELS, type SmartRimDecision } from '../rim/smartRimStyle';
import { GlassHoverSlider } from './glass/GlassHoverSlider';
import { LumnSwitch } from './glass/LumnSwitch';
import { DualColorWheels } from './glass/DualColorWheels';

interface MacSettingsPopoverProps {
  open: boolean;
  settings: LumnSettings;
  smartRim: SmartRimDecision;
  manualRimStyle: RimStyle | null;
  paletteBalance: number;
  audioSyncActive: boolean;
  audioSyncError: string | null;
  bpm: number | null;
  hasMotionVideo: boolean;
  onChange: (patch: Partial<LumnSettings>) => void;
  onSelectRimStyle: (style: RimStyle | 'auto') => void;
  onToggleAudioSync: () => void;
  onClose: () => void;
}

/**
 * Narrow vertical Apple Liquid-Glass vibrancy popover modeled after Lumn for Mac.
 */
export function MacSettingsPopover({
  open,
  settings,
  smartRim,
  manualRimStyle,
  paletteBalance,
  audioSyncActive,
  audioSyncError,
  bpm,
  hasMotionVideo,
  onChange,
  onSelectRimStyle,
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

  return (
    <aside
      ref={popoverRef}
      className="mac-popover liquid-glass"
      role="dialog"
      aria-label="Lumn Settings"
    >
      <div className="mac-popover-header">
        <span className="mac-popover-title">Lumn</span>
        <span className="mac-version-tag">Mac UI · YTM</span>
      </div>

      <div className="mac-popover-body">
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

        <div className="mac-display-section">
          <span className="mac-subhead">Display</span>
          <div className="mac-display-card is-selected">
            <Monitor size={16} className="mac-display-icon" />
            <span className="mac-display-name">Primary Display</span>
            <Check size={16} className="mac-display-check" />
          </div>
        </div>

        <div className="mac-divider" />

        <div className="mac-row">
          <div>
            <div className="mac-label">Motion artwork</div>
            <div className="mac-sublabel">
              {hasMotionVideo ? 'Live animated cover active' : 'Smooth mirrored backdrop'}
            </div>
          </div>
          <LumnSwitch
            checked={settings.motionArtwork}
            onChange={(motionArtwork) => onChange({ motionArtwork })}
            ariaLabel="Toggle motion artwork"
          />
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
      </div>
    </aside>
  );
}
