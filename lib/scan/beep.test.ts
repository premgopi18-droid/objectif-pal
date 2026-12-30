import { afterEach, describe, expect, it, vi } from "vitest";

/** Une page neuve par test : le contexte audio est partagé au niveau du module. */
async function freshModule() {
  vi.resetModules();
  return import("./beep");
}
const SOUND_STORAGE_KEY = "scan-sound";

/** Un faux Web Audio qui note les sons programmés (fréquence, départ, fin). */
function fakeAudioContext(initialState: AudioContextState) {
  const scheduled: { frequency: number; start: number; stop: number }[] = [];
  const resume = vi.fn(async () => {
    context.state = "running";
  });
  const context = {
    state: initialState,
    currentTime: 10,
    destination: {},
    resume,
    createGain: () => ({
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }),
    createOscillator: () => {
      const tone = { frequency: 0, start: 0, stop: 0 };
      return {
        type: "sine",
        frequency: { setValueAtTime: (value: number) => void (tone.frequency = value) },
        connect: vi.fn(),
        start: (at: number) => void (tone.start = at),
        stop: (at: number) => {
          tone.stop = at;
          scheduled.push(tone);
        },
      };
    },
  };
  return { context, scheduled, resume };
}

function stubBrowser(options: { audio?: ReturnType<typeof fakeAudioContext>; stored?: string | null }) {
  const store = new Map<string, string>();
  if (options.stored) store.set(SOUND_STORAGE_KEY, options.stored);
  const audio = options.audio;
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
    ...(audio
      ? {
          AudioContext: function AudioContext() {
            return audio.context;
          },
        }
      : {}),
  });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe("beep — le bip de la rafale (#138)", () => {
  it("joue le signal « lu » : un son aigu bref, programmé à l'instant", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep } = await freshModule();
    expect(beep("read")).toBe(true);
    expect(audio.scheduled).toEqual([{ frequency: 880, start: 10, stop: 10.06 }]);
  });

  it("le doublon : deux sons, distincts du « lu »", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep } = await freshModule();
    beep("duplicate");
    expect(audio.scheduled.map((tone) => tone.frequency)).toEqual([660, 660]);
    expect(audio.scheduled[1].start).toBeGreaterThan(audio.scheduled[0].stop);
  });

  it("« ajouté » et « à compléter » restent silencieux : un son par livre, pas deux", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep, SOUND_PATTERNS } = await freshModule();
    expect(beep("added")).toBe(false);
    expect(beep("inbox")).toBe(false);
    expect(audio.scheduled).toEqual([]);
    expect(SOUND_PATTERNS.error.length).toBeGreaterThan(0);
  });

  it("silence tant qu'aucun geste n'a réveillé le contexte — et le tap le réveille", async () => {
    const audio = fakeAudioContext("suspended");
    stubBrowser({ audio });
    const { beep, unlockSound } = await freshModule();
    expect(beep("read")).toBe(false);
    unlockSound();
    expect(audio.resume).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(beep("read")).toBe(true);
  });

  it("silence sans Web Audio, sans erreur", async () => {
    stubBrowser({});
    const { beep, unlockSound } = await freshModule();
    expect(beep("read")).toBe(false);
    expect(() => unlockSound()).not.toThrow();
  });

  it("silence quand le bip est coupé — et le tap ne réveille rien", async () => {
    const audio = fakeAudioContext("suspended");
    stubBrowser({ audio, stored: "off" });
    const { beep, isSoundEnabled, unlockSound } = await freshModule();
    expect(isSoundEnabled()).toBe(false);
    unlockSound();
    expect(audio.resume).not.toHaveBeenCalled();
    expect(beep("error")).toBe(false);
  });

  it("le réglage : actif par défaut, coupé puis rétabli", async () => {
    const store = stubBrowser({});
    const { isSoundEnabled, setSoundEnabled } = await freshModule();
    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(store.get(SOUND_STORAGE_KEY)).toBe("off");
    setSoundEnabled(true);
    expect(store.has(SOUND_STORAGE_KEY)).toBe(false);
  });
});
