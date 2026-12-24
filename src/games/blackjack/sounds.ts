/** Salon 21 sounds: snapping cards, clay chips, a brass counter, a vibraphone. All made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.04) => f * (1 - by + Math.random() * by * 2);

function snap(at: number, gain = 0.11): void {
  sfx.synth.noise({ dur: 0.045, gain, freq: vary(3800), to: 1900, q: 1, at });
  sfx.synth.noise({ dur: 0.012, gain: gain * 0.9, freq: 6500, q: 1.4, at: at + 0.04 });
}
function clay(at: number, gain = 0.09): void {
  const f = vary(1750, 0.08);
  sfx.synth.tone({ freq: f, to: f * 0.9, dur: 0.035, type: 'triangle', gain, at, attack: 0.001 });
  sfx.synth.noise({ dur: 0.014, gain: gain * 0.9, freq: 4200, q: 1.3, at });
}
function vibe(f: number, at: number, gain = 0.1, dur = 0.7): void {
  sfx.synth.tone({ freq: f, dur, type: 'sine', gain, at, attack: 0.002 });
  sfx.synth.tone({ freq: f * 4, dur: dur * 0.25, type: 'sine', gain: gain * 0.22, at, attack: 0.001 });
}

export const sounds = {
  deal(n: number, gapMs: number): void {
    if (ok()) for (let i = 0; i < Math.min(14, n); i++) snap(i * (gapMs / 1000));
  },
  /** The counter clicks up `n` steps. */
  tick(n: number, at = 0): void {
    if (ok()) for (let i = 0; i < Math.min(6, n); i++) sfx.synth.tone({ freq: vary(2350, 0.02), dur: 0.018, type: 'square', gain: 0.022, at: at + i * 0.045, attack: 0.001 });
  },
  chip(): void {
    if (ok()) clay(0);
  },
  chips(at = 0): void {
    if (ok()) for (let i = 0; i < 4; i++) clay(at + i * vary(0.05, 0.25));
  },
  stand(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.2, gain: 0.055, freq: 1400, to: 700, q: 0.6 }); // a flat hand over the cloth
  },
  /** The hole card: a small held breath, then the turn. */
  hole(delay: number): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: delay, gain: 0.025, freq: 700, to: 1500, q: 0.8 });
    snap(delay, 0.14);
  },
  bust(at = 0): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 900, to: 260, dur: 0.16, type: 'triangle', gain: 0.1, at });
    sfx.synth.noise({ dur: 0.05, gain: 0.1, freq: 2400, to: 900, q: 1, at: at + 0.15 });
  },
  shuffle(): void {
    if (ok()) for (let i = 0; i < 16; i++) sfx.synth.noise({ dur: 0.025, gain: 0.05, freq: vary(3000, 0.15), q: 1, at: i * 0.028 });
  },
  win(): void {
    if (ok()) [392, 494, 587].forEach((f, i) => vibe(f, i * 0.08));
  },
  blackjack(): void {
    if (!ok()) return;
    [392, 494, 587, 740, 988].forEach((f, i) => vibe(f, i * 0.07, 0.1, 1));
    sfx.synth.noise({ dur: 0.5, gain: 0.03, freq: 7000, q: 0.6, at: 0.3 });
  },
  push(): void {
    if (ok()) [440, 440].forEach((f, i) => vibe(f, i * 0.12, 0.07, 0.3));
  },
  lose(): void {
    if (ok()) [330, 262].forEach((f, i) => vibe(f, i * 0.13, 0.08, 0.5));
  },
};
