/** Title art: a hanging scale under a striped awning, its needle swinging into the green. */
const awning = (): string => {
  let out = '';
  for (let i = 0; i < 13; i++) {
    const x = (i * 400) / 13;
    const w = 400 / 13;
    out += `<path d="M${x.toFixed(1)} 0V26a${(w / 2).toFixed(2)} ${(w / 2).toFixed(2)} 0 0 0 ${w.toFixed(2)} 0V0Z" fill="${i % 2 ? '#fffdf6' : '#c22f35'}"/>`;
  }
  return out;
};
const card = (x: number, rot: number, rank: string, suit: string, ink: string): string => `<g transform="translate(${x} 160) rotate(${rot})">
  <rect x="-22" y="-31" width="44" height="62" rx="5" fill="#fffdf6" stroke="#1c2f36" stroke-width="1.6"/><text class="sign" x="-9" y="-11" text-anchor="middle" font-size="20" fill="${ink}">${rank}</text><text x="5" y="20" text-anchor="middle" font-size="27" fill="${ink}">${suit}\uFE0E</text></g>`;

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'lh-hero';
  el.innerHTML = `<svg viewBox="0 0 400 210" role="img" aria-label="Light Hand, Least Count">
    <rect width="400" height="210" rx="10" fill="#cfe9dc"/>
    <path d="M0 62H400M0 86H400M0 110H400M0 134H400M0 158H400M0 182H400M50 62V86M100 86V110M50 110V134M100 134V158M50 158V182M350 62V86M300 86V110M350 110V134M300 134V158M350 158V182M150 62V86M250 62V86" stroke="#fff" stroke-opacity=".7" stroke-width="2"/>
    <g>${awning()}</g>
    <path d="M200 40V50M186 142L112 186M214 142L288 186" stroke="#23404a" stroke-width="3" fill="none"/>
    ${card(150, -8, '2', '♣', '#1f6b50')}${card(200, 0, 'A', '♥', '#c22f35')}${card(250, 8, '3', '♠', '#1c1c22')}
    <path d="M100 182H300Q294 203 262 204H138Q106 203 100 182Z" fill="#dbe3df" stroke="#23404a" stroke-width="3"/>
    <circle cx="200" cy="99" r="50" fill="#c22f35" stroke="#23404a" stroke-width="3"/><circle cx="200" cy="99" r="43" fill="#fffdf6"/>
    <path d="M174.500 124.500A36 36 0 0 1 166.700 85.200" fill="none" stroke="#2f9e63" stroke-width="9"/>
    <path d="M174.500 124.500A36 36 0 1 1 225.500 124.500" fill="none" stroke="#23404a" stroke-width="9" stroke-dasharray="1.700 12.400"/>
    <text class="sign" x="200" y="110" text-anchor="middle" font-size="31" fill="#1c2f36">6</text>
    <g class="needle"><path d="M157 99L177 94V104Z" fill="#e4573d" stroke="#23404a" stroke-width="1.600"/></g>
    <g class="sign" text-anchor="middle" fill="#fffdf6" stroke="#23404a" stroke-width="9" paint-order="stroke" stroke-linejoin="round" font-size="46"><text x="82" y="112">Light</text><text x="321" y="112">Hand</text></g>
    <g class="small" text-anchor="middle" fill="#1c2f36" font-size="13"><text x="82" y="141">LEAST</text><text x="321" y="141">COUNT</text></g>
  </svg>`;
  return el;
}
