/**
 * Runs a game engine authoritatively: offline, pass-and-play, and as the online host.
 * Applies actions, ticks timers, and plays bot seats. No DOM.
 */
import { makeRng, randomSeed } from '../games/rng';
import type { BotLevel, GameDef, PlayerInfo, Seat, ViewSummary } from '../games/types';

export const TICK_MS = 200;
const BOT_DELAY_MS = 600;

export interface RunnerOpts {
  /** Clock (tests pass a fake). */
  now?: () => number;
  /** Disable the timers (tests drive tick() by hand). */
  manual?: boolean;
  /** Online: when a human's turn lasts longer than this, a bot finishes that turn for them (0 = never). */
  turnLimitMs?: number;
}

export class MatchRunner<S = unknown> {
  state: S;
  /** Fires after every state change. */
  onChange: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private botTimers = new Map<Seat, ReturnType<typeof setTimeout>>();
  private botRng = makeRng(randomSeed());
  private stopped = false;
  /** Game clock: stands still while paused. */
  private readonly now: () => number;
  private readonly wall: () => number;
  private skew = 0;
  private pausedAt: number | null = null;
  /** When each human seat's current turn started (wall clock), and who is being played for right now. */
  private turnSince = new Map<Seat, number>();

  constructor(
    readonly game: GameDef<S>,
    readonly players: PlayerInfo[],
    readonly settings: unknown,
    private opts: RunnerOpts = {},
  ) {
    this.wall = opts.now ?? (() => Date.now());
    this.now = () => (this.pausedAt ?? this.wall()) - this.skew;
    this.state = game.engine.init(players, game.settings.parse(settings), randomSeed(), this.now());
    if (!opts.manual) this.timer = setInterval(() => this.tick(), TICK_MS);
    this.scheduleBots();
  }

  summary(): ViewSummary {
    return this.game.engine.summary(this.game.engine.view(this.state, null));
  }

  get over(): boolean {
    return this.summary().outcome !== null;
  }

  view(seat: Seat | null): unknown {
    return this.game.engine.view(this.state, seat);
  }

  /** Untrusted action from `seat` (UI or network). Returns true if it was legal and applied. */
  submit(seat: Seat, raw: unknown): boolean {
    if (this.stopped) return false;
    const a = this.game.engine.parseAction(raw);
    if (a === null) return false;
    const next = this.game.engine.apply(this.state, seat, a, this.now());
    if (next === null) return false;
    this.turnSince.delete(seat);
    this.set(next);
    return true;
  }

  /** Freeze the game clock and the bots, e.g. while the pass-the-device screen is up. */
  setPaused(on: boolean): void {
    if (on === (this.pausedAt !== null)) return;
    if (on) {
      this.pausedAt = this.wall();
      this.clearBots();
    } else {
      this.skew += this.wall() - this.pausedAt!;
      this.pausedAt = null;
      this.scheduleBots();
    }
  }

  /** Play for humans who let their turn run out. Returns true if a move was made. */
  private playForIdle(): boolean {
    const limit = this.opts.turnLimitMs ?? 0;
    if (limit <= 0) return false;
    const sum = this.summary();
    const due = sum.outcome || sum.quiet ? [] : sum.toAct.filter((s) => this.players[s]?.kind === 'human' && (sum.turnSeat === undefined || sum.turnSeat === s));
    for (const s of [...this.turnSince.keys()]) if (!due.includes(s)) this.turnSince.delete(s);
    const t = this.wall();
    for (const seat of due) {
      const since = this.turnSince.get(seat);
      if (since === undefined) this.turnSince.set(seat, t);
      else if (t - since >= limit) {
        const a = this.game.engine.bot(this.state, seat, 'normal', this.botRng, this.now());
        const next = a === null ? null : this.game.engine.apply(this.state, seat, a, this.now());
        if (next === null) continue;
        this.set(next); // turnSince stays, so the bot finishes this whole turn
        return true;
      }
    }
    return false;
  }

  tick(): void {
    if (this.stopped || this.pausedAt !== null) return;
    if (this.playForIdle()) return;
    // A bot that returned null ("wait") is asked again on the next tick, also for games without a tick().
    if (!this.game.engine.tick) return this.scheduleBots();
    const next = this.game.engine.tick(this.state, this.now());
    if (next !== null) this.set(next);
    else this.scheduleBots();
  }

  /** A human seat became a bot (guest disconnected), or a bot seat changed level. */
  setBot(seat: Seat, level: BotLevel): void {
    const p = this.players[seat];
    if (!p) return;
    p.kind = 'bot';
    p.botLevel = level;
    this.onChange?.(); // the player strip shows the bot marker
    this.scheduleBots();
  }

  /** Start over with the same players and settings. */
  restart(): void {
    this.clearBots();
    this.stopped = false;
    this.pausedAt = null;
    this.turnSince.clear();
    this.state = this.game.engine.init(this.players, this.game.settings.parse(this.settings), randomSeed(), this.now());
    if (!this.opts.manual && !this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
    this.onChange?.();
    this.scheduleBots();
  }

  private set(next: S): void {
    this.state = next;
    this.onChange?.();
    this.scheduleBots();
  }

  private clearBots(): void {
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  private scheduleBots(): void {
    if (this.stopped || this.pausedAt !== null) return;
    const sum = this.summary();
    if (sum.outcome) return;
    for (const seat of sum.toAct) {
      const p = this.players[seat];
      if (!p || p.kind !== 'bot' || this.botTimers.has(seat)) continue;
      const delay = this.game.engine.botDelayMs ?? BOT_DELAY_MS;
      const before = this.state;
      const run = () => {
        this.botTimers.delete(seat);
        if (this.stopped || this.pausedAt !== null) return;
        // Another change happened meanwhile; re-check it is still this bot's move.
        if (this.state !== before && !this.summary().toAct.includes(seat)) return;
        const a = this.game.engine.bot(this.state, seat, p.botLevel ?? 'normal', this.botRng, this.now());
        if (a === null) return; // asked again on the next change/tick
        const next = this.game.engine.apply(this.state, seat, a, this.now());
        if (next === null) {
          console.warn(`[${this.game.id}] bot for seat ${seat} returned an illegal action`, a);
          return;
        }
        this.set(next);
      };
      if (this.opts.manual) {
        this.botTimers.set(seat, setTimeout(() => undefined, 0));
        queueMicrotask(run);
      } else {
        this.botTimers.set(seat, setTimeout(run, delay * (0.75 + Math.random() * 0.5)));
      }
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.clearBots();
    this.onChange = null;
  }
}
