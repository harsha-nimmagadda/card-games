import type { GameUI, UICtx } from './types';

export type CreateUI<A, V, St> = ((ctx: UICtx<A, St>) => GameUI<V>) & { preload?: () => void };

/**
 * Loads a game's UI code only when the game is opened. The shell can still create the UI synchronously: updates that
 * arrive while the code is loading are remembered, and the latest one is shown as soon as it is ready.
 *
 *   createUI: lazyUI(() => import('./ui').then((m) => m.createUI)),
 */
export function lazyUI<A, V, St>(load: () => Promise<(ctx: UICtx<A, St>) => GameUI<V>>): CreateUI<A, V, St> {
  const create: CreateUI<A, V, St> = (ctx) => {
    let real: GameUI<V> | null = null;
    let last: [V, number | null, boolean] | null = null;
    let dead = false;
    const start = () => {
      load().then(
        (make) => {
          if (dead) return;
          ctx.mount.replaceChildren();
          real = make(ctx);
          if (last) real.update(...last);
        },
        () => {
          if (dead) return;
          const p = document.createElement('p');
          p.textContent = 'Could not load the game. Check your connection.';
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn primary';
          b.textContent = 'Try again';
          b.onclick = start;
          const box = document.createElement('div');
          box.className = 'load-error';
          box.append(p, b);
          ctx.mount.replaceChildren(box);
        },
      );
    };
    start();
    return {
      update(view, viewer, canAct) {
        last = [view, viewer, canAct];
        real?.update(view, viewer, canAct);
      },
      destroy() {
        dead = true;
        real?.destroy();
      },
    };
  };
  create.preload = () => void load().catch(() => undefined);
  return create;
}
