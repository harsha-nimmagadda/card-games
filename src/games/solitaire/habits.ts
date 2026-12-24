import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import { rainOn, setRain, setStockRight, stockRight } from './records';

/** Switches for this device, on the start page and in the menu. */
export function tableHabits(changed: () => void): HTMLElement {
  return h(
    'div',
    { class: 'ws-habits' },
    segmented<string>(
      'Stock lies on the',
      [
        { value: 'left', text: 'Left', sub: 'Left-handed' },
        { value: 'right', text: 'Right', sub: 'Right-handed' },
      ],
      () => (stockRight() ? 'right' : 'left'),
      (x) => {
        setStockRight(x === 'right');
        changed();
      },
    ),
    toggle('Rain on the window', rainOn, (on) => (setRain(on), changed()), { hint: 'A soft rain sound while you play' }),
  );
}
