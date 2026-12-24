/** Neon River sounds: clay chips, card snaps, a neon tube buzzing. All made with the synth, nothing recorded. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;
const vary = (f: number, by = 0.05) => f * (1 - by + Math.random() * by * 2);

function clack(at: number, gain: number): void {
  const s = sfx.synth;
  const f = vary(2500, 0.08);
  s.tone({ freq: f, to: f * 0.9, dur: 0.035, type: 'triangle', gain: gain, at, attack: 0.001 });
  s.tone({ freq: f * 1.52, to: f * 1.4, dur: 0.022, type: 'sine', gain: gain * 0.5, at, attack: 0.001 });
  s.noise({ dur: 0.018, gain: gain * 0.8, freq: 5200, to: 3400, q: 1.6, at });
}

export const sounds = {
  /** Chips put in: more clacks for a bigger share of the stack (0..1). */
  chips(share = 0.2, at = 0): void {
    if (!ok()) return;
    const n = 2 + Math.round(Math.min(1, share) * 7);
    for (let i = 0; i < n; i++) clack(at + i * vary(0.045, 0.25), 0.1);
  },
  /** A whole stack pushed over felt. */
  shove(at = 0): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.3, gain: 0.07, freq: 900, to: 500, q: 0.6, at });
    for (let i = 0; i < 11; i++) clack(at + 0.05 + i * vary(0.03, 0.4), 0.075);
  },
  /** Knuckles on the rail: check. */
  check(): void {
    if (!ok()) return;
    for (const at of [0, 0.12]) {
      sfx.synth.tone({ freq: 190, to: 90, dur: 0.07, type: 'triangle', gain: 0.22, at, attack: 0.001 });
      sfx.synth.noise({ dur: 0.03, gain: 0.08, freq: 650, to: 350, q: 1.4, at });
    }
  },
  fold(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.13, gain: 0.09, freq: 2600, to: 900, q: 0.8 });
  },
  card(at = 0): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.06, gain: 0.08, freq: 2400, to: 4200, q: 0.9, at });
    sfx.synth.noise({ dur: 0.025, gain: 0.17, freq: vary(5200), to: 3600, q: 1.5, at: at + 0.055 });
  },
  /** The sign flickers on for an all-in. */
  neon(): void {
    if (!ok()) return;
    const s = sfx.synth;
    for (const [at, dur] of [[0, 0.05], [0.13, 0.04], [0.24, 0.5]] as const) {
      s.tone({ freq: 120, dur, type: 'sawtooth', gain: 0.045, at });
      s.tone({ freq: 240, dur, type: 'square', gain: 0.018, at });
      s.noise({ dur: 0.02, gain: 0.08, freq: 6000, q: 2, at });
    }
  },
  /** Slow heartbeat before the next all-in card. */
  beat(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 70, to: 46, dur: 0.16, type: 'sine', gain: 0.26 });
    sfx.synth.tone({ freq: 62, to: 42, dur: 0.16, type: 'sine', gain: 0.18, at: 0.2 });
  },
  /** Slide-guitar flavoured lick. */
  win(at = 0): void {
    if (!ok()) return;
    const s = sfx.synth;
    [[196, 220], [247, 247], [294, 330], [392, 392]].forEach(([a, b], i) => {
      s.tone({ freq: a!, to: b!, dur: 0.24, type: 'triangle', gain: 0.15, at: at + i * 0.1 });
      s.tone({ freq: a! * 2, to: b! * 2, dur: 0.2, type: 'sine', gain: 0.05, at: at + i * 0.1 });
    });
  },
  lose(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 220, to: 196, dur: 0.3, type: 'triangle', gain: 0.11 });
    sfx.synth.tone({ freq: 185, to: 147, dur: 0.42, type: 'triangle', gain: 0.1, at: 0.2 });
  },
};
