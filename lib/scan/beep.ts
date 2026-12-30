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
 * une capture dans la boîte n'est pas un échec.
 *
 * Contraintes, toutes best-effort (jamais une erreur) :
 *  - l'autoplay : le contexte audio ne joue qu'après un GESTE — `unlockSound()`
 *    s'appelle dans un tap (l'entrée en rafale, puis chaque tap de la rafale,
 *    qui le réveille aussi après une mise en arrière-plan sur iOS) ;
 *  - l'interrupteur « silencieux » de l'iPhone coupe le Web Audio : rien à faire ;
 *  - réglage « Bip » de la rafale, actif par défaut, en `localStorage` — on le
 *    coupe en médiathèque (même patron que les vibrations).
 */
export const SOUND_STORAGE_KEY = "scan-sound";

/** Un son : sa hauteur, son départ et sa durée (ms) dans le signal. */
export type Tone = { frequency: number; startMs: number; durationMs: number };

/** Les signaux, distincts à l'oreille : aigu bref, deux brefs plus bas, un grave long. */
export const SOUND_PATTERNS: Record<HapticCue, readonly Tone[]> = {
  read: [{ frequency: 880, startMs: 0, durationMs: 60 }],
  added: [],
  duplicate: [
    { frequency: 660, startMs: 0, durationMs: 45 },
    { frequency: 660, startMs: 100, durationMs: 45 },
  ],
  inbox: [],
  error: [{ frequency: 220, startMs: 0, durationMs: 240 }],
};

/** Discret : on scanne dans un salon, parfois une médiathèque. */
const PEAK_GAIN = 0.08;
/** L'attaque et l'extinction douces évitent le « clic » d'un son coupé net. */
const ATTACK_SECONDS = 0.005;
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

/** UN contexte pour la page : un navigateur en limite le nombre, et le réveiller suffit. */
let sharedContext: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (sharedContext) return sharedContext;
  if (typeof window === "undefined") return null;
  // Safari d'avant 14.1 ne connaît que le nom préfixé.
  const Constructor: AudioContextConstructor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextConstructor }).webkitAudioContext;
  if (!Constructor) return null;
  try {
    sharedContext = new Constructor();
  } catch {
    return null;
  }
  return sharedContext;
}

/**
 * À appeler DANS un geste (tap) : crée ou réveille le contexte audio — hors
 * geste, le navigateur le laisse suspendu. Sans effet si le bip est coupé.
 */
export function unlockSound(): void {
  if (!isSoundEnabled()) return;
  const context = audioContext();
  if (context && context.state !== "running") void context.resume().catch(() => undefined);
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
    for (const tone of tones) {
      const start = now + tone.startMs / 1000;
      const end = start + tone.durationMs / 1000;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(tone.frequency, start);
      gain.gain.setValueAtTime(SILENT_GAIN, start);
      gain.gain.linearRampToValueAtTime(PEAK_GAIN, start + ATTACK_SECONDS);
      gain.gain.exponentialRampToValueAtTime(SILENT_GAIN, end);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(end);
    }
    return true;
  } catch {
    return false;
  }
}
