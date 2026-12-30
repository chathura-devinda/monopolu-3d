class SoundEngine {
  constructor() {
    this.ctx = null;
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

  playTone(freq, duration = 0.12, type = 'sine', volume = 0.12, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  diceRoll() {
    for (let i = 0; i < 6; i++) {
      this.playTone(180 + Math.random() * 260, 0.045, 'triangle', 0.08, i * 0.055);
    }
  }

  hop() {
    this.playTone(420, 0.06, 'sine', 0.07);
    this.playTone(620, 0.05, 'sine', 0.05, 0.03);
  }

  cash() {
    this.playTone(880, 0.1, 'triangle', 0.1, 0);
    this.playTone(1318.5, 0.18, 'triangle', 0.12, 0.07);
  }

  buy() {
    this.playTone(523.25, 0.1, 'triangle', 0.1, 0);
    this.playTone(659.25, 0.1, 'triangle', 0.1, 0.08);
    this.playTone(783.99, 0.16, 'triangle', 0.12, 0.16);
  }

  build() {
    this.playTone(330, 0.08, 'square', 0.06, 0);
    this.playTone(493.88, 0.1, 'triangle', 0.09, 0.07);
    this.playTone(659.25, 0.16, 'triangle', 0.1, 0.14);
  }

  taunt() {
    this.playTone(740, 0.07, 'sine', 0.08, 0);
    this.playTone(987.77, 0.1, 'sine', 0.08, 0.06);
  }

  jail() {
    this.playTone(220, 0.18, 'sawtooth', 0.09, 0);
    this.playTone(165, 0.28, 'sawtooth', 0.09, 0.16);
  }

  card() {
    this.playTone(587.33, 0.09, 'sine', 0.09, 0);
    this.playTone(880, 0.14, 'sine', 0.09, 0.07);
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.playTone(n, 0.25, 'triangle', 0.12, i * 0.12));
  }
}

export const soundEngine = new SoundEngine();
