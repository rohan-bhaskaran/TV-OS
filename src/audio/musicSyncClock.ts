import type { AnimationMode } from '../types';
import type { BeatFrame } from './beatDetector';

export interface SyncClockFrame {
  time: number;
  phase: number;
  bloom: number;
  bpm: number | null;
}

/**
 * Deterministic animation clock modeled after Lumn.Core's MusicSyncClock.
 * Drives both the edge rim shader and the mirrored liquid backdrop warp.
 */
export class MusicSyncClock {
  private liquidTime = 0;
  private phase = 0;
  private smoothBloom = 0;
  private smoothTempoScale = 1;

  reset(): void {
    this.liquidTime = 0;
    this.phase = 0;
    this.smoothBloom = 0;
    this.smoothTempoScale = 1;
  }

  step(
    dtSec: number,
    mode: AnimationMode,
    playing: boolean,
    audioActive: boolean,
    beat?: BeatFrame
  ): SyncClockFrame {
    const dt = Math.min(0.05, Math.max(0.0005, dtSec));

    if (mode === 'off') {
      this.liquidTime = 0;
      this.smoothBloom = 0;
      return {
        time: 0,
        phase: this.phase,
        bloom: 0,
        bpm: null,
      };
    }

    if (mode === 'idle') {
      this.smoothBloom *= Math.exp(-dt * 8);
      this.liquidTime += dt * 0.28;
      this.phase = (this.phase + dt * 0.018) % 1;
      return {
        time: this.liquidTime,
        phase: this.phase,
        bloom: 0,
        bpm: null,
      };
    }

    if (mode === 'default') {
      this.smoothBloom *= Math.exp(-dt * 8);
      this.liquidTime += dt * (playing ? 1.0 : 0.42);
      this.phase = (this.phase + dt * (playing ? 0.065 : 0.022)) % 1;
      return {
        time: this.liquidTime,
        phase: this.phase,
        bloom: 0,
        bpm: null,
      };
    }

    // music_sync mode
    const liveSignal = audioActive && (beat?.energy ?? 0) > 0.025;
    const active = playing || liveSignal;
    const rawBloom = active && beat ? Math.max(0, Math.min(1, beat.bloom)) : 0;
    const attack = rawBloom > this.smoothBloom ? 32 : 7.0;
    this.smoothBloom += (rawBloom - this.smoothBloom) * (1 - Math.exp(-dt * attack));

    const targetTempoScale =
      beat?.bpm && beat.bpm >= 55 && beat.bpm <= 200 ? beat.bpm / 120 : 1.0;
    this.smoothTempoScale += (targetTempoScale - this.smoothTempoScale) * (1 - Math.exp(-dt * 3.0));

    const speedBoost = 1 + this.smoothBloom * 1.55;
    const timeRate = active ? 1.12 * this.smoothTempoScale * speedBoost : 0.24;
    const phaseRate = active ? 0.085 * this.smoothTempoScale * speedBoost : 0.016;

    this.liquidTime += dt * timeRate;
    this.phase = (this.phase + dt * phaseRate) % 1;

    return {
      time: this.liquidTime,
      phase: this.phase,
      bloom: active ? this.smoothBloom : 0,
      bpm: beat?.bpm ?? null,
    };
  }
}
