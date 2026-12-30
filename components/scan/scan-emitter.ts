import { decideEmission } from "./supplement-grace";

/**
 * La machine à états d'émission du scanner (#251), PURE et testée : quand un
 * code lu part vers `onCode`, attend son supplément, ou se tait. Le composant
 * caméra (`barcode-scanner.tsx`) ne fait qu'exécuter ses effets — timers et
 * émission. Elle compose la décision du supplément (`decideEmission`,
 * supplement-grace.ts) avec ce qui l'entoure :
 *
 *  - le VERROU : après une émission, le scanner est sourd — pour toujours en
 *    scan unitaire (jusqu'à la reprise), le temps du réarmement en rafale
 *    (#101 lot C : retirer le livre du cadre) ;
 *  - la SOURDINE de rafale : le même code relu peu après son émission est le
 *    livre qu'on n'a pas encore rangé — il est ignoré, et CONSOMMÉ (#249) ;
 *  - la GRÂCE : un code sans supplément attend, puis part seul ;
 *  - la VEILLE et la REPRISE (#332, item 7) : rien ne survit à l'une, la
 *    seconde réarme comme un montage neuf.
 *
 * Les trois bugs de l'audit #249 vivaient dans ces lignes, accrochées à la
 * caméra : code perdu dans la grâce, grâce « zombie » sans timer après une
 * sourdine, indice fantôme. Les invariants qui les interdisent sont testés sur
 * toutes les suites d'événements courtes : un code en grâce a TOUJOURS un timer
 * armé, un scanner verrouillé n'a jamais de code en grâce, et en rafale un code
 * ne quitte la grâce qu'émis, muté, ou consommé par la veille ou la reprise.
 */

/**
 * Le délai de grâce d'un code sans supplément : le supplément d'un fascicule
 * est rarement lisible sur la même frame que le code principal (specs §5.3).
 */
export const SUPPLEMENT_GRACE_MILLISECONDS = 1500;

/**
 * Le temps pendant lequel le scanner reste sourd après une lecture, en mode
 * continu (#101 lot C). Il couvre deux choses : le geste de retirer le livre du
 * cadre, et le fait qu'un code-barres encore visible serait relu en boucle.
 */
export const REARM_DELAY_MILLISECONDS = 1200;

/** Le même code relu dans cette fenêtre est ignoré : c'est le livre qu'on n'a pas encore rangé. */
export const SAME_CODE_MUTE_MILLISECONDS = 4000;

export type EmitterState = {
  /** Une émission a eu lieu et le scanner n'est pas réarmé : il est sourd. */
  isLocked: boolean;
  /** En veille : le flux reste ouvert, rien ne se décode ni ne part. */
  isPaused: boolean;
  /** Le code en grâce, qui espère encore son supplément — c'est aussi l'indice affiché. */
  pending: string | null;
  /** La dernière émission, pour la sourdine de rafale (horloge du composant). */
  lastEmitted: { code: string; at: number } | null;
};

export const INITIAL_EMITTER_STATE: EmitterState = { isLocked: false, isPaused: false, pending: null, lastEmitted: null };

export type EmitterEvent =
  /** Une frame a donné un code valide — ses chiffres seuls. */
  | { type: "decoded"; digits: string; now: number }
  /** Le timer de grâce a tiré. */
  | { type: "grace-elapsed"; now: number }
  /** Le timer de réarmement a tiré. */
  | { type: "rearmed" }
  | { type: "paused" }
  | { type: "resumed" };

export type EmitterEffect =
  | { kind: "emit"; code: string }
  /** Armer le timer de grâce (un seul à la fois : l'armer remplace le précédent). */
  | { kind: "start-grace"; delay: number }
  | { kind: "cancel-grace" }
  /** Armer le timer de réarmement (un seul à la fois). */
  | { kind: "start-rearm"; delay: number }
  | { kind: "cancel-rearm" };

export type EmitterStep = { state: EmitterState; effects: EmitterEffect[] };

/** Faut-il décoder la frame ? Un scanner sourd ou en veille ne paie pas le décodage. */
export const isListening = (state: EmitterState): boolean => !state.isLocked && !state.isPaused;

/**
 * Faire partir un code — le code lu, ou celui de la grâce. Chaque chemin laisse
 * la grâce PROPRE (#249) : le code part, ou il est muté et consommé, et dans les
 * deux cas son timer est annulé et l'indice s'éteint.
 */
function emitCode(state: EmitterState, code: string, now: number, continuous: boolean): EmitterStep {
  if (!isListening(state)) return { state, effects: [] };
  const last = state.lastEmitted;
  if (continuous && last?.code === code && now - last.at < SAME_CODE_MUTE_MILLISECONDS) {
    return { state: { ...state, pending: null }, effects: [{ kind: "cancel-grace" }] };
  }
  return {
    state: { ...state, isLocked: true, pending: null, lastEmitted: { code, at: now } },
    effects: [
      { kind: "cancel-grace" },
      // Le cœur de la rafale : on se réarme au lieu de s'arrêter.
      ...(continuous ? [{ kind: "start-rearm", delay: REARM_DELAY_MILLISECONDS } as const] : []),
      // L'émission EN DERNIER (review #433, 1) : la machine est entièrement à
      // jour quand `onEmit` s'exécute — s'il la rappelle (veille) ou s'il lève,
      // il ne reste aucun effet de la transition à exécuter après lui.
      { kind: "emit", code },
    ],
  };
}

/** Une frame lue : émettre, ouvrir la grâce, ou la faire suivre (`decideEmission`). */
function onDecoded(state: EmitterState, digits: string, now: number, continuous: boolean): EmitterStep {
  if (!isListening(state)) return { state, effects: [] };
  const decision = decideEmission(digits, state.pending, continuous);
  switch (decision.kind) {
    case "emit":
      return emitCode(state, decision.code, now, continuous);
    case "wait":
      return { state: { ...state, pending: decision.code }, effects: [{ kind: "start-grace", delay: SUPPLEMENT_GRACE_MILLISECONDS }] };
    case "track":
      // Le timer déjà armé couvre le code suivi : la grâce ne repart pas de zéro.
      return { state: { ...state, pending: decision.code }, effects: [] };
  }
}

/**
 * La transition. `continuous` (la rafale) est lu à chaque événement, comme la
 * prop du composant : basculer de mode ne redémarre ni la caméra ni la machine.
 */
export function stepEmitter(state: EmitterState, event: EmitterEvent, continuous: boolean): EmitterStep {
  switch (event.type) {
    case "decoded":
      return onDecoded(state, event.digits, event.now, continuous);
    // Un timer annulé ne tire jamais ; le garde-fou couvre une course de timers.
    case "grace-elapsed":
      return state.pending === null ? { state, effects: [] } : emitCode(state, state.pending, event.now, continuous);
    case "rearmed":
      return { state: { ...state, isLocked: false }, effects: [] };
    // Dans les deux sens, aucun timer ne survit : une grâce qui tirerait en
    // veille émettrait un code que personne n'attend.
    case "paused":
      return {
        state: { ...state, isPaused: true, pending: null },
        effects: [{ kind: "cancel-grace" }, { kind: "cancel-rearm" }],
      };
    case "resumed":
      return { state: INITIAL_EMITTER_STATE, effects: [{ kind: "cancel-grace" }, { kind: "cancel-rearm" }] };
  }
}

/**
 * La machine en marche : l'état, les deux timers et l'exécution des effets —
 * tout ce que le composant tenait dans quatre refs. Hors React, testée sous des
 * timers simulés. Le composant la crée une fois et lui passe ses callbacks par
 * des fonctions qui lisent ses refs (une prop fraîche ne redémarre rien).
 */
export type ScanEmitter = {
  readonly state: EmitterState;
  /** Une frame a donné un code valide. */
  decoded(digits: string): void;
  /**
   * La veille — et le démontage : aucun timer ne survit, la grâce est
   * consommée ; aucun ne tire donc sur un scanner qui n'existe plus.
   */
  pause(): void;
  /** La reprise : réarmé comme un montage neuf. */
  resume(): void;
};

export type ScanEmitterOptions = {
  isContinuous: () => boolean;
  onEmit: (code: string) => void;
  /** Le code en grâce a changé (l'indice « cadre aussi les petits chiffres »). */
  onPendingChange: (code: string | null) => void;
  /** L'horloge de la sourdine — monotone par défaut. */
  now?: () => number;
};

export function createScanEmitter({ isContinuous, onEmit, onPendingChange, now = () => performance.now() }: ScanEmitterOptions): ScanEmitter {
  let state = INITIAL_EMITTER_STATE;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let rearmTimer: ReturnType<typeof setTimeout> | null = null;

  const cancelGrace = () => {
    if (graceTimer !== null) clearTimeout(graceTimer);
    graceTimer = null;
  };
  const cancelRearm = () => {
    if (rearmTimer !== null) clearTimeout(rearmTimer);
    rearmTimer = null;
  };

  const dispatch = (event: EmitterEvent) => {
    const previousPending = state.pending;
    const step = stepEmitter(state, event, isContinuous());
    // L'état, puis l'indice, puis les effets — dont l'émission, en dernier : un
    // `onEmit` qui rappellerait la machine (veille déclenchée par l'écran) la
    // trouve entièrement à jour, et l'indice est déjà éteint s'il lève.
    state = step.state;
    if (state.pending !== previousPending) onPendingChange(state.pending);
    for (const effect of step.effects) {
      switch (effect.kind) {
        case "emit":
          onEmit(effect.code);
          break;
        case "start-grace":
          cancelGrace();
          graceTimer = setTimeout(() => {
            graceTimer = null;
            dispatch({ type: "grace-elapsed", now: now() });
          }, effect.delay);
          break;
        case "cancel-grace":
          cancelGrace();
          break;
        case "start-rearm":
          cancelRearm();
          rearmTimer = setTimeout(() => {
            rearmTimer = null;
            dispatch({ type: "rearmed" });
          }, effect.delay);
          break;
        case "cancel-rearm":
          cancelRearm();
          break;
      }
    }
  };

  return {
    get state() {
      return state;
    },
    decoded: (digits) => dispatch({ type: "decoded", digits, now: now() }),
    pause: () => dispatch({ type: "paused" }),
    resume: () => dispatch({ type: "resumed" }),
  };
}
