/** Window Seat sounds: paper on linen, a small chime per card at home, rain on the glass. All made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.06) => f * (1 - by + Math.random() * by * 2);

function paper(at = 0, gain = 0.1): void {
  sfx.synth.noise({ dur: 0.06, gain, freq: vary(2300), to: 1300, q: 0.6, at });
  sfx.synth.noise({ dur: 0.035, gain: gain * 0.8, freq: vary(480), to: 260, q: 0.7, at: at + 0.045 });
}
function chime(f: number, at = 0, gain = 0.07, dur = 1.1): void {
  sfx.synth.tone({ freq: f, dur, type: 'sine', gain, at, attack: 0.004 });
  sfx.synth.tone({ freq: f * 2.76, dur: dur * 0.3, type: 'sine', gain: gain * 0.22, at, attack: 0.002 });
}
/** A calm pentatonic scale that climbs with the cards at home. */
const SCALE = [262, 294, 330, 392, 440, 523, 587, 659, 784, 880, 1047];

export const sounds = {
  deal(): void {
    if (ok()) for (let i = 0; i < 14; i++) paper(i * 0.06, 0.045);
  },
  lift(): void {
    if (ok()) sfx.synth.noise({ dur: 0.05, gain: 0.035, freq: vary(3000), to: 3900, q: 0.8 });
  },
  settle(): void {
    if (ok()) paper();
  },
  turn(): void {
    if (ok()) paper(0, 0.07);
  },
  /** The waste goes back under. */
  gather(): void {
    if (ok()) for (let i = 0; i < 6; i++) paper(i * 0.045, 0.05);
  },
  home(n: number): void {
    if (!ok()) return;
    paper(0, 0.06);
    chime(SCALE[Math.min(SCALE.length - 1, Math.floor(((n - 1) / 52) * SCALE.length))]!, 0.05);
  },
  no(): void {
    if (ok()) [0, 0.1].forEach((at) => sfx.synth.tone({ freq: 165, dur: 0.08, type: 'triangle', gain: 0.08, at }));
  },
  stuck(): void {
    if (ok()) [392, 330].forEach((f, i) => chime(f, i * 0.28, 0.06));
  },
  won(): void {
    if (!ok()) return;
    for (let i = 0; i < 18; i++) paper(0.6 + i * 0.13, 0.04);
    [330, 392, 494, 587, 659, 784].forEach((f, i) => chime(f, 0.7 + i * 0.42, 0.07, 1.8));
  },
};

/** Soft rain while the game is open. Follows the mute button and the volume. */
export class Rain {
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private want = false;

  set(on: boolean): void {
    this.want = on;
    if (on && !this.timer) this.timer = setInterval(() => this.sync(), 400);
    if (!on && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.sync();
  }

  private sync(): void {
    const ctx = sfx.synth.context;
    const out = sfx.synth.output;
    const on = this.want && !sfx.muted;
    if (on && !this.src && ctx && out && ctx.state === 'running') {
      const len = Math.floor(ctx.sampleRate * 3);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
      // Single drops on the glass.
      for (let k = 0; k < 60; k++) {
        const at = Math.floor(Math.random() * (len - 900));
        const loud = 0.4 + Math.random() * 0.6;
        for (let i = 0; i < 800; i++) d[at + i] = d[at + i]! + Math.sin(i * (0.11 + k * 0.002)) * Math.exp(-i / 130) * loud;
      }
      this.src = ctx.createBufferSource();
      this.src.buffer = buf;
      this.src.loop = true;
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 1500;
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;
      this.src.connect(low).connect(this.gain).connect(out);
      this.src.start();
    }
    if (this.gain && ctx) this.gain.gain.setTargetAtTime(on ? 0.075 : 0, ctx.currentTime, on ? 0.8 : 0.1);
    if (this.src && !this.want) {
      this.src.stop(ctx!.currentTime + 0.6);
      this.src = null;
      this.gain = null;
    }
  }
}
