/** Title art: the parade comes down the street under its bunting. */
import { COLOR_META, type CardColor } from './cards';
import { shapeSvg } from './shapes';

const PAPER = '#fffdf5';
const INK = '#1f1a3d';

function marcher(c: CardColor, x: number, y: number, tilt: number, text: string, delay: number): string {
  const m = COLOR_META[c];
  return `<g transform="translate(${x} ${y}) rotate(${tilt})"><g class="march" style="animation-delay:${delay}s">
    <path d="M-10 40L-14 58M10 40L14 58" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
    <rect x="-29" y="-41" width="58" height="82" rx="6" fill="${m.hex}" stroke="${INK}" stroke-width="2.5"/>
    ${shapeSvg(c, 2, 6, c === 'R' ? 50 : 43, PAPER)}${shapeSvg(c, 19, -30, 11, m.ink)}
    <text class="title" x="2" y="${c === 'R' ? 21 : 15}" font-size="${c === 'R' ? 22 : 26}" text-anchor="middle" fill="${INK}">${text}</text>
    <text class="title" x="-18" y="-24" font-size="15" text-anchor="middle" fill="${m.ink}">${text}</text></g></g>`;
}

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ep-hero';
  const inks: CardColor[] = ['R', 'Y', 'G', 'B'];
  const bunting = Array.from({ length: 11 }, (_, i) => {
    const x = i * 37 - 2;
    const y = 12 + 16 * Math.sin((Math.PI * (i + 0.5)) / 11);
    return `<path d="M${x} ${y.toFixed(1)}h33l-16.5 24Z" fill="${COLOR_META[inks[i % 4]!].hex}"/>`;
  }).join('');
  el.innerHTML = `<svg viewBox="0 0 400 220" role="img" aria-label="Eights Parade, Crazy Eights">
    <rect width="400" height="220" fill="#ffe7b0"/><circle cx="200" cy="236" r="168" fill="#fff6e0"/>
    <path d="M0 196H400V220H0Z" fill="${INK}"/><path d="M8 208H392" stroke="#fff6e0" stroke-width="3" stroke-dasharray="18 14"/>
    <path d="M-4 12Q200 44 404 12" fill="none" stroke="${INK}" stroke-width="2"/>${bunting}
    <text class="title" x="203" y="87" font-size="47" text-anchor="middle" fill="${COLOR_META.G.hex}" textLength="236" lengthAdjust="spacingAndGlyphs">EIGHTS</text>
    <text class="title" x="200" y="84" font-size="47" text-anchor="middle" fill="${INK}" textLength="236" lengthAdjust="spacingAndGlyphs">EIGHTS</text>
    <text class="title" x="200" y="110" font-size="21" text-anchor="middle" fill="#d8352b" textLength="100">PARADE</text>
    ${marcher('R', 44, 143, -5, '3', 0)}${marcher('Y', 112, 146, 3, '7', 0.12)}
    <g transform="translate(200 158)"><g class="march" style="animation-delay:.24s"><path d="M-12 30L-15 40M12 30L15 40" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
      <ellipse cx="0" cy="22" rx="34" ry="11" fill="#d8352b" stroke="${INK}" stroke-width="2.500"/><path d="M-34-12V22A34 11 0 0 0 34 22V-12Z" fill="#d8352b" stroke="${INK}" stroke-width="2.500"/>
      <path d="M-34-6L-17 30L0-2L17 30L34-6" fill="none" stroke="#ffb400" stroke-width="3"/><ellipse cx="0" cy="-12" rx="34" ry="11" fill="#fffdf5" stroke="${INK}" stroke-width="2.500"/>
      <circle cx="0" cy="13" r="15" fill="${INK}"/><text class="title" y="21" font-size="22" text-anchor="middle" fill="#ffb400">8</text></g></g>
    ${marcher('G', 288, 146, -3, '2', 0.36)}${marcher('B', 356, 143, 5, '5', 0.48)}
  </svg>`;
  return el;
}
