/**
 * audio.js — semua suara digenerate saat runtime dengan Web Audio API.
 * Tidak ada file .mp3/.wav, jadi project tetap satu folder dan tidak ada aset
 * yang perlu di-load sebelum bermain.
 *
 * AudioContext hanya boleh dinyalakan setelah ada interaksi pengguna (kebijakan
 * autoplay browser), jadi `unlock()` dipanggil dari klik/tombol pertama.
 */

import { CONFIG } from './config.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.enabled = CONFIG.audio.enabled;
  }

  unlock() {
    if (this.ctx || !this.enabled) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      this.enabled = false;
      return;
    }
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = CONFIG.audio.masterVolume;
    this.master.connect(this.ctx.destination);
    this._buildNoise();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master) {
      this.master.gain.value = this.enabled ? CONFIG.audio.masterVolume : 0;
    }
    return this.enabled;
  }

  _buildNoise() {
    const len = Math.floor(this.ctx.sampleRate * 0.5);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  _noise(duration, filterType, freq, q, gainPeak, freqEnd) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(freqEnd, t + duration);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  _tone(freqStart, freqEnd, duration, type = 'sine', gainPeak = 0.5) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  /** Tebasan: desis pendek. Nada naik mengikuti combo supaya rentetan terasa memuncak. */
  slice(comboIndex = 0) {
    const base = 1400 + Math.min(comboIndex, 8) * 220;
    this._noise(0.16, 'bandpass', base, 1.4, 0.5, base * 0.45);
  }

  bomb() {
    this._noise(0.55, 'lowpass', 900, 1, 0.9, 60);
    this._tone(180, 35, 0.6, 'sawtooth', 0.6);
  }

  lifeLost() {
    this._tone(420, 160, 0.34, 'triangle', 0.4);
  }

  combo(count) {
    this._tone(520 + count * 90, 900 + count * 120, 0.22, 'square', 0.22);
  }

  gameOver() {
    this._tone(320, 90, 1.0, 'sawtooth', 0.35);
  }

  start() {
    this._tone(300, 700, 0.18, 'triangle', 0.3);
  }
}
