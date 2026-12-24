/** Title art: a rangoli rising like a sun behind a courtyard arch, with a row of lamps. */
const petals = (n: number, a: number, b: number, half: number, fill: string, turn = 0): string => {
  let d = '';
  for (let i = 0; i < n; i++) {
    const t = ((i + turn) / n) * Math.PI * 2;
    const p = (r: number, o: number) => `${(200 + Math.cos(t + o) * r).toFixed(1)} ${(112 + Math.sin(t + o) * r).toFixed(1)}`;
    d += `M${p(a, 0)}Q${p((a + b) / 2, -half)} ${p(b, 0)}Q${p((a + b) / 2, half)} ${p(a, 0)}`;
  }
  return `<path d="${d}" fill="${fill}"/>`;
};
const diya = (x: number, y: number, s: number, i: number): string => `<g transform="translate(${x} ${y}) scale(${s})">
  <circle cy="-11" r="17" fill="#ffd166" opacity=".16"/>
  <g class="flame" style="animation-delay:${-i * 0.37}s"><path d="M0-27Q12-9 0-2Q-12-9 0-27Z" fill="#ff8a1f"/><path d="M0-21Q8-8 0-2Q-8-8 0-21Z" fill="#ffd166"/></g>
  <path d="M-17-3Q-11 12 0 12Q11 12 17-3Q0 5-17-3Z" fill="#b4532a"/><path d="M-17-3Q0 5 17-3" fill="none" stroke="#dd8350" stroke-width="2.6"/>
  <g fill="#fff4dc"><circle cy="7" r="1.3"/><circle cx="-7" cy="5" r="1.3"/><circle cx="7" cy="5" r="1.3"/></g></g>`;

export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'dn-hero';
  el.innerHTML = `<svg viewBox="0 0 400 200" role="img" aria-label="Diya Night, Teen Patti">
    <defs>
      <radialGradient id="dn-sky" cx=".5" cy=".6" r=".75"><stop offset="0" stop-color="#7a2560"/><stop offset=".55" stop-color="#3a0f3d"/><stop offset="1" stop-color="#1d0624"/></radialGradient>
      <clipPath id="dn-arch"><path d="M0 0H400V200H0Z"/></clipPath>
    </defs>
    <rect width="400" height="200" rx="14" fill="url(#dn-sky)"/>
    <g clip-path="url(#dn-arch)">
      <g class="spin">${petals(34, 140, 176, 0.12, '#14a098', 0.5)}${petals(28, 112, 146, 0.14, '#d9366f')}${petals(24, 86, 118, 0.16, '#f59e0b', 0.5)}</g>
      <circle cx="200" cy="112" r="90" fill="#2a0b30" stroke="#ffd166" stroke-width="3"/>
    </g>
    <path d="M0 0H400V200H386V92Q386 46 340 40Q300 34 280 18Q240 8 200 2Q160 8 120 18Q100 34 60 40Q14 46 14 92V200H0Z" fill="#1d0624"/>
    <path d="M386 200V92Q386 46 340 40Q300 34 280 18Q240 8 200 2Q160 8 120 18Q100 34 60 40Q14 46 14 92V200" fill="none" stroke="#f59e0b" stroke-width="2.5"/>
    <text class="sign" x="200" y="112" text-anchor="middle" font-size="58" fill="#ffd166" stroke="#22082a" stroke-width="9" paint-order="stroke" stroke-linejoin="round">Diya Night</text>
    <text class="small" x="200" y="140" text-anchor="middle" font-size="17" fill="#fff4dc" stroke="#22082a" stroke-width="5" paint-order="stroke">Teen Patti</text>
    <rect y="184" width="400" height="16" fill="#551c57"/>
    ${[44, 96, 148, 200, 252, 304, 356].map((x, i) => diya(x, 180, i === 3 ? 1.12 : 0.88, i)).join('')}
  </svg>`;
  return el;
}
