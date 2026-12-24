/**
 * The window: a DOM layer behind the canvas (the static layer leaves a hole for it), so rain and light are moved by CSS
 * alone and cost the canvas nothing. The day passes with the cards that are home.
 */
import type { Rect } from './layout';

const SVG = (body: string, cls: string) => `<svg class="${cls}" viewBox="0 44 400 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${body}</svg>`;

/** Hills, a lane, a house and a tree outside. Also used by the title art. */
export const LAND = `
  <path d="M0 120Q70 84 150 108T300 96T400 112V200H0Z" fill="#8fa39a"/>
  <path d="M0 142Q90 112 190 134T400 128V200H0Z" fill="#7a9077"/>
  <path d="M0 168Q110 142 220 160T400 150V200H0Z" fill="#6b7f5e"/>
  <path d="M206 200Q214 180 196 170T206 150" fill="none" stroke="#c6b795" stroke-width="7" stroke-linecap="round" opacity=".75"/>
  <path d="M182 150V126L205 110L228 126V150Z" fill="#e4d8bf"/><path d="M176 129L205 107L234 129L229 133L205 115L181 133Z" fill="#8a3f2b"/><path d="M216 113V102H222V118Z" fill="#8a3f2b"/>
  <path d="M189 131H200V142H189ZM210 131H221V142H210Z" fill="#5d6f73"/>
  <path d="M262 160V120" stroke="#5a4634" stroke-width="5"/><circle cx="262" cy="104" r="20" fill="#5c7353"/><circle cx="248" cy="114" r="13" fill="#5c7353"/><circle cx="276" cy="115" r="14" fill="#546a4c"/>
  <path d="M120 156V130" stroke="#5a4634" stroke-width="4"/><path d="M120 92L137 138H103Z" fill="#546a4c"/>`;
/** What shines once it gets dark. */
export const LIGHTS = `
  <circle cx="150" cy="78" r="11" fill="#f7ecc9"/><circle cx="155" cy="75" r="10" fill="#6a6480"/>
  <g fill="#f7ecc9"><circle cx="90" cy="66" r="1.600"/><circle cx="186" cy="62" r="1.400"/><circle cx="238" cy="80" r="1.300"/><circle cx="292" cy="64" r="1.700"/><circle cx="118" cy="88" r="1.200"/><circle cx="330" cy="82" r="1.400"/><circle cx="60" cy="86" r="1.400"/><circle cx="218" cy="56" r="1.200"/><circle cx="134" cy="54" r="1.300"/></g>
  <path d="M189 131H200V142H189ZM210 131H221V142H210Z" fill="#ffd27a"/><path d="M180 152L191 143H221L238 158Z" fill="#ffd27a" opacity=".28"/>`;

const ramp = (p: number, a: number, b: number) => {
  const t = Math.max(0, Math.min(1, (p - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class WindowView {
  readonly el: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'ws-window';
    this.el.setAttribute('aria-hidden', 'true');
    this.el.innerHTML = `<i class="sky am"></i><i class="sky noon"></i><i class="sky pm"></i>${SVG(LAND, 'land')}<i class="dusk"></i>${SVG(LIGHTS, 'lights')}<i class="rain far"></i><i class="rain near"></i><i class="bars"></i>`;
    parent.prepend(this.el);
  }

  place(r: Rect): void {
    this.el.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
    this.el.classList.toggle('upright', r.h > r.w * 0.6);
  }

  /** 0 = early morning, 1 = evening. */
  light(p: number): void {
    const set = (sel: string, o: number) => this.el.querySelectorAll<HTMLElement>(sel).forEach((e) => (e.style.opacity = o.toFixed(2)));
    set('.noon', ramp(p, 0.05, 0.4));
    set('.pm', ramp(p, 0.5, 0.95));
    set('.dusk', ramp(p, 0.6, 1) * 0.55);
    set('.lights', ramp(p, 0.7, 0.98));
    set('.rain', 0.75 - ramp(p, 0.45, 1) * 0.6);
  }
}
