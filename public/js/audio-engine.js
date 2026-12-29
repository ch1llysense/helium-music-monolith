const SECTION_ORDER = ['intro', 'build', 'breakdown', 'drop', 'outro'];

const SECTION_PROFILES = {
  loop: { drums: 1, chords: 1, bass: 1, arp: 1, topLine: 1, vocals: 1, filter: 1 },
  intro: { drums: 0.45, chords: 0.85, bass: 0, arp: 0.72, topLine: 0, vocals: 0.6, filter: 0.52 },
  build: { drums: 0.8, chords: 0.92, bass: 0.78, arp: 0.95, topLine: 0.5, vocals: 0.85, filter: 0.78 },
  breakdown: { drums: 0.18, chords: 1.0, bass: 0.35, arp: 0.95, topLine: 0.88, vocals: 1.0, filter: 0.68 },
  drop: { drums: 1.05, chords: 1.0, bass: 1.06, arp: 1.0, topLine: 1.0, vocals: 1.0, filter: 1.0 },
  outro: { drums: 0.65, chords: 0.75, bass: 0.45, arp: 0.6, topLine: 0, vocals: 0.5, filter: 0.45 },
};

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createNoiseBuffer(ctx, duration = 0.5) {
  const len = Math.floor(ctx.sampleRate * duration);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function createImpulseResponse(ctx, seconds = 2.1, decay = 2.6) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  return impulse;
}

/**
 * Procedural Web Audio Synth Engine with lookahead scheduling,
 * stereo phaser organ, sidechain kick ducking, ping-pong delay,
 * algorithmic shimmer reverb, live AnalyserNode, Offline WAV export,
 * and optional Web MIDI Out.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.session = null;
    this.playing = false;
    this.timer = null;
    this.nextStepTime = 0;
    this.currentStep = 0; // 16th-note step index inside barCount
    this.songLoopIndex = 0;
    this.onBeatCallback = null;
    this.onSectionChange = null;
    this.midiOutput = null;
    this.midiOutputs = [];
    this.lastKickTime = 0;
    this.vocalAudioBuffer = null;
    this.vocalSource = null;

    this.freqData = new Uint8Array(128);
    this.waveData = new Uint8Array(128);
    this.trackEnergy = { drums: 0, chords: 0, bass: 0, arp: 0, topLine: 0, vocals: 0 };
  }

  async ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this._buildMasterGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  _buildMasterGraph(ctx) {
    this.noiseBuffer = createNoiseBuffer(ctx, 0.7);
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.85;

    this.sidechainBus = ctx.createGain();
    this.sidechainBus.gain.value = 1;

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 18000;
    this.masterFilter.Q.value = 0.7;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    // Shared Reverb Send
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.36;
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createImpulseResponse(ctx, 2.2, 2.8);
    this.reverbWet = ctx.createGain();
    this.reverbWet.gain.value = 0.34;
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.reverbWet);
    this.reverbWet.connect(this.compressor);

    // Shared Stereo Ping-Pong Delay Send
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0.3;
    this.delayL = ctx.createDelay(1.5);
    this.delayR = ctx.createDelay(1.5);
    this.delayL.delayTime.value = 0.24;
    this.delayR.delayTime.value = 0.36;
    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.34;
    fbR.gain.value = 0.34;
    const merger = ctx.createChannelMerger(2);
    this.delaySend.connect(this.delayL);
    this.delayL.connect(fbL);
    fbL.connect(this.delayR);
    this.delayR.connect(fbR);
    fbR.connect(this.delayL);
    this.delayL.connect(merger, 0, 0);
    this.delayR.connect(merger, 0, 1);
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 4200;
    merger.connect(delayFilter);
    delayFilter.connect(this.compressor);

    // Live Analyser
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.waveData = new Uint8Array(this.analyser.frequencyBinCount);

    this.sidechainBus.connect(this.masterFilter);
    this.masterFilter.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);
  }

  setSession(session) {
    this.session = session;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(session.masterGain ?? 0.85, this.ctx.currentTime, 0.03);
      const beatSec = 60 / (session.bpm || 122);
      this.delayL.delayTime.setTargetAtTime(beatSec * 0.5, this.ctx.currentTime, 0.05);
      this.delayR.delayTime.setTargetAtTime(beatSec * 0.75, this.ctx.currentTime, 0.05);
    }
  }

  async initMidiOutputs() {
    if (!navigator.requestMIDIAccess) return [];
    try {
      const access = await navigator.requestMIDIAccess();
      this.midiOutputs = [...access.outputs.values()];
      return this.midiOutputs.map((o) => ({ id: o.id, name: o.name }));
    } catch {
      return [];
    }
  }

  selectMidiOutput(id) {
    this.midiOutput = this.midiOutputs.find((o) => o.id === id) || null;
  }

  setVocalBuffer(audioBuffer) {
    this.vocalAudioBuffer = audioBuffer;
  }

  async start() {
    if (this.playing) return;
    await this.ensureContext();
    this.playing = true;
    this.currentStep = 0;
    this.songLoopIndex = 0;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.timer = setInterval(() => this._scheduler(), 25);
  }

  stop() {
    this.playing = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.vocalSource) {
      try { this.vocalSource.stop(); } catch { /* ignore */ }
      this.vocalSource = null;
    }
  }

  getActiveSection() {
    if (!this.session?.songMode) return this.session?.activeSection || 'loop';
    return SECTION_ORDER[this.songLoopIndex % SECTION_ORDER.length];
  }

  getBeatPosition() {
    if (!this.session) return 0;
    const totalSteps = (this.session.barCount || 4) * 16;
    return ((this.currentStep % totalSteps) / 4);
  }

  getAudioMetrics() {
    if (!this.analyser || !this.playing) {
      Object.keys(this.trackEnergy).forEach((k) => {
        this.trackEnergy[k] *= 0.88;
      });
      return {
        bass: 0.08,
        mid: 0.06,
        high: 0.05,
        rms: 0.06,
        kickPulse: 0,
        freq: this.freqData,
        wave: this.waveData,
        tracks: { ...this.trackEnergy },
      };
    }

    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getByteTimeDomainData(this.waveData);

    const avg = (from, to) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += this.freqData[i] || 0;
      return sum / Math.max(1, (to - from) * 255);
    };

    const bass = avg(0, 8);
    const mid = avg(8, 36);
    const high = avg(36, 96);
    const rms = (bass * 0.5 + mid * 0.35 + high * 0.15);
    const sinceKick = this.ctx ? this.ctx.currentTime - this.lastKickTime : 99;
    const kickPulse = sinceKick >= 0 && sinceKick < 0.28 ? Math.pow(1 - sinceKick / 0.28, 2) : 0;

    Object.keys(this.trackEnergy).forEach((k) => {
      this.trackEnergy[k] *= 0.88;
    });

    return {
      bass,
      mid,
      high,
      rms,
      kickPulse,
      freq: this.freqData,
      wave: this.waveData,
      tracks: { ...this.trackEnergy },
    };
  }

  _scheduler() {
    if (!this.playing || !this.session || !this.ctx) return;
    const lookahead = 0.11;
    const totalSteps = (this.session.barCount || 4) * 16;

    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      const stepBeat = (this.currentStep % totalSteps) / 4;
      const bpm = this.session.bpm || 122;
      const sixteenthSec = 60 / bpm / 4;
      const swingAmt = (this.session.swing || 0) * (this.currentStep % 2 === 1 ? sixteenthSec * 0.45 : 0);
      const time = this.nextStepTime + swingAmt;

      const section = this.getActiveSection();
      if (this.currentStep % totalSteps === 0) {
        if (this.session.songMode) {
          this.onSectionChange?.(section);
        }
        if (this.vocalAudioBuffer && !this.session.tracks?.vocals?.mute) {
          this._triggerVocalLoop(this.ctx, time, this.session.tracks.vocals);
        }
      }

      this._scheduleStep(this.ctx, this.session, stepBeat, time, bpm, section, false);
      this.onBeatCallback?.({
        step: this.currentStep % totalSteps,
        beat: stepBeat,
        bar: Math.floor(stepBeat / 4),
        section,
      });

      this.currentStep++;
      if (this.currentStep >= totalSteps) {
        this.currentStep = 0;
        if (this.session.songMode) {
          this.songLoopIndex = (this.songLoopIndex + 1) % SECTION_ORDER.length;
        }
      }
      this.nextStepTime += sixteenthSec;
    }
  }

  _triggerVocalLoop(ctx, time, track) {
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.vocalAudioBuffer;
      const g = ctx.createGain();
      g.gain.value = (track.volume ?? 0.8) * 0.9;
      src.connect(g);
      g.connect(this.sidechainBus);
      if (this.session.vocalFx === 'vocoder') {
        const ring = ctx.createOscillator();
        const ringGain = ctx.createGain();
        ring.type = 'sawtooth';
        ring.frequency.value = 110;
        ringGain.gain.value = 0.5;
        ring.connect(ringGain.gain);
        g.disconnect();
        g.connect(ringGain);
        ringGain.connect(this.sidechainBus);
        ring.start(time);
        ring.stop(time + this.vocalAudioBuffer.duration);
      }
      src.start(time);
      this.vocalSource = src;
    } catch { /* ignore */ }
  }

  _scheduleStep(ctx, session, stepBeat, time, bpm, section, offline = false) {
    const profile = SECTION_PROFILES[section] || SECTION_PROFILES.loop;
    const tracks = session.tracks || {};
    const anySolo = Object.values(tracks).some((t) => t.solo);
    const beatSec = 60 / bpm;

    if (!offline && this.masterFilter) {
      const targetFreq = 900 + Math.pow(profile.filter, 2) * 17100;
      this.masterFilter.frequency.setTargetAtTime(targetFreq, time, 0.08);
    }

    for (const track of Object.values(tracks)) {
      if (track.id === 'vocals') continue;
      if (track.mute || (anySolo && !track.solo)) continue;
      const secGain = profile[track.id] ?? 1;
      if (secGain <= 0.01) continue;

      const matching = (track.notes || []).filter(
        (n) => Math.abs((n.startBeat % (session.barCount * 4)) - stepBeat) < 0.09
      );
      if (matching.length === 0) continue;

      for (const note of matching) {
        const durSec = Math.max(0.05, note.duration * beatSec);
        const vel = (note.velocity ?? 0.8) * (track.volume ?? 0.8) * secGain;

        if (!offline && this.midiOutput) {
          this._sendMidiNote(track.channel || 1, note.midi, Math.round(vel * 127), durSec * 1000);
        }

        if (track.id === 'drums') {
          this._playDrum(ctx, note.midi, time, vel, track, offline);
        } else if (track.id === 'bass') {
          this._playBass(ctx, note.midi, time, durSec, vel, track, offline);
        } else if (track.id === 'chords') {
          this._playChordNote(ctx, note.midi, time, durSec, vel, track, offline);
        } else if (track.id === 'arp') {
          this._playArp(ctx, note.midi, time, durSec, vel, track, offline);
        } else if (track.id === 'topLine') {
          this._playLead(ctx, note.midi, time, durSec, vel, track, offline);
        }

        if (!offline) {
          this.trackEnergy[track.id] = Math.min(1, (this.trackEnergy[track.id] || 0) + vel * 0.65);
        }
      }
    }
  }

  _sendMidiNote(channel, midi, velocity, durationMs) {
    try {
      const ch = Math.max(0, Math.min(15, channel - 1));
      const p = Math.max(0, Math.min(127, Math.round(midi)));
      const v = Math.max(1, Math.min(127, velocity));
      this.midiOutput.send([0x90 | ch, p, v]);
      setTimeout(() => {
        this.midiOutput?.send([0x80 | ch, p, 0]);
      }, Math.max(30, durationMs));
    } catch { /* ignore */ }
  }

  _connectTrackOutput(ctx, node, track, useSidechain, target = null) {
    const outMain = target?.main || (useSidechain ? this.sidechainBus : this.compressor);
    const outRev = target?.reverb || this.reverbSend;
    const outDel = target?.delay || this.delaySend;

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    let tail = node;
    if (panner) {
      panner.pan.value = Math.max(-1, Math.min(1, track.pan || 0));
      node.connect(panner);
      tail = panner;
    }

    tail.connect(outMain);
    if ((track.reverb || 0) > 0.02 && outRev) {
      const rg = ctx.createGain();
      rg.gain.value = track.reverb * 0.7;
      tail.connect(rg);
      rg.connect(outRev);
    }
    if ((track.delay || 0) > 0.02 && outDel) {
      const dg = ctx.createGain();
      dg.gain.value = track.delay * 0.55;
      tail.connect(dg);
      dg.connect(outDel);
    }
  }

  _playDrum(ctx, midi, time, vel, track, target) {
    const mainTarget = target && typeof target === 'object' ? target : null;
    if (midi === 36) {
      // Kick
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const startFreq = track.patch === 'club_808' ? 120 : 165;
      const endFreq = track.patch === 'club_808' ? 40 : 48;
      osc.frequency.setValueAtTime(startFreq, time);
      osc.frequency.exponentialRampToValueAtTime(endFreq, time + 0.09);
      gain.gain.setValueAtTime(vel * 0.95, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.28);
      osc.connect(gain);
      this._connectTrackOutput(ctx, gain, track, false, mainTarget);
      osc.start(time);
      osc.stop(time + 0.3);

      // Subtle transient click
      const click = ctx.createOscillator();
      const cg = ctx.createGain();
      click.frequency.setValueAtTime(920, time);
      click.frequency.exponentialRampToValueAtTime(140, time + 0.018);
      cg.gain.setValueAtTime(vel * 0.22, time);
      cg.gain.exponentialRampToValueAtTime(0.001, time + 0.022);
      click.connect(cg);
      cg.connect(mainTarget?.main || this.compressor);
      click.start(time);
      click.stop(time + 0.025);

      // Trigger sidechain ducking on upper bus
      if (!mainTarget && this.session?.sidechain && this.sidechainBus) {
        this.lastKickTime = time;
        const g = this.sidechainBus.gain;
        g.cancelScheduledValues(time);
        g.setValueAtTime(0.42, time);
        g.exponentialRampToValueAtTime(1.0, time + 0.22);
      } else if (!mainTarget) {
        this.lastKickTime = time;
      }
      return;
    }

    if (midi === 38 || midi === 39) {
      // Snare / Clap
      const noise = ctx.createBufferSource();
      noise.buffer = mainTarget?.noise || this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = midi === 39 ? 1650 : 1200;
      filter.Q.value = midi === 39 ? 1.4 : 0.8;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vel * 0.42, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + (midi === 39 ? 0.19 : 0.15));
      noise.connect(filter);
      filter.connect(gain);
      this._connectTrackOutput(ctx, gain, track, false, mainTarget);
      noise.start(time);
      noise.stop(time + 0.22);

      if (midi === 38) {
        const body = ctx.createOscillator();
        const bg = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(195, time);
        body.frequency.exponentialRampToValueAtTime(95, time + 0.07);
        bg.gain.setValueAtTime(vel * 0.3, time);
        bg.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
        body.connect(bg);
        this._connectTrackOutput(ctx, bg, track, false, mainTarget);
        body.start(time);
        body.stop(time + 0.12);
      }
      return;
    }

    // Hi-hats / Shaker
    const isOpen = midi === 46;
    const noise = ctx.createBufferSource();
    noise.buffer = mainTarget?.noise || this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = midi === 70 ? 5200 : 7600;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vel * (isOpen ? 0.22 : 0.16), time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + (isOpen ? 0.22 : 0.06));
    noise.connect(hp);
    hp.connect(gain);
    this._connectTrackOutput(ctx, gain, track, false, mainTarget);
    noise.start(time);
    noise.stop(time + (isOpen ? 0.24 : 0.07));
  }

  _playBass(ctx, midi, time, durSec, vel, track, target) {
    const mainTarget = target && typeof target === 'object' ? target : null;
    const freq = midiToFreq(midi);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (track.patch === 'acid_bass') {
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      filter.Q.value = 11;
    } else if (track.patch === 'upright_bass') {
      osc1.type = 'triangle';
      osc2.type = 'sine';
      filter.Q.value = 1.2;
    } else {
      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      filter.Q.value = 3.2;
    }

    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 0.5, time); // sub octave weight

    filter.type = 'lowpass';
    const baseCut = 260 + (track.filter ?? 0.72) * 900;
    filter.frequency.setValueAtTime(baseCut * 2.8, time);
    filter.frequency.exponentialRampToValueAtTime(baseCut * 0.65, time + Math.min(0.18, durSec));

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vel * 0.34, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, time + durSec + 0.04);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    this._connectTrackOutput(ctx, gain, track, true, mainTarget);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + durSec + 0.06);
    osc2.stop(time + durSec + 0.06);
  }

  _playChordNote(ctx, midi, time, durSec, vel, track, target) {
    const mainTarget = target && typeof target === 'object' ? target : null;
    const freq = midiToFreq(midi);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    if (track.patch === 'phaser_organ') {
      osc1.type = 'triangle';
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(freq * 2, time); // drawbar 4' harmonic
      filter.type = 'bandpass';
      filter.Q.value = 1.8;
      // Live phaser sweep across the chord!
      const sweep = 700 + Math.sin(time * 2.6) * 420 * (track.phaser ?? 0.6);
      filter.frequency.setValueAtTime(sweep, time);
      filter.frequency.linearRampToValueAtTime(sweep + 950 * (track.phaser ?? 0.6), time + durSec);
    } else if (track.patch === 'disco_piano' || track.patch === 'epiano') {
      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * (track.patch === 'epiano' ? 3 : 2), time);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3400 * (track.filter ?? 0.8), time);
      filter.frequency.exponentialRampToValueAtTime(950, time + durSec);
    } else {
      // warm_pad
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      osc1.detune.value = -7;
      osc2.detune.value = 7;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400 * (track.filter ?? 0.75), time);
    }

    osc1.frequency.setValueAtTime(freq, time);
    if (track.patch !== 'phaser_organ' && track.patch !== 'disco_piano' && track.patch !== 'epiano') {
      osc2.frequency.setValueAtTime(freq, time);
    }

    const attack = track.patch === 'warm_pad' ? 0.08 : 0.014;
    const gScale = track.patch === 'warm_pad' ? 0.085 : 0.11;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vel * gScale, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, time + durSec + 0.08);

    const mix2 = ctx.createGain();
    mix2.gain.value = 0.45;
    osc1.connect(filter);
    osc2.connect(mix2);
    mix2.connect(filter);
    filter.connect(gain);
    this._connectTrackOutput(ctx, gain, track, true, mainTarget);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + durSec + 0.12);
    osc2.stop(time + durSec + 0.12);
  }

  _playArp(ctx, midi, time, durSec, vel, track, target) {
    const mainTarget = target && typeof target === 'object' ? target : null;
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = track.patch === 'synth_arp' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(freq, time);

    // Sparkling FM bell shimmer
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2, time);
    modGain.gain.setValueAtTime(freq * (track.patch === 'sparkle_arp' ? 1.8 : 0.6), time);
    modGain.gain.exponentialRampToValueAtTime(1, time + Math.min(0.18, durSec));

    mod.connect(modGain);
    modGain.connect(osc.frequency);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vel * 0.16, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, time + Math.min(0.28, durSec + 0.05));

    osc.connect(gain);
    this._connectTrackOutput(ctx, gain, track, true, mainTarget);

    osc.start(time);
    mod.start(time);
    osc.stop(time + Math.min(0.32, durSec + 0.08));
    mod.stop(time + Math.min(0.32, durSec + 0.08));
  }

  _playLead(ctx, midi, time, durSec, vel, track, target) {
    const mainTarget = target && typeof target === 'object' ? target : null;
    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = track.patch === 'flute_lead' ? 'sine' : 'sawtooth';
    sub.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    sub.frequency.setValueAtTime(freq * (track.patch === 'disco_strings' ? 2 : 1), time);
    sub.detune.value = 6;

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200 * (track.filter ?? 0.88), time);
    filter.Q.value = 2.1;

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(vel * 0.19, time + (track.patch === 'disco_strings' ? 0.06 : 0.015));
    gain.gain.exponentialRampToValueAtTime(0.001, time + durSec + 0.06);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    this._connectTrackOutput(ctx, gain, track, true, mainTarget);

    osc.start(time);
    sub.start(time);
    osc.stop(time + durSec + 0.09);
    sub.stop(time + durSec + 0.09);
  }

  /**
   * Renders the current session loop (or all 5 Song sections) offline into a downloadable WAV Blob.
   */
  async renderWav(session) {
    const sampleRate = 44100;
    const bpm = session.bpm || 122;
    const barCount = session.barCount || 4;
    const loops = session.songMode ? SECTION_ORDER.length : 1;
    const totalBeats = barCount * 4 * loops;
    const durationSec = (totalBeats * 60) / bpm + 1.2;

    const offlineCtx = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate);
    const master = offlineCtx.createGain();
    master.gain.value = session.masterGain ?? 0.82;
    master.connect(offlineCtx.destination);
    const target = {
      main: master,
      reverb: null,
      delay: null,
      noise: createNoiseBuffer(offlineCtx, 0.7),
    };

    const sixteenthSec = 60 / bpm / 4;
    const totalSteps = barCount * 16 * loops;
    for (let s = 0; s < totalSteps; s++) {
      const loopIdx = Math.floor(s / (barCount * 16));
      const section = session.songMode ? SECTION_ORDER[loopIdx % SECTION_ORDER.length] : 'loop';
      const stepBeat = (s % (barCount * 16)) / 4;
      const time = s * sixteenthSec + 0.02;
      this._scheduleStep(offlineCtx, session, stepBeat, time, bpm, section, target);
    }

    const rendered = await offlineCtx.startRendering();
    return audioBufferToWavBlob(rendered);
  }
}

function audioBufferToWavBlob(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2;
  const arrayBuffer = new ArrayBuffer(44 + length);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length, true);

  let offset = 44;
  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) channels.push(buffer.getChannelData(ch));
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
