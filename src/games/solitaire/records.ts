/** Best times, streak and the player's own table habits. Kept on this device only. */
import { readStore, writeStore } from '../../ui/storage';
import type { SolitaireSettings } from './engine';

const KEY = 'cg.solitaire.records.v1';
const SIDE_KEY = 'cg.solitaire.side';
const RAIN_KEY = 'cg.solitaire.rain';

export interface Best {
  ms: number;
  moves: number;
}
export interface Records {
  played: number;
  won: number;
  streak: number;
  longest: number;
  /** Per way of playing (see modeKey): the records of different rules cannot be compared. */
  best: Record<string, Best>;
}
export interface Finish {
  won: boolean;
  ms: number;
  moves: number;
}
/** What the last finished deal changed, for the results page. */
export interface Change {
  records: Records;
  mode: string;
  newTime: boolean;
  newMoves: boolean;
  /** First win in this way of playing. */
  first: boolean;
  endedStreak: number;
}

export const EMPTY: Records = { played: 0, won: 0, streak: 0, longest: 0, best: {} };

export const modeKey = (s: SolitaireSettings): string => `${s.draw}-${s.scoring}-${s.empty}`;
export const modeText = (s: SolitaireSettings): string => `Draw ${s.draw}${s.scoring === 'vegas' ? ', Vegas' : ''}${s.empty === 'any' ? ', any card on empty columns' : ''}`;

const count = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1e9 ? x : 0);

export function parseRecords(raw: string | null): Records {
  try {
    const p = JSON.parse(raw ?? '{}') as Partial<Records> | null;
    const best: Record<string, Best> = {};
    for (const [k, b] of Object.entries(p?.best ?? {})) if (b && count(b.ms) && count(b.moves) && k.length < 40) best[k] = { ms: b.ms, moves: b.moves };
    return { played: count(p?.played), won: count(p?.won), streak: count(p?.streak), longest: count(p?.longest), best };
  } catch {
    return { ...EMPTY, best: {} };
  }
}

export function withFinish(r: Records, mode: string, f: Finish): Change {
  const old = r.best[mode];
  const streak = f.won ? r.streak + 1 : 0;
  const ms = Math.max(1, Math.round(f.ms));
  const newTime = f.won && (!old || ms < old.ms);
  const newMoves = f.won && (!old || f.moves < old.moves);
  return {
    mode,
    newTime,
    newMoves,
    first: f.won && !old,
    endedStreak: f.won ? 0 : r.streak,
    records: {
      played: r.played + 1,
      won: r.won + (f.won ? 1 : 0),
      streak,
      longest: Math.max(r.longest, streak),
      best: f.won ? { ...r.best, [mode]: { ms: Math.min(ms, old?.ms ?? ms), moves: Math.min(f.moves, old?.moves ?? f.moves) } } : r.best,
    },
  };
}

export const loadRecords = (): Records => parseRecords(readStore(KEY));

let last: Change | null = null;
export const lastChange = (): Change | null => last;

export function saveFinish(s: SolitaireSettings, f: Finish): Change {
  last = withFinish(loadRecords(), modeKey(s), f);
  writeStore(KEY, JSON.stringify(last.records));
  return last;
}

/** True when the stock lies on the right. */
export const stockRight = (): boolean => readStore(SIDE_KEY) === 'right';
export const setStockRight = (on: boolean): void => writeStore(SIDE_KEY, on ? 'right' : 'left');
export const rainOn = (): boolean => readStore(RAIN_KEY) === '1';
export const setRain = (on: boolean): void => writeStore(RAIN_KEY, on ? '1' : '0');
