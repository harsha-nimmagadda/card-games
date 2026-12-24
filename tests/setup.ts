/**
 * Bot-against-bot tests draw their match seeds from Math.random. Give every test the same numbers on every run, so a
 * failure means the code changed, never bad luck (an unlucky run would also block the deploy).
 */
import { beforeEach } from 'vitest';
import { makeRng } from '../src/games/rng';

beforeEach(() => {
  const rng = makeRng(20261224);
  Math.random = () => rng.next();
});
