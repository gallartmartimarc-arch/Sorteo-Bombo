/**
 * AudioEngine — Synthesized Web Audio API Sound Effects
 * Zero external MP3/WAV dependencies; never fails due to missing media files.
 */
(function (global) {
  'use strict';

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.lastClackTime = 0;
      this.noiseBuffer = null;
    }

    init() {
      if (!this.enabled) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this._buildNoiseBuffer();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setEnabled(val) {
      this.enabled = Boolean(val);
    }

    _buildNoiseBuffer() {
      if (!this.ctx) return;
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.25);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = global.CryptoRNG.getVisualRange(-1, 1);
      }
      this.noiseBuffer = buffer;
    }

    /**
     * Subtle UI click sound.
     */
    playClick() {
      const ctx = this.init();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.045);

      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.05);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    /**
     * Soft error/warning double tone.
     */
    playError() {
      const ctx = this.init();
      if (!ctx) return;
      const now = ctx.currentTime;
      [260, 195].forEach((freq, idx) => {
        const start = now + idx * 0.11;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.09, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.13);
      });
    }

    /**
     * Synthesized hollow acrylic lottery ball clack against glass/balls.
     * Rate-limited so dense collisions sound authentic without clipping.
     */
    playBallClack(intensity = 0.5) {
      const ctx = this.init();
      if (!ctx) return;

      const nowMs = performance.now();
      if (nowMs - this.lastClackTime < 46) return;
      this.lastClackTime = nowMs;

      const now = ctx.currentTime;
      const clamped = Math.max(0.12, Math.min(1, intensity));
      const baseFreq = global.CryptoRNG.getVisualRange(850, 1650);

      // Resonant plastic/acrylic knock
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.032);

      const peakGain = 0.045 * clamped;
      gain.gain.setValueAtTime(peakGain, now);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.038);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.042);

      // Crisp short impact transient
      if (this.noiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(baseFreq * 1.4, now);
        filter.Q.setValueAtTime(3.2, now);

        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.035 * clamped, now);
        nGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.024);

        src.connect(filter);
        filter.connect(nGain);
        nGain.connect(ctx.destination);
        src.start(now, 0, 0.03);
      }
    }

    /**
     * Mechanical golden hatch opening sound.
     */
    playGateOpen() {
      const ctx = this.init();
      if (!ctx) return;
      const now = ctx.currentTime;

      // Metallic latch click
      const osc1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(1180, now);
      osc1.frequency.exponentialRampToValueAtTime(520, now + 0.09);
      g1.gain.setValueAtTime(0.09, now);
      g1.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc1.connect(g1);
      g1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.12);

      // Low mechanical slide
      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(160, now + 0.03);
      osc2.frequency.linearRampToValueAtTime(240, now + 0.24);
      g2.gain.setValueAtTime(0.07, now + 0.03);
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc2.connect(g2);
      g2.connect(ctx.destination);
      osc2.start(now + 0.03);
      osc2.stop(now + 0.28);
    }

    /**
     * Suspenseful rising shimmer as the winning ball rolls out and zooms in.
     */
    playBallExtract() {
      const ctx = this.init();
      if (!ctx) return;
      const now = ctx.currentTime;

      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((freq, i) => {
        const t = now + i * 0.09;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.075, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.35);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.38);
      });
    }

    /**
     * Gala triumphant fanfare chord when winner is revealed.
     */
    playWinnerFanfare() {
      const ctx = this.init();
      if (!ctx) return;
      const now = ctx.currentTime;

      // Arpeggiated celebratory major 9th chord
      const sequence = [
        { freq: 523.25, time: 0.0, dur: 0.9, vol: 0.11, type: 'triangle' },   // C5
        { freq: 659.25, time: 0.08, dur: 0.9, vol: 0.10, type: 'triangle' },  // E5
        { freq: 783.99, time: 0.16, dur: 1.0, vol: 0.10, type: 'triangle' },  // G5
        { freq: 1046.5, time: 0.25, dur: 1.35, vol: 0.12, type: 'sine' },     // C6
        { freq: 1318.51, time: 0.34, dur: 1.25, vol: 0.07, type: 'sine' },    // E6
        { freq: 1567.98, time: 0.42, dur: 1.2, vol: 0.055, type: 'sine' },    // G6
      ];

      sequence.forEach((note) => {
        const start = now + note.time;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = note.type;
        osc.frequency.setValueAtTime(note.freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(note.vol, start + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + note.dur);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + note.dur + 0.05);
      });

      // Warm bass foundation (C4)
      const bass = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bass.type = 'sine';
      bass.frequency.setValueAtTime(261.63, now);
      bassGain.gain.setValueAtTime(0.001, now);
      bassGain.gain.linearRampToValueAtTime(0.11, now + 0.05);
      bassGain.gain.exponentialRampToValueAtTime(0.0008, now + 1.35);
      bass.connect(bassGain);
      bassGain.connect(ctx.destination);
      bass.start(now);
      bass.stop(now + 1.4);
    }
  }

  global.AudioEngine = new AudioEngine();
})(window);
