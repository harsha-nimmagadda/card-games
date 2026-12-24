/** Title art: a statement under the desk lamp, and what the officer thinks of it. */
export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'ts-hero';
  el.innerHTML = `<svg viewBox="0 0 400 220" role="img" aria-label="Tall Story, Bluff">
    <rect width="400" height="220" fill="#1d2125"/>
    <path class="light" d="M200 26L20 220H380Z" fill="#ffe2a3" fill-opacity=".2"/><ellipse cx="200" cy="206" rx="178" ry="34" fill="#33302b"/>
    <g class="shade"><path d="M200-8V16" stroke="#8b8f94" stroke-width="3"/><path d="M168 38Q172 14 200 14T232 38Z" fill="#1f6b45"/><ellipse cx="200" cy="38" rx="32" ry="6" fill="#ffe2a3"/></g>
    <g transform="rotate(-2 200 130)"><rect x="50" y="62" width="300" height="140" rx="4" fill="#cfae74"/><rect x="58" y="68" width="284" height="128" fill="#ece5d3"/>
      <path d="M66 92H334M66 172H334" stroke="#2f4858" stroke-opacity=".2"/>
      <text class="small" x="70" y="87" font-size="14" fill="#5d574c">Statement no. 52</text>
      <text class="title" x="200" y="152" text-anchor="middle" font-size="54" fill="#23211f" textLength="258" lengthAdjust="spacingAndGlyphs">Tall Story</text>
      <text class="small" x="70" y="188" font-size="14" fill="#23211f">“Four aces, officer. Honest.”</text></g>
    <g class="stamp"><g transform="translate(318 74) rotate(12)"><rect x="-54" y="-23" width="108" height="46" fill="#f8f4e8" stroke="#b3261e" stroke-width="5"/><text class="title" y="13" text-anchor="middle" font-size="36" fill="#b3261e">BLUFF</text></g></g>
  </svg>`;
  return el;
}
