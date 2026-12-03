// Synthesized sound: engine note tied to speed, tyre squeal under slip,
// countdown beeps, lap chimes and a small finish jingle. Everything is
// WebAudio oscillators and filtered noise, so the game ships no audio
// files and works offline.

export class RaceAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.skidGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();

    const noiseLen = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    const skid = ctx.createBufferSource();
    skid.buffer = buffer;
    skid.loop = true;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1400;
    skidFilter.Q.value = 2.2;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    skid.connect(skidFilter);
    skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.master);
    skid.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  updateEngine(speedRatio, slipAmount, boosting) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const freq = 55 + speedRatio * 190 + (boosting ? 26 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.05 + speedRatio * 0.075, t, 0.08);
    this.skidGain.gain.setTargetAtTime(Math.min(0.16, slipAmount * 0.22), t, 0.05);
  }

  stopEngine() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(0, t, 0.1);
  }

  beep(freq, dur, gainValue = 0.16, delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    const start = ctx.currentTime + delay;
    gain.gain.setValueAtTime(gainValue, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  countBeep(final) {
    this.beep(final ? 880 : 440, final ? 0.42 : 0.18, 0.18);
  }

  lapChime() {
    this.beep(660, 0.12, 0.12);
    this.beep(990, 0.16, 0.12, 0.1);
  }

  overtakeBlip() {
    this.beep(523, 0.09, 0.1);
    this.beep(784, 0.12, 0.1, 0.07);
  }

  scrape() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    src.stop(ctx.currentTime + 0.18);
  }

  finishJingle(won) {
    const notes = won ? [523, 659, 784, 1046] : [392, 330, 262];
    notes.forEach((n, i) => this.beep(n, 0.22, 0.14, i * 0.13));
  }
}
