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

export interface SongSyncHint {
  songTimeSec: number | null;
  tempoBpm?: number;
  lyricCueTimes?: readonly number[];
}

export class BeatDetector {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;

  private energyHistory: number[] = [];
  private beatTimestamps: number[] = [];
  private lastBeatMs = 0;
  private prevBass = 0;
  private prevMid = 0;
  private lastCueIdx = -1;
  private bloom = 0;
  private bpm: number | null = null;
  private active = false;
  private onStopCallback: (() => void) | null = null;

  get isActive(): boolean {
    return this.active;
  }

  async startTabAudioCapture(onStop?: () => void): Promise<void> {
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
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.48;
    source.connect(analyser);

    this.ctx = ctx;
    this.analyser = analyser;
    this.stream = stream;
    this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.energyHistory = [];
    this.beatTimestamps = [];
    this.lastBeatMs = 0;
    this.prevBass = 0;
    this.prevMid = 0;
    this.bpm = null;
    this.active = true;
    this.onStopCallback = onStop ?? null;

    audioTracks[0].addEventListener('ended', () => {
      this.stop();
    });
  }

  stop(): void {
    const wasActive = this.active;
    const cb = this.onStopCallback;
    this.onStopCallback = null;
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
    this.prevBass = 0;
    this.prevMid = 0;
    if (wasActive && cb) cb();
  }

  /** Step once per animation frame (dtSec in seconds). */
  sample(
    dtSec: number,
    nowMs: number,
    fallbackPlaying: boolean,
    songSync?: SongSyncHint
  ): BeatFrame {
    // Exponential decay on drop-bloom envelope
    this.bloom *= Math.exp(-dtSec * 5.6);

    if (this.active && this.analyser && this.freqBins) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      this.analyser.getByteFrequencyData(this.freqBins);
      // Sub-bass & kick range (~45 Hz - 280 Hz)
      let bassSum = 0;
      const bassEnd = Math.min(7, this.freqBins.length);
      for (let i = 1; i < bassEnd; i++) {
        bassSum += this.freqBins[i] / 255;
      }
      const bass = bassSum / Math.max(1, bassEnd - 1);

      // Mid-bass, snare & vocal body (~280 Hz - 1500 Hz)
      let midSum = 0;
      const midEnd = Math.min(34, this.freqBins.length);
      for (let i = bassEnd; i < midEnd; i++) {
        midSum += this.freqBins[i] / 255;
      }
      const mid = midSum / Math.max(1, midEnd - bassEnd);

      const energy = bass * 0.72 + mid * 0.28;
      const flux =
        Math.max(0, bass - this.prevBass) * 1.15 + Math.max(0, mid - this.prevMid) * 0.55;
      this.prevBass = bass;
      this.prevMid = mid;

      this.energyHistory.push(energy);
      if (this.energyHistory.length > 43) this.energyHistory.shift();

      const avg =
        this.energyHistory.reduce((acc, v) => acc + v, 0) /
        Math.max(1, this.energyHistory.length);
      const variance =
        this.energyHistory.reduce((acc, v) => acc + (v - avg) * (v - avg), 0) /
        Math.max(1, this.energyHistory.length);
      const threshold = avg * (1.2 + Math.min(0.24, Math.sqrt(variance) * 1.35));

      let isBeat = false;
      const strongHit = energy > 0.1 && (energy > threshold || (flux > 0.085 && energy > avg * 1.05));
      if (strongHit && nowMs - this.lastBeatMs > 210) {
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

        const strength = Math.min(1, (energy - avg) * 3.1 + flux * 1.8 + 0.38);
        this.bloom = Math.max(this.bloom, strength);
      }

      // Continuous live breathing response to ongoing song loudness/dynamics
      if (energy > 0.03) {
        const liveFloor = Math.min(0.58, Math.max(0, (energy - avg * 0.65) * 2.1 + energy * 0.35));
        this.bloom = Math.max(this.bloom, liveFloor);
      }

      return { bloom: this.bloom, energy, bpm: this.bpm, isBeat };
    }

    // Song-synced cadence when playing without live system/tab audio loopback
    if (fallbackPlaying) {
      const tempo = Math.max(76, Math.min(156, songSync?.tempoBpm ?? 116));
      const beatPeriod = 60 / tempo;
      const clockSec =
        typeof songSync?.songTimeSec === 'number' && Number.isFinite(songSync.songTimeSec)
          ? Math.max(0, songSync.songTimeSec)
          : nowMs / 1000;
      const beatPos = clockSec / beatPeriod;
      const beatIndex = Math.floor(beatPos);
      const phase = beatPos - beatIndex;
      const isDownbeat = beatIndex % 4 === 0;
      const pulseAmp = isDownbeat ? 0.62 : 0.44;
      let pulse = Math.exp(-phase * 5.8) * pulseAmp;

      // Accent vocal/phrase attacks from synced LRC cues when available
      const cues = songSync?.lyricCueTimes;
      if (cues && cues.length > 0 && typeof songSync?.songTimeSec === 'number') {
        let cueIdx = -1;
        let lo = 0;
        let hi = cues.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (cues[mid] <= clockSec) {
            cueIdx = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        if (cueIdx >= 0) {
          const sinceCue = clockSec - cues[cueIdx];
          if (cueIdx !== this.lastCueIdx && sinceCue < 0.35) {
            this.lastCueIdx = cueIdx;
            pulse = Math.max(pulse, 0.78);
          } else if (sinceCue >= 0 && sinceCue < 0.45) {
            pulse = Math.max(pulse, Math.exp(-sinceCue * 5.2) * 0.58);
          }
        }
      }

      this.bloom = Math.max(this.bloom, pulse);
      return { bloom: this.bloom, energy: this.bloom, bpm: null, isBeat: phase < 0.05 };
    }

    this.lastCueIdx = -1;
    return { bloom: this.bloom, energy: 0, bpm: null, isBeat: false };
  }
}
