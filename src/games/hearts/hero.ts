/** Title art: an open album, roses pressed on one side and the dark queen on the other. */
const rose = (x: number, y: number, r: number, deep = '#b8405e', light = '#d98a9b'): string => {
  const ring = (n: number, d: number, p: number, fill: string, off: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = off + (i / n) * Math.PI * 2;
      return `<circle cx="${(x + Math.cos(a) * d * r).toFixed(1)}" cy="${(y + Math.sin(a) * d * r).toFixed(1)}" r="${(p * r).toFixed(1)}" fill="${fill}"/>`;
    }).join('');
  return `<g class="bloom" style="transform-origin:${x}px ${y}px" stroke="#4a1626" stroke-width="1.100">${ring(5, 0.56, 0.44, deep, 0)}${ring(5, 0.34, 0.34, light, 0.6)}<circle cx="${x}" cy="${y}" r="${r * 0.3}" fill="${deep}"/><path d="M${x - r * 0.18} ${y}a${r * 0.18} ${r * 0.18} 0 1 1 ${r * 0.18} ${r * 0.18}" fill="none"/></g>`;
};
const leaf = (x: number, y: number, len: number, deg: number): string => `<path transform="translate(${x} ${y}) rotate(${deg})" d="M0 0Q${len * 0.5} ${-len * 0.34} ${len} 0Q${len * 0.5} ${len * 0.34} 0 0Z" fill="#4c6b4a"/>`;

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'tq-hero';
  el.innerHTML = `<svg viewBox="0 0 400 220" role="img" aria-label="Thorn Queen, Hearts">
    <rect width="400" height="220" fill="#4a1626"/>
    <path d="M14 14H192Q200 14 200 22Q200 14 208 14H386V206H208Q200 206 200 212Q200 206 192 206H14Z" fill="#f3e9df"/>
    <path d="M200 20V210" stroke="#4a1626" stroke-opacity=".28" stroke-width="5"/>
    <path d="M20 20H188V200H20ZM212 20H380V200H212Z" fill="none" stroke="#c9a35a" stroke-width="1.300"/>
    <path d="M60 196Q58 120 84 72M84 150Q112 122 126 112M66 142Q44 124 40 110" fill="none" stroke="#4c6b4a" stroke-width="3.200" stroke-linecap="round"/>
    ${leaf(63, 160, 34, -28)}${leaf(62, 168, 32, 205)}${leaf(70, 112, 30, -14)}${leaf(100, 134, 28, 40)}${leaf(52, 130, 24, 160)}
    ${rose(88, 58, 31)}${rose(134, 104, 23, '#d98a9b', '#f0cfd2')}${rose(40, 98, 17)}
    <g class="queen" transform="translate(98 14) scale(.75)"><rect x="298" y="34" width="70" height="98" rx="5" fill="#2a1a2e" stroke="#4a1626" stroke-width="1.500"/><rect x="302" y="38" width="62" height="90" rx="3" fill="none" stroke="#c9a35a" stroke-width="1.300"/>
      <text class="title" x="313" y="63" text-anchor="middle" font-size="25" fill="#f3e9df">Q</text><text x="313" y="80" text-anchor="middle" font-size="15" fill="#f3e9df">♠\uFE0E</text>
      <path d="M322 122C364 110 318 82 348 62" fill="none" stroke="#d98a9b" stroke-width="3" stroke-linecap="round"/><path d="M337 113L352 113L342 106ZM335 100L321 96L334 92ZM331 86L319 78L334 79ZM338 74L352 74L342 67Z" fill="#d98a9b"/></g>
    <g class="title" fill="#4a1626"><text x="221" y="74" font-size="37">Thorn</text><text x="221" y="112" font-size="37">Queen</text></g>
    <path d="M224 142H368" stroke="#b8405e" stroke-width="1.500"/>
    <text class="small" x="296" y="172" text-anchor="middle" font-size="19" fill="#8b2f45">Hearts</text>
  </svg>`;
  return el;
}
