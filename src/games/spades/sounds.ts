/** Late Set sounds: every trick we take adds a player to a short groove. All made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.05) => f * (1 - by + Math.random() * by * 2);
const EIGHTH = 0.15;
/** Walking bass in D minor, two bars taken in turn. */
const BASS = [
  [73.4, 87.3, 98, 103.8],
  [110, 98, 87.3, 82.4],
];
const CHORD = [
  [349, 440, 523],
  [330, 392, 494],
];
const TUNE = [
  [587, 0, 698, 659, 0, 587, 440, 0],
  [523, 587, 0, 440, 0, 392, 440, 0],
];
let bar = 0;

function brush(at: number, gain = 0.04): void {
  sfx.synth.noise({ dur: 0.07, gain, freq: vary(4200), to: 2600, q: 0.5, at });
}
function bass(f: number, at: number): void {
  sfx.synth.tone({ freq: f, dur: 0.27, type: 'triangle', gain: 0.17, at, attack: 0.006 });
}

export const sounds = {
  deal(): void {
    if (ok()) for (let i = 0; i < 13; i++) brush(i * 0.045, 0.03);
  },
  card(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.05, gain: 0.09, freq: vary(2000), to: 1100, q: 0.8 });
  },
  pick(): void {
    if (ok()) sfx.synth.noise({ dur: 0.03, gain: 0.05, freq: vary(2600), q: 1 });
  },
  no(): void {
    if (ok()) [0, 0.09].forEach((at) => sfx.synth.tone({ freq: 150, dur: 0.07, type: 'triangle', gain: 0.11, at }));
  },
  bid(): void {
    if (ok()) [0, 0.12].forEach((at) => sfx.synth.noise({ dur: 0.02, gain: 0.12, freq: 1700, q: 5, at }));
  },
  /** `ours`: tricks our side has now. The band grows: bass, brushes, chords, then the tune. */
  groove(ours: number): void {
    if (!ok()) return;
    const b = bar++ % 2;
    BASS[b]!.forEach((f, i) => bass(f, i * 2 * EIGHTH));
    if (ours >= 2) for (let i = 0; i < 4; i++) brush(i * 2 * EIGHTH + (i % 2 ? 0 : 0.02), i % 2 ? 0.055 : 0.03);
    if (ours >= 3) for (const at of [3, 6.3]) for (const f of CHORD[b]!) sfx.synth.tone({ freq: f, dur: 0.14, type: 'triangle', gain: 0.032, at: at * EIGHTH });
    if (ours >= 5) TUNE[b]!.forEach((f, i) => f && sfx.synth.tone({ freq: f, dur: 0.17, type: 'square', gain: 0.018, at: (i + (i % 2 ? 0.25 : 0)) * EIGHTH, attack: 0.02 }));
  },
  /** Their trick: only the brushes. */
  theirs(): void {
    if (ok()) [0, 0.3].forEach((at) => brush(at, 0.05));
  },
  cymbal(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.7, gain: 0.09, freq: 7500, to: 5200, q: 0.4 });
    sfx.synth.noise({ dur: 0.05, gain: 0.1, freq: 3200, q: 0.7 });
  },
  /** Bid made: the closing chord. */
  made(): void {
    if (!ok()) return;
    bass(73.4, 0);
    [294, 440, 523, 659].forEach((f, i) => sfx.synth.tone({ freq: f, dur: 1.3, type: 'triangle', gain: 0.06, at: 0.02 + i * 0.03 }));
  },
  /** Bid missed: the needle drops and scrapes. */
  set(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.32, gain: 0.12, freq: 3400, to: 500, q: 1.6 });
    sfx.synth.tone({ freq: 90, to: 45, dur: 0.3, type: 'sine', gain: 0.22, at: 0.3 });
  },
};
