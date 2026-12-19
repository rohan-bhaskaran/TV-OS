/**
 * Real-time beat detector & MusicSyncClock modeled after Lumn.Core's
 * BeatDetector + MusicSyncClock (medianBeatInterval + Bloom drop envelope).
 *
 * Uses browser Tab/System audio loopback (getDisplayMedia) — never the microphone.
 */
export interface BeatFrame {
  bloom: number; // 0..1 drop-bloom impulse envelope
  energy: number; // 0..1 instantaneous bass energy
  bpm: number | null; // estimated tempo from medianBeatInterval
  isBeat: boolean;
}

export class BeatDetector {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;

  private energyHistory: number[] = [];
  private beatTimestamps: number[] = [];
  private lastBeatMs = 0;
  private bloom = 0;
  private bpm: number | null = null;
  private active = false;

  get isActive(): boolean {
    return this.active;
  }

  async startTabAudioCapture(): Promise<void> {
    this.stop();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('This browser does not support tab/system audio capture.');
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      } as MediaTrackConstraints,
      video: true,
    });

    // Drop the video track immediately — we only analyze audio, never record the screen
    for (const vt of stream.getVideoTracks()) {
      vt.stop();
      stream.removeTrack(vt);
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      throw new Error('No audio track was shared. Select a tab or system audio and check "Share audio".');
    }

    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.55;
    source.connect(analyser);

    this.ctx = ctx;
    this.analyser = analyser;
    this.stream = stream;
    this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.energyHistory = [];
    this.beatTimestamps = [];
    this.lastBeatMs = 0;
    this.bpm = null;
    this.active = true;

    audioTracks[0].addEventListener('ended', () => {
      this.stop();
    });
  }

  stop(): void {
    this.active = false;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.freqBins = null;
    this.bpm = null;
  }

  /** Step once per animation frame (dtSec in seconds). */
  sample(dtSec: number, nowMs: number, fallbackPlaying: boolean): BeatFrame {
    // Exponential decay on drop-bloom envelope
    this.bloom *= Math.exp(-dtSec * 5.2);

    if (this.active && this.analyser && this.freqBins) {
      this.analyser.getByteFrequencyData(this.freqBins);
      // Focus on sub-bass & kick range (~40 Hz - 220 Hz)
      let bassSum = 0;
      const startBin = 1;
      const endBin = Math.min(12, this.freqBins.length);
      for (let i = startBin; i < endBin; i++) {
        bassSum += this.freqBins[i] / 255;
      }
      const energy = bassSum / Math.max(1, endBin - startBin);

      this.energyHistory.push(energy);
      if (this.energyHistory.length > 43) this.energyHistory.shift();

      const avg =
        this.energyHistory.reduce((acc, v) => acc + v, 0) /
        Math.max(1, this.energyHistory.length);
      const variance =
        this.energyHistory.reduce((acc, v) => acc + (v - avg) * (v - avg), 0) /
        Math.max(1, this.energyHistory.length);
      const threshold = avg * (1.28 + Math.min(0.25, Math.sqrt(variance) * 1.4));

      let isBeat = false;
      if (energy > 0.16 && energy > threshold && nowMs - this.lastBeatMs > 260) {
        isBeat = true;
        const interval = this.lastBeatMs > 0 ? nowMs - this.lastBeatMs : 0;
        this.lastBeatMs = nowMs;

        if (interval >= 280 && interval <= 1200) {
          this.beatTimestamps.push(interval);
          if (this.beatTimestamps.length > 16) this.beatTimestamps.shift();
          const sorted = [...this.beatTimestamps].sort((a, b) => a - b);
          const medianInterval = sorted[Math.floor(sorted.length / 2)];
          if (medianInterval > 0) {
            this.bpm = Math.round(60000 / medianInterval);
          }
        }

        const strength = Math.min(1, (energy - avg) * 2.8 + 0.35);
        this.bloom = Math.max(this.bloom, strength);
      }

      return { bloom: this.bloom, energy, bpm: this.bpm, isBeat };
    }

    // Graceful synthetic pulse when playing without tab audio loopback captured yet
    if (fallbackPlaying) {
      const syntheticPeriod = 60 / 116; // gentle 116 BPM visual cadence
      const phase = ((nowMs / 1000) % syntheticPeriod) / syntheticPeriod;
      const pulse = Math.exp(-phase * 6.5) * 0.42;
      this.bloom = Math.max(this.bloom, pulse);
      return { bloom: this.bloom, energy: pulse, bpm: null, isBeat: phase < 0.04 };
    }

    return { bloom: this.bloom, energy: 0, bpm: null, isBeat: false };
  }
}
