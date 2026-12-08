# Notebook Games: plan and architecture

A single web app collecting the pen-and-paper games played in class notebooks. Every game supports:
**vs computer** (bots: easy / normal / hard), **pass & play** on one device, and **online** peer-to-peer (2–6 players where the game allows).

Vite + TypeScript, Canvas 2D / DOM, no framework. PeerJS for online play. Same stack as the author's
[TriLine](https://github.com/harsha-nimmagadda/TriLine), [shatter](https://github.com/harsha-nimmagadda/shatter) and
[coil](https://github.com/harsha-nimmagadda/coil); `src/net/*`, chat/voice, dialogs, the synth and the service worker come from Coil.

**Phase 1 (now):** gameplay with code-drawn pen-and-paper art (ruled paper, ballpoint ink colours per player, wobbly hand-drawn lines, the Patrick Hand font).
**Phase 2 (after playtesting):** art style.

## Games

| id | Game | Players | Hidden info |
|---|---|---|---|
| `dots-and-boxes` | Dots and Boxes (reference implementation) | 2–6 | no |
| `tic-tac-toe` | Tic-Tac-Toe | 2 | no |
| `ultimate-tic-tac-toe` | Ultimate Tic-Tac-Toe | 2 | no |
| `sos` | SOS | 2–6 | no |
| `hangman` | Hangman | 2–6 | yes (the word) |
| `name-place-animal-thing` | Name, Place, Animal, Thing | 2–6 | yes (answers until the round ends) |
| `battleship` | Battleship | 2 (maybe up to 4 free-for-all) | yes (fleets) |
| `paper-racing` | Paper Racing (vector race on graph paper) | 2–6 | no |
| `pen-fighters` | Pen Fighters (flick your pen to knock others off the desk) | 2–6 | no |

## Architecture

```
src/games/types.ts      THE GAME CONTRACT (read this first). GameDef = engine + view + settings + UI.
src/games/registry.ts   auto-discovers src/games/<id>/index.ts (never edit it to add a game).
src/games/rng.ts        seeded RNG (keep its state in your game state).
src/games/util.ts       validation helpers for parseAction / parseView / settings.parse.
src/games/<id>/         one folder per game: index.ts (GameDef), engine.ts, bot.ts, ui.ts.
src/paper/pen.ts        pen kit: PEN colours per seat, penLine/penCircle/penCross/penDot/penHatch/penText, svgPenLine.
src/paper/canvas.ts     PaperCanvas: auto-resizing hi-dpi canvas with redraw()/animate(ms) and point(e).
src/shell/runner.ts     MatchRunner: runs an engine authoritatively (offline + online host), ticks timers, plays bots.
src/shell/matchScreen.ts  shared in-match screen: top bar, player strip (scores), pass-the-device curtain, results.
src/shell/online.ts     online room: lobby (host picks the game), seats, bots, chat/voice, host/guest match wiring.
src/shell/app.ts        home shelf, game page (rules, settings, play buttons), local setup dialog, join flow.
src/net/*               PeerJS star topology (host relays), game-agnostic: actions and views are opaque JSON.
src/ui/*                dialogs, widgets (segmented, toggle), toast, chat, storage.
tests/                  Vitest. tests/dots.test.ts is the pattern for a game's tests.
```

### Online model
Host-authoritative. The host runs the engine in a `MatchRunner`. Guests send actions (`{t:'act'}`); the host
validates them with the game's `parseAction` + `apply`, then sends **each guest its own view** (`engine.view(state, seat)`),
so hidden information never leaves the host. Bots run on the host. If a guest drops mid-match, a normal bot takes their seat.

### Pass & play
All human seats are local. For `hiddenInfo` games the shell shows a "Pass the notebook to X" curtain whenever the seat that
must act changes, and the UI is only ever given that seat's view. Simultaneous phases (everyone places ships, everyone writes
answers) work the same way: `toAct` lists every seat still to act and the curtain walks through them one by one.

## Writing a game (checklist for each game session)

1. Create `src/games/<id>/` with `index.ts` default-exporting a `GameDef` (copy the shape of `src/games/dots-and-boxes/index.ts`).
2. **Engine** (`engine.ts`): pure and deterministic. No DOM, no `Math.random` (use `makeRng(state.rng)`), no `Date.now()` (use `now`).
   `apply` returns `null` for anything illegal, including acting out of turn. Never mutate the input state.
3. **View**: strip everything the seat may not see. `view(s, null)` is the omniscient view used after the game ends.
   `parseView` must fully validate untrusted JSON (shape, ranges, array lengths) and return null otherwise.
   Views carry no clock: for countdowns include the limit plus a counter that changes when the timer restarts
   (see `moves` / `turnMs` in Dots and Boxes) and let the UI run its own countdown from when it saw the change.
4. **summary(view)**: `toAct` (who may move now), `scores` (shown in the player strip), optional `status`, `outcome` when over.
5. **Bots** (`bot.ts`): `easy` makes mistakes, `normal` plays sensibly, `hard` plays well. Bots must always return a legal
   action (or null to wait). Keep them fast (< 50 ms per move on a phone).
6. **UI** (`ui.ts`): render into `ctx.mount` (use `PaperCanvas` for boards). Draw with `src/paper/pen.ts` and use
   `penColor(seat)` for everything a player owns. Animate new marks briefly (`progress()` + `pc.animate(ms)`).
   Only call `ctx.act()` when `canAct` is true. Play `ctx.sound(...)` for moves. Must work with touch (phones) and mouse,
   in portrait and landscape, from 360 px wide up. Clean up listeners and timers in `destroy()`.
7. **Settings**: `defaults`, `parse` (clamp everything, never throw), `form` (use `segmented`/`toggle` from `src/ui/widgets.ts`;
   honour `disabled` for guests), `summary`.
8. **Icon**: inline SVG markup (viewBox 0 0 100 100) in pen style, for the home card. **order**: position on the shelf.
9. **Tests** (`tests/<id>.test.ts`): rules, illegal moves, view redaction (hidden-info games: a seat's view must not contain
   the secret), `parseView` round-trip and rejection, and full bot-vs-bot games for every player count via `MatchRunner` in
   `manual` mode (see `tests/dots.test.ts`).
10. Do not edit shared files (`src/shell`, `src/net`, `src/paper`, `src/games/types.ts`, `src/style.css`) unless the game
    truly cannot be built otherwise. If you must, keep the change small and generic and say so in your report.
    Game-specific CSS goes in the game folder (inject a `<style>` from `createUI`, or style inline).
11. `npm test` and `npm run build` must pass. Check the game in the browser: vs computer, pass & play, and the results screen.

## Performance rules (from Coil; keep these when adding art)

Budget: a mid-range phone must hold 60 fps while animating. Check with `?debug` in the URL (fps, worst frame gap, draw time).

- **Static layer**: anything that rarely changes (graph paper, board grid, track outlines, notebook desk) goes in the
  `drawStatic` callback of `new PaperCanvas(parent, draw, drawStatic)`. It is baked into an offscreen canvas and only
  redrawn on resize or `pc.invalidateStatic()`. Per-frame `draw` should only paint what moves or changes.
- **Pixels**: DPR is capped at 2 (`MAX_DPR` in `src/paper/canvas.ts`).
- **No layout reads in the frame**: the canvas size comes from the ResizeObserver; use `pc.w` / `pc.h`.
- **Only animate when needed**: call `pc.redraw()` after a change and `pc.animate(ms)` for short pen animations;
  do not run a permanent requestAnimationFrame loop.
- **No per-frame `shadowBlur`, `filter` or big gradients**, and no per-frame allocation in hot loops.
- **Network**: views are sent after every change; keep them small (a few KB). Large ones are chunked by the transport
  but still cost time on phones.
