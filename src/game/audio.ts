import { WEAPONS, type WeaponId } from '../../shared/weapons.js';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < sr; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  private ready(): AudioContext | null {
    return this.muted || !this.ctx || this.ctx.state !== 'running' ? null : this.ctx;
  }

  playShot(weapon: WeaponId, dist = 0) {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuf) return;
    const w = WEAPONS[weapon];
    const maxD = weapon === 'operator' ? 105 : w.silenced ? 42 : 70;
    const vol = Math.max(0, Math.min(1, 1 - dist / maxD)) ** 1.4;
    if (vol < 0.02) return;
    const now = ctx.currentTime;

    if (weapon === 'knife' || weapon === 'stormblade') {
      this.playSweep(weapon === 'stormblade' ? 2800 : 1800, 500, 0.12, 0.22 * vol);
      return;
    }

    const noise = ctx.createBufferSource(); noise.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter(); const g = ctx.createGain();
    const osc = ctx.createOscillator(); const og = ctx.createGain();

    if (w.silenced) {
      filter.type = 'bandpass'; filter.frequency.setValueAtTime(1050, now); filter.Q.value = 1.5;
      g.gain.setValueAtTime(0.24 * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.type = 'sine'; osc.frequency.setValueAtTime(165, now); osc.frequency.exponentialRampToValueAtTime(52, now + 0.06);
      og.gain.setValueAtTime(0.22 * vol, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    } else if (weapon === 'operator' || weapon === 'marshal') {
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(3200, now); filter.frequency.exponentialRampToValueAtTime(180, now + 0.5);
      g.gain.setValueAtTime((weapon === 'operator' ? 0.65 : 0.48) * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
      osc.type = 'sawtooth'; osc.frequency.setValueAtTime(weapon === 'operator' ? 120 : 165, now); osc.frequency.exponentialRampToValueAtTime(28, now + 0.34);
      og.gain.setValueAtTime(0.45 * vol, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    } else if (weapon === 'judge') {
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(1600, now); filter.frequency.exponentialRampToValueAtTime(260, now + 0.24);
      g.gain.setValueAtTime(0.55 * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.type = 'sawtooth'; osc.frequency.setValueAtTime(140, now); osc.frequency.exponentialRampToValueAtTime(32, now + 0.16);
      og.gain.setValueAtTime(0.4 * vol, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else if (weapon === 'sheriff') {
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(2900, now); filter.frequency.exponentialRampToValueAtTime(380, now + 0.24);
      g.gain.setValueAtTime(0.52 * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.type = 'triangle'; osc.frequency.setValueAtTime(220, now); osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      og.gain.setValueAtTime(0.38 * vol, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else {
      filter.type = 'lowpass'; filter.frequency.setValueAtTime(2400, now); filter.frequency.exponentialRampToValueAtTime(420, now + 0.16);
      g.gain.setValueAtTime(0.44 * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.type = 'sawtooth'; osc.frequency.setValueAtTime(175, now); osc.frequency.exponentialRampToValueAtTime(40, now + 0.11);
      og.gain.setValueAtTime(0.3 * vol, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    }

    noise.connect(filter).connect(g).connect(ctx.destination);
    osc.connect(og).connect(ctx.destination);
    noise.start(now); noise.stop(now + 0.56); osc.start(now); osc.stop(now + 0.4);
  }

  private playSweep(f1: number, f2: number, dur: number, vol: number) {
    const ctx = this.ready(); if (!ctx || !this.noiseBuf) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(f1, now); f.frequency.exponentialRampToValueAtTime(f2, now + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(f).connect(g).connect(ctx.destination); src.start(now); src.stop(now + dur + 0.02);
  }

  playHit(hs: boolean) {
    const ctx = this.ready(); if (!ctx) return;
    const now = ctx.currentTime;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = hs ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(hs ? 1720 : 620, now); o.frequency.exponentialRampToValueAtTime(hs ? 1150 : 280, now + 0.1);
    g.gain.setValueAtTime(hs ? 0.36 : 0.2, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    o.connect(g).connect(ctx.destination); o.start(now); o.stop(now + 0.14);
  }

  // Iconic Valorant-style escalating multi-kill harmonic chime!
  playKill(roundKills: number, hs: boolean) {
    const ctx = this.ready(); if (!ctx) return;
    const now = ctx.currentTime;
    const semitone = Math.min(4, Math.max(0, roundKills - 1)) * 2;
    const mult = Math.pow(2, semitone / 12);
    const base = [440, 554.37, 659.25].map((f) => f * mult);
    if (hs) base.push(880 * mult);
    base.forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + i * 0.032);
      g.gain.setValueAtTime(0.18, now + i * 0.032);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.032 + 0.45);
      o.connect(g).connect(ctx.destination); o.start(now + i * 0.032); o.stop(now + i * 0.032 + 0.48);
    });
  }

  playFootstep(vol = 0.08) { this.playSweep(360 + Math.random() * 120, 220, 0.06, vol); }
  playDash() { this.playSweep(420, 2200, 0.28, 0.28); }
  playSmoke() { this.playSweep(1100, 260, 0.42, 0.24); }
  playReload() { this.playChime([460, 690], 0.06, 0.1); }
  playBuy() { this.playChime([740, 1046], 0.05, 0.13); }
  playSell() { this.playChime([680, 440], 0.05, 0.11); }
  playHeal() { this.playChime([523, 659, 784, 1046], 0.06, 0.12); }
  playOrb() { this.playChime([392, 587, 880], 0.07, 0.14); }
  playUltReady() { this.playChime([440, 659, 880, 1318], 0.08, 0.16); }
  playWall() { this.playSweep(1600, 320, 0.35, 0.3); }
  playRecon() { this.playChime([980, 1320], 0.08, 0.12); }
  playSpikeBeep(urg: number) { this.playChime([880 + urg * 420], 0.04, 0.08); }
  playFlash(strength: number) {
    this.playChime([1420], 0.1, 0.28);
    if (strength > 0.35) this.playChime([3400], 0.9, 0.06 * strength);
  }
  playRoundStinger(kind: 'start' | 'win' | 'loss' | 'plant' | 'defuse') {
    const map = { start: [330, 440, 660], win: [392, 494, 587, 784], loss: [349, 311, 262], plant: [523, 392, 784], defuse: [523, 659, 784, 1046] };
    this.playChime(map[kind], 0.09, 0.12);
  }

  private playChime(freqs: number[], step: number, vol: number) {
    const ctx = this.ready(); if (!ctx) return;
    const now = ctx.currentTime;
    freqs.forEach((f, idx) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(f, now + idx * step);
      g.gain.setValueAtTime(vol, now + idx * step);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * step + Math.max(0.14, step * 2.5));
      o.connect(g).connect(ctx.destination); o.start(now + idx * step); o.stop(now + idx * step + Math.max(0.16, step * 2.8));
    });
  }
}
