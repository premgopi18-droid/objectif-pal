import type { HapticCue } from "@/lib/scan/haptics";

/**
 * Le bip de la rafale (#138) : la moitié sonore de l'haptique (#332, item 8).
 * Sur iPhone, `navigator.vibrate` n'existe pas — Apple ne l'expose pas au web —,
 * et scanner une étagère les yeux sur les livres n'avait AUCUN retour. Le bip
 * est généré (Web Audio, un oscillateur), aucun fichier à charger.
 *
 * Les mêmes signaux que la vibration, en moins bavard : « lu » (le code est
 * pris, passe au suivant), « doublon », « erreur ». « Ajouté » et « à
 * compléter » restent silencieux — deux sons par livre, c'est du bruit, et
 * une capture dans la boîte n'est pas un échec. Comme \`vibrate\`, un signal
 * REMPLACE celui qui sonne encore (« lu » puis « doublon » dans le même
 * instant : on entend le doublon, pas un accord).
 *
 * Contraintes, toutes best-effort (jamais une erreur) :
 *  - l'autoplay : le contexte audio ne joue qu'après un GESTE — \`unlockSound()\`
 *    s'appelle sur un événement qui ACTIVE la page (\`SOUND_UNLOCK_EVENTS\` :
 *    au doigt, \`pointerdown\` n'en est pas un — la spec HTML ne le compte que
 *    pour la souris, WebKit veut \`touchend\`) ;
 *  - iOS : session audio « ambient » quand Safari l'expose (17+) — le bip se
 *    mêle à la musique de l'utilisateur au lieu de la couper, et suit
 *    l'interrupteur « silencieux » ;
 *  - hors rafale, \`suspendSound()\` rend le contexte au repos (batterie) ;
 *  - réglage « Bip », actif par défaut, en \`localStorage\` — on le coupe en
 *    médiathèque (même patron que les vibrations).
 */
export const SOUND_STORAGE_KEY = "scan-sound";

/**
 * Les événements qui donnent à la page son « activation utilisateur » (spec
 * HTML) : c'est là, et là seulement, qu'un contexte audio accepte de démarrer.
 */
export const SOUND_UNLOCK_EVENTS = ["pointerup", "touchend", "click", "keydown"] as const;

/** Un son : sa hauteur, son timbre, son départ et sa durée (ms) dans le signal. */
export type Tone = { frequency: number; wave: OscillatorType; startMs: number; durationMs: number };

/**
 * Les signaux, distincts à l'oreille : aigu bref, deux brefs plus bas, un plus
 * grave et plus long. L'erreur reste au-dessus de 300 Hz, en triangle : un
 * haut-parleur de téléphone rend mal les graves (review #429, S5).
 */
export const SOUND_PATTERNS: Record<HapticCue, readonly Tone[]> = {
  read: [{ frequency: 880, wave: "sine", startMs: 0, durationMs: 70 }],
  added: [],
  duplicate: [
    { frequency: 660, wave: "sine", startMs: 0, durationMs: 60 },
    { frequency: 660, wave: "sine", startMs: 120, durationMs: 60 },
  ],
  inbox: [],
  error: [{ frequency: 330, wave: "triangle", startMs: 0, durationMs: 260 }],
};

/** Discret : on scanne dans un salon, parfois une médiathèque. */
export const PEAK_GAIN = 0.08;
/** L'attaque et l'extinction douces évitent le « clic » d'un son coupé net ; entre les deux, un plateau. */
const ATTACK_SECONDS = 0.005;
const RELEASE_SECONDS = 0.03;
const SILENT_GAIN = 0.0001;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function isSoundEnabled(): boolean {
  return storage()?.getItem(SOUND_STORAGE_KEY) !== "off";
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    if (enabled) storage()?.removeItem(SOUND_STORAGE_KEY);
    else storage()?.setItem(SOUND_STORAGE_KEY, "off");
  } catch {
    // Stockage refusé : le réglage ne survit pas à la session, sans gravité.
  }
}

type AudioContextConstructor = new () => AudioContext;
/** L'API de session audio de Safari 17+ — absente des types DOM standard. */
type NavigatorWithAudioSession = Navigator & { audioSession?: { type: string } };

/** UN contexte pour la page : un navigateur en limite le nombre, et le réveiller suffit. */
let sharedContext: AudioContext | null = null;
/** Le volume du signal qui sonne encore — un nouveau signal l'éteint (comme \`vibrate\` remplace le motif). */
let currentVoice: GainNode | null = null;

function audioContext(): AudioContext | null {
  if (sharedContext) return sharedContext;
  if (typeof window === "undefined") return null;
  // Safari d'avant 14.1 ne connaît que le nom préfixé.
  const Constructor: AudioContextConstructor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Constructor) return null;
  try {
    // Se mêler au son de l'utilisateur, jamais le couper (Safari 17+) — certitude moyenne
    // sur le mode par défaut d'iOS : on ne le laisse pas décider.
    const session = (navigator as NavigatorWithAudioSession).audioSession;
    if (session) session.type = "ambient";
  } catch {
    // Session audio refusée : le défaut du navigateur, sans gravité.
  }
  try {
    sharedContext = new Constructor();
  } catch {
    return null;
  }
  return sharedContext;
}

/**
 * À appeler DANS un geste (\`SOUND_UNLOCK_EVENTS\`) : crée ou réveille le
 * contexte audio — hors geste, le navigateur le laisse suspendu. Sans effet si
 * le bip est coupé.
 */
export function unlockSound(): void {
  if (!isSoundEnabled()) return;
  const context = audioContext();
  if (context && context.state !== "running") void context.resume().catch(() => undefined);
}

/** La rafale se ferme : le contexte au repos (batterie), et plus aucun son d'une résolution encore en vol. */
export function suspendSound(): void {
  currentVoice = null;
  if (sharedContext && sharedContext.state === "running") void sharedContext.suspend().catch(() => undefined);
}

/** Joue le signal, si l'appareil sait, si le contexte est réveillé et si l'utilisateur veut. Rend vrai si un son est parti. */
export function beep(cue: HapticCue): boolean {
  const tones = SOUND_PATTERNS[cue];
  if (tones.length === 0 || !isSoundEnabled()) return false;
  const context = audioContext();
  // Pas encore réveillé par un geste : silence (jamais de file d'attente sonore qui partirait au tap suivant).
  if (!context || context.state !== "running") return false;
  try {
    const now = context.currentTime;
    // Le signal d'avant s'éteint en quelques millisecondes : « lu » puis « doublon »
    // dans le même instant donnent le doublon, pas un accord 880 + 660 Hz (review #429, S2).
    if (currentVoice) {
      currentVoice.gain.cancelScheduledValues(now);
      currentVoice.gain.setTargetAtTime(0, now, ATTACK_SECONDS);
    }
    const voice = context.createGain();
    voice.connect(context.destination);
    currentVoice = voice;
    let remaining = tones.length;
    for (const tone of tones) {
      const start = now + tone.startMs / 1000;
      const end = start + tone.durationMs / 1000;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = tone.wave;
      oscillator.frequency.setValueAtTime(tone.frequency, start);
      envelope.gain.setValueAtTime(SILENT_GAIN, start);
      envelope.gain.linearRampToValueAtTime(PEAK_GAIN, start + ATTACK_SECONDS);
      envelope.gain.setValueAtTime(PEAK_GAIN, Math.max(start + ATTACK_SECONDS, end - RELEASE_SECONDS));
      envelope.gain.exponentialRampToValueAtTime(SILENT_GAIN, end);
      oscillator.connect(envelope);
      envelope.connect(voice);
      // Les nœuds d'un son fini se détachent du graphe (review #429, N8).
      oscillator.onended = () => {
        oscillator.disconnect();
        envelope.disconnect();
        remaining -= 1;
        if (remaining === 0) {
          voice.disconnect();
          if (currentVoice === voice) currentVoice = null;
        }
      };
      oscillator.start(start);
      oscillator.stop(end);
    }
    return true;
  } catch {
    return false;
  }
}
