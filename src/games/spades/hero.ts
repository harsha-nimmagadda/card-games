/** Title art: the front of the record sleeve, the record half out of it. */
const SPADE = 'M0-50C-10-32-48-12-48 12C-48 30-32 38-20 38C-10 38-4 32-3 28Q-6 42-18 50H18Q6 42 3 28C4 32 10 38 20 38C32 38 48 30 48 12C48-12 10-32 0-50Z';

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ls-hero';
  const grooves = [66, 60, 54, 48, 42].map((r) => `<circle r="${r}" fill="none" stroke="#9db4cc" stroke-opacity=".3"/>`).join('');
  const bars = [44, 78, 120, 92, 140, 66, 104, 52].map((b, i) => `<rect x="${24 + i * 15}" y="${196 - b}" width="9" height="${b}" fill="${i % 3 === 1 ? '#f08a24' : '#16324f'}"/>`).join('');
  el.innerHTML = `<svg viewBox="0 0 400 220" role="img" aria-label="Late Set, Spades">
    <g transform="translate(318 110)"><g class="disc"><circle r="76" fill="#1c1c22" stroke="#9db4cc" stroke-opacity=".5"/>${grooves}<circle r="29" fill="#f08a24"/><path transform="scale(.32)" d="${SPADE}" fill="#1c1c22"/><path d="M-20-66A69 69 0 0 1 20-66L10-34A35 35 0 0 0-10-34Z" fill="#fff" fill-opacity=".1"/></g></g>
    <rect x="8" y="10" width="284" height="200" fill="#f4ecd8"/>
    <rect x="8" y="10" width="284" height="200" fill="none" stroke="#1c1c22" stroke-width="2"/>
    <circle cx="246" cy="164" r="32" fill="#f08a24"/><path transform="translate(246 164) scale(.4)" d="${SPADE}" fill="#16324f"/>
    ${bars}
    <rect x="8" y="10" width="284" height="96" fill="#16324f"/>
    <text class="title" x="22" y="92" font-size="88" fill="#f4ecd8" textLength="256" lengthAdjust="spacingAndGlyphs">Late Set</text>
    <text class="small" x="246" y="122" text-anchor="middle" font-size="15" fill="#1c1c22">Spades</text>
  </svg>`;
  return el;
}
