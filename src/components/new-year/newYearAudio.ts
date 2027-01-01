import type { NewYearShowMode } from '@/lib/newYearCelebration';

/**
 * Zero-dependency Web Audio API synth soundscape for New Year shows.
 * Muted by default and unlocked only after explicit user interaction
 * (e.g. toggling sound on inside the New Year button picker).
 */
export class NewYearAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private activeNodes = new Set<AudioNode>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.6);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuf = buf;
    }
    return this.ctx;
  }

  private schedule(ms: number, fn: () => void): void {
    const id = setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id);
      fn();
    }, Math.max(0, ms));
    this.timers.push(id);
  }

  private track(node: AudioNode): void {
    this.activeNodes.add(node);
    if ('onended' in node) {
      (node as OscillatorNode).onended = () => {
        this.activeNodes.delete(node);
      };
    }
  }

  private playWhoosh(durationSec = 1.4, peakGain = 0.08): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(180, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + durationSec * 0.7);
    filter.frequency.exponentialRampToValueAtTime(420, now + durationSec);
    filter.Q.value = 1.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + durationSec * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    this.track(src);
    src.start(now);
    src.stop(now + durationSec + 0.05);
  }

  private playBurst(intensity = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    // Soft low-end thump
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.11 * intensity, now);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    osc.connect(og);
    og.connect(ctx.destination);
    this.track(osc);
    osc.start(now);
    osc.stop(now + 0.35);

    // Filtered crackle tail
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1100, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.065 * intensity, now);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(ctx.destination);
    this.track(src);
    src.start(now);
    src.stop(now + 0.56);
  }

  private playChordSwell(durationSec = 2.6, peakGain = 0.035): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Warm major-9th synth pad chord (C4, E4, G4, B4, D5)
    const freqs = [261.63, 329.63, 392.0, 493.88, 587.33];
    for (const freq of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain / freqs.length * 1.9, now + durationSec * 0.38);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      this.track(osc);
      osc.start(now);
      osc.stop(now + durationSec + 0.05);
    }
  }

  startShow(mode: NewYearShowMode, durationMs: number): void {
    this.stop();
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (mode === 'lasers') {
      this.playChordSwell(Math.min(4.2, durationMs / 1000 * 0.45), 0.04);
      this.schedule(durationMs * 0.3, () => this.playWhoosh(1.2, 0.055));
      this.schedule(durationMs * 0.52, () => this.playChordSwell(3.6, 0.045));
      return;
    }

    if (mode === 'drones') {
      this.playWhoosh(2.2, 0.075);
      this.schedule(durationMs * 0.28, () => this.playChordSwell(3.2, 0.038));
      this.schedule(durationMs * 0.58, () => this.playWhoosh(1.8, 0.06));
      return;
    }

    if (mode === 'fireworks') {
      this.playWhoosh(1.1, 0.065);
      for (const [frac, power] of [
        [0.14, 0.8],
        [0.24, 0.95],
        [0.36, 0.72],
        [0.48, 0.88],
        [0.62, 0.78],
        [0.72, 1.15],
        [0.79, 1.0],
        [0.85, 0.9],
      ] as const) {
        this.schedule(durationMs * frac, () => this.playBurst(power));
      }
      return;
    }

    // full & combo multi-act soundscape
    const isFull = mode === 'full';
    this.playChordSwell(2.8, 0.038);
    this.schedule(durationMs * (isFull ? 0.1 : 0.14), () => this.playWhoosh(2.0, 0.075));
    this.schedule(durationMs * (isFull ? 0.28 : 0.34), () => this.playBurst(0.95));
    this.schedule(durationMs * (isFull ? 0.35 : 0.42), () => this.playBurst(0.7));
    this.schedule(durationMs * 0.52, () => this.playChordSwell(3.2, 0.042));
    this.schedule(durationMs * 0.65, () => this.playBurst(0.78));
    const fin = isFull ? 0.78 : 0.76;
    this.schedule(durationMs * fin, () => {
      this.playBurst(1.25);
      this.playChordSwell(3.8, 0.05);
    });
    this.schedule(durationMs * (fin + 0.05), () => this.playBurst(0.95));
    this.schedule(durationMs * (fin + 0.1), () => this.playBurst(1.05));
  }

  stop(): void {
    for (const id of this.timers) clearTimeout(id);
    this.timers = [];
    for (const node of this.activeNodes) {
      try {
        (node as OscillatorNode).stop?.();
        node.disconnect();
      } catch {
        // Node may already have stopped.
      }
    }
    this.activeNodes.clear();
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuf = null;
  }
}
