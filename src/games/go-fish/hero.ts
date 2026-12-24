/** Title art: a page of the picture book. */
import { svgFish } from './fish';

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pp-hero';
  el.innerHTML = `<svg viewBox="0 0 400 236" role="img" aria-label="Pocket Pond, Go Fish">
    <rect width="400" height="236" fill="#7fd0d6"/>
    <path d="M0 0H400V74Q366 86 333 74T266 74 200 74 133 74 66 74 0 74Z" fill="#ecd9a4"/><path d="M0 0H400V68Q366 80 333 68T266 68 200 68 133 68 66 68 0 68Z" fill="#fdf1cf"/>
    <text class="title" x="200" y="50" text-anchor="middle" font-size="46" fill="#c8402f">Pocket Pond</text>
    <path d="M0 196Q50 182 100 196T200 196 300 196 400 196V236H0Z" fill="#2f9aa6"/>
    <path d="M22 236Q12 196 26 150M36 236Q36 190 46 172M378 236Q388 190 374 156M364 236Q362 200 352 180" stroke="#3f7f4f" stroke-width="7" fill="none" stroke-linecap="round"/>
    <g stroke="#fff" stroke-width="2.500" fill="none" stroke-linecap="round" opacity=".7"><path d="M60 104q8-5 16 0t16 0M300 92q8-5 16 0t16 0M150 186q8-5 16 0t16 0"/></g>
    <g class="swim a">${svgFish('7', 104, 134, 96)}</g><g class="swim b">${svgFish('4', 306, 128, 82, { flip: true })}</g><g class="swim a">${svgFish('Q', 212, 206, 88, { flip: true })}</g>
    <g class="bob"><path d="M204 118V68" stroke="#1d3b4a" stroke-width="1.600"/><circle cx="204" cy="130" r="12" fill="#fff" stroke="#1d3b4a" stroke-width="2.500"/><path d="M192 130a12 12 0 0 1 24 0Z" fill="#e2574c" stroke="#1d3b4a" stroke-width="2.500"/></g>
    <ellipse cx="204" cy="143" rx="26" ry="6" fill="none" stroke="#fff" stroke-width="2.500"/>
  </svg>`;
  return el;
}
