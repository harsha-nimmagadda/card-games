import { describe, expect, it } from 'vitest';
import { apply, deal, init, solve, tick, view, type SolitaireSettings, type SolitaireState } from '../src/games/solitaire/engine';
import { PROVEN_DRAW_1, PROVEN_DRAW_3 } from '../src/games/solitaire/deals';
import type { PlayerInfo } from '../src/games/types';

const SOLO: PlayerInfo[] = [{ seat: 0, name: 'Solo', kind: 'human' }];
const MODES: SolitaireSettings[] = [];
for (const draw of [1, 3] as const) for (const scoring of ['standard', 'vegas'] as const) for (const empty of ['king', 'any'] as const) MODES.push({ draw, scoring, empty, winnable: true });
const name = (m: SolitaireSettings) => `draw ${m.draw}, ${m.scoring}, ${m.empty}`;

/** Follow the hints by the ordinary rules until everything is home. */
function finish(start: SolitaireState): SolitaireState {
  let s = start;
  let now = 1000;
  for (let i = 0; i < 700 && !s.over; i++) {
    now += 200;
    const v = view(s, 0);
    if (s.auto) s = tick(s, now) ?? s;
    else if (v.canAuto) s = apply(s, 0, { t: 'auto' }, now)!;
    else {
      const asked = apply(s, 0, { t: 'hint' }, now)!;
      expect(view(asked, 0).hint!.sure).toBe(true);
      s = apply(asked, 0, view(asked, 0).hint!.action!, now)!;
      expect(s).not.toBeNull();
    }
  }
  return s;
}

describe('deals that can be won', () => {
  for (const m of MODES)
    it(`${name(m)}: every deal is proven, and its hints lead to the win`, () => {
      for (let seed = 1; seed <= 12; seed++) {
        const s = init(SOLO, m, seed * 7919, 0);
        expect(s.deal).toBe('proven');
        expect(finish(s).won).toBe(true);
      }
    });

  it('says so when a deal is not proven, and never marks a random deal', () => {
    const s = deal(SOLO, { ...MODES[0]!, winnable: false }, 3);
    expect(s.deal).toBe('random');
    expect(init(SOLO, { ...MODES[0]!, winnable: false }, 3).deal).toBe('random');
    expect(view({ ...s, deal: 'unproven' }, 0).deal).toBe('unproven');
  });

  it('keeps every seed of the reserve list winnable', () => {
    for (const [list, draw] of [[PROVEN_DRAW_1, 1], [PROVEN_DRAW_3, 3]] as const) {
      expect(list.length).toBeGreaterThan(50);
      for (const seed of list) expect(solve(deal(SOLO, { draw, scoring: 'vegas', empty: 'king', winnable: true }, seed), 1200), `seed ${seed}`).not.toBeNull();
    }
  });
});
