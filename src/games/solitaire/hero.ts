/** Title art: the window seat, rain outside, three cards and a cup on the linen. */
import { LAND } from './scenery';

const card = (x: number, y: number, deg: number, rank: string, suit: string, red: boolean) => {
  const ink = red ? '#a8372a' : '#33302a';
  return `<g transform="translate(${x} ${y}) rotate(${deg})"><rect width="54" height="76" rx="5" fill="#fbf6ea" stroke="#5f4730" stroke-opacity=".6"/><text class="title" x="5" y="24" font-size="26" fill="${ink}">${rank}</text><text x="42" y="22" text-anchor="middle" font-size="19" fill="${ink}">${suit}\uFE0E</text><text x="27" y="62" text-anchor="middle" font-size="36" fill="${ink}">${suit}\uFE0E</text></g>`;
};

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ws-hero';
  const drops = Array.from({ length: 26 }, (_, i) => `M${(i * 53) % 400} ${(i * 37) % 104}l-3 12`).join('');
  el.innerHTML = `<svg viewBox="0 0 400 220" role="img" aria-label="Window Seat, Klondike Solitaire">
    <defs><linearGradient id="ws-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d98a0"/><stop offset="1" stop-color="#e9d9b8"/></linearGradient><clipPath id="ws-pane"><rect width="400" height="122"/></clipPath></defs>
    <rect width="400" height="220" fill="#d9cdb4"/>
    <g clip-path="url(#ws-pane)"><rect width="400" height="122" fill="url(#ws-sky)"/><g transform="translate(0 -46)">${LAND}</g><path class="drops" d="${drops}" stroke="#eef4f4" stroke-width="1.600" opacity=".7"/></g>
    <path d="M200 0V120" stroke="#8a6a48" stroke-width="8"/><path d="M0 0H400V120H0Z" fill="none" stroke="#8a6a48" stroke-width="10"/><path d="M0 122H400" stroke="#5f4730" stroke-width="7"/>
    <path d="M0 136H400M0 146H400M0 156H400M0 166H400M0 176H400M0 186H400M0 196H400M0 206H400M0 216H400" stroke="#c3b494"/>
    ${card(284, 127, -9, 'Q', '♥', true)}${card(322, 128, 4, 'J', '♠', false)}
    <g transform="translate(240 178)"><ellipse cx="0" cy="22" rx="27" ry="6" fill="#33302a" opacity=".2"/><path d="M-19 -12H19Q18 18 0 18Q-18 18 -19 -12Z" fill="#fbf6ea" stroke="#5f4730" stroke-width="1.500"/><path d="M19 -6Q32 -5 27 5Q23 11 15 9" fill="none" stroke="#5f4730" stroke-width="3"/><ellipse cx="0" cy="-12" rx="19" ry="4.500" fill="#8a3f2b"/><path class="steam" d="M-5 -21q-6 -8 0 -15t0 -13M6 -21q-6 -8 0 -15" fill="none" stroke="#fbf6ea" stroke-width="2.500" stroke-linecap="round"/></g>
    <text class="title" x="18" y="172" font-size="31" fill="#33302a">Window Seat</text>
    <text class="small" x="20" y="200" font-size="16" fill="#475740">Klondike Solitaire</text>
  </svg>`;
  return el;
}
