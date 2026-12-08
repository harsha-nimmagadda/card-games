/**
 * Crazy Eights deck and card helpers. Pure, no DOM.
 * Colours: Ruby ('R'), Sun ('Y'), Leaf ('G'), Sky ('B').
 * Values: '0'..'9', 'S' (Skip), 'R' (Reverse), 'D' (Draw Two), 'W' (Wild), 'W4' (Wild Draw Four).
 */
import { shuffle } from '../rng';
import type { Rng } from '../types';

export type CardColor = 'R' | 'Y' | 'G' | 'B';
export type CardValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'S' | 'R' | 'D' | 'W' | 'W4';
export type CECard = string;

export interface ColorMeta {
  code: CardColor;
  name: string;
  hex: string;
  ink: string;
}

export const COLORS: readonly CardColor[] = ['R', 'Y', 'G', 'B'];

export const COLOR_META: Record<CardColor, ColorMeta> = {
  R: { code: 'R', name: 'Ruby', hex: '#d93a3a', ink: '#ffffff' },
  Y: { code: 'Y', name: 'Sun', hex: '#f2b632', ink: '#1a1405' },
  G: { code: 'G', name: 'Leaf', hex: '#3aa856', ink: '#ffffff' },
  B: { code: 'B', name: 'Sky', hex: '#2f7fd9', ink: '#ffffff' },
};

export interface ParsedCard {
  color: CardColor | null;
  value: CardValue;
  kind: 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';
  points: number;
}

const CARD_RE = /^([RYGB][0-9SRD]|W4?)$/;

export const isColor = (x: unknown): x is CardColor => x === 'R' || x === 'Y' || x === 'G' || x === 'B';

export const isCard = (x: unknown): x is CECard => typeof x === 'string' && CARD_RE.test(x);

export function parseCard(x: unknown): ParsedCard | null {
  if (!isCard(x)) return null;
  if (x === 'W') return { color: null, value: 'W', kind: 'wild', points: 50 };
  if (x === 'W4') return { color: null, value: 'W4', kind: 'wild4', points: 50 };
  const color = x[0] as CardColor;
  const v = x[1] as CardValue;
  if (v === 'S') return { color, value: v, kind: 'skip', points: 20 };
  if (v === 'R') return { color, value: v, kind: 'reverse', points: 20 };
  if (v === 'D') return { color, value: v, kind: 'draw2', points: 20 };
  return { color, value: v, kind: 'number', points: Number(v) };
}

export function cardColor(c: CECard): CardColor | null {
  return c[0] === 'W' ? null : (c[0] as CardColor);
}

export function cardValue(c: CECard): CardValue {
  return (c[0] === 'W' ? c : c[1]!) as CardValue;
}

export function isWild(c: CECard): boolean {
  return c === 'W' || c === 'W4';
}

export function cardPoints(c: CECard): number {
  const p = parseCard(c);
  return p ? p.points : 0;
}

export function handPoints(hand: readonly CECard[]): number {
  let total = 0;
  for (const c of hand) total += cardPoints(c);
  return total;
}

export function cardName(c: CECard): string {
  const p = parseCard(c);
  if (!p) return c;
  if (p.kind === 'wild') return 'Wild';
  if (p.kind === 'wild4') return 'Wild +4';
  const col = COLOR_META[p.color!].name;
  if (p.kind === 'skip') return `${col} Skip`;
  if (p.kind === 'reverse') return `${col} Reverse`;
  if (p.kind === 'draw2') return `${col} +2`;
  return `${col} ${p.value}`;
}

export function cardShortLabel(c: CECard): string {
  if (c === 'W') return 'W';
  if (c === 'W4') return '+4';
  const v = c[1]!;
  if (v === 'D') return '+2';
  return v;
}

/** 108-card deck: per colour one 0, two each of 1–9, Skip, Reverse, Draw Two; plus 4 Wild and 4 Wild +4. */
export function makeDeck(): CECard[] {
  const out: CECard[] = [];
  for (const c of COLORS) {
    out.push(c + '0');
    for (const v of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'S', 'R', 'D']) {
      out.push(c + v, c + v);
    }
  }
  for (let i = 0; i < 4; i++) out.push('W');
  for (let i = 0; i < 4; i++) out.push('W4');
  return out;
}

export function shuffledDeck(rng: Rng): CECard[] {
  return shuffle(makeDeck(), rng);
}

export function parseCards(x: unknown, maxLen = 108): CECard[] | null {
  return Array.isArray(x) && x.length <= maxLen && x.every(isCard) ? (x as CECard[]) : null;
}

export function removeCard(hand: readonly CECard[], card: CECard): CECard[] | null {
  const i = hand.indexOf(card);
  if (i < 0) return null;
  const out = hand.slice();
  out.splice(i, 1);
  return out;
}

const VALUE_ORDER = '0123456789SRD';

export function sortHand(hand: readonly CECard[]): CECard[] {
  const rank = (c: CECard) => {
    if (c === 'W') return 400;
    if (c === 'W4') return 401;
    return COLORS.indexOf(c[0] as CardColor) * 20 + VALUE_ORDER.indexOf(c[1]!);
  };
  return hand.slice().sort((a, b) => rank(a) - rank(b));
}
