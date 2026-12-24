# Card Games: plan and architecture

A single web app of card games on a casino felt table. Every game supports **vs computer** (bots: easy / normal / hard),
**pass & play** on one device, and **online** peer-to-peer (2–6 players where the game allows). Solo games (Solitaire) only offer "Play".

Vite + TypeScript, Canvas 2D + a DOM action bar, no framework. PeerJS for online play. The shell, net layer, chat/voice,
dialogs, synth and service worker come from the author's Notebook Games (`../notebook games`).

## Games

| id | Game | Players | Notes |
|---|---|---|---|
| `go-fish` | Go Fish (REFERENCE implementation) | 2–6 | |
| `texas-holdem` | Texas Hold'em (no-limit, per-match chips) | 2–6 | side pots |
| `teen-patti` | Teen Patti | 2–6 | blind/seen, show, sideshow |
| `blackjack` | Blackjack vs dealer | 1–6 | |
| `indian-rummy` | Indian Rummy (13 cards) | 2–6 | pure sequence, jokers |
| `least-count` | Least Count | 2–6 | configurable house rules |
| `crazy-eights` | Crazy Eights (Uno-style action deck, original design) | 2–6 | custom deck |
| `hearts` | Hearts | 4 (3) | |
| `spades` | Spades | 4 (2 teams) | |
| `solitaire` | Klondike Solitaire | 1 | |
| `bluff` | Bluff (Cheat) | 3–6 | |

## Architecture

```
src/games/types.ts      THE GAME CONTRACT (read this first). GameDef = engine + view + settings + UI.
src/games/registry.ts   auto-discovers src/games/<id>/index.ts (never edit it to add a game).
src/games/rng.ts        seeded RNG + shuffle (keep the rng state in your game state).
src/games/util.ts       validation helpers for parseAction / parseView / settings.parse.
src/games/<id>/         one folder per game: index.ts (GameDef), engine.ts, bot.ts, ui.ts.
src/cards/deck.ts       Card = 'AS' | 'TD' | '7H' | 'X1' (joker): makeDeck/shuffledDeck/draw/removeCards/sortHand/rankOf/rankHigh/suitOf/parseCards.
src/cards/render.ts     drawCard (cached faces/backs), drawCustomCard + paintBlank (custom decks), drawPile, drawSlot, drawChips,
                        drawSeatPlate (name plate: active ring, badge, timer), pill, feltText, drawFelt, drawSuit.
src/cards/layout.ts     cardWidth, seatSpots (viewer at the bottom), fan (hand), row, hitCard/inCard/inRect.
src/cards/anim.ts       Motion: give each card a stable key and it glides to its new place (deals, plays, takes). keysFor().
src/cards/controls.ts   CardTable = felt TableCanvas + ActionBar (DOM buttons + optional bet slider under the table).
src/cards/colors.ts     seatColor(seat) accent per seat.
src/shell/*             runner (MatchRunner), match screen, online room, home/game pages. src/net/*: PeerJS.
tests/                  Vitest. tests/go-fish.test.ts is the pattern for a game's tests.
```

### Online model
Host-authoritative. The host runs the engine in a `MatchRunner`. Guests send actions; the host validates them with
`parseAction` + `apply`, then sends **each guest its own view** (`engine.view(state, seat)`), so hidden cards never leave the host.
Bots run on the host. If a guest drops mid-match, a normal bot takes their seat.

### Pass & play
All human seats are local. For `hiddenInfo` games (all card games except Solitaire) the shell shows a "Pass the device to X"
curtain whenever the seat that must act changes, and the UI is only ever given that seat's view.

## Writing a game (checklist for each game session)

1. Create `src/games/<id>/` with `index.ts` default-exporting a `GameDef` (copy the shape of `src/games/go-fish/`).
2. **Engine** (`engine.ts`): pure and deterministic. No DOM, no `Math.random` (use `makeRng(state.rng)`), no `Date.now()` (use `now`).
   `apply` returns `null` for anything illegal, including acting out of turn. Never mutate the input state.
   Use `src/cards/deck.ts` for standard cards. Keep the deck/draw pile in the state, never in the view.
3. **View**: strip everything the seat may not see: other hands become counts, the deck becomes a count, face-down cards become null.
   `view(s, null)` is the omniscient view used after the game ends. Reveal hands at showdown / round end in every view.
   `parseView` must fully validate untrusted JSON (shape, ranges, array lengths, `parseCards`) and return null otherwise.
   Views carry no clock: for countdowns include the limit plus a counter that changes when the timer restarts.
4. **summary(view)**: `toAct`, `scores` (chips / points shown in the player strip), `status` (one line: what just happened), `outcome` when over.
   Multi-round games: keep a `phase` ('play' | 'roundOver' | 'over'); the round-over phase shows the round result and waits for a
   `{ t: 'next' }` action from any human seat or a `tick` after ~4 s, so everyone sees the result.
5. **Bots** (`bot.ts`): `easy` makes mistakes, `normal` plays sensibly, `hard` plays well. Bots must always return a legal
   action (or null to wait). Bots may only use what their seat could know (`view(s, seat)`), never other hands or the deck order.
   Keep them fast (< 50 ms per move on a phone).
6. **UI** (`ui.ts`): `new CardTable(ctx.mount, draw)` gives the felt canvas and the action bar. Lay out with `seatSpots` (viewer at the
   bottom) and `fan`, draw with `drawCard` / `drawSeatPlate` / `drawChips`, animate with `Motion` + stable keys. Hit-test what you drew.
   Put actions in `table.bar.set([...])` (big buttons, slider for bets). Only call `ctx.act()` when `canAct`. Sounds: `deal`, `flip`,
   `shuffle`, `chip`, `chips`, `knock`, `claim`, `win`, `lose`, `error`, `click`, `turn`. Must work with touch and mouse, portrait and
   landscape, from 360 px wide. Keep the hand clear of the action bar (fan arc!). Clean up listeners and timers in `destroy()`.
7. **Settings**: `defaults`, `parse` (clamp everything, never throw), `form` (use `segmented`/`toggle` from `src/ui/widgets.ts`;
   honour `disabled` for guests), `summary`.
8. **Icon**: inline SVG markup (viewBox 0 0 100 100): white cards with dark outlines on transparent, gold/red accents. **order**: position on the shelf.
9. **Tests** (`tests/<id>.test.ts`): rules, scoring, illegal moves, view redaction (a seat's view JSON must not contain any card it may
   not see), `parseView` round-trip and rejection, and full bot-vs-bot games for every player count via `MatchRunner` in `manual` mode
   (see `tests/go-fish.test.ts`), and each bot level clearly beats the one below (see `tests/go-fish-bots.test.ts`).
10. Do not edit shared files (`src/shell`, `src/net`, `src/cards`, `src/games/types.ts`, `src/style.css`) unless the game
    truly cannot be built otherwise. If you must, keep the change small and generic and say so in your report.
    Game-specific CSS goes in the game folder (inject a `<style>` from `createUI`).
11. `npm test` and `npm run build` must pass.

## Performance rules (from Coil; keep these when adding art)

Budget: a mid-range phone must hold 60 fps while animating. Check with `?debug` in the URL (fps, worst frame gap, draw time).

- **Static layer**: anything that rarely changes (graph paper, board grid, track outlines, notebook desk) goes in the
  static layer of `TableCanvas` (CardTable passes `drawFelt`). It is baked into an offscreen canvas and only
  redrawn on resize or `pc.invalidateStatic()`. Per-frame `draw` should only paint what moves or changes.
- **Pixels**: DPR is capped at 2 (`MAX_DPR` in `src/cards/canvas.ts`).
- **No layout reads in the frame**: the canvas size comes from the ResizeObserver; use `pc.w` / `pc.h`.
- **Only animate when needed**: call `pc.redraw()` after a change and `pc.animate(ms)` for short pen animations;
  do not run a permanent requestAnimationFrame loop.
- **No per-frame `shadowBlur`, `filter` or big gradients**, and no per-frame allocation in hot loops.
- **Network**: views are sent after every change; keep them small (a few KB). Large ones are chunked by the transport
  but still cost time on phones.

## Polish pass (status)

Goal: every game reaches the level of the finished Notebook Games and feels like its own app (own look, fonts, deck, sounds,
start and results screens), ready to split out later. Claude only, one game at a time, ask before starting the next game.

- **Step 1, review and directions: approved** (24 Dec 2026). Directions, families, order and per-game "Fix first" lists are in
  `docs/art-direction.html`.
- **Shared fixes: done.** See "Shared pieces" below.
- **Texas Hold'em "Neon River": done.** Notes under "Texas Hold'em" below.
- **Indian Rummy "Sleeper Class Rummy": done** (24 Dec 2026). Notes under "Indian Rummy" below.
- **Teen Patti "Diya Night": done** (24 Dec 2026). Notes under "Teen Patti" below.
- **Blackjack "Salon 21": done** (24 Dec 2026). Notes under "Blackjack" below.
- **Least Count "Light Hand": done** (24 Dec 2026). Notes under "Least Count" below.
- **Hearts "Thorn Queen": done** (24 Dec 2026). Notes under "Hearts" below.
- **Spades "Late Set": done** (24 Dec 2026). Notes under "Spades" below.
- **Bluff "Tall Story": done** (24 Dec 2026). Notes under "Bluff" below.
- **Go Fish "Pocket Pond": done** (24 Dec 2026). Notes under "Go Fish" below.
- **Klondike Solitaire "Window Seat": done** (24 Dec 2026). Notes under "Klondike Solitaire" below.
- **Crazy Eights "Eights Parade": done** (24 Dec 2026). Notes under "Crazy Eights" below.
- **All 11 games are done.** Next steps are decided with the user.

Approved rule decisions, to be done in each game's own pass:
- Teen Patti: a seen player may not demand a Show against a blind player (done).
- Indian Rummy: drop only before drawing; no discarding the card just taken from the open pile; a discarded joker cannot be picked up (done).
- Least Count: default knock-out at 100 points, 200 stays in the settings (done).
- Online: 60 s turn limit, on by default, host can switch it off (done).

### Shared pieces (use these when polishing a game)

- `ViewSummary.quiet` (housekeeping such as "Next hand": no "Your turn!"), `turnSeat` (whose turn it really is when others may also act:
  Bluff calls, Crazy Eights catches), `lingerMs` (pass & play: keep the mover's view up before the hand-off screen).
- Keyboard: online, Enter opens the chat only when nothing else uses it (`src/shell/chatKey.ts`). A game's key listener must call
  `preventDefault` on every key it uses, also when the move has to wait a moment.
- `Outcome.title` replaces the shell's result title. Without it, nobody winning means "It's a draw", or "Game over" when solo.
- `GameDef.renderHero()` and `renderResults(ctx)`: own title art and results panel. `html[data-game="<id>"]` is set on the game page,
  lobby and match; import a `theme.css` from the game's `index.ts` with every rule scoped under it.
- `createUI: lazyUI(() => import('./ui')...)`: a game's UI and art load only when it is opened. Keep big assets imported from `ui.ts`.
- `new CardTable(mount, draw, { skin, drawStatic })`: `TableSkin` (src/cards/render.ts) sets paper, suit colours, fonts, courts, card back
  and plate colours. Cards are painted once per size into bitmaps; web fonts are loaded and the cards repainted by themselves.
- `SampleBank` (src/audio/samples.ts) for recorded sounds; it follows the mute and volume settings.
- Phone on its side (landscape, height up to 520 px): one top row, action bar in a column on the right, table gets the full height.
  Games still need their own short layout where the player's plate meets the piles (Rummy, Crazy Eights, Bluff, Go Fish, Teen Patti,
  Hold'em with six players).
- `MatchRunner.setPaused()`: the game clock stops while the hand-off screen is up. `turnLimitMs`: a bot finishes an idle player's turn.
- `src/kits/chips.ts` (Hold'em, Teen Patti, Blackjack): `drawChipPiles` (cached bitmaps, colours from the game) and `ChipFlights`
  (stacks sliding between named places, looked up while drawing). `src/ui/coach.ts`: first-open tips, unstyled, dressed by each theme.
- `lingerMs` together with an outcome delays the results dialog, so the last showdown can be read first.

### Texas Hold'em

- Files: `layout.ts` (pure, tested at nine sizes with 2-6 players for overlaps), `art.ts`, `ui.ts`, `hero.ts`, `results.ts`, `sounds.ts`, `theme.css`.
- The player strip is hidden in the match: the seats already show name, stack, turn and last action.
- Rules: calling a short big blind still costs the full big blind; no raise when every rival is all-in; once betting is over the live
  hands are face up and the board is dealt street by street (`runout`, driven by `tick`; skipped when all seats are bots).
- `stats` (chip history, biggest pot, best hand shown) is only in the view when the match is over.
- Hard bot: samples likely hands from public actions, scores fold/call/raise sizes in chips. About 67% against Normal, 88% against Easy
  (was 47%). Strength tests (`tests/texas-holdem-bots.test.ts`) are seeded, so they cannot fail at random.
- Tests: `tests/setup.ts` gives every test the same `Math.random` sequence, so bot-match tests cannot fail by chance and block a deploy.

### Teen Patti

- Files as in Hold'em: `layout.ts` (tested at nine sizes), `art.ts`, `ui.ts`, `hero.ts`, `results.ts`, `sounds.ts`, `theme.css`.
- The rangoli gains a ring each time the stake doubles. Lamps show the turn (tall flame), waiting (small) and packed (out, smoke).
- An accepted sideshow has its own phase, `compare`: both people see the other hand and press Continue (`ok`), so pass & play hands the
  device to the second one too. It ends by itself after 20 s, or 2.4 s when only bots compared; skipped when all seats are bots.
- All-ins are counted in "blind units" (`ledger`: a seen player pays 2 chips per unit). An all-in player competes for bets up to their own
  units; the rest is a side pot, and an unmatched bet goes back. Pots are shown one after the other and the next deal waits for them.
- `see` is sent first and the cards are peeled after that, so nothing hidden reaches the screen early. Dragging up controls the peel.
- Bots: Hard guesses hand ranges from public actions (`HARD`, tuned by search): 84% against Normal (was 33%), 80% against Easy. Easy and
  Normal watch how much of their stack a hand takes (`NORMAL`); before, someone was out on hand 1 in 22% of six-seat matches.

### Blackjack

- Files as in Hold'em: `layout.ts` (tested at nine sizes, 1 to 6 players, four split hands), `art.ts`, `ui.ts`, `hero.ts`, `results.ts`, ...
  On a phone on its side the others sit beside the dealer.
- "Until broke" is now "Rising stakes" (setting value still `broke`): the minimum doubles every 8 rounds (`RISE_EVERY`); alone, five times
  the starting chips breaks the bank (`BANK_GOAL`). Every match with several players also ends once only one can still bet. With no person
  left in, the rest is played at five times the speed.
- `BJView.stats` (chip history, winning runs, blackjacks, best round) is sent only when the match is over.
- `resultAt` in `ui.ts` holds back results, payouts and the Next button until the hole card has turned. Cards still waiting in the shoe are
  not drawn. The chip tray grows with the minimum bet.
- Bots: a match goes to the biggest stack, so the levels differ mostly in betting. Hard sizes bets against the leader and then protects the
  lead: 83% against Normal (was 50%), 85% against Easy; Normal beats Easy 60%. With rising stakes Hard only bets by the card count (62%).

### Least Count

- Light theme (mint shop): `theme.css` overrides the shell's dark hard-coded colours; copy from here for other light games.
- Tapping a card raises every card of its rank; tap again to keep one. Counter places: cut joker, deck, cards from the player before, thrown.
- Cards taken from the counter stay face up above that player's plate (`knownInHand`, public information the bots use too).
- After a Show the table becomes a weigh-in board, heaviest first, verdict last. The title bar must not name the result before that.
- `ROUND_OVER_MS` 9 s (4.5 s when only bots are left). `skip` lets a knocked-out person jump to the result once no people are left in.
- `stats` (points history, rounds won, wrong Shows, lightest Show) is only in the view when the match is over.
- Hard bot: values a hand by how many throws it still needs, and samples rivals' hands before calling Show. About 74% against Normal
  (was 48%), 98% against Easy, about 50% at a table with three Normals. Normal beats Easy 86%. Tests: `tests/least-count-bots.test.ts`.

### Hearts

- Light theme (album page), copied from Least Count's. Four suit inks (hearts rose, diamonds amber, clubs green, spades ink) plus a
  different plant per suit; the queen of spades is the only dark card.
- `whyNot` in the engine says in words why a card may not be played. Touch: first tap raises, second tap or the button plays; a mouse
  click plays at once. A single legal card is raised already.
- Taps are checked against the current hand: the drawn cards can be one frame older (hand-off in pass & play).
- `TRICK_DONE_MS` 1.5 s: the trick lies still, then goes to the taker's plate, and only then do the points count there. The hand-off
  screen waits 1.3 s. `HAND_OVER_MS` 9 s for the pages after a hand.
- `stats` (points history, queens, clean hands, moons) is only in the view when the match is over.
- Hard bot: deals the unseen cards at random (respecting shown voids and the cards it passed), plays each legal card out over 90
  deals with fast bit masks, and also tries shooting the moon. Wins about 80% against three Normals (was 31%, an even share is 25%).
  Easy now plays sensibly half the time; Normal wins 81% against three Easy. Tests: `tests/hearts-bots.test.ts`.
- The trick layout, passing slots and name plates are a good start for Spades (copy, no imports).

### Spades

- Navy theme, cream sleeve on the canvas with a record under the trick; the record's label turns orange once spades are open.
- Our side is always orange with stripes, theirs navy with dots, seen from whoever is looking. The two boards show tricks against bid
  as the largest thing on screen, plus ten bag boxes with a warning from the 7th.
- `contractOf` in the engine tells how a bid stands (open, made, set, none); tricks of a Nil bidder never count for it. `whyNot` as in Hearts.
- Bids are chosen on a number grid in the trick's place and confirmed with the button (digits, arrows and Enter also work).
- `TRICK_DONE_MS` 1.5 s, `HAND_OVER_MS` 11 s, `stats` only in the view when the match is over.
- Sounds: each trick we take adds a player to the groove; a ruff gets a cymbal; bid made = final chord, missed = needle drop.
- Hard bot: deals the unseen cards at random and plays every legal card out over 80 deals (160 for the bid and Nil), about 1 to 3 ms a
  move. Wins 92% against a pair of Normals (was 55%). Normal now ducks once the bid is made; Easy bids roughly right and plays a random
  card about one time in five, so Normal wins 77% against it (was 98%). Tests: `tests/spades-bots.test.ts`.

### Crazy Eights

- Street parade in four inks. Every colour is also a shape (coral triangle, amber circle, teal square, violet wave), and the colour in play is
  a word, a shape and the tint of the table. Card codes are still `R/Y/G/B`; names, shapes and inks are in `COLOR_META`.
- 100 cards: every eight is wild (`W` Eight, `W4` Eight +4), there are no coloured 8s.
- A drawn card is secret: the view says that somebody `drew`, only the owner gets `drawnCard`. A card that does not fit stays on show for
  `DRAW_REST_MS` 1.6 s and `tick` passes the turn, so the speed of a pass says nothing about the card.
- `lacks` holds what the table may conclude (somebody drew instead of playing on this colour or sign). The Hard bot uses only that and its own hand.
- A forgotten "Last card" can be caught for `CATCH_WAIT_MS` 2.6 s; bots react after 1.3 s, so people have a chance. Several people on one
  device: the hand is turned over and there is a button per person (`UICtx.actAs`).
- `stats` (cards made to draw, longest streak, catches) only in the view when the match is over. `endReason` says who won and why.
- `layout.ts` is pure and tested; taps are checked against the current hand, not the last drawn frame. In the match Enter plays the chosen
  card.
- Hard plays out deals that fit the public facts, 4-10 ms a move. Against Normals it wins 67 / 48 / 37 / 26% with 2 / 3 / 4 / 6 players
  (even: 50 / 33 / 25 / 17%), 87% in a two-player match to 500. Normal against Easy: 68 / 47 / 40 / 26%. Tests: `tests/crazy-eights-bots.test.ts`.

### Bluff

- Dark interview room; the claim is typed on a paper sheet, the red stamp gives the verdict. Rubik Dirt only for big words, it is muddy
  when small.
- The hand is grouped by rank (suits do not matter here): each tap adds one more card of that rank. Fits 40 and more cards on a phone.
- After a call the engine rests (`restUntil`, `REVEAL_MS` + `REVEAL_CARD_MS` per card, `toAct` empty) so everybody sees the cards.
- `accept` lets a claim pass; when every caller has accepted it stands at once. Bots wait for people who have not accepted.
- Several people on one device: the screen stays after a claim, the hand is turned over and there is a button per person plus "Nobody".
  This uses the shared `UICtx.actAs(seat, action)` (only for seats of this device) and `lingerMs` = the time to call.
- `log` in the view holds only public facts; `stats` (lies nobody saw) only when the match is over.
- When every person is out of cards the match ends; the bots are placed by cards left (`stopWithoutPeople`).
- Bots decide once per claim (from the claim's number, not fresh dice). Hard weighs the chance of a lie against the pile for both
  outcomes and mixes spare cards into its claims: first in 86% against three Normals (even 25%), 79% against two, 71% against five.
  Normal: 55% against two Easy (even 33%), 45% against three. Tests: `tests/bluff-bots.test.ts`.

### Go Fish

- Light picture-book theme. Every rank is one fish (`fish.ts`, path strings used on the canvas and in SVG) with its own pattern as well as
  colour; suits play no part, so the cards do not show them. Cards of one rank lie together, dots show how many of the four you hold.
- After every ask the table rests (`restUntil`, ended by `tick`). `beats()` in the engine is the timetable of the picture (question, answer,
  cast, bite, card), used by the engine and by `stage()` in `ui.ts`, so no count, string or title gives the answer away early.
  A person who goes on stays in `toAct` meanwhile (`last.again`), so there is no second "Your turn!". No rest when all seats are bots.
- `last.drew` (the fished card) is only in the asker's view. `recent` and `known` are public and left out when the memory strip is off.
- `stats` (lucky catches, asks right from memory, cards taken) only in the view when the match is over.
- The levels differ in memory: Easy guesses and repeats itself, Normal remembers the last round, Hard everything (`readLog`), also who had
  none and what they took since. Hard takes certain catches first and otherwise plays every ask out over 124 deals, about 3 ms a move.
  Against Normals it wins 60 / 60 / 57 / 51% with 2 / 3 / 4 / 6 players (even: 50 / 33 / 25 / 17%); Normal wins about 65% against Easy
  at every size. Tests: `tests/go-fish-bots.test.ts`.

### Klondike Solitaire

- The rainy window is a DOM layer behind the canvas (the static layer leaves a hole), rain and light move by CSS only. The light goes from
  morning to evening with the cards that are home. `layout.ts` is pure and tested, with the stock on the left or the right.
- `solver.ts` is a best-first search limited by the number of positions, never by time, so a seed gives the same deal on every phone. Its
  line is replayed through the real engine before a deal is called proven. `deals.ts` holds 120 seeds each for draw 1 and draw 3 that are
  winnable under every rule combination; a deal comes from there when the search finds nothing.
- `deal` in the state is `proven`, `unproven` or `random`; only a proven deal says "This deal can be won".
- Setting `empty`: only kings (standard) or any card on an empty column. `whyNot` and `whyNowhere` explain a refused move in words.
- `stuck` is exact (`canProgress`): it only appears when no line of play can change anything any more.
- The clock is made of ticks (`clockAt`); a gap over `SLEEP_MS` 3 s is not counted, and the menu pauses it. Leaving after the first move
  counts as a deal not won. Results are kept per way of playing in `cg.solitaire.records.v1`.
- Hits and drop places come from the position (`scan()` in `ui.ts`), not from the last drawn frame, so quick taps always land.

### Indian Rummy

- `hand.ts` reads a hand for the player (why a group does not count, what a declaration still needs, points at risk, the card to finish
  with), `layout.ts` places table and hand (tall, side and wide shapes, drag targets), both pure and tested.
- The window is a DOM layer behind the canvas, moved by CSS only; the static layer leaves a hole for it.
- Extra details of the approved rules: the joker lock is lifted for the card turned up by the deal and when no other card can be drawn;
  the twin of a card just taken cannot be thrown either (two packs).
- Hard bot: `distance.ts` counts the cards a hand still lacks and which cards would help; the bot keeps the hand closest to declaring
  with the most unseen helpful cards, takes the open card only for a clear gain, and drops a first hand lacking 4 or more when three or
  more players are in. Against Normal in Pool 101 (fresh seeds): 63% heads-up (was 49%), 53 / 47 / 46 / 43% with 3 to 6 players
  (was 29 / 23 / 19 / 18%). Weighing safe discards beyond a small tie-breaker brought nothing measurable.
