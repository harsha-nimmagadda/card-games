/** Title art: the Neon River sign over the highway, with its reflection in the water. */
export function renderHero(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'nr-hero';
  const tube = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
  el.innerHTML = `<svg viewBox="0 0 400 190" role="img" aria-label="Neon River, no-limit Texas Hold'em">
    <defs>
      <filter id="nr-glow" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="5"/></filter>
      <linearGradient id="nr-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#101622"/><stop offset="1" stop-color="#2b3854"/></linearGradient>
    </defs>
    <rect width="400" height="190" rx="8" fill="url(#nr-sky)"/>
    <g fill="#f3e4c4"><circle cx="38" cy="26" r="1.2"/><circle cx="92" cy="14" r="1"/><circle cx="356" cy="22" r="1.3"/><circle cx="318" cy="44" r="1"/><circle cx="20" cy="66" r="1"/><circle cx="384" cy="74" r="1"/></g>
    <path d="M0 126L46 104 88 120 140 98 196 122 250 102 306 120 352 100 400 118V140H0Z" fill="#18202f"/>
    <rect y="138" width="400" height="52" fill="#123e46"/>
    <path d="M196 60V140M204 60V140" stroke="#0c111b" stroke-width="5"/>
    <g class="lit">
      <g filter="url(#nr-glow)" opacity=".9">
        <path d="M64 28H318L346 63 318 98H64Z" stroke="#ff7a5c" stroke-width="7" ${tube}/>
        <text class="sign" x="192" y="80" text-anchor="middle" font-size="54" fill="#ff7a5c">Neon River</text>
      </g>
      <path d="M64 28H318L346 63 318 98H64Z" fill="#1a1420" fill-opacity=".72" stroke="#ff7a5c" stroke-width="4"/>
      <path d="M64 28H318L346 63 318 98H64Z" stroke="#ffd9c9" stroke-width="1.4" ${tube}/>
      <text class="sign" x="192" y="80" text-anchor="middle" font-size="54" fill="#ffd9c9" stroke="#ff7a5c" stroke-width="1">Neon River</text>
      <g stroke="#ff7a5c" stroke-width="3" stroke-linecap="round" opacity=".55"><path d="M92 150H176M206 152H300M120 161H158M178 164H262M284 160H316M150 173H226M244 175H270"/></g>
    </g>
    <g stroke="#7fd6d2" stroke-width="1.5" stroke-linecap="round" opacity=".3"><path d="M14 148H60M330 150H388M30 168H92M302 172H360M62 182H124M250 184H312"/></g>
    <g transform="translate(200 118)"><rect x="-104" y="-13" width="208" height="24" rx="3" fill="#5b2320" stroke="#8a3a30"/><text class="small" y="4.500" text-anchor="middle" font-size="13" fill="#ffc56b" textLength="180">NO-LIMIT HOLD'EM</text></g>
  </svg>`;
  return el;
}
