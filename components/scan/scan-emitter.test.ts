import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createScanEmitter,
  INITIAL_EMITTER_STATE,
  isListening,
  REARM_DELAY_MILLISECONDS,
  SAME_CODE_MUTE_MILLISECONDS,
  stepEmitter,
  SUPPLEMENT_GRACE_MILLISECONDS,
  type EmitterEvent,
  type EmitterState,
  type ScanEmitter,
} from "./scan-emitter";

/**
 * La machine d'émission du scanner (#251). Les scénarios de l'audit #249 —
 * rejoués sur papier à la review #250 — tournent ici à chaque PR.
 */
const ISBN = "9782344036952";
// 0 + 12 chiffres : la forme que zxing-cpp donne à un UPC-A (specs §5.3).
const UPC_BARE = "0761941300894";
const UPC_WITH_SUPPLEMENT = "076194130089400111";
const OTHER_UPC_BARE = "0761941300900";

describe("stepEmitter — les transitions", () => {
  it("un ISBN part au premier décodage, et verrouille le scanner", () => {
    const { state, effects } = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: ISBN, now: 0 }, false);
    expect(effects).toContainEqual({ kind: "emit", code: ISBN });
    expect(state.isLocked).toBe(true);
    // Scan unitaire : pas de réarmement, sourd jusqu'à la reprise.
    expect(effects.some((effect) => effect.kind === "start-rearm")).toBe(false);
  });

  it("en rafale, l'émission arme le réarmement", () => {
    const { effects } = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: ISBN, now: 0 }, true);
    expect(effects).toContainEqual({ kind: "start-rearm", delay: REARM_DELAY_MILLISECONDS });
  });

  it("un UPC nu ouvre la grâce ; son supplément arrivé pendant la grâce part complet", () => {
    const waiting = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: UPC_BARE, now: 0 }, false);
    expect(waiting.state.pending).toBe(UPC_BARE);
    expect(waiting.effects).toEqual([{ kind: "start-grace", delay: SUPPLEMENT_GRACE_MILLISECONDS }]);
    const complete = stepEmitter(waiting.state, { type: "decoded", digits: UPC_WITH_SUPPLEMENT, now: 300 }, false);
    expect(complete.effects).toEqual(expect.arrayContaining([{ kind: "cancel-grace" }, { kind: "emit", code: UPC_WITH_SUPPLEMENT }]));
    expect(complete.state.pending).toBeNull();
  });

  it("la grâce écoulée émet le code suivi (scan unitaire : le dernier vu gagne)", () => {
    const waiting = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: UPC_BARE, now: 0 }, false).state;
    const tracking = stepEmitter(waiting, { type: "decoded", digits: OTHER_UPC_BARE, now: 200 }, false);
    // Le timer déjà armé couvre le code suivi : pas de second timer.
    expect(tracking.effects).toEqual([]);
    expect(tracking.state.pending).toBe(OTHER_UPC_BARE);
    const elapsed = stepEmitter(tracking.state, { type: "grace-elapsed", now: 1500 }, false);
    expect(elapsed.effects).toContainEqual({ kind: "emit", code: OTHER_UPC_BARE });
  });

  it("un scanner sourd ou en veille ignore les frames", () => {
    const locked: EmitterState = { ...INITIAL_EMITTER_STATE, isLocked: true };
    expect(stepEmitter(locked, { type: "decoded", digits: ISBN, now: 0 }, true)).toEqual({ state: locked, effects: [] });
    const paused: EmitterState = { ...INITIAL_EMITTER_STATE, isPaused: true };
    expect(stepEmitter(paused, { type: "decoded", digits: ISBN, now: 0 }, true)).toEqual({ state: paused, effects: [] });
    expect(isListening(locked) || isListening(paused)).toBe(false);
  });

  it("la veille annule les deux timers et consomme la grâce ; la reprise repart d'un montage neuf", () => {
    const waiting = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: UPC_BARE, now: 0 }, true).state;
    const paused = stepEmitter(waiting, { type: "paused" }, true);
    expect(paused.state).toMatchObject({ isPaused: true, pending: null });
    expect(paused.effects).toEqual([{ kind: "cancel-grace" }, { kind: "cancel-rearm" }]);
    const emitted = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: ISBN, now: 0 }, true).state;
    // La reprise oublie la sourdine : le livre rescanné après la feuille repart.
    expect(stepEmitter(emitted, { type: "resumed" }, true).state).toEqual(INITIAL_EMITTER_STATE);
  });
});

describe("les bugs de l'audit #249, en tests", () => {
  it("1. livre perdu dans la grâce : en rafale, un AUTRE livre fait partir celui en grâce tout de suite", () => {
    const waiting = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: UPC_BARE, now: 0 }, true).state;
    const next = stepEmitter(waiting, { type: "decoded", digits: ISBN, now: 400 }, true);
    expect(next.effects).toContainEqual({ kind: "emit", code: UPC_BARE });
    // Le nouveau livre n'est pas muté : il sera relu après le réarmement.
    const rearmed = stepEmitter(next.state, { type: "rearmed" }, true).state;
    expect(stepEmitter(rearmed, { type: "decoded", digits: ISBN, now: 1700 }, true).effects).toContainEqual({ kind: "emit", code: ISBN });
  });

  it("2. grâce zombie : une grâce MUTÉE (le livre resté dans le cadre) est consommée, le scan suivant repart", () => {
    let state = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: UPC_BARE, now: 0 }, true).state;
    state = stepEmitter(state, { type: "grace-elapsed", now: 1500 }, true).state; // émis
    state = stepEmitter(state, { type: "rearmed" }, true).state;
    // Le même livre, toujours dans le cadre : nouvelle grâce, puis sourdine.
    state = stepEmitter(state, { type: "decoded", digits: UPC_BARE, now: 2800 }, true).state;
    const muted = stepEmitter(state, { type: "grace-elapsed", now: 4300 }, true);
    expect(muted.effects.some((effect) => effect.kind === "emit")).toBe(false);
    expect(muted.state.pending).toBeNull();
    // Le livre suivant ouvre SA grâce (pas un « suivi » sans timer) et finit par partir.
    const next = stepEmitter(muted.state, { type: "decoded", digits: OTHER_UPC_BARE, now: 4600 }, true);
    expect(next.effects).toEqual([{ kind: "start-grace", delay: SUPPLEMENT_GRACE_MILLISECONDS }]);
    expect(stepEmitter(next.state, { type: "grace-elapsed", now: 6100 }, true).effects).toContainEqual({
      kind: "emit",
      code: OTHER_UPC_BARE,
    });
  });

  it("3. indice fantôme : l'émission éteint l'indice (le code en grâce)", () => {
    const waiting = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: UPC_BARE, now: 0 }, true).state;
    expect(stepEmitter(waiting, { type: "grace-elapsed", now: 1500 }, true).state.pending).toBeNull();
  });

  it("la sourdine expire : le même livre rescanné après la fenêtre repart", () => {
    let state = stepEmitter(INITIAL_EMITTER_STATE, { type: "decoded", digits: ISBN, now: 0 }, true).state;
    state = stepEmitter(state, { type: "rearmed" }, true).state;
    expect(stepEmitter(state, { type: "decoded", digits: ISBN, now: SAME_CODE_MUTE_MILLISECONDS - 1 }, true).effects).not.toContainEqual({
      kind: "emit",
      code: ISBN,
    });
    expect(stepEmitter(state, { type: "decoded", digits: ISBN, now: SAME_CODE_MUTE_MILLISECONDS }, true).effects).toContainEqual({
      kind: "emit",
      code: ISBN,
    });
  });
});

/**
 * L'invariant qui interdit les trois bugs, vérifié sur TOUTES les suites
 * d'événements jusqu'à 6, dans les deux modes. Les timers sont simulés : un
 * timer ne tire que s'il est armé (un timer annulé ne tire jamais).
 */
describe("l'invariant de la machine, sur toutes les suites courtes", () => {
  type Simulation = { state: EmitterState; isGraceArmed: boolean; isRearmArmed: boolean; now: number };
  type Move = "upc" | "upc-full" | "other-upc" | "isbn" | "grace" | "rearm" | "pause" | "resume";
  const MOVES: Move[] = ["upc", "upc-full", "other-upc", "isbn", "grace", "rearm", "pause", "resume"];
  const DIGITS: Partial<Record<Move, string>> = { upc: UPC_BARE, "upc-full": UPC_WITH_SUPPLEMENT, "other-upc": OTHER_UPC_BARE, isbn: ISBN };
  const STEP_MILLISECONDS = 700;

  const eventOf = (move: Move, simulation: Simulation): EmitterEvent | null => {
    const digits = DIGITS[move];
    if (digits !== undefined) return { type: "decoded", digits, now: simulation.now };
    if (move === "grace") return simulation.isGraceArmed ? { type: "grace-elapsed", now: simulation.now } : null;
    if (move === "rearm") return simulation.isRearmArmed ? { type: "rearmed" } : null;
    return { type: move === "pause" ? "paused" : "resumed" };
  };

  const play = (simulation: Simulation, move: Move, continuous: boolean): Simulation | null => {
    const event = eventOf(move, simulation);
    if (event === null) return null;
    const fired = { isGraceArmed: simulation.isGraceArmed && move !== "grace", isRearmArmed: simulation.isRearmArmed && move !== "rearm" };
    const { state, effects } = stepEmitter(simulation.state, event, continuous);
    let { isGraceArmed, isRearmArmed } = fired;
    for (const effect of effects) {
      if (effect.kind === "start-grace") isGraceArmed = true;
      if (effect.kind === "cancel-grace") isGraceArmed = false;
      if (effect.kind === "start-rearm") isRearmArmed = true;
      if (effect.kind === "cancel-rearm") isRearmArmed = false;
    }
    return { state, isGraceArmed, isRearmArmed, now: simulation.now + STEP_MILLISECONDS };
  };

  const violationsOf = (simulation: Simulation, continuous: boolean): string[] => {
    const { state } = simulation;
    const violations: string[] = [];
    // Le zombie de #249 : un code en grâce sans timer ne partirait jamais.
    if (state.pending !== null && !simulation.isGraceArmed) violations.push("grâce sans timer");
    if (state.isLocked && state.pending !== null) violations.push("grâce sur un scanner sourd");
    if (state.isPaused && (simulation.isGraceArmed || simulation.isRearmArmed)) violations.push("timer en veille");
    // En rafale, un scanner sourd hors veille se réarmera toujours.
    if (continuous && state.isLocked && !state.isPaused && !simulation.isRearmArmed) violations.push("rafale morte");
    return violations;
  };

  for (const continuous of [true, false]) {
    it(`${continuous ? "rafale" : "scan unitaire"} : aucune suite ne viole l'invariant`, () => {
      const start: Simulation = { state: INITIAL_EMITTER_STATE, isGraceArmed: false, isRearmArmed: false, now: 0 };
      let frontier: { simulation: Simulation; path: Move[] }[] = [{ simulation: start, path: [] }];
      let explored = 0;
      for (let depth = 0; depth < 6; depth += 1) {
        const next: typeof frontier = [];
        for (const { simulation, path } of frontier) {
          for (const move of MOVES) {
            const played = play(simulation, move, continuous);
            if (played === null) continue;
            explored += 1;
            const violations = violationsOf(played, continuous);
            if (violations.length > 0) throw new Error(`${violations.join(", ")} après ${[...path, move].join(" → ")}`);
            next.push({ simulation: played, path: [...path, move] });
          }
        }
        frontier = next;
      }
      expect(explored).toBeGreaterThan(10_000);
    });
  }
});

describe("createScanEmitter — la machine en marche, sous des timers simulés", () => {
  let clock = 0;
  let emitted: string[] = [];
  let hints: (string | null)[] = [];
  let continuous = true;
  let emitter: ScanEmitter;

  const advance = (milliseconds: number) => {
    clock += milliseconds;
    vi.advanceTimersByTime(milliseconds);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 0;
    emitted = [];
    hints = [];
    continuous = true;
    emitter = createScanEmitter({
      isContinuous: () => continuous,
      onEmit: (code) => emitted.push(code),
      onPendingChange: (code) => hints.push(code),
      now: () => clock,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("la grâce tire seule, l'indice s'allume puis s'éteint", () => {
    emitter.decoded(UPC_BARE);
    expect(hints).toEqual([UPC_BARE]);
    advance(SUPPLEMENT_GRACE_MILLISECONDS - 1);
    expect(emitted).toEqual([]);
    advance(1);
    expect(emitted).toEqual([UPC_BARE]);
    expect(hints).toEqual([UPC_BARE, null]);
  });

  it("une étagère en rafale : trois livres, trois émissions, le livre resté dans le cadre ignoré", () => {
    emitter.decoded(ISBN);
    emitter.decoded(ISBN); // sourd
    advance(REARM_DELAY_MILLISECONDS);
    emitter.decoded(ISBN); // réarmé, mais muté : le livre est encore là
    emitter.decoded(UPC_BARE);
    advance(SUPPLEMENT_GRACE_MILLISECONDS);
    advance(REARM_DELAY_MILLISECONDS);
    emitter.decoded("9782070612758");
    expect(emitted).toEqual([ISBN, UPC_BARE, "9782070612758"]);
  });

  it("la veille annule la grâce en vol : rien ne part pendant la feuille", () => {
    emitter.decoded(UPC_BARE);
    emitter.pause();
    advance(SUPPLEMENT_GRACE_MILLISECONDS * 2);
    expect(emitted).toEqual([]);
    expect(hints).toEqual([UPC_BARE, null]);
    emitter.resume();
    emitter.decoded(UPC_BARE);
    advance(SUPPLEMENT_GRACE_MILLISECONDS);
    expect(emitted).toEqual([UPC_BARE]);
  });

  it("scan unitaire : une émission, puis sourd jusqu'à la reprise", () => {
    continuous = false;
    emitter.decoded(ISBN);
    advance(REARM_DELAY_MILLISECONDS * 10);
    emitter.decoded("9782070612758");
    expect(emitted).toEqual([ISBN]);
    emitter.resume();
    emitter.decoded("9782070612758");
    expect(emitted).toEqual([ISBN, "9782070612758"]);
  });

  it("le mode est relu à chaque événement : basculer en rafale ne redémarre rien", () => {
    continuous = false;
    emitter.decoded(UPC_BARE);
    continuous = true;
    emitter.decoded(ISBN); // un autre livre en rafale : celui en grâce part
    expect(emitted).toEqual([UPC_BARE]);
  });
});
