/** Light Hand sounds: things landing on a metal pan, the needle's ratchet, a shop bell. All made with the synth. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.05) => f * (1 - by + Math.random() * by * 2);

/** `heavy` 0..1: a king lands lower and longer than an ace. */
function thump(at: number, heavy: number, gain = 0.16): void {
  const f = vary(190 - heavy * 90);
  sfx.synth.tone({ freq: f, to: f * 0.55, dur: 0.1 + heavy * 0.06, type: 'sine', gain, at, attack: 0.002 });
  sfx.synth.noise({ dur: 0.03, gain: gain * 0.45, freq: vary(1500), q: 0.8, at });
}
function pan(at: number, gain = 0.03): void {
  sfx.synth.tone({ freq: vary(1240, 0.02), dur: 0.22, type: 'sine', gain, at, attack: 0.001 });
  sfx.synth.tone({ freq: vary(2090, 0.02), dur: 0.13, type: 'sine', gain: gain * 0.6, at, attack: 0.001 });
}
function bell(at: number, f = 1760, gain = 0.1): void {
  sfx.synth.tone({ freq: f, dur: 0.9, type: 'sine', gain, at, attack: 0.001 });
  sfx.synth.tone({ freq: f * 2.76, dur: 0.4, type: 'sine', gain: gain * 0.4, at, attack: 0.001 });
}
function paper(at: number, gain = 0.07): void {
  sfx.synth.noise({ dur: 0.05, gain, freq: vary(3300), to: 1700, q: 0.9, at });
}

export const sounds = {
  deal(n: number, gapMs: number): void {
    if (ok()) for (let i = 0; i < Math.min(14, n); i++) paper(i * (gapMs / 1000));
  },
  throw(n: number, weight: number): void {
    if (ok()) for (let i = 0; i < Math.min(4, n); i++) thump(i * 0.07, Math.min(1, weight / 13));
  },
  take(): void {
    if (!ok()) return;
    paper(0);
    thump(0.2, 0.3, 0.09);
    pan(0.2);
  },
  /** The needle clicks past the marks. */
  needle(steps: number, at = 0.05): void {
    if (ok()) for (let i = 0; i < Math.min(7, Math.ceil(steps / 2)); i++) sfx.synth.tone({ freq: vary(2700, 0.03), dur: 0.012, type: 'square', gain: 0.014, at: at + i * 0.035, attack: 0.001 });
  },
  pick(): void {
    if (ok()) paper(0, 0.04);
  },
  show(): void {
    if (!ok()) return;
    bell(0);
    bell(0.16, 1760, 0.08);
  },
  weigh(weight: number): void {
    if (!ok()) return;
    thump(0, Math.min(1, weight / 30));
    pan(0.01, 0.04);
  },
  won(): void {
    if (ok()) [523, 659, 784, 1047].forEach((f, i) => bell(i * 0.09, f, 0.08));
  },
  wrong(): void {
    if (!ok()) return;
    thump(0, 1, 0.2);
    [311, 233].forEach((f, i) => sfx.synth.tone({ freq: f, to: f * 0.94, dur: 0.24, type: 'triangle', gain: 0.1, at: 0.1 + i * 0.2 }));
  },
  out(at = 0.5): void {
    if (ok()) sfx.synth.tone({ freq: 420, to: 130, dur: 0.4, type: 'triangle', gain: 0.09, at });
  },
};
