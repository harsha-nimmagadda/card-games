/** Thorn Queen sounds: paper, soft petals, a small music box, one low note for the queen. All made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.05) => f * (1 - by + Math.random() * by * 2);

function paper(at: number, gain = 0.09): void {
  sfx.synth.noise({ dur: 0.07, gain, freq: vary(2700), to: 1500, q: 0.7, at });
  sfx.synth.noise({ dur: 0.02, gain: gain * 0.7, freq: vary(900), q: 0.8, at: at + 0.055 });
}
/** Music box tine. */
function tine(f: number, at: number, gain = 0.085, dur = 0.9): void {
  sfx.synth.tone({ freq: f, dur, type: 'sine', gain, at, attack: 0.001 });
  sfx.synth.tone({ freq: f * 3.01, dur: dur * 0.3, type: 'sine', gain: gain * 0.3, at, attack: 0.001 });
}

export const sounds = {
  deal(): void {
    if (ok()) for (let i = 0; i < 13; i++) paper(i * 0.045, 0.05);
  },
  card(): void {
    if (ok()) paper(0);
  },
  pick(): void {
    if (ok()) paper(0, 0.045);
  },
  no(): void {
    if (ok()) [0, 0.09].forEach((at) => sfx.synth.tone({ freq: 190, dur: 0.06, type: 'triangle', gain: 0.09, at }));
  },
  /** Petals settle on a page, one tick each. */
  petals(n: number): void {
    if (ok()) for (let i = 0; i < Math.min(4, n); i++) tine(vary(1318, 0.01) * [1, 0.89, 0.79, 0.67][i]!, 0.1 + i * 0.09, 0.05, 0.35);
  },
  /** A breath of silence, then one low note. */
  queen(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 98, dur: 1.5, type: 'sine', gain: 0.2, at: 0.35, attack: 0.02 });
    sfx.synth.tone({ freq: 147, dur: 1.1, type: 'sine', gain: 0.07, at: 0.35, attack: 0.02 });
  },
  trick(): void {
    if (ok()) paper(0, 0.06);
  },
  hand(): void {
    if (ok()) [784, 988, 1175, 988].forEach((f, i) => tine(f, i * 0.15));
  },
  moon(): void {
    if (ok()) [523, 659, 784, 988, 1175, 1318, 1568, 1976].forEach((f, i) => tine(f, i * 0.11, 0.09, 1.3));
  },
};
