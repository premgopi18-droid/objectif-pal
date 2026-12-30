import { beep } from "@/lib/scan/beep";
import { vibrate, type HapticCue } from "@/lib/scan/haptics";

/**
 * Le retour non visuel de la rafale (#332 item 8, #138) : la vibration là où
 * l'appareil sait (Android), le bip partout où le son passe (iPhone compris).
 * Les deux réglages sont indépendants ; chacun se tait sans erreur.
 */
export function scanFeedback(cue: HapticCue): void {
  vibrate(cue);
  beep(cue);
}
