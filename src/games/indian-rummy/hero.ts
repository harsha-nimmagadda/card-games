/** Title art: the compartment by the window, chai on the folding table. Original drawing. */
export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ir-hero';
  const card = (x: number, y: number, rot: number, rank: string, suit: string, color: string) =>
    `<g transform="translate(${x} ${y}) rotate(${rot})"><rect width="42" height="58" rx="4" fill="#fff8e6" stroke="#3a2110" stroke-opacity=".5"/><text x="9" y="19" font-size="20" fill="${color}" text-anchor="middle">${rank}</text><path transform="translate(26 38) scale(.24)" fill="${color}" d="${suit}"/></g>`;
  const heart = 'M0 46C-30 18-50 2-50-20C-50-42-32-50-22-50C-10-50-2-42 0-32C2-42 10-50 22-50C32-50 50-42 50-20C50 2 30 18 0 46Z';
  el.innerHTML = `<svg viewBox="0 0 400 176" role="img" aria-label="Sleeper Class Rummy">
    <defs><clipPath id="ir-pane"><rect x="166" y="14" width="220" height="92" rx="10"/></clipPath></defs>
    <rect width="400" height="176" fill="#e9dcc0"/>
    <path d="M40 0V130M80 0V130M120 0V130M160 0V130" stroke="#8f2d24" stroke-opacity=".14"/>
    <g clip-path="url(#ir-pane)">
      <rect x="166" y="14" width="220" height="92" fill="#9ed0e0"/><circle cx="342" cy="40" r="11" fill="#fbe3a0"/>
      <path d="M166 76Q206 50 250 72T330 66T386 74V106H166Z" fill="#9dbf7c"/><path d="M166 86H386V106H166Z" fill="#c8b95e"/>
      <path d="M212 90V66M206 90h12" stroke="#6b4a2a" stroke-width="3"/><path d="M212 66q-10-8-18 1M212 66q9-9 18 0M212 66q-3-12-13-11M212 66q4-12 13-10" stroke="#3f7d3a" stroke-width="3" fill="none"/>
      <path d="M306 106V28M296 36h20M299 45h14" stroke="#4b3a2a" stroke-width="3"/><path d="M166 40Q236 62 306 34Q350 52 386 42" stroke="#4b3a2a" fill="none"/>
    </g>
    <path d="M166 37H386M166 60H386M166 83H386" stroke="#5c6670" stroke-width="3"/><rect x="166" y="14" width="220" height="92" rx="10" fill="none" stroke="#5c6670" stroke-width="6"/>
    <rect y="120" width="400" height="56" fill="#2c5d8a"/><path d="M0 128H400" stroke="#fff" stroke-opacity=".25" stroke-dasharray="5 5"/>
    <path d="M136 122H400V176H124Z" fill="#8a4b2d"/><path d="M136 122H400M136 122L124 176" stroke="#c98d5b" stroke-width="4" fill="none"/>
    ${card(196, 104, -16, '4', heart, '#b3241b')}${card(222, 98, -4, '5', heart, '#b3241b')}${card(250, 97, 8, '6', heart, '#b3241b')}
    <g transform="translate(336 96)"><path d="M0 0H32L28 48H4Z" fill="#fff" fill-opacity=".45"/><path d="M2 10H30L27 45H5Z" fill="#a85f2c"/><path d="M2 10H30L29.600 15H2.500Z" fill="#d79b62"/><g class="ir-steam" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2.500" stroke-linecap="round"><path d="M11-6q-5-7 0-13t0-12"/><path d="M21-6q-5-7 0-13t0-12"/></g></g>
    <g fill="#8f2d24"><text x="14" y="46" font-size="26" textLength="137" lengthAdjust="spacingAndGlyphs">SLEEPER CLASS</text><text x="14" y="93" font-size="55" textLength="137" lengthAdjust="spacingAndGlyphs">RUMMY</text></g>
    <g transform="translate(14 134) rotate(-3)"><path d="M0 0H100V30H0Z" fill="#f4c95d"/><path d="M0 0V30" stroke="#2c5d8a" stroke-width="5" stroke-dasharray="4 4"/><text x="53" y="21" font-size="17" fill="#4a2a12" text-anchor="middle">13 CARDS EACH</text></g>
  </svg>`;
  return el;
}
