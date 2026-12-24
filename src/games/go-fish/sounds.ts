/** Pocket Pond sounds: bubbles, splashes and the reel, all made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.06) => f * (1 - by + Math.random() * by * 2);
const bubble = (f: number, at = 0, gain = 0.09) => sfx.synth.tone({ freq: f, to: f * 1.9, dur: 0.07, type: 'sine', gain, at, attack: 0.004 });
const splash = (at: number, big: number) => {
  sfx.synth.noise({ dur: 0.22 * big, gain: 0.13, freq: 1500, to: 500, q: 0.6, at });
  sfx.synth.noise({ dur: 0.3 * big, gain: 0.06, freq: 4200, to: 2400, q: 0.7, at: at + 0.03 });
  bubble(vary(260), at + 0.09, 0.1);
};

export const sounds = {
  deal(): void {
    if (ok()) for (let i = 0; i < 8; i++) bubble(vary(420 + i * 45), i * 0.07, 0.05);
  },
  pick(): void {
    if (ok()) bubble(vary(560), 0, 0.08);
  },
  no(): void {
    if (ok()) [0, 0.1].forEach((at) => sfx.synth.tone({ freq: 180, to: 150, dur: 0.08, type: 'triangle', gain: 0.1, at }));
  },
  ask(): void {
    if (ok()) [330, 392, 494].forEach((f, i) => sfx.synth.tone({ freq: vary(f, 0.02), dur: 0.09, type: 'triangle', gain: 0.08, at: i * 0.08 }));
  },
  yes(): void {
    if (ok()) [523, 659].forEach((f, i) => sfx.synth.tone({ freq: f, dur: 0.13, type: 'triangle', gain: 0.1, at: i * 0.1 }));
  },
  goFish(): void {
    if (ok()) [392, 262].forEach((f, i) => sfx.synth.tone({ freq: f, to: f * 0.96, dur: 0.15, type: 'triangle', gain: 0.1, at: i * 0.14 }));
  },
  swim(): void {
    if (ok()) for (let i = 0; i < 6; i++) bubble(vary(380 + i * 40), i * 0.09, 0.05);
  },
  /** The line flies out and the float lands. */
  cast(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.24, gain: 0.05, freq: 900, to: 3200, q: 1.6 });
    splash(0.3, 0.5);
  },
  bite(): void {
    if (!ok()) return;
    bubble(300, 0, 0.13);
    bubble(240, 0.1, 0.13);
  },
  /** Clicks of the reel, faster and faster. */
  reel(ms: number): void {
    if (ok()) for (let i = 0; i < 9; i++) sfx.synth.noise({ dur: 0.014, gain: 0.09, freq: vary(2600), q: 3, at: (Math.sqrt(i / 9) * ms) / 1000 });
  },
  out(): void {
    if (ok()) splash(0, 0.8);
  },
  lucky(): void {
    if (ok()) [784, 988, 1175, 1568].forEach((f, i) => sfx.synth.tone({ freq: f, dur: 0.16, type: 'sine', gain: 0.08, at: i * 0.07 }));
  },
  land(): void {
    if (ok()) bubble(vary(460), 0, 0.08);
  },
  /** Four of a kind: up it jumps, and back it falls. */
  book(): void {
    if (!ok()) return;
    splash(0, 1);
    [392, 494, 587, 784].forEach((f, i) => sfx.synth.tone({ freq: f, dur: i === 3 ? 0.4 : 0.14, type: 'triangle', gain: 0.11, at: 0.1 + i * 0.1 }));
    splash(0.85, 0.7);
  },
};
