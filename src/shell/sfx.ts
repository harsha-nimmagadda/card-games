/** Shared pen-and-paper sounds built from the synth. Mute state is saved. */
import { Synth } from '../audio/synth';
import { readStore, writeStore } from '../ui/storage';

export type SfxName = 'pen' | 'scribble' | 'claim' | 'turn' | 'tick' | 'error' | 'hit' | 'miss' | 'win' | 'lose' | 'click' | 'start';

const MUTE_KEY = 'nb.muted';

export class Sfx {
  readonly synth = new Synth();
  private _muted = readStore(MUTE_KEY) === '1';
  onMuteChange: ((m: boolean) => void) | null = null;

  get muted(): boolean {
    return this._muted;
  }

  setMuted(m: boolean): void {
    this._muted = m;
    writeStore(MUTE_KEY, m ? '1' : '0');
    this.onMuteChange?.(m);
  }

  play(name: SfxName): void {
    if (this._muted || !this.synth.ready) return;
    const s = this.synth;
    switch (name) {
      case 'pen': // short pen scratch
        s.noise({ dur: 0.07, gain: 0.12, freq: 3200, to: 2200, q: 1.2 });
        return;
      case 'scribble':
        for (let i = 0; i < 4; i++) s.noise({ dur: 0.05, gain: 0.08, freq: 2600 + i * 300, to: 1800, q: 1, at: i * 0.06 });
        return;
      case 'claim':
        s.tone({ freq: 660, to: 880, dur: 0.12, type: 'triangle', gain: 0.18 });
        s.tone({ freq: 990, dur: 0.1, type: 'triangle', gain: 0.12, at: 0.09 });
        return;
      case 'turn':
        s.tone({ freq: 520, dur: 0.08, type: 'sine', gain: 0.12 });
        return;
      case 'tick':
        s.tone({ freq: 1200, dur: 0.03, type: 'square', gain: 0.05 });
        return;
      case 'error':
        s.tone({ freq: 200, to: 150, dur: 0.15, type: 'sawtooth', gain: 0.08 });
        return;
      case 'hit':
        s.noise({ dur: 0.3, gain: 0.3, freq: 600, to: 120, q: 0.8 });
        s.tone({ freq: 120, to: 50, dur: 0.3, type: 'sine', gain: 0.25 });
        return;
      case 'miss':
        s.noise({ dur: 0.25, gain: 0.12, freq: 1600, to: 600, q: 0.6 });
        return;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => s.tone({ freq: f, dur: 0.18, type: 'triangle', gain: 0.16, at: i * 0.11 }));
        return;
      case 'lose':
        [392, 330, 262].forEach((f, i) => s.tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.14, at: i * 0.14 }));
        return;
      case 'click':
        s.tone({ freq: 900, dur: 0.03, type: 'square', gain: 0.04 });
        return;
      case 'start':
        s.tone({ freq: 440, to: 660, dur: 0.18, type: 'triangle', gain: 0.15 });
        return;
    }
  }
}

export const sfx = new Sfx();
