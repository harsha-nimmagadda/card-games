/**
 * The country outside the window: a DOM layer behind the canvas (the canvas leaves the pane transparent), so the slow
 * scroll is a compositor-only CSS animation and never repaints the table. The view changes with every deal.
 */
import { h } from '../../ui/dom';
import type { Box } from './layout';

const W = 480;
const H = 200;

const svg = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${body}</svg>`)}")`;
const every = (step: number, f: (x: number, i: number) => string) => Array.from({ length: W / step }, (_, i) => f(i * step, i)).join('');

const palm = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0Q5 -28 2 -52" stroke="#6b4a2a" stroke-width="5" fill="none"/><path d="M2 -52Q-16 -62 -28 -46M2 -52Q-8 -72 -24 -68M2 -52Q8 -74 26 -68M2 -52Q22 -60 32 -44M2 -52Q4 -70 4 -78" stroke="#3f7d3a" stroke-width="5" fill="none" stroke-linecap="round"/></g>`;
const tree = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-3 0h6v-26h-6z" fill="#6b4a2a"/><path d="M-26 -24C-32 -44 -14 -58 0 -54C16 -60 32 -42 26 -24Z" fill="#4c7f3a"/></g>`;

interface Scene {
  name: string;
  sky: string;
  far: string;
  near: string;
  /** Seconds for one loop of the near layer; 0 = the train stands still. */
  speed: number;
}

export const SCENES: readonly Scene[] = [
  {
    name: 'plains',
    sky: 'linear-gradient(#8fcbe0, #d8edea 70%)',
    far: svg(
      `<circle cx="360" cy="48" r="18" fill="#fbe3a0"/><path d="M0 118Q60 84 120 112T240 108T360 104T480 118V200H0Z" fill="#9dbf7c"/><path d="M0 138H480V200H0Z" fill="#c8b95e"/><path d="M0 152H480M0 170H480" stroke="#a99a45" stroke-width="3"/><path d="M70 138l16-14 16 14v12H70z" fill="#b5562f"/><path d="M290 138l13-12 13 12v10h-26z" fill="#e9dcc0"/>${palm(118, 146, 0.6)}${palm(330, 148, 0.7)}${tree(205, 146, 0.6)}${tree(430, 146, 0.7)}`,
    ),
    near: svg(
      `<path d="M0 182Q40 172 80 182T160 182T240 182T320 182T400 182T480 182V200H0Z" fill="#5d8a3f"/>${every(240, (x) => `<path d="M${x + 60} 200V20M${x + 42} 34h36M${x + 46} 48h28" stroke="#4b3a2a" stroke-width="5"/>`)}<path d="M0 40Q30 48 60 34Q180 72 300 34Q420 72 480 40" fill="none" stroke="#4b3a2a" stroke-width="1.5"/>${tree(170, 192, 0.9)}`,
    ),
    speed: 14,
  },
  {
    name: 'bridge',
    sky: 'linear-gradient(#f0b98a, #f8e2bd 70%)',
    far: svg(
      `<circle cx="150" cy="82" r="22" fill="#f6d27a"/><path d="M0 112Q80 92 160 108T320 100T480 112V126H0Z" fill="#7d8f8a"/><path d="M0 124H480V200H0Z" fill="#6fa7b8"/><path d="M30 140h60M130 156h90M260 142h70M370 164h80M60 178h110M300 184h80" stroke="#b9dbe0" stroke-width="3"/><path d="M196 138h64l-12 14h-42z" fill="#5a3520"/><path d="M226 136V100l24 32z" fill="#fff3d6"/>`,
    ),
    near: svg(
      `<path d="M0 176H480V188H0Z" fill="#8f2d24"/><path d="M0 8H480V18H0Z" fill="#8f2d24"/>${every(160, (x) => `<path d="M${x + 5} 8V188M${x + 5} 182L${x + 85} 14L${x + 165} 182" stroke="#8f2d24" stroke-width="9" fill="none"/>`)}${every(40, (x) => `<circle cx="${x + 20}" cy="182" r="2.5" fill="#c98d5b"/>`)}`,
    ),
    speed: 9,
  },
  {
    name: 'tunnel',
    sky: 'linear-gradient(#17130f, #2a221a)',
    far: svg(
      `${every(60, (x, i) => `<path d="M${x} 0V200" stroke="#3a3026" stroke-width="3"/><path d="M${x + (i % 2 ? 0 : 0)} ${i % 2 ? 60 : 30}h60M${x} ${i % 2 ? 130 : 100}h60M${x} 168h60" stroke="#3a3026" stroke-width="3"/>`)}`,
    ),
    near: svg(
      `<path d="M0 150H480" stroke="#51443a" stroke-width="6"/><path d="M0 162H480" stroke="#3f342b" stroke-width="4"/>${every(240, (x) => `<circle cx="${x + 120}" cy="62" r="46" fill="#f4c95d" opacity=".16"/><circle cx="${x + 120}" cy="62" r="26" fill="#f4c95d" opacity=".3"/><path d="M${x + 108} 50h24l-4 20h-16z" fill="#ffe9ae"/><path d="M${x + 104} 44h32v6h-32z" fill="#5c6670"/>`)}`,
    ),
    speed: 6,
  },
  {
    name: 'station',
    sky: 'linear-gradient(#a9d6e2, #eaf1dd 75%)',
    far: svg(
      `<path d="M0 96H480V160H0Z" fill="#d9b98a"/><path d="M0 84H480V98H0Z" fill="#8f2d24"/>${every(80, (x) => `<path d="M${x + 20} 160V126a20 20 0 0 1 40 0V160Z" fill="#7a5a3c"/>`)}${every(160, (x) => `<path d="M${x + 60} 84l20-22 20 22z" fill="#b5562f"/>`)}<circle cx="240" cy="74" r="9" fill="#fff8e6" stroke="#3a2110" stroke-width="2"/><path d="M240 74v-6M240 74h4" stroke="#3a2110" stroke-width="2"/>`,
    ),
    near: svg(
      `<path d="M0 160H480V200H0Z" fill="#b9ad97"/><path d="M0 160H480V166H0Z" fill="#f4c95d"/>${every(240, (x) => `<path d="M${x + 14} 162V30M${x + 6} 34h30" stroke="#5c6670" stroke-width="5"/><path d="M${x + 28} 34h16l5 10H${x + 23}z" fill="#8f2d24"/>`)}<path d="M92 162V112M188 162V112" stroke="#5c6670" stroke-width="5"/><rect x="74" y="78" width="132" height="42" rx="4" fill="#f4c95d" stroke="#3a2110" stroke-width="3"/><text x="140" y="107" font-family="Arial Narrow,Arial,sans-serif" font-weight="700" font-size="21" text-anchor="middle" fill="#3a2110">RUMMY ROAD</text><path d="M330 162v-40h74v40z" fill="#2c5d8a"/><path d="M322 122h90l-8 -18h-74z" fill="#e9dcc0"/><path d="M341 122l5-18M360 122l3-18M379 122l1-18M397 122l-2-18" stroke="#8f2d24" stroke-width="7"/><path d="M344 122v-10h14v10zM372 122v-8h10v8z" fill="#c98d5b"/><path d="M432 162v-14h36v14M432 148h36" stroke="#6b4a2a" stroke-width="5" fill="none"/>`,
    ),
    speed: 0,
  },
];

export const sceneFor = (deal: number): Scene => SCENES[(deal - 1) % SCENES.length]!;

export class Scenery {
  readonly el: HTMLElement;
  private far = h('i', { class: 'ir-far' });
  private near = h('i', { class: 'ir-near' });
  private shown = '';

  constructor(parent: HTMLElement) {
    this.el = h('div', { class: 'ir-window', attrs: { 'aria-hidden': 'true' } }, this.far, this.near);
    parent.prepend(this.el);
  }

  place(b: Box): void {
    this.el.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;--tile:${Math.round((b.h * W) / H)}px;background:${sceneFor(this.deal).sky};--loop:${sceneFor(this.deal).speed || 1}s`;
    this.el.classList.toggle('still', sceneFor(this.deal).speed === 0);
  }

  private deal = 1;
  show(deal: number, b: Box): void {
    const s = sceneFor(deal);
    this.deal = deal;
    this.place(b);
    if (this.shown === s.name) return;
    this.shown = s.name;
    this.far.style.backgroundImage = s.far;
    this.near.style.backgroundImage = s.near;
  }
}
