/** Synthesised sounds of the journey: cards on wood, the ticket punch, rails, chai glasses and the horn. */
import { sfx } from '../../shell/sfx';

const ok = () => !sfx.muted && sfx.synth.ready;

export const sounds = {
  /** A card slides off a pile. */
  slide(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.11, gain: 0.13, freq: 2300, to: 4200, q: 0.9 });
  },
  /** A card lands on the wooden table. */
  land(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.05, gain: 0.16, freq: 2600, to: 1500, q: 1 });
    sfx.synth.tone({ freq: 180, to: 110, dur: 0.06, type: 'sine', gain: 0.12, attack: 0.002 });
  },
  /** Moving a card within the hand. */
  tuck(): void {
    if (!ok()) return;
    sfx.synth.noise({ dur: 0.035, gain: 0.09, freq: 3400, to: 2600, q: 1.4 });
  },
  /** The conductor's punch: a group became valid. */
  punch(): void {
    if (!ok()) return;
    const s = sfx.synth;
    s.tone({ freq: 1500, to: 700, dur: 0.03, type: 'square', gain: 0.07, attack: 0.001 });
    s.noise({ dur: 0.03, gain: 0.2, freq: 3000, to: 1700, q: 2 });
    s.noise({ dur: 0.04, gain: 0.12, freq: 1500, to: 900, q: 2, at: 0.07 });
    s.tone({ freq: 420, to: 300, dur: 0.04, type: 'triangle', gain: 0.1, at: 0.07, attack: 0.002 });
  },
  /** Wheels over two rail joints, twice, while the cards are dealt. */
  rails(): void {
    if (!ok()) return;
    for (const [at, gain] of [[0, 0.2], [0.13, 0.15], [0.62, 0.14], [0.75, 0.1]] as const) {
      sfx.synth.tone({ freq: 150, to: 62, dur: 0.1, type: 'triangle', gain, at, attack: 0.002 });
      sfx.synth.noise({ dur: 0.06, gain: gain * 0.6, freq: 900, to: 420, q: 1.4, at });
    }
    for (let i = 0; i < 9; i++) sfx.synth.noise({ dur: 0.025, gain: 0.06, freq: 3000 + (i % 3) * 400, to: 2300, q: 1.6, at: 0.05 + i * 0.055 });
  },
  /** Diesel horn, for a declaration. */
  horn(): void {
    if (!ok()) return;
    for (const [at, dur] of [[0, 0.22], [0.3, 0.75]] as const) {
      for (const f of [311, 370, 466]) sfx.synth.tone({ freq: f, to: f * 0.985, dur, type: 'sawtooth', gain: 0.045, at, attack: 0.04 });
    }
  },
  /** Two tea glasses touch: a deal won. */
  clink(): void {
    if (!ok()) return;
    for (const [f, gain] of [[2637, 0.09], [3951, 0.05], [5274, 0.03]] as const) {
      sfx.synth.tone({ freq: f, dur: 0.5, type: 'sine', gain, attack: 0.002 });
      sfx.synth.tone({ freq: f * 1.03, dur: 0.4, type: 'sine', gain: gain * 0.7, at: 0.09, attack: 0.002 });
    }
  },
  /** Someone leaves the deal: a bag set down on the floor. */
  thud(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 120, to: 48, dur: 0.18, type: 'sine', gain: 0.28, attack: 0.003 });
    sfx.synth.noise({ dur: 0.12, gain: 0.12, freq: 480, to: 160, q: 0.8 });
  },
  /** Not allowed. */
  no(): void {
    if (!ok()) return;
    sfx.synth.tone({ freq: 190, to: 150, dur: 0.09, type: 'triangle', gain: 0.16 });
    sfx.synth.tone({ freq: 170, to: 130, dur: 0.12, type: 'triangle', gain: 0.16, at: 0.11 });
  },
};
