import { BeatDetector, type BeatFrame } from '../src/audio/beatDetector';

/** Finds beats in the demo song itself, so visitors never have to share their audio. */
export class SongBeat extends BeatDetector {
  private context: AudioContext | null = null;
  private tap: AnalyserNode | null = null;
  private bins = new Uint8Array(new ArrayBuffer(512));
  private bassBefore = 0;
  private usualRise = 0.05;
  private glow = 0;
  private lastBeat = 0;

  override get isActive() {
    return true;
  }

  /** Browsers only allow sound after a click, so call this from one. */
  async connect(audio: HTMLAudioElement) {
    if (!this.context) {
      this.context = new AudioContext();
      this.tap = this.context.createAnalyser();
      this.tap.fftSize = 1024;
      this.tap.smoothingTimeConstant = 0;
      this.context.createMediaElementSource(audio).connect(this.tap).connect(this.context.destination);
    }
    await this.context.resume();
  }

  override sample(dt: number, now: number): BeatFrame {
    this.glow *= Math.exp(-dt * 5.2);
    let isBeat = false;
    if (this.tap) {
      this.tap.getByteFrequencyData(this.bins);
      let bass = 0;
      for (let i = 1; i < 4; i++) bass += (this.bins[i] / 255) ** 2 / 3;
      // A beat is a sudden rise in bass, not loud bass, so a steady bassline doesn't hide the kick.
      const rise = Math.max(0, bass - this.bassBefore);
      if (rise > 0.03 && rise > this.usualRise * 1.6 && now - this.lastBeat > 400) {
        this.lastBeat = now;
        isBeat = true;
        this.glow = Math.max(this.glow, Math.min(1, 0.45 + rise * 1.6));
      }
      this.usualRise += (rise - this.usualRise) * Math.min(1, dt * 1.5);
      this.bassBefore += (bass - this.bassBefore) * Math.min(1, dt * 14);
    }
    return { bloom: this.glow, energy: this.glow, bpm: null, isBeat };
  }
}
