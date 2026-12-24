/** Tall Story sounds: typewriter, stamp and lamp switch, all made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.06) => f * (1 - by + Math.random() * by * 2);
const key = (at: number) => {
  sfx.synth.noise({ dur: 0.018, gain: 0.11, freq: vary(2900), q: 2.2, at });
  sfx.synth.noise({ dur: 0.03, gain: 0.05, freq: vary(900), q: 1.2, at: at + 0.012 });
};

export const sounds = {
  deal(): void {
    if (ok()) for (let i = 0; i < 10; i++) sfx.synth.noise({ dur: 0.05, gain: 0.04, freq: vary(2400), to: 1300, q: 0.8, at: i * 0.06 });
  },
  pick(): void {
    if (ok()) key(0);
  },
  /** A claim is typed: one click per letter, at the pace of the picture. */
  type(letters: number, gap: number): void {
    if (ok()) for (let i = 0; i < letters; i++) key(0.12 + (i * gap) / 1000);
  },
  card(): void {
    if (ok()) sfx.synth.noise({ dur: 0.09, gain: 0.09, freq: vary(1500), to: 700, q: 0.7 });
  },
  pass(): void {
    if (ok()) sfx.synth.noise({ dur: 0.12, gain: 0.05, freq: 600, to: 380, q: 0.8 });
  },
  no(): void {
    if (ok()) [0, 0.09].forEach((at) => sfx.synth.tone({ freq: 145, dur: 0.07, type: 'triangle', gain: 0.11, at }));
  },
  /** Somebody calls: the lamp switch. */
  call(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.02, gain: 0.2, freq: 3600, q: 3 });
    sfx.synth.tone({ freq: 1200, to: 700, dur: 0.04, type: 'square', gain: 0.03, at: 0.01 });
  },
  stamp(lie: boolean): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 120, to: 48, dur: 0.2, type: 'sine', gain: 0.4 });
    sfx.synth.noise({ dur: 0.07, gain: 0.2, freq: 420, q: 0.7 });
    const notes = lie ? [220, 207.7, 146.8] : [220, 277.2, 329.6];
    notes.forEach((f, i) => sfx.synth.tone({ freq: f, dur: i === 2 ? 0.5 : 0.16, type: 'triangle', gain: 0.07, at: 0.2 + i * 0.13 }));
  },
  sweep(): void {
    if (ok()) for (let i = 0; i < 5; i++) sfx.synth.noise({ dur: 0.07, gain: 0.05, freq: vary(1700), to: 900, q: 0.8, at: i * 0.05 });
  },
  out(): void {
    if (ok()) [392, 494, 587].forEach((f, i) => sfx.synth.tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.07, at: i * 0.1 }));
  },
};
