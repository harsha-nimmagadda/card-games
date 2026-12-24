/** Title art: two white gloves open a jade fan behind an ace and a king. */
const fan = (): string => {
  let leaves = '';
  const n = 15;
  for (let i = 0; i < n; i++) {
    const a = Math.PI + (Math.PI * i) / n;
    const b = Math.PI + (Math.PI * (i + 1)) / n;
    const m = (a + b) / 2;
    const p = (t: number, r: number) => `${(200 + Math.cos(t) * r).toFixed(1)} ${(196 + Math.sin(t) * r).toFixed(1)}`;
    leaves += `<path d="M${p(a, 40)}L${p(a, 172)}Q${p(m, 188)} ${p(b, 172)}L${p(b, 40)}Z" fill="${i % 2 ? '#0f4a3c' : '#17634f'}" stroke="#c9a35a" stroke-width="1.6"/>`;
  }
  return `${leaves}<path d="M52 196A148 148 0 0 1 348 196" fill="none" stroke="#f0d595" stroke-width="1.2" opacity=".7"/>`;
};
const glove = (x: number, side: 1 | -1): string => `<g transform="translate(${x} 158) scale(${side} 1)">
  <path d="M-10 60L-14 22L14 18L20 60Z" fill="#050706"/><path d="M-15 24L15 19L14 11L-15 15Z" fill="#fffdf6"/><circle cx="8" cy="16" r="2" fill="#c9a35a"/>
  <g fill="none" stroke="#fffdf6" stroke-width="9" stroke-linecap="round"><path d="M-9 6L-14-20"/><path d="M-3 4L-4-28"/><path d="M4 4L6-27"/><path d="M10 6L15-18"/><path d="M12 8L25-4"/></g>
  <path d="M-14 13L-13-4L13-6L14 11Z" fill="#fffdf6" stroke="#fffdf6" stroke-width="3" stroke-linejoin="round"/>
  <path d="M-6 6V-4M0 6V-5M6 5V-5" stroke="#9aa295" stroke-width="1.2"/></g>`;
const card = (x: number, rot: number, rank: string, suit: string, ink: string): string => `<g transform="translate(${x} 142) rotate(${rot})">
  <rect x="-25" y="-36" width="50" height="72" rx="4" fill="#fffdf6" stroke="#101513"/><text class="sign" x="-13" y="-15" text-anchor="middle" font-size="20" fill="${ink}">${rank}</text><text x="5" y="22" text-anchor="middle" font-size="32" fill="${ink}">${suit}\uFE0E</text></g>`;

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 's21-hero';
  el.innerHTML = `<svg viewBox="0 0 400 200" role="img" aria-label="Salon 21, Blackjack">
    <rect width="400" height="200" rx="4" fill="#101513"/>
    <g class="fan">${fan()}</g>
    <g class="cards">${card(178, -9, 'A', '♠', '#15181c')}${card(222, 9, 'K', '♥', '#b3202a')}</g>
    ${glove(118, 1)}${glove(282, -1)}
    <text class="sign" x="200" y="72" text-anchor="middle" font-size="50" fill="#f0d595" stroke="#101513" stroke-width="10" paint-order="stroke" stroke-linejoin="round">Salon 21</text>
    <text class="small" x="200" y="93" text-anchor="middle" font-size="14" fill="#fffdf6" stroke="#101513" stroke-width="5" paint-order="stroke">BLACKJACK</text>
    <path d="M6 30V6H30M370 6H394V30M394 170V194H370M30 194H6V170M12 24V12H24M376 12H388V24" fill="none" stroke="#c9a35a" stroke-width="2"/>
  </svg>`;
  return el;
}
