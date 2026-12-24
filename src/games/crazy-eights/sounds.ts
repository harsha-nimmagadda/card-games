/** Eights Parade sounds: rubber stamp, whistle and marching drums, all made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.06) => f * (1 - by + Math.random() * by * 2);

const snare = (at: number, gain: number) => {
  sfx.synth.noise({ dur: 0.07, gain, freq: vary(2300), to: 1500, q: 0.7, at });
  sfx.synth.tone({ freq: 195, to: 150, dur: 0.05, type: 'triangle', gain: gain * 0.6, at });
};
const bass = (at: number, gain = 0.34) => sfx.synth.tone({ freq: 105, to: 44, dur: 0.2, type: 'sine', gain, at });
/** Pea whistle: two close notes that flutter. */
const whistle = (at: number, dur: number, gain = 0.05) => {
  const n = Math.max(1, Math.round(dur / 0.035));
  for (let i = 0; i < n; i++) sfx.synth.tone({ freq: i % 2 ? 2350 : 2520, dur: 0.045, type: 'triangle', gain, at: at + i * 0.035 });
};

export const sounds = {
  deal(): void {
    if (!ok()) return;
    for (let i = 0; i < 9; i++) sfx.synth.noise({ dur: 0.045, gain: 0.05, freq: vary(2600), to: 1500, q: 0.9, at: i * 0.055 });
    [0.6, 0.78, 0.9, 0.96].forEach((at) => snare(at, 0.09));
    bass(1.1);
  },
  pick(): void {
    if (ok()) sfx.synth.noise({ dur: 0.025, gain: 0.07, freq: vary(3200), q: 1.6 });
  },
  /** A card slaps down like a rubber stamp. */
  stamp(loud: boolean): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 150, to: 52, dur: 0.14, type: 'sine', gain: loud ? 0.42 : 0.28 });
    sfx.synth.noise({ dur: 0.05, gain: loud ? 0.22 : 0.14, freq: vary(700), to: 320, q: 0.7 });
    sfx.synth.noise({ dur: 0.09, gain: 0.04, freq: 2600, to: 900, q: 0.6, at: 0.02 });
  },
  draw(n: number): void {
    if (ok()) for (let i = 0; i < Math.min(n, 10); i++) sfx.synth.noise({ dur: 0.07, gain: 0.08, freq: vary(1700), to: 2600, q: 0.8, at: i * 0.09 });
  },
  skip(): void {
    if (ok()) whistle(0, 0.16);
  },
  reverse(): void {
    if (!ok()) return;
    whistle(0, 0.1);
    whistle(0.2, 0.1);
  },
  /** An eight: four notes, one per ink. */
  eight(): void {
    if (ok()) [523, 659, 784, 1047].forEach((f, i) => sfx.synth.tone({ freq: f, dur: 0.12, type: 'triangle', gain: 0.07, at: i * 0.06 }));
  },
  /** Last card: a drum roll that swells, then the big drum. */
  roll(): void {
    if (!ok()) return;
    for (let i = 0; i < 20; i++) snare(i * 0.045, 0.025 + i * 0.0045);
    bass(0.94);
    snare(0.94, 0.16);
  },
  caught(): void {
    if (!ok()) return;
    whistle(0, 0.38, 0.06);
    bass(0.42);
  },
  call(): void {
    if (ok()) [0, 0.09, 0.18].forEach((at, i) => snare(at, 0.08 + i * 0.04));
  },
  no(): void {
    if (ok()) [0, 0.09].forEach((at) => sfx.synth.tone({ freq: 145, dur: 0.07, type: 'triangle', gain: 0.11, at }));
  },
  /** Somebody is out: the band plays a short finish. */
  finish(): void {
    if (!ok()) return;
    [392, 392, 523].forEach((f, i) => {
      const at = 0.2 + i * 0.14;
      sfx.synth.tone({ freq: f, dur: i === 2 ? 0.45 : 0.11, type: 'sawtooth', gain: 0.05, at });
      sfx.synth.tone({ freq: f * 1.5, dur: i === 2 ? 0.45 : 0.11, type: 'triangle', gain: 0.05, at });
      snare(at, 0.09);
    });
    bass(0.48);
  },
};
