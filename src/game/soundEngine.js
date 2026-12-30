class SoundEngine {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.voiceEnabled = false;
    this.musicEnabled = false;
    this.musicTimer = null;
    this.chordIndex = 0;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this.noiseBuffer) {
      const len = Math.floor(this.ctx.sampleRate * 0.6);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (m) {
      this.stopMusicLoop();
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } else if (this.musicEnabled) {
      this.startMusicLoop();
    }
  }

  setVoiceEnabled(enabled) {
    this.voiceEnabled = enabled;
    if (!enabled && typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  announce(rawText) {
    if (this.muted || !this.voiceEnabled) return;
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const clean = String(rawText)
      .replace(/[^\p{L}\p{N}\s$,.!?'’-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.rate = 1.06;
      utter.pitch = 1.0;
      utter.volume = 0.85;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on unsupported browsers
    }
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = enabled;
    if (enabled && !this.muted) {
      this.startMusicLoop();
    } else {
      this.stopMusicLoop();
    }
  }

  startMusicLoop() {
    if (this.musicTimer) return;
    const chords = [
      [261.63, 329.63, 392.0, 493.88, 587.33],
      [220.0, 261.63, 329.63, 392.0, 493.88],
      [293.66, 349.23, 440.0, 523.25, 659.25],
      [196.0, 246.94, 349.23, 440.0, 523.25]
    ];

    const playChord = () => {
      if (this.muted || !this.musicEnabled) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const notes = chords[this.chordIndex % chords.length];
      this.chordIndex += 1;

      const now = ctx.currentTime;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(860, now);
      filter.connect(ctx.destination);

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.04);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.016, now + idx * 0.04 + 0.18);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
        osc.connect(gain);
        gain.connect(filter);
        osc.start(now + idx * 0.04);
        osc.stop(now + 2.35);
      });
    };

    playChord();
    this.musicTimer = setInterval(playChord, 2400);
  }

  stopMusicLoop() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  playTone(freq, duration = 0.12, type = 'sine', volume = 0.1, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoiseBurst({ filterFreq = 1200, filterType = 'bandpass', q = 2.0, duration = 0.06, volume = 0.14, delay = 0, freqEnd = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    if (freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 0.25, duration + 0.02);
  }

  /**
   * Velocity-scaled ivory/acrylic die clack triggered by real 3D physics bounces.
   */
  diceClack(intensity = 0.8) {
    const clamped = Math.max(0.18, Math.min(1.2, intensity));
    const baseFreq = 950 + Math.random() * 520;
    // Crisp acrylic tap transient
    this.playNoiseBurst({
      filterFreq: baseFreq * 1.4,
      filterType: 'bandpass',
      q: 3.2,
      duration: 0.032,
      volume: 0.18 * clamped
    });
    // Hollow wood board thud underneath
    this.playNoiseBurst({
      filterFreq: 310 + Math.random() * 90,
      filterType: 'lowpass',
      q: 1.4,
      duration: 0.055,
      volume: 0.14 * clamped
    });
  }

  /**
   * Quick dice rattle when holding to shake or starting a throw.
   */
  diceShake() {
    this.diceClack(0.45);
    if (Math.random() > 0.35) {
      setTimeout(() => this.diceClack(0.32), 55 + Math.random() * 45);
    }
  }

  diceRoll() {
    // Initial throw rattle (physics bounces add real clacks as dice hit the felt)
    for (let i = 0; i < 3; i++) {
      this.playNoiseBurst({
        filterFreq: 1100 + Math.random() * 500,
        filterType: 'bandpass',
        q: 2.8,
        duration: 0.03,
        volume: 0.11,
        delay: i * 0.045
      });
    }
  }

  /**
   * Short wooden/brass game-piece knock synced to each individual tile hop.
   */
  woodHop() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const pitch = 210 + Math.random() * 45;
    this.playNoiseBurst({
      filterFreq: pitch * 2.2,
      filterType: 'bandpass',
      q: 2.5,
      duration: 0.038,
      volume: 0.12
    });
    this.playTone(pitch, 0.055, 'triangle', 0.07);
  }

  hop() {
    this.woodHop();
  }

  /**
   * Crisp paper banknote shuffle + subtle coin clink.
   */
  cash() {
    this.playNoiseBurst({
      filterFreq: 2400,
      filterType: 'bandpass',
      q: 1.4,
      duration: 0.085,
      volume: 0.11,
      freqEnd: 4200
    });
    this.playTone(1046.5, 0.12, 'triangle', 0.06, 0.04);
    this.playTone(1568, 0.18, 'sine', 0.055, 0.09);
  }

  buy() {
    this.playNoiseBurst({
      filterFreq: 1800,
      filterType: 'bandpass',
      q: 1.6,
      duration: 0.07,
      volume: 0.1,
      freqEnd: 3200
    });
    this.playTone(523.25, 0.12, 'triangle', 0.07, 0.02);
    this.playTone(659.25, 0.16, 'triangle', 0.075, 0.09);
  }

  build() {
    // Soft wooden mallet taps for placing a house/hotel
    this.playNoiseBurst({ filterFreq: 420, filterType: 'bandpass', q: 2.2, duration: 0.05, volume: 0.16, delay: 0 });
    this.playNoiseBurst({ filterFreq: 520, filterType: 'bandpass', q: 2.2, duration: 0.055, volume: 0.18, delay: 0.09 });
    this.playTone(392, 0.09, 'triangle', 0.06, 0.02);
    this.playTone(523.25, 0.12, 'triangle', 0.07, 0.11);
  }

  gavel() {
    this.playNoiseBurst({ filterFreq: 260, filterType: 'lowpass', q: 1.8, duration: 0.08, volume: 0.28, delay: 0 });
    this.playNoiseBurst({ filterFreq: 320, filterType: 'lowpass', q: 1.8, duration: 0.09, volume: 0.22, delay: 0.12 });
    this.playTone(145, 0.08, 'triangle', 0.12, 0);
    this.playTone(160, 0.09, 'triangle', 0.1, 0.12);
  }

  taunt() {
    this.playTone(740, 0.065, 'sine', 0.06, 0);
    this.playTone(987.77, 0.09, 'sine', 0.06, 0.06);
  }

  /**
   * Heavy iron jail door slam.
   */
  jail() {
    this.playNoiseBurst({
      filterFreq: 190,
      filterType: 'lowpass',
      q: 1.5,
      duration: 0.24,
      volume: 0.3
    });
    this.playNoiseBurst({
      filterFreq: 1600,
      filterType: 'bandpass',
      q: 4.0,
      duration: 0.28,
      volume: 0.14,
      delay: 0.01,
      freqEnd: 700
    });
    this.playTone(98, 0.26, 'triangle', 0.18, 0);
  }

  /**
   * Paper card slide / flip off deck.
   */
  card() {
    this.playNoiseBurst({
      filterFreq: 1100,
      filterType: 'bandpass',
      q: 1.2,
      duration: 0.12,
      volume: 0.14,
      freqEnd: 3400
    });
    this.playNoiseBurst({
      filterFreq: 2800,
      filterType: 'highpass',
      q: 0.9,
      duration: 0.04,
      volume: 0.07,
      delay: 0.09
    });
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.playTone(n, 0.28, 'triangle', 0.1, i * 0.12));
  }
}

export const soundEngine = new SoundEngine();
