import { useEffect, useRef } from 'react';
import { Activity, Pause, Play, Sliders, Sparkles } from 'lucide-react';
import type { AnimationMode, GradientMode, LumnSettings, Track } from '../types';
import { GlassSegmented } from './glass/GlassSegmented';
import { GlassHoverSlider } from './glass/GlassHoverSlider';
import { GlassCircleButton } from './glass/GlassCircleButton';

interface TrayPanelProps {
  open: boolean;
  track: Track;
  artworkUrl: string;
  isPlaying: boolean;
  settings: LumnSettings;
  audioSyncActive: boolean;
  bpm: number | null;
  onTogglePlay: () => void;
  onChange: (patch: Partial<LumnSettings>) => void;
  onToggleAudioSync: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const GRADIENT_MODES: Array<{ id: GradientMode; label: string }> = [
  { id: 'one', label: '1 Color' },
  { id: 'two', label: '2 Colors' },
];

const ANIMATION_MODES: Array<{ id: AnimationMode; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'music_sync', label: 'Sync' },
  { id: 'idle', label: 'Idle' },
  { id: 'off', label: 'Off' },
];

/**
 * Compact liquid-glass quick-control popover modeled after Lumn.UI's TrayPanelWindow.
 */
export function TrayPanel({
  open,
  track,
  artworkUrl,
  isPlaying,
  settings,
  audioSyncActive,
  bpm,
  onTogglePlay,
  onChange,
  onToggleAudioSync,
  onOpenSettings,
  onClose,
}: TrayPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-tray-trigger="true"]')) return;
      if (panelRef.current && !panelRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div ref={panelRef} className="tray-popover glass-surface" role="dialog" aria-label="Lumn Quick Controls">
      <div className="tray-now-playing">
        <img src={artworkUrl} alt="" className="tray-thumb" />
        <div className="tray-track-meta">
          <div className="tray-track-title">{track.title}</div>
          <div className="tray-track-artist">{track.artist}</div>
        </div>
        <GlassCircleButton
          size="sm"
          variant="glass"
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        </GlassCircleButton>
      </div>

      <div className="tray-section">
        <span className="tray-label">Gradient</span>
        <GlassSegmented
          options={GRADIENT_MODES}
          value={settings.gradientMode}
          onChange={(gradientMode) => onChange({ gradientMode })}
          ariaLabel="Gradient mode"
        />
      </div>

      <div className="tray-section">
        <span className="tray-label">Animation</span>
        <GlassSegmented
          options={ANIMATION_MODES}
          value={settings.animationMode}
          onChange={(animationMode) => onChange({ animationMode })}
          ariaLabel="Animation mode"
        />
      </div>

      <div className="tray-section">
        <div className="control-row">
          <span className="tray-label">Thickness</span>
          <span className="control-val">{settings.rimThickness.toFixed(2)}x</span>
        </div>
        <GlassHoverSlider
          value={settings.rimThickness}
          min={0.15}
          max={2.5}
          step={0.05}
          ariaLabel="Rim thickness"
          onChange={(rimThickness) => onChange({ rimThickness })}
          compact
        />
      </div>

      <div className="tray-section">
        <div className="control-row">
          <span className="tray-label">Glow</span>
          <span className="control-val">{settings.rimGlow.toFixed(2)}</span>
        </div>
        <GlassHoverSlider
          value={settings.rimGlow}
          min={0}
          max={3.0}
          step={0.05}
          ariaLabel="Rim glow"
          onChange={(rimGlow) => onChange({ rimGlow })}
          compact
        />
      </div>

      <div className="tray-footer">
        <button
          type="button"
          className={`tray-footer-btn ${audioSyncActive ? 'is-active' : ''}`}
          onClick={onToggleAudioSync}
        >
          <Activity size={13} />
          <span>{audioSyncActive ? (bpm ? `${bpm} BPM` : 'Sync On') : 'Beat Sync'}</span>
        </button>

        <button
          type="button"
          className="tray-footer-btn"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
        >
          <Sliders size={13} />
          <span>Settings</span>
        </button>
      </div>

      <div className="tray-status-line">
        <Sparkles size={11} />
        <span>{settings.ambientOverride ? 'Custom ambient colors' : 'Synced to album artwork'}</span>
      </div>
    </div>
  );
}
