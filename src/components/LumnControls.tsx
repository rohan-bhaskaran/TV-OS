import { Activity, Palette, Sliders, Sparkles, X } from 'lucide-react';
import type { AnimationMode, GradientMode, LumnSettings } from '../types';

interface LumnControlsProps {
  open: boolean;
  settings: LumnSettings;
  audioSyncActive: boolean;
  audioSyncError: string | null;
  bpm: number | null;
  onChange: (patch: Partial<LumnSettings>) => void;
  onToggleAudioSync: () => void;
  onClose: () => void;
}

const ANIMATION_MODES: Array<{ id: AnimationMode; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'music_sync', label: 'Music Sync' },
  { id: 'idle', label: 'Idle' },
  { id: 'off', label: 'Off' },
];

const GRADIENT_MODES: Array<{ id: GradientMode; label: string }> = [
  { id: 'one', label: '1 Color' },
  { id: 'two', label: '2 Colors' },
];

export function LumnControls({
  open,
  settings,
  audioSyncActive,
  audioSyncError,
  bpm,
  onChange,
  onToggleAudioSync,
  onClose,
}: LumnControlsProps) {
  if (!open) return null;

  return (
    <aside className="side-drawer side-drawer-right" aria-label="Lumn Settings">
      <div className="drawer-header">
        <div className="drawer-title">
          <Sliders size={16} />
          <span>Rim &amp; Light</span>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
          <X size={16} />
        </button>
      </div>

      <div className="drawer-body">
        <section className="control-group">
          <label className="control-label">Gradient</label>
          <div className="segmented">
            {GRADIENT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={settings.gradientMode === m.id ? 'seg-btn active' : 'seg-btn'}
                onClick={() => onChange({ gradientMode: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        <section className="control-group">
          <label className="control-label">Animation</label>
          <div className="segmented segmented-4">
            {ANIMATION_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={settings.animationMode === m.id ? 'seg-btn active' : 'seg-btn'}
                onClick={() => onChange({ animationMode: m.id })}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        <section className="control-group">
          <div className="control-row">
            <label className="control-label" htmlFor="thickness-slider">
              Thickness
            </label>
            <span className="control-val">{settings.rimThickness.toFixed(2)}x</span>
          </div>
          <input
            id="thickness-slider"
            type="range"
            min={0.15}
            max={2.5}
            step={0.05}
            value={settings.rimThickness}
            onChange={(e) => onChange({ rimThickness: Number(e.target.value) })}
          />
        </section>

        <section className="control-group">
          <div className="control-row">
            <label className="control-label" htmlFor="glow-slider">
              Glow
            </label>
            <span className="control-val">{settings.rimGlow.toFixed(2)}</span>
          </div>
          <input
            id="glow-slider"
            type="range"
            min={0}
            max={3.0}
            step={0.05}
            value={settings.rimGlow}
            onChange={(e) => onChange({ rimGlow: Number(e.target.value) })}
          />
        </section>

        <section className="control-group">
          <div className="control-row">
            <label className="control-label" htmlFor="corner-slider">
              Corner Radius
            </label>
            <span className="control-val">{settings.cornerRadius} pt</span>
          </div>
          <input
            id="corner-slider"
            type="range"
            min={0}
            max={32}
            step={1}
            value={settings.cornerRadius}
            onChange={(e) => onChange({ cornerRadius: Number(e.target.value) })}
          />
        </section>

        <section className="control-group divider-top">
          <div className="control-row">
            <span className="control-label inline-icon">
              <Palette size={14} /> Override album color
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.ambientOverride}
              className={settings.ambientOverride ? 'toggle-switch on' : 'toggle-switch'}
              onClick={() => onChange({ ambientOverride: !settings.ambientOverride })}
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          {settings.ambientOverride && (
            <div className="color-pickers">
              <label className="color-chip">
                <span>Primary</span>
                <input
                  type="color"
                  value={settings.ambientColor}
                  onChange={(e) => onChange({ ambientColor: e.target.value })}
                />
              </label>
              {settings.gradientMode === 'two' && (
                <label className="color-chip">
                  <span>Secondary</span>
                  <input
                    type="color"
                    value={settings.ambientColor2}
                    onChange={(e) => onChange({ ambientColor2: e.target.value })}
                  />
                </label>
              )}
            </div>
          )}
        </section>

        <section className="control-group divider-top">
          <div className="control-row">
            <span className="control-label inline-icon">
              <Sparkles size={14} /> Motion artwork backdrop
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.motionArtwork}
              className={settings.motionArtwork ? 'toggle-switch on' : 'toggle-switch'}
              onClick={() => onChange({ motionArtwork: !settings.motionArtwork })}
            >
              <span className="toggle-thumb" />
            </button>
          </div>
        </section>

        <section className="control-group divider-top">
          <div className="control-row">
            <span className="control-label inline-icon">
              <Activity size={14} /> Live Beat Detection
            </span>
            {bpm && <span className="bpm-badge">{bpm} BPM</span>}
          </div>
          <p className="helper-text">
            Analyzes tab or system playback audio via Web Audio FFT. Never uses your microphone.
          </p>
          <button
            type="button"
            className={audioSyncActive ? 'action-btn active' : 'action-btn'}
            onClick={onToggleAudioSync}
          >
            {audioSyncActive ? 'Stop Audio Loopback' : 'Capture Tab / System Audio'}
          </button>
          {audioSyncError && <p className="error-text">{audioSyncError}</p>}
        </section>
      </div>
    </aside>
  );
}
