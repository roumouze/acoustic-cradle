/**
 * Web Audio API synthesizer for Acoustic Cradle.
 * Zero external audio files — synthesizes expressive acoustic instruments
 * whose pitch, loudness, brightness, and overtone bloom respond to impact velocity.
 */

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function midiToName(midi) {
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}

export const SCALES = {
  pentatonic: {
    label: 'Major Pentatonic',
    notes: [60, 62, 64, 67, 69, 72, 74, 76, 79], // C4..G5
  },
  hirajoshi: {
    label: 'Hirajoshi',
    notes: [60, 62, 63, 67, 68, 72, 74, 75, 79], // C4..G5
  },
  lydian: {
    label: 'Lydian Dream',
    notes: [65, 67, 69, 71, 72, 74, 76, 78, 79], // F4..G5
  },
  minor: {
    label: 'Minor Pentatonic',
    notes: [57, 60, 62, 64, 67, 69, 72, 74, 76], // A3..E5
  },
  hijaz: {
    label: 'Andalusian Hijaz',
    notes: [62, 63, 66, 67, 69, 70, 72, 74, 75], // D4..Eb5
  },
};

export const INSTRUMENTS = {
  celesta: { label: 'Glass Celesta' },
  vibraphone: { label: 'Vibraphone' },
  marimba: { label: 'Warm Marimba' },
  tongueDrum: { label: 'Tongue Drum' },
};

export class AcousticSynth {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.dryGain = null;
    this.wetGain = null;
    this.convolver = null;
    this.analyser = null;
    this.waveformBuffer = null;

    this.muted = false;
    this.volume = 0.8;
    this.reverbMix = 0.36;
    this.instrument = 'celesta';
    this.scale = 'pentatonic';
    this.pitchMode = 'by-speed'; // 'by-speed' | 'per-ball'
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 1 - this.reverbMix * 0.45;

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = this.reverbMix;

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.createImpulseResponse(2.3, 2.8);

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.waveformBuffer = new Uint8Array(this.analyser.frequencyBinCount);

      this.dryGain.connect(this.compressor);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.compressor);
      this.compressor.connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  createImpulseResponse(duration, decay) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = this.ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Smooth exponential stereo tail with subtle early reflection bloom
        const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (sampleRate * 0.012)));
        data[i] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setReverb(mix) {
    this.reverbMix = Math.max(0, Math.min(0.85, mix));
    if (this.wetGain && this.dryGain && this.ctx) {
      this.wetGain.gain.setTargetAtTime(this.reverbMix, this.ctx.currentTime, 0.03);
      this.dryGain.gain.setTargetAtTime(1 - this.reverbMix * 0.45, this.ctx.currentTime, 0.03);
    }
  }

  setInstrument(inst) {
    if (INSTRUMENTS[inst]) this.instrument = inst;
  }

  setScale(scale) {
    if (SCALES[scale]) this.scale = scale;
  }

  setPitchMode(mode) {
    this.pitchMode = mode === 'per-ball' ? 'per-ball' : 'by-speed';
  }

  getScaleNotes() {
    return (SCALES[this.scale] || SCALES.pentatonic).notes;
  }

  /**
   * Pick MIDI note from impact velocity and/or pair index.
   */
  resolveNote({ pairIndex, ballCount, velocity }) {
    const scaleNotes = this.getScaleNotes();
    const clampedVel = Math.max(0, Math.min(1, velocity));

    if (this.pitchMode === 'by-speed') {
      // Speed maps directly across the scale: gentle = low note, fast = high note
      const idx = Math.min(
        scaleNotes.length - 1,
        Math.floor(Math.pow(clampedVel, 0.85) * scaleNotes.length)
      );
      return {
        midi: scaleNotes[idx],
        name: midiToName(scaleNotes[idx]),
        scaleIndex: idx,
      };
    }

    // 'per-ball': each gap maps across the scale, with hard strikes adding octave shimmer
    const gaps = Math.max(1, ballCount - 1);
    const mappedIdx = Math.round((pairIndex / Math.max(1, gaps - 1)) * (Math.min(scaleNotes.length - 1, Math.max(4, gaps))));
    const baseMidi = scaleNotes[Math.min(scaleNotes.length - 1, mappedIdx)];
    const octaveBoost = clampedVel > 0.86 ? 12 : 0;
    const midi = baseMidi + octaveBoost;

    return {
      midi,
      name: midiToName(midi),
      scaleIndex: mappedIdx,
    };
  }

  /**
   * Trigger a collision note. Returns { noteName, midi, frequency } for visual display.
   */
  triggerCollision({ pairIndex, ballCount, velocity, panX = 0, clusterSize = 1 }) {
    const ctx = this.ctx;
    const { midi, name } = this.resolveNote({ pairIndex, ballCount, velocity });
    const freq = midiToFreq(midi);

    if (!ctx || ctx.state !== 'running' || this.muted) {
      return { noteName: name, midi, freq, played: false };
    }

    const now = ctx.currentTime;
    const v = Math.max(0.05, Math.min(1, velocity));
    const gainAmount = Math.pow(v, 1.3) * 0.42;

    // Stereo pan (-0.65 .. +0.65)
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-0.7, Math.min(0.7, panX)), now);
    panner.connect(this.dryGain);
    panner.connect(this.convolver);

    this.playVoice(freq, gainAmount, v, panner, now);

    // Multi-ball impact (e.g. dropping 2 or 3 balls together) adds a harmonic fifth/octave voice
    if (clusterSize > 1) {
      const intervalSemis = clusterSize >= 3 ? 12 : 7;
      const harmonyFreq = midiToFreq(midi + intervalSemis);
      this.playVoice(harmonyFreq, gainAmount * 0.48, v * 0.85, panner, now + 0.008);
    }

    return { noteName: name, midi, freq, played: true };
  }

  playVoice(freq, level, vel, dest, now) {
    const ctx = this.ctx;

    if (this.instrument === 'celesta') {
      // Crystal FM/additive bell
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900 + vel * 6800, now);
      filter.Q.value = 1.2;
      filter.connect(dest);

      const decay = 0.9 + vel * 1.9;
      const partials = [
        { ratio: 1, amp: 1.0, dec: decay },
        { ratio: 2, amp: 0.35 * (0.4 + vel * 0.6), dec: decay * 0.65 },
        { ratio: 3.01, amp: 0.16 * vel, dec: decay * 0.42 },
        { ratio: 4.98, amp: 0.09 * vel * vel, dec: decay * 0.22 },
      ];

      partials.forEach((p, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq * p.ratio, now);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(level * p.amp, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + p.dec);

        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        osc.stop(now + p.dec + 0.04);
      });

      this.addMalletClick(freq * 2.5, level * 0.16 * vel, 0.018, filter, now);
    } else if (this.instrument === 'vibraphone') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(650 + vel * 4800, now);
      filter.connect(dest);

      const decay = 1.2 + vel * 2.1;

      // Subtle motor tremolo LFO
      const tremGain = ctx.createGain();
      tremGain.gain.setValueAtTime(1, now);
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.frequency.setValueAtTime(4.8, now);
      lfoDepth.gain.setValueAtTime(0.14 * vel, now);
      lfo.connect(lfoDepth);
      lfoDepth.connect(tremGain.gain);
      tremGain.connect(filter);
      lfo.start(now);
      lfo.stop(now + decay + 0.05);

      const osc1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, now);
      g1.gain.setValueAtTime(0.0001, now);
      g1.gain.linearRampToValueAtTime(level, now + 0.005);
      g1.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc1.connect(g1);
      g1.connect(tremGain);
      osc1.start(now);
      osc1.stop(now + decay + 0.04);

      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 4, now);
      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(level * 0.24 * vel, now + 0.002);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.22 + vel * 0.25);
      osc2.connect(g2);
      g2.connect(filter);
      osc2.start(now);
      osc2.stop(now + 0.52);
    } else if (this.instrument === 'marimba') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520 + vel * 3400, now);
      filter.connect(dest);

      const decay = 0.42 + vel * 0.65;

      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(level * 1.15, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(g);
      g.connect(filter);
      osc.start(now);
      osc.stop(now + decay + 0.04);

      const overtone = ctx.createOscillator();
      const og = ctx.createGain();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 3.98, now);
      og.gain.setValueAtTime(0.0001, now);
      og.gain.linearRampToValueAtTime(level * 0.28 * vel, now + 0.002);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      overtone.connect(og);
      og.connect(filter);
      overtone.start(now);
      overtone.stop(now + 0.12);

      this.addMalletClick(freq * 1.5, level * 0.26 * vel, 0.025, filter, now);
    } else {
      // Steel Tongue Drum — warm resonant octave + fifth overtone
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(600 + vel * 3600, now);
      filter.connect(dest);

      const decay = 1.4 + vel * 2.0;
      const ratios = [
        { r: 0.5, a: 0.25, d: decay * 1.1 },
        { r: 1, a: 0.95, d: decay },
        { r: 2, a: 0.34 * vel, d: decay * 0.7 },
        { r: 2.99, a: 0.12 * vel * vel, d: decay * 0.45 },
      ];

      ratios.forEach((p) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * p.r, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(level * p.a, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + p.d);
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        osc.stop(now + p.d + 0.05);
      });
    }
  }

  addMalletClick(freq, level, duration, dest, now) {
    if (level < 0.002) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.min(6000, freq * 2.2), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 0.6), now + duration);

    g.gain.setValueAtTime(level, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  getWaveformData() {
    if (!this.analyser || !this.waveformBuffer || this.muted) return null;
    this.analyser.getByteTimeDomainData(this.waveformBuffer);
    return this.waveformBuffer;
  }
}
