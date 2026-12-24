/** Diya Night sounds: tabla strokes, brass coins, ankle bells, a match being struck. All made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.04) => f * (1 - by + Math.random() * by * 2);

/** Ringing right-hand stroke. */
function na(at = 0, gain = 0.16): void {
  const s = sfx.synth;
  s.tone({ freq: 392, dur: 0.22, type: 'sine', gain, at, attack: 0.001 });
  s.tone({ freq: 790, dur: 0.12, type: 'sine', gain: gain * 0.5, at, attack: 0.001 });
  s.noise({ dur: 0.02, gain: gain * 0.7, freq: 3200, to: 1800, q: 1.2, at });
}

/** Deep left-hand stroke that bends upwards. */
function ge(at = 0, gain = 0.24): void {
  sfx.synth.tone({ freq: 78, to: 112, dur: 0.3, type: 'sine', gain, at, attack: 0.002 });
  sfx.synth.noise({ dur: 0.03, gain: gain * 0.25, freq: 420, to: 200, q: 1, at });
}

function coin(at: number, gain: number): void {
  const f = vary(3300, 0.1);
  sfx.synth.tone({ freq: f, dur: 0.09, type: 'sine', gain, at, attack: 0.001 });
  sfx.synth.tone({ freq: f * 1.47, dur: 0.06, type: 'sine', gain: gain * 0.6, at, attack: 0.001 });
  sfx.synth.noise({ dur: 0.012, gain: gain * 0.7, freq: 6000, q: 1.5, at });
}

function bells(at: number, n: number, gain = 0.035): void {
  for (let i = 0; i < n; i++) sfx.synth.tone({ freq: vary(5200, 0.12), dur: 0.07, type: 'triangle', gain, at: at + i * vary(0.045, 0.3), attack: 0.001 });
}

export const sounds = {
  coins(share = 0.1, at = 0): void {
    if (!ok()) return;
    const n = 2 + Math.round(Math.min(1, share) * 7);
    for (let i = 0; i < n; i++) coin(at + i * vary(0.05, 0.3), 0.07);
  },
  /** The stake doubled: a new ring blooms. */
  raise(): void {
    if (!ok()) return;
    ge(0);
    na(0.13);
    na(0.24, 0.12);
    bells(0.26, 5);
  },
  deal(n: number): void {
    if (!ok()) return;
    for (let i = 0; i < Math.min(9, n); i++) sfx.synth.noise({ dur: 0.05, gain: 0.1, freq: vary(4300), to: 2600, q: 1.1, at: i * 0.07 });
  },
  /** One card peeled open. */
  peel(at = 0): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.16, gain: 0.07, freq: 1500, to: 4200, q: 0.8, at });
    na(at + 0.14, 0.07);
  },
  pack(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.22, gain: 0.07, freq: 2600, to: 600, q: 0.7 }); // the flame is blown out
  },
  sideshow(): void {
    if (!ok()) return;
    bells(0, 9);
    ge(0.1, 0.2);
  },
  reveal(): void {
    if (!ok()) return;
    ge(0);
    na(0.16);
    ge(0.3, 0.2);
  },
  win(at = 0): void {
    if (!ok()) return;
    [262, 330, 392, 494, 523].forEach((f, i) => {
      sfx.synth.tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.12, at: at + i * 0.09 });
      sfx.synth.tone({ freq: f * 2.01, dur: 0.22, type: 'sine', gain: 0.045, at: at + i * 0.09 });
    });
    ge(at);
    na(at + 0.36);
    bells(at + 0.4, 10);
  },
  lose(): void {
    if (!ok()) return;
    ge(0, 0.2);
    sfx.synth.tone({ freq: 233, to: 208, dur: 0.45, type: 'triangle', gain: 0.09, at: 0.12 });
  },
};
