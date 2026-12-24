/** The thirteen fish, one kind per rank, as plain path strings: used on the canvas and in SVG (title art, results). */
export interface FishLook {
  body: string;
  fin: string;
  /** Pattern on the body: fish differ by shape as well as colour. */
  marks: { d: string; fill: string }[];
}

/** Facing left, about 96 wide and 50 high, middle at 0/0. */
export const BODY = 'M-42 2Q-32-26-4-26Q18-24 30-6L50-22Q56-24 54-14Q48 0 54 16Q56 26 48 23L30 9Q14 27-8 27Q-32 26-42 2Z';
export const FINS = 'M-14-24Q0-44 18-36Q12-28 14-20ZM-8 25Q2 40 14 36Q10 28 10 22Z';
export const INK = '#1d3b4a';

const WHITE = '#fff8e6';
const stripes = (fill: string) => [{ d: 'M-16-24Q-22 0-16 26L-8 27Q-14 0-7-26ZM8-24Q0 0 6 24L14 20Q9 0 17-19Z', fill }];
const spots = (fill: string) => [{ d: 'M-12-16a5 5 0 1 0 10 0a5 5 0 1 0-10 0M10-10a4 4 0 1 0 8 0a4 4 0 1 0-8 0M-16 16a4 4 0 1 0 8 0a4 4 0 1 0-8 0M8 13a5 5 0 1 0 10 0a5 5 0 1 0-10 0', fill }];
const belly = (fill: string) => [{ d: 'M-41 5Q-10 16 30 8Q14 27-8 27Q-32 26-41 5Z', fill }];
const back = (fill: string) => [{ d: 'M-38-8Q-28-26-4-26Q18-24 30-6Q-4-14-38-8Z', fill }];
const waves = (fill: string) => [{ d: 'M-12-14q6-7 12 0t12 0v5q-6 7-12 0t-12 0ZM-12 14q6-7 12 0t12 0v5q-6 7-12 0t-12 0Z', fill }];
const crown = { d: 'M-30-22L-36-42L-26-33L-19-46L-12-34L-2-42L-6-25Q-18-30-30-22Z', fill: '#f7c948' };
const cap = { d: 'M-40-16Q-34-20-32-22Q-30-40-14-40Q0-40-2-25Q-20-28-32-19L-44-12Z', fill: '#e2574c' };
const tiara = { d: 'M-32-19Q-16-33-1-26L-4-33L-12-32L-16-44L-22-31L-31-29Z', fill: '#f3a6c0' };
const star = { d: 'M-18-50l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z', fill: '#f7c948' };

export const LOOKS: Record<string, FishLook> = {
  A: { body: '#e2574c', fin: '#b83c33', marks: [...belly('#f6b3a4'), star] },
  '2': { body: '#f2843c', fin: '#cf5f1c', marks: stripes(WHITE) },
  '3': { body: '#5fa85a', fin: '#3f7f4f', marks: spots('#d6ecb0') },
  '4': { body: '#6d78c9', fin: '#4a55a4', marks: belly('#c9cff5') },
  '5': { body: '#f0b429', fin: '#c98a10', marks: waves('#fff0b8') },
  '6': { body: '#c2609f', fin: '#963f79', marks: back('#8f3a73') },
  '7': { body: '#f2843c', fin: '#e2574c', marks: [...back('#e2574c'), ...belly(WHITE)] },
  '8': { body: '#3d8fc4', fin: '#25688f', marks: stripes('#bfe3f5') },
  '9': { body: '#8a6bb5', fin: '#654a8c', marks: spots('#e3d5f5') },
  T: { body: '#56707c', fin: '#3a525d', marks: waves('#c7d8de') },
  J: { body: '#4aa08f', fin: '#2d7565', marks: [...belly('#c8ebdf'), cap] },
  Q: { body: '#d8568a', fin: '#ab3364', marks: [...stripes('#fbd3e2'), tiara] },
  K: { body: '#a8693c', fin: '#7d4a25', marks: [...back('#7d4a25'), crown] },
};

/** SVG markup of one fish with its rank, `w` wide in the coordinates of the surrounding picture. */
export function svgFish(rank: string, x: number, y: number, w: number, o: { flip?: boolean; turn?: number } = {}): string {
  const f = LOOKS[rank]!;
  const k = w / 96;
  const text = rank === 'T' ? '10' : rank;
  return `<g transform="translate(${x} ${y}) rotate(${o.turn ?? 0}) scale(${k})"><g transform="scale(${o.flip ? -1 : 1} 1)" stroke="${INK}" stroke-width="2.500" stroke-linejoin="round"><path d="${FINS}" fill="${f.fin}"/><path d="${BODY}" fill="${f.body}"/><g stroke="none">${f.marks.map((m) => `<path d="${m.d}" fill="${m.fill}"/>`).join('')}</g><path d="${BODY}" fill="none"/><circle cx="-27" cy="-5" r="5.500" fill="#fff"/><circle cx="-28.500" cy="-5" r="2" fill="${INK}"/></g><text class="num" x="${o.flip ? -3 : 3}" y="12" text-anchor="middle" font-size="32" fill="#fff" stroke="${INK}" stroke-width="6" stroke-linejoin="round" paint-order="stroke">${text}</text></g>`;
}
