"use client";

import { useEffect, useState } from "react";
import { isSoundEnabled, setSoundEnabled } from "@/lib/scan/beep";
import { isHapticsEnabled, setHapticsEnabled } from "@/lib/scan/haptics";

/**
 * Les réglages du retour non visuel de la rafale : « Vibrations » (#332,
 * item 8) et « Bip » (#138, aussi réglable dans la rafale même — c'est en
 * médiathèque qu'on le coupe). Lus en effet (le serveur ne connaît pas
 * localStorage — un état initial divergent casserait l'hydratation), défaut
 * actif. Chaque interrupteur n'apparaît que si l'appareil sait : sur iPhone,
 * `navigator.vibrate` n'existe pas, un interrupteur sans effet mentirait.
 */
export function ScanFeedbackSettings({ labelClassName }: { labelClassName: string }) {
  const [support, setSupport] = useState({ vibration: false, sound: false });
  const [hapticsOn, setHapticsOn] = useState(true);
  const [soundOn, setSoundOn] = useState(true);

  useEffect(() => {
    // Un seul re-rendu au montage, sur des faits que seul le navigateur connaît.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupport({
      vibration: typeof navigator !== "undefined" && typeof navigator.vibrate === "function",
      sound: typeof window !== "undefined" && ("AudioContext" in window || "webkitAudioContext" in window),
    });
    setHapticsOn(isHapticsEnabled());
    setSoundOn(isSoundEnabled());
  }, []);

  if (!support.vibration && !support.sound) return null;

  return (
    <section className="flex flex-col gap-3">
      <h2 className={labelClassName}>Scan</h2>
      {support.vibration && (
        <SettingSwitch
          title="Vibrations en rafale"
          hint="Une secousse à chaque livre lu, une autre selon ce qu'il devient."
          checked={hapticsOn}
          onChange={(checked) => {
            setHapticsOn(checked);
            setHapticsEnabled(checked);
          }}
        />
      )}
      {support.sound && (
        <SettingSwitch
          title="Bip en rafale"
          hint="Un bip à chaque livre lu, un double sur un doublon — se règle aussi dans la rafale."
          checked={soundOn}
          onChange={(checked) => {
            setSoundOn(checked);
            setSoundEnabled(checked);
          }}
        />
      )}
    </section>
  );
}

function SettingSwitch({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-4 rounded-xl border border-line bg-card2 px-4 py-3">
      <span className="text-sm text-ink">
        <span className="font-bold">{title}</span>
        <span className="block text-xs text-ink3">{hint}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 shrink-0 accent-cyan"
      />
    </label>
  );
}
