import { describe, expect, it } from 'vitest';
import game from '../src/games/solitaire';
import {
  apply,
  canAutoComplete,
  deal,
  engine,
  hint,
  init,
  isWinnable,
  parseAction,
  parseSettings,
  parseView,
  summary,
  tick,
  view,
  whyNot,
  whyNowhere,
  bestAutoMove,
  type SolitaireSettings,
  type SolitaireState,
} from '../src/games/solitaire/engine';
import { parseRecords, withFinish } from '../src/games/solitaire/records';
import type { PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const SOLO: PlayerInfo[] = [{ seat: 0, name: 'Solo', kind: 'human' }];

function blankState(overrides: Partial<SolitaireState> = {}, settings: Partial<SolitaireSettings> = {}): SolitaireState {
  const st = { draw: 1 as const, scoring: 'standard' as const, winnable: false, empty: 'king' as const, ...settings };
  return {
    ...deal(SOLO, st, 1),
    stock: [],
    waste: [],
    foundations: [[], [], [], []],
    tableau: Array.from({ length: 7 }, () => ({ down: [], up: [] })),
    score: st.scoring === 'vegas' ? -52 : 0,
    moves: 0,
    recycles: 0,
    clockAt: null,
    elapsedMs: 0,
    auto: false,
    lastAutoAt: 0,
    over: false,
    won: false,
    undo: [],
    ...overrides,
  };
}

describe('klondike solitaire engine', () => {
  it('deals 28 tableau cards (0..6 down + 1 up each) and 24 stock cards with 52 unique cards', () => {
    const s = init(SOLO, parseSettings({}), 42, 0);
    expect(s.stock).toHaveLength(24);
    expect(s.waste).toHaveLength(0);
    expect(s.foundations.every((f) => f.length === 0)).toBe(true);
    let tabTotal = 0;
    const seen = new Set<string>(s.stock);
    s.tableau.forEach((p, col) => {
      expect(p.down).toHaveLength(col);
      expect(p.up).toHaveLength(1);
      tabTotal += p.down.length + p.up.length;
      for (const c of [...p.down, ...p.up]) seen.add(c);
    });
    expect(tabTotal).toBe(28);
    expect(seen.size).toBe(52);
    expect(engine.bot(s, 0, 'hard', { next: () => 0, int: () => 0 }, 0)).toBeNull();
  });

  it('enforces move legality: alternating colours descending, Kings only on empty, foundation ascending by suit', () => {
    const s = blankState({
      waste: ['6H'],
      foundations: [['AS'], [], [], []],
      tableau: [
        { down: [], up: ['7S'] },
        { down: [], up: ['7D'] },
        { down: [], up: [] },
        { down: [], up: ['KS'] },
        { down: [], up: ['2S'] },
        { down: [], up: ['QD', 'JC'] },
        { down: [], up: ['3C'] },
      ],
    });

    // Alternating colour descending: 6H onto 7S legal, 6H onto 7D illegal (both red)
    expect(apply(s, 0, { t: 'move', from: 'w', to: 't0', count: 1 }, 100)).not.toBeNull();
    expect(apply(s, 0, { t: 'move', from: 'w', to: 't1', count: 1 }, 100)).toBeNull();
    expect(apply(s, 0, { t: 'move', from: 'w', to: 't6', count: 1 }, 100)).toBeNull(); // wrong rank

    // Only Kings on empty tableau
    expect(apply(s, 0, { t: 'move', from: 'w', to: 't2', count: 1 }, 100)).toBeNull();
    expect(apply(s, 0, { t: 'move', from: 't3', to: 't2', count: 1 }, 100)).not.toBeNull();

    // Multi-card stack onto empty column requires bottom card of moved stack to be King
    expect(apply(s, 0, { t: 'move', from: 't5', to: 't2', count: 2 }, 100)).toBeNull();
    // Moving QD+JC onto KS is legal
    const movedStack = apply(s, 0, { t: 'move', from: 't5', to: 't3', count: 2 }, 100)!;
    expect(movedStack.tableau[3]!.up).toEqual(['KS', 'QD', 'JC']);
    expect(movedStack.tableau[5]!.up).toEqual([]);

    // Foundation rules: same suit ascending from Ace; single card only; foundation->tableau allowed
    expect(apply(s, 0, { t: 'move', from: 't4', to: 'f0', count: 1 }, 100)).not.toBeNull(); // 2S on AS
    expect(apply(s, 0, { t: 'move', from: 'w', to: 'f0', count: 1 }, 100)).toBeNull(); // 6H on AS
    expect(apply(s, 0, { t: 'move', from: 'w', to: 'f1', count: 1 }, 100)).toBeNull(); // 6H on empty
    expect(apply(s, 0, { t: 'move', from: 't5', to: 'f1', count: 2 }, 100)).toBeNull(); // multi-card to foundation
    // Foundation -> tableau (AS onto 2D? Put 2D on t6 and move AS from f0)
    const s2 = blankState({
      foundations: [['AS'], [], [], []],
      tableau: [
        { down: [], up: ['2D'] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
      ],
    });
    const back = apply(s2, 0, { t: 'move', from: 'f0', to: 't0', count: 1 }, 100)!;
    expect(back.foundations[0]).toEqual([]);
    expect(back.tableau[0]!.up).toEqual(['2D', 'AS']);
  });

  it('automatically flips the newly exposed face-down tableau card', () => {
    const s = blankState({
      tableau: [
        { down: ['4H', '9C'], up: ['5D'] },
        { down: [], up: ['6S'] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
      ],
    });
    const next = apply(s, 0, { t: 'move', from: 't0', to: 't1', count: 1 }, 100)!;
    expect(next.tableau[0]!.down).toEqual(['4H']);
    expect(next.tableau[0]!.up).toEqual(['9C']);
    expect(next.tableau[1]!.up).toEqual(['6S', '5D']);
    expect(next.score).toBe(5); // flip bonus
  });

  it('handles draw 1 / draw 3 and standard vs vegas recycle pass limits', () => {
    // Draw 1 Standard: unlimited recycles
    let s1 = blankState({ stock: ['2C', '3D', '4H'] }, { draw: 1, scoring: 'standard' });
    s1 = apply(s1, 0, { t: 'draw' }, 100)!;
    expect(s1.waste).toEqual(['4H']);
    s1 = apply(s1, 0, { t: 'draw' }, 200)!;
    s1 = apply(s1, 0, { t: 'draw' }, 300)!;
    expect(s1.stock).toEqual([]);
    expect(s1.waste).toEqual(['4H', '3D', '2C']);
    s1 = apply(s1, 0, { t: 'draw' }, 400)!; // recycle
    expect(s1.stock).toEqual(['2C', '3D', '4H']);
    expect(s1.waste).toEqual([]);
    expect(s1.recycles).toBe(1);

    // Draw 3 Standard: draws up to 3 and preserves top order on recycle
    let s3 = blankState({ stock: ['AS', '2C', '3D', '4H', '5S'] }, { draw: 3, scoring: 'standard' });
    s3 = apply(s3, 0, { t: 'draw' }, 100)!;
    expect(s3.waste).toEqual(['5S', '4H', '3D']);
    expect(s3.stock).toEqual(['AS', '2C']);
    s3 = apply(s3, 0, { t: 'draw' }, 200)!;
    expect(s3.waste).toEqual(['5S', '4H', '3D', '2C', 'AS']);
    expect(s3.stock).toEqual([]);
    s3 = apply(s3, 0, { t: 'draw' }, 300)!;
    expect(s3.stock).toEqual(['AS', '2C', '3D', '4H', '5S']);
    expect(s3.waste).toEqual([]);

    // Vegas Draw 1: 1 pass only (0 recycles)
    let v1 = blankState({ stock: ['2C'] }, { draw: 1, scoring: 'vegas' });
    v1 = apply(v1, 0, { t: 'draw' }, 100)!;
    expect(apply(v1, 0, { t: 'draw' }, 200)).toBeNull();

    // Vegas Draw 3: 3 passes (2 recycles)
    let v3 = blankState({ stock: ['2C', '3D', '4H'] }, { draw: 3, scoring: 'vegas' });
    v3 = apply(v3, 0, { t: 'draw' }, 100)!; // pass 1
    v3 = apply(v3, 0, { t: 'draw' }, 200)!; // recycle 1 -> pass 2
    v3 = apply(v3, 0, { t: 'draw' }, 300)!;
    v3 = apply(v3, 0, { t: 'draw' }, 400)!; // recycle 2 -> pass 3
    v3 = apply(v3, 0, { t: 'draw' }, 500)!;
    expect(v3.recycles).toBe(2);
    expect(apply(v3, 0, { t: 'draw' }, 600)).toBeNull(); // 4th pass rejected
  });

  it('computes standard and vegas scoring rules accurately, including time bonus', () => {
    let s = blankState({
      stock: ['9S'],
      waste: ['6H', 'AS'],
      tableau: [
        { down: ['8D'], up: ['7S'] },
        { down: [], up: ['8H'] },
        { down: [], up: ['2D'] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
      ],
    });
    // waste -> foundation (+10)
    s = apply(s, 0, { t: 'move', from: 'w', to: 'f0', count: 1 }, 1000)!;
    expect(s.score).toBe(10);
    // waste -> tableau (+5)
    s = apply(s, 0, { t: 'move', from: 'w', to: 't0', count: 1 }, 2000)!;
    expect(s.score).toBe(15);
    // tableau -> tableau with flip (+5)
    s = apply(s, 0, { t: 'move', from: 't0', to: 't1', count: 2 }, 3000)!;
    expect(s.score).toBe(20);
    // foundation -> tableau (-15)
    s = apply(s, 0, { t: 'move', from: 'f0', to: 't2', count: 1 }, 4000)!;
    expect(s.score).toBe(5);
    // tableau -> foundation (+10)
    s = apply(s, 0, { t: 'move', from: 't2', to: 'f0', count: 1 }, 5000)!;
    expect(s.score).toBe(15);

    // Draw 1 recycle penalty (-100, clamped at 0)
    let sr = blankState({ stock: [], waste: ['2C', '3D'], score: 150 }, { draw: 1, scoring: 'standard' });
    sr = apply(sr, 0, { t: 'draw' }, 1000)!;
    expect(sr.score).toBe(50);
    sr = apply(sr, 0, { t: 'draw' }, 2000)!;
    sr = apply(sr, 0, { t: 'draw' }, 3000)!;
    sr = apply(sr, 0, { t: 'draw' }, 4000)!; // 50 - 100 -> clamped at 0
    expect(sr.score).toBe(0);

    // Draw 3 has no recycle penalty
    let sr3 = blankState({ stock: [], waste: ['2C'], score: 150 }, { draw: 3, scoring: 'standard' });
    sr3 = apply(sr3, 0, { t: 'draw' }, 1000)!;
    expect(sr3.score).toBe(150);

    // Vegas scoring: -52 start, +5 per card on foundations, -5 if moved back
    let v = blankState({ waste: ['AS'] }, { draw: 1, scoring: 'vegas' });
    expect(v.score).toBe(-52);
    v = apply(v, 0, { t: 'move', from: 'w', to: 'f0', count: 1 }, 1000)!;
    expect(v.score).toBe(-47);

    // Standard win time bonus: 700000 / seconds when seconds > 30
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
    const suit = (sChar: string) => ranks.map((r) => r + sChar);
    let nearWin = blankState({
      foundations: [suit('S'), suit('H'), suit('D'), suit('C').slice(0, 12)],
      tableau: [
        { down: [], up: ['KC'] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
      ],
      clockAt: 1000,
      score: 100,
    });
    nearWin = apply(nearWin, 0, { t: 'move', from: 't0', to: 'f3', count: 1 }, 71_000)!; // 70 seconds elapsed
    expect(nearWin.won).toBe(true);
    expect(nearWin.score).toBe(100 + 10 + Math.floor(700000 / 70));
  });

  it('undo restores state exactly, all the way back, without leaking into view', () => {
    const s0 = init(SOLO, parseSettings({ draw: 1 }), 77, 1000);
    const s1 = apply(s0, 0, { t: 'draw' }, 1200)!;
    const s2 = apply(s1, 0, { t: 'draw' }, 1400)!;
    expect(s2.undo).toHaveLength(2);
    const u1 = apply(s2, 0, { t: 'undo' }, 1600)!;
    expect(u1.stock).toEqual(s1.stock);
    expect(u1.waste).toEqual(s1.waste);
    expect(u1.foundations).toEqual(s1.foundations);
    expect(u1.tableau).toEqual(s1.tableau);
    expect(u1.score).toBe(s1.score);
    expect(u1.moves).toBe(s1.moves);
    expect(u1.recycles).toBe(s1.recycles);
    expect(u1.undo).toHaveLength(1);

    const u0 = apply(u1, 0, { t: 'undo' }, 1800)!;
    expect(u0.stock).toEqual(s0.stock);
    expect(u0.waste).toEqual(s0.waste);
    expect(u0.moves).toBe(0);
    expect(apply(u0, 0, { t: 'undo' }, 2000)).toBeNull();

    // A long game can be taken back to the very start
    let cur = s0;
    for (let i = 0; i < 120; i++) {
      cur = apply(cur, 0, { t: 'draw' }, 3000 + i * 10)!;
    }
    expect(cur.undo.length).toBe(120);
    expect('undo' in view(cur, 0)).toBe(false);
  });

  it('auto-complete finishes a nearly solved game via tick (and MatchRunner)', () => {
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
    const suit = (sChar: string) => ranks.map((r) => r + sChar);
    const near = blankState({
      foundations: [suit('S').slice(0, 10), suit('H').slice(0, 10), suit('D').slice(0, 10), suit('C').slice(0, 10)],
      tableau: [
        { down: [], up: ['KS', 'QS', 'JS'] },
        { down: [], up: ['KH', 'QH', 'JH'] },
        { down: [], up: ['KD', 'QD', 'JD'] },
        { down: [], up: ['KC', 'QC', 'JC'] },
        { down: [], up: [] },
        { down: [], up: [] },
        { down: [], up: [] },
      ],
    });
    expect(canAutoComplete(near)).toBe(true);

    let now = 1000;
    let s = apply(near, 0, { t: 'auto' }, now)!;
    expect(s.auto).toBe(true);
    expect(summary(view(s, 0)).toAct).toEqual([]);

    // First tick runs and moves one card; another tick only 50 ms later does nothing.
    s = tick(s, now)!;
    expect(s).not.toBeNull();
    expect(tick(s, now + 50)).toBeNull();

    for (let i = 0; i < 20 && !s.over; i++) {
      now += 150;
      const nxt = tick(s, now);
      if (nxt) s = nxt;
    }
    expect(s.over).toBe(true);
    expect(s.won).toBe(true);
    expect(s.foundations.reduce((a, f) => a + f.length, 0)).toBe(52);
    expect(summary(view(s, 0)).outcome!.winners).toEqual([0]);

    // Also verify MatchRunner drives tick
    let runnerClock = 5000;
    const r = new MatchRunner(game, SOLO, {}, { manual: true, now: () => runnerClock });
    r.state = near;
    expect(r.submit(0, { t: 'auto' })).toBe(true);
    for (let i = 0; i < 20 && !r.over; i++) {
      runnerClock += 200;
      r.tick();
    }
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners).toEqual([0]);
    r.stop();
  });

  it('supports resign (Give up) with empty winners and rejects illegal actions', () => {
    const s = init(SOLO, parseSettings({}), 5, 1000);
    const resigned = apply(s, 0, { t: 'resign' }, 5000)!;
    expect(resigned.over).toBe(true);
    expect(resigned.won).toBe(false);
    expect(summary(view(resigned, 0)).outcome!.winners).toEqual([]);
    expect(apply(resigned, 0, { t: 'draw' }, 6000)).toBeNull();
    expect(apply(s, 1, { t: 'draw' }, 6000)).toBeNull();

    expect(parseAction({ t: 'draw' })).toEqual({ t: 'draw' });
    expect(parseAction({ t: 'move', from: 'w', to: 't0', count: 1 })).toEqual({ t: 'move', from: 'w', to: 't0', count: 1 });
    expect(parseAction({ t: 'move', from: 'w', to: 'w', count: 1 })).toBeNull();
    expect(parseAction({ t: 'move', from: 't0', to: 't1', count: 0 })).toBeNull();
    expect(parseAction({ t: 'bogus' })).toBeNull();
  });

  it('view hides face-down tableau cards and stock; parseView round-trips and rejects junk', () => {
    const s = init(SOLO, parseSettings({ draw: 3 }), 12, 0);
    const s1 = apply(s, 0, { t: 'draw' }, 100)!;
    const s2 = apply(s1, 0, { t: 'draw' }, 200)!; // 6 cards in waste; view only sends top 3
    const v = view(s2, 0);
    expect(typeof v.stock).toBe('number');
    expect(v.waste).toHaveLength(3);
    expect(v.wasteCount).toBe(6);

    const json = JSON.stringify(v);
    for (const c of s2.stock) expect(json).not.toContain(`"${c}"`);
    for (const p of s2.tableau) {
      for (const c of p.down) expect(json).not.toContain(`"${c}"`);
    }
    for (const c of s2.waste.slice(0, -3)) expect(json).not.toContain(`"${c}"`);

    expect(parseView(JSON.parse(json))).toEqual(v);
    const full = view(s2, null);
    expect(parseView(JSON.parse(JSON.stringify(full)))).toEqual(full);

    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v, stock: ['AS'] })).toBeNull();
    expect(parseView({ ...v, waste: ['ZZ'] })).toBeNull();
    expect(parseView({ ...v, wasteCount: 1 })).toBeNull(); // less than waste.length
    expect(parseView({ ...v, tableau: v.tableau.slice(0, 6) })).toBeNull();
    expect(parseView({ ...v, score: -999 })).toBeNull();
  });

  it('hint returns legal moves and a greedy player using hint() wins some of 50 seeded Draw 1 deals', () => {
    const st = parseSettings({ draw: 1, scoring: 'standard', winnable: false });
    let wins = 0;
    for (let seed = 1; seed <= 50; seed++) {
      let s = init(SOLO, st, seed * 101, 0);
      for (let step = 0; step < 350 && !s.over; step++) {
        const a = hint(s);
        if (!a) break;
        const next = apply(s, 0, a, (step + 1) * 1000);
        expect(next).not.toBeNull();
        s = next!;
      }
      if (s.won) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });

  it('winnable deals toggle finds a solvable deal within budget', () => {
    const s = init(SOLO, parseSettings({ draw: 1, winnable: true }), 12345, 0);
    expect(isWinnable(s)).toBe(true);
  });

  const cols = (...x: [string[], string[]][]) => Array.from({ length: 7 }, (_, i) => ({ down: x[i]?.[0] ?? [], up: x[i]?.[1] ?? [] }));

  it('lets any card start an empty column only when that was chosen', () => {
    const tableau = cols([['2C'], ['6H', '5S']]);
    const go = { t: 'move', from: 't0', to: 't3', count: 2 } as const;
    expect(apply(blankState({ tableau }), 0, go, 1)).toBeNull();
    const moved = apply(blankState({ tableau }, { empty: 'any' }), 0, go, 1)!;
    expect(moved.tableau[3]!.up).toEqual(['6H', '5S']);
    expect(moved.tableau[0]!.up).toEqual(['2C']);
    expect(parseSettings({ empty: 'nonsense' }).empty).toBe('king');
  });

  it('explains in words why a move is refused', () => {
    const s = blankState({ waste: ['KH'], foundations: [['AS', '2S'], [], [], []], tableau: cols([[], ['6H']], [[], []], [[], ['7D']], [[], ['9C']], [['3C'], ['QS', 'JH']]) });
    expect(whyNot(s, 't0', 't1')).toContain('Only a king may start an empty column');
    expect(whyNot(s, 't0', 't1')).toContain('6♥ needs a black 7');
    expect(whyNot(s, 't0', 't2')).toContain('Red and black take turns');
    expect(whyNot(s, 't0', 't3')).toBe('The 6♥ needs a black 7, not the 9♣.');
    expect(whyNot(s, 't0', 'f0')).toContain('next is the 3♠');
    expect(whyNot(s, 't0', 'f1')).toContain('starts with an ace');
    expect(whyNot(s, 't4', 'f0', 2)).toBe('Cards go home one at a time.');
    expect(whyNot(s, 'w', 't1')).toBeNull();
    expect(whyNot(s, 't4', 't0', 2)).toContain('The Q♠ needs a red king');
    expect(whyNowhere(s, 't0', 1)).toBe('No place for the 6♥ now: it needs a black 7. Only a king may start an empty column.');
    expect(whyNowhere(s, 'f0', 1)).toContain('home');
  });

  it('a tap never moves a king from one empty place to another, nor a card out of a home pile', () => {
    const v = view(blankState({ foundations: [['AS'], [], [], []], tableau: cols([[], ['KS', 'QH']], [[], ['2D']]) }), 0);
    expect(bestAutoMove(v, 't0', 2)).toBeNull();
    expect(bestAutoMove(v, 'f0', 1)).toBeNull();
  });

  it('the clock starts with the first move and stands still while paused, asleep or finishing', () => {
    let s = init(SOLO, parseSettings({}), 9, 0);
    expect(tick(s, 60_000)).toBeNull();
    s = apply(s, 0, { t: 'draw' }, 100_000)!;
    expect(s.elapsedMs).toBe(0);
    s = tick(s, 101_000)!;
    expect(s.elapsedMs).toBe(1000);
    s = apply(s, 0, { t: 'pause' }, 101_500)!;
    expect(s.elapsedMs).toBe(1500);
    expect(tick(s, 500_000)).toBeNull();
    expect(apply(s, 0, { t: 'pause' }, 500_000)).toBeNull();
    s = apply(s, 0, { t: 'resume' }, 600_000)!;
    expect(s.elapsedMs).toBe(1500);
    // A move also ends a pause, without counting it.
    let p = apply(s, 0, { t: 'pause' }, 600_000)!;
    p = apply(p, 0, { t: 'draw' }, 900_000)!;
    expect([p.elapsedMs, p.paused]).toEqual([1500, false]);
    // The device slept: ticks were missing for an hour.
    s = tick(s, 4_200_000)!;
    expect(s.elapsedMs).toBe(1500);
    // Undo and hints do not turn time back.
    s = apply(s, 0, { t: 'undo' }, 4_202_000)!;
    expect(s.elapsedMs).toBe(3500);
    expect(view(s, 0).elapsedMs).toBe(3500);
    // Before the first move a pause leaves the clock at zero.
    const q = apply(apply(init(SOLO, parseSettings({}), 9, 0), 0, { t: 'pause' }, 5000)!, 0, { t: 'resume' }, 9000)!;
    expect([q.clockAt, q.elapsedMs]).toEqual([null, 0]);
  });

  it('notices when nothing can be done any more, and only then', () => {
    const dead = cols([['AS'], ['5H']], [['AC'], ['5D']], [['AD'], ['5C']], [['AH'], ['5S']], [['2S'], ['9H']], [['2D'], ['9S']], [['2H'], ['9D']]);
    const s = apply(blankState({ stock: ['KH'], tableau: dead }), 0, { t: 'draw' }, 1)!;
    expect(s.stuck).toBe(true);
    expect(view(apply(s, 0, { t: 'hint' }, 2)!, 0).hint).toEqual({ action: null, sure: false });
    // Taking it back leads to the same dead end, and the notice stays honest about it.
    expect(apply(s, 0, { t: 'undo' }, 3)!.stuck).toBe(true);
    // With a card that fits further down in the stock there is still something to do.
    expect(apply(blankState({ stock: ['4S', 'KH'], tableau: dead }), 0, { t: 'draw' }, 1)!.stuck).toBe(false);
    // Draw 3 with one card out of reach: only every third card can be played.
    expect(apply(blankState({ stock: ['KH', '4S', 'KC'], tableau: dead }, { draw: 3 }), 0, { t: 'draw' }, 1)!.stuck).toBe(true);
    // Vegas, one pass: a card that fits is lost once another one lies on it. With unlimited passes it comes round again.
    expect(apply(blankState({ stock: ['KH'], waste: ['4S'], tableau: dead }, { scoring: 'vegas' }), 0, { t: 'draw' }, 1)!.stuck).toBe(true);
    expect(apply(blankState({ stock: ['KH'], waste: ['4S'], tableau: dead }), 0, { t: 'draw' }, 1)!.stuck).toBe(false);
    // A detour through a home pile counts: 4S may come down to take the 3H, which frees a closed card.
    const detour = cols([['AC'], ['3H']], [[], ['5D']], [['AD'], ['9C']], [['2C'], ['9S']]);
    expect(apply(blankState({ stock: ['KH'], foundations: [['AS', '2S', '3S', '4S'], [], [], []], tableau: detour }), 0, { t: 'draw' }, 1)!.stuck).toBe(false);
  });

  it('hints show the first move of a way to win and stay on it, also after undo', () => {
    let s = init(SOLO, parseSettings({}), 4242, 0);
    s = apply(s, 0, { t: 'hint' }, 1)!;
    const first = view(s, 0).hint!;
    expect(first.sure).toBe(true);
    expect(JSON.stringify(view(s, 0))).not.toContain('plan');
    const plan = s.plan!;
    s = apply(s, 0, first.action!, 2)!;
    expect(view(s, 0).hint).toBeNull();
    expect(s.plan).toEqual(plan.slice(1));
    s = apply(s, 0, { t: 'undo' }, 3)!;
    expect(s.plan).toEqual(plan);
    expect([s.hints, s.undos]).toEqual([1, 1]);
  });

  it('lays the same deal out again, and that can be undone too', () => {
    const s0 = init(SOLO, parseSettings({ draw: 3 }), 88, 0);
    expect(apply(s0, 0, { t: 'restart' }, 1)).toBeNull();
    let s = apply(apply(s0, 0, { t: 'draw' }, 1000)!, 0, { t: 'draw' }, 2000)!;
    const before = s;
    s = apply(s, 0, { t: 'restart' }, 4000)!;
    expect([s.stock, s.waste, s.tableau, s.moves, s.deal]).toEqual([s0.stock, [], s0.tableau, 0, 'proven']);
    expect(s.elapsedMs).toBe(3000);
    expect(apply(s, 0, { t: 'undo' }, 5000)!.waste).toEqual(before.waste);
  });

  it('sends everything home out of the stock as well when drawing one card at a time', () => {
    const all = (n: number) => [...'A23456789TJQK'].slice(0, n);
    const base = { foundations: [all(11).map((r) => r + 'S'), all(11).map((r) => r + 'H'), all(13).map((r) => r + 'D'), all(13).map((r) => r + 'C')] as SolitaireState['foundations'], stock: ['QS', 'KH'], waste: ['QH'], tableau: cols([[], ['KS']]) };
    let s = blankState(base);
    expect(canAutoComplete(s)).toBe(true);
    expect(canAutoComplete(blankState(base, { draw: 3 }))).toBe(false);
    expect(canAutoComplete(blankState(base, { scoring: 'vegas' }))).toBe(false);
    s = apply(s, 0, { t: 'auto' }, 1000)!;
    for (let i = 1; i < 12 && !s.over; i++) s = tick(s, 1000 + i * 200) ?? s;
    expect(s.won).toBe(true);
    expect(s.score).toBe(40);
    expect(s.elapsedMs).toBe(0);
  });

  it('giving up is not a draw', () => {
    const o = summary(view(apply(init(SOLO, parseSettings({}), 5, 0), 0, { t: 'resign' }, 1)!, null)).outcome!;
    expect(o.title).toBe('You gave up this deal');
    expect(o.text).toBe('0 of 52 cards were home after 0:00.');
  });

  it('keeps best results per way of playing, and the run of wins', () => {
    let r = parseRecords(null);
    let c = withFinish(r, '1-standard-king', { won: true, ms: 200_000, moves: 120 });
    expect([c.first, c.newTime, c.records.streak]).toEqual([true, true, 1]);
    c = withFinish(c.records, '1-standard-king', { won: true, ms: 180_000, moves: 130 });
    expect([c.first, c.newTime, c.newMoves, c.records.streak]).toEqual([false, true, false, 2]);
    expect(c.records.best['1-standard-king']).toEqual({ ms: 180_000, moves: 120 });
    c = withFinish(c.records, '3-vegas-king', { won: false, ms: 10, moves: 2 });
    expect([c.endedStreak, c.records.streak, c.records.longest, c.records.played, c.records.won]).toEqual([2, 0, 2, 3, 2]);
    r = parseRecords(JSON.stringify(c.records));
    expect(r).toEqual(c.records);
    for (const junk of ['{', 'null', '[]', '{"best":{"x":null,"y":{"ms":-1,"moves":"a"}},"streak":"9"}']) expect(parseRecords(junk)).toEqual(parseRecords(null));
  });
});
