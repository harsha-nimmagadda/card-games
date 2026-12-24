/** The four colour shapes as SVG and small HTML cards, for the title art, the results and the colour picker. */
import { h } from '../../ui/dom';
import { COLOR_META, cardColor, cardName, cardValue, type CECard, type CardColor } from './cards';

const n1 = (x: number) => Math.round(x * 10) / 10;

export function shapeSvg(c: CardColor, x: number, y: number, s: number, fill: string = COLOR_META[c].hex): string {
  const r = s / 2;
  const p = (...a: number[]) => a.map(n1).join(' ');
  if (c === 'Y') return `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${fill}"/>`;
  if (c === 'G') return `<rect x="${n1(x - r * 0.9)}" y="${n1(y - r * 0.9)}" width="${n1(r * 1.8)}" height="${n1(r * 1.8)}" fill="${fill}"/>`;
  if (c === 'R') return `<path d="M${p(x, y - r)}L${p(x + r * 1.1, y + r * 0.92)}H${n1(x - r * 1.1)}Z" fill="${fill}"/>`;
  const w = r * 1.12;
  const t = r * 0.5;
  return `<path d="M${p(x - w, y - t)}Q${p(x - w / 2, y - t - r, x, y - t)}Q${p(x + w / 2, y - t + r, x + w, y - t)}V${n1(y + t)}Q${p(x + w / 2, y + t + r, x, y + t)}Q${p(x - w / 2, y + t - r, x - w, y + t)}Z" fill="${fill}"/>`;
}

export function shapeEl(c: CardColor, fill?: string): HTMLElement {
  const el = h('span', { class: 'ep-shape', attrs: { 'aria-hidden': 'true' } });
  el.innerHTML = `<svg viewBox="0 0 24 24">${shapeSvg(c, 12, 12, 19, fill)}</svg>`;
  return el;
}

/** A tiny card: value and shape on its colour. */
export function miniCard(card: CECard): HTMLElement {
  const c = cardColor(card);
  const v = cardValue(card);
  const text = v === 'W' ? '8' : v === 'W4' ? '8+4' : v === 'D' ? '+2' : v;
  const sign = v === 'S' ? 'M5 3V21M19 3V21M2 8H22M2 15H22' : v === 'R' ? 'M18 21V10A6 6 0 0 0 6 10V17M1.500 13L6 19L10.500 13' : '';
  const el = h('span', { class: 'ep-mini', attrs: { title: cardName(card), role: 'img', 'aria-label': cardName(card) } }, h('b', { text: sign ? '' : text }), c ? shapeEl(c, COLOR_META[c].ink) : null);
  if (sign) el.firstElementChild!.innerHTML = `<svg viewBox="0 0 24 24"><path d="${sign}" fill="none" stroke="currentColor" stroke-width="4"/></svg>`;
  if (c) {
    el.style.background = COLOR_META[c].hex;
    el.style.color = COLOR_META[c].ink;
  }
  return el;
}
