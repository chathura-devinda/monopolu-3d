class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEnabled = false;
    this.musicEnabled = false;
    this.musicTimer = null;
    this.chordIndex = 0;
    this.bus = null;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.buildBus(this.ctx);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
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
    // Strip leading emojis for clean voice pronunciation
    const clean = String(rawText)
      .replace(/[^\p{L}\p{N}\s$,.!?'’-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.rate = 1.08;
      utter.pitch = 1.02;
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
    // Smooth casino lounge jazz progression: Cmaj9 -> Am9 -> Dm9 -> G13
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
      filter.frequency.setValueAtTime(920, now);
      filter.connect(ctx.destination);

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.04);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.018, now + idx * 0.04 + 0.18);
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

  /** Shared output: a touch of room reverb, then a limiter so stacked hits never clip. */
  buildBus(ctx) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);

    const bus = ctx.createGain();
    bus.connect(limiter);

    const seconds = 0.55;
    const ir = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3.5);
      }
    }
    const room = ctx.createConvolver();
    room.buffer = ir;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3200;
    const wet = ctx.createGain();
    wet.gain.value = 0.16;
    bus.connect(room);
    room.connect(damp);
    damp.connect(wet);
    wet.connect(limiter);
    this.bus = bus;

    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const noise = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
  }

  /** Filtered noise burst: the contact scrape or click of something being touched. */
  noise({ delay = 0, duration = 0.03, type = 'bandpass', freq = 2000, toFreq = null, q = 1, gain = 0.2, attack = 0.001 }) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, at);
    if (toFreq) filter.frequency.exponentialRampToValueAtTime(toFreq, at + duration);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.bus);
    src.start(at, Math.random() * 0.8);
    src.stop(at + duration + 0.02);
  }

  /**
   * Struck object: each mode is [frequency, decay seconds, level]. Real objects ring at several
   * unrelated frequencies that die away at different speeds; small random detuning keeps
   * repeated hits from sounding identical.
   */
  strike(modes, { delay = 0, gain = 0.2, detune = 0.05 } = {}) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const at = ctx.currentTime + delay;
    const shift = 1 + (Math.random() - 0.5) * 2 * detune;
    modes.forEach(([freq, decay, level]) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.frequency.value = freq * shift;
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * level), at + 0.0015);
      env.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      osc.connect(env);
      env.connect(this.bus);
      osc.start(at);
      osc.stop(at + decay + 0.02);
    });
  }

  /** One die hitting something. `strength` is 0..1 from the physics. */
  diceImpact(surface, strength = 0.5) {
    const g = 0.35 + strength * 1.4;
    if (surface === 'die') {
      this.strike([[3150, 0.03, 0.7], [4720, 0.022, 0.6], [7080, 0.014, 0.35]], { gain: g * 0.9 });
      this.noise({ duration: 0.016, freq: 5200, q: 0.8, gain: g * 1.6 });
    } else if (surface === 'wood') {
      this.strike([[310, 0.09, 1], [742, 0.06, 0.6], [1290, 0.04, 0.35], [3300, 0.018, 0.25]], { gain: g * 0.8 });
      this.noise({ duration: 0.018, freq: 2400, q: 0.7, gain: g * 0.6 });
    } else {
      // Felt soaks up the click and leaves the thud of the table beneath
      this.strike([[128, 0.11, 1], [236, 0.06, 0.55], [2250, 0.018, 0.22], [3900, 0.012, 0.12]], { gain: g });
      this.noise({ duration: 0.03, type: 'lowpass', freq: 1500, q: 0.5, gain: g * 0.6 });
    }
  }

  /** Two dice knocking together in a closed hand. */
  diceRattle(intensity = 0.5) {
    const g = 0.2 + intensity * 0.5;
    this.strike([[2480, 0.026, 0.8], [3890, 0.018, 0.6], [6100, 0.01, 0.3]], { gain: g, detune: 0.14 });
    this.noise({ duration: 0.012, freq: 3400, q: 0.9, gain: g * 0.9 });
  }

  /** Metal token set down on the printed board. */
  tokenStep(isLast = false) {
    const g = isLast ? 1.3 : 0.75;
    this.strike([[205, 0.07, 1], [470, 0.04, 0.4]], { gain: g });
    this.strike([[2930, 0.12, 0.5], [4410, 0.09, 0.35], [6870, 0.05, 0.2]], { gain: g * 0.3 });
    this.noise({ duration: 0.014, freq: 2600, q: 0.7, gain: g * 0.5 });
  }

  coin(delay = 0, gain = 0.1) {
    this.strike([[4180, 0.22, 0.8], [6310, 0.16, 0.6], [8870, 0.1, 0.35]], { delay, gain, detune: 0.09 });
  }

  /** Banknotes counted out, with coins behind them. */
  cash() {
    for (let i = 0; i < 5; i++) {
      this.noise({ delay: i * 0.062 + Math.random() * 0.012, duration: 0.045, freq: 3300 + Math.random() * 1500, q: 0.8, gain: 0.36, attack: 0.004 });
    }
    this.coin(0.33, 0.16);
    this.coin(0.41, 0.11);
  }

  /** Deed slid across the table and stamped. */
  buy() {
    this.noise({ duration: 0.2, freq: 1700, toFreq: 3600, q: 0.7, gain: 0.16, attack: 0.05 });
    this.strike([[96, 0.16, 1], [212, 0.09, 0.6], [610, 0.04, 0.3]], { delay: 0.24, gain: 0.32 });
    this.noise({ delay: 0.24, duration: 0.035, type: 'lowpass', freq: 1900, gain: 0.22 });
    this.coin(0.4, 0.07);
  }

  /** Wooden house pressed onto the board. */
  build() {
    [0, 0.13].forEach((delay, i) => {
      this.strike([[385, 0.08, 1], [905, 0.05, 0.5], [1640, 0.03, 0.3]], { delay, gain: 0.3 + i * 0.12 });
      this.noise({ delay, duration: 0.016, freq: 2100, q: 0.7, gain: 0.2 });
    });
  }

  gavel() {
    [0, 0.21].forEach((delay, i) => {
      this.strike([[172, 0.16, 1], [418, 0.1, 0.7], [1080, 0.05, 0.4]], { delay, gain: 0.42 - i * 0.1 });
      this.noise({ delay, duration: 0.02, freq: 1800, q: 0.6, gain: 0.35 });
    });
  }

  taunt() {
    this.strike([[640, 0.07, 1], [1280, 0.05, 0.3]], { gain: 0.16 });
    this.strike([[960, 0.09, 1], [1920, 0.06, 0.3]], { delay: 0.07, gain: 0.16 });
  }

  /** Cell door: the slide, the slam, and the lock. */
  jail() {
    this.noise({ duration: 0.34, freq: 900, toFreq: 1900, q: 2.2, gain: 0.13, attack: 0.08 });
    this.strike(
      [[92, 0.5, 1], [187, 0.9, 0.7], [431, 1.1, 0.42], [778, 0.9, 0.3], [1243, 0.7, 0.22], [2110, 0.45, 0.14]],
      { delay: 0.36, gain: 0.26 }
    );
    this.noise({ delay: 0.36, duration: 0.07, type: 'lowpass', freq: 2400, gain: 0.3 });
    this.strike([[1720, 0.05, 1], [2950, 0.04, 0.6]], { delay: 0.78, gain: 0.16 });
  }

  /** Card lifted off the deck and snapped over. */
  card() {
    this.noise({ duration: 0.17, freq: 2200, toFreq: 5600, q: 0.8, gain: 0.2, attack: 0.05 });
    this.noise({ delay: 0.19, duration: 0.022, type: 'highpass', freq: 2600, gain: 0.3 });
    this.strike([[330, 0.03, 1]], { delay: 0.19, gain: 0.12 });
  }

  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.strike([[f, 1.3, 1], [f * 2.76, 0.5, 0.25], [f * 5.4, 0.2, 0.1]], { delay: i * 0.13, gain: 0.2, detune: 0 });
    });
  }
}

export const soundEngine = new SoundEngine();
