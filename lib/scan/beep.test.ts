import { afterEach, describe, expect, it, vi } from "vitest";

/** Une page neuve par test : le contexte audio et la voix en cours sont partagés au niveau du module. */
async function freshModule() {
  vi.resetModules();
  return import("./beep");
}
const SOUND_STORAGE_KEY = "scan-sound";

type FakeParam = { values: number[]; setValueAtTime: (value: number) => void; linearRampToValueAtTime: (value: number) => void; exponentialRampToValueAtTime: (value: number) => void; cancelScheduledValues: ReturnType<typeof vi.fn>; setTargetAtTime: ReturnType<typeof vi.fn> };

const fakeParam = (): FakeParam => {
  const values: number[] = [];
  return {
    values,
    setValueAtTime: (value) => void values.push(value),
    linearRampToValueAtTime: (value) => void values.push(value),
    exponentialRampToValueAtTime: (value) => void values.push(value),
    cancelScheduledValues: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
};

/** Un faux Web Audio qui note les sons programmés, les volumes et les voix. */
function fakeAudioContext(initialState: AudioContextState) {
  const scheduled: { frequency: number; wave: string; start: number; stop: number }[] = [];
  const gains: FakeParam[] = [];
  const context = {
    state: initialState,
    currentTime: 10,
    destination: {},
    // Comme un vrai navigateur : l'état change APRÈS la promesse, pas dans le même tick.
    resume: vi.fn(() => Promise.resolve().then(() => void (context.state = "running"))),
    suspend: vi.fn(() => Promise.resolve().then(() => void (context.state = "suspended"))),
    createGain: () => {
      const gain = fakeParam();
      gains.push(gain);
      return { gain, connect: vi.fn(), disconnect: vi.fn() };
    },
    createOscillator: () => {
      const tone = { frequency: 0, wave: "", start: 0, stop: 0 };
      const oscillator = {
        set type(value: string) {
          tone.wave = value;
        },
        frequency: { setValueAtTime: (value: number) => void (tone.frequency = value) },
        connect: vi.fn(),
        disconnect: vi.fn(),
        onended: null as null | (() => void),
        start: (at: number) => void (tone.start = at),
        stop: (at: number) => {
          tone.stop = at;
          scheduled.push(tone);
        },
      };
      return oscillator;
    },
  };
  return { context, scheduled, gains };
}

function stubBrowser(options: { audio?: ReturnType<typeof fakeAudioContext>; stored?: string | null; audioSession?: { type: string } }) {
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
  vi.stubGlobal("navigator", options.audioSession ? { audioSession: options.audioSession } : {});
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe("beep — le bip de la rafale (#138)", () => {
  it("joue le signal « lu » : un son aigu bref, programmé à l'instant", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep } = await freshModule();
    expect(beep("read")).toBe(true);
    expect(audio.scheduled).toHaveLength(1);
    expect(audio.scheduled[0]).toMatchObject({ frequency: 880, wave: "sine", start: 10 });
    expect(audio.scheduled[0].stop).toBeCloseTo(10.07);
  });

  it("le doublon : deux sons séparés ; l'erreur : grave, au-dessus de 300 Hz (haut-parleur de téléphone)", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep } = await freshModule();
    beep("duplicate");
    expect(audio.scheduled.map((tone) => tone.frequency)).toEqual([660, 660]);
    expect(audio.scheduled[1].start).toBeGreaterThan(audio.scheduled[0].stop);
    beep("error");
    expect(audio.scheduled[2].frequency).toBeGreaterThanOrEqual(300);
  });

  it("discret : aucun volume au-delà du plafond, extinction jusqu'au silence", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep, PEAK_GAIN } = await freshModule();
    beep("error");
    const envelopes = audio.gains.filter((gain) => gain.values.length > 0);
    expect(envelopes.length).toBeGreaterThan(0);
    for (const envelope of envelopes) {
      expect(Math.max(...envelope.values)).toBeLessThanOrEqual(PEAK_GAIN);
      expect(envelope.values.at(-1)).toBeLessThan(0.001);
    }
  });

  it("un signal remplace celui qui sonne : « lu » puis « doublon » dans le même instant (review #429, S2)", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep } = await freshModule();
    beep("read");
    const readVoice = audio.gains[0];
    beep("duplicate");
    expect(readVoice.cancelScheduledValues).toHaveBeenCalled();
    expect(readVoice.setTargetAtTime).toHaveBeenCalledWith(0, 10, expect.any(Number));
  });

  it("« ajouté » et « à compléter » restent silencieux : un son par livre, pas deux", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep } = await freshModule();
    expect(beep("added")).toBe(false);
    expect(beep("inbox")).toBe(false);
    expect(audio.scheduled).toEqual([]);
  });

  it("silence tant qu'aucun geste n'a réveillé le contexte — le geste le réveille, de façon asynchrone", async () => {
    const audio = fakeAudioContext("suspended");
    stubBrowser({ audio });
    const { beep, unlockSound } = await freshModule();
    expect(beep("read")).toBe(false);
    unlockSound();
    expect(audio.context.resume).toHaveBeenCalledTimes(1);
    // Le même tick que le geste : encore suspendu — pas de son en file qui partirait plus tard.
    expect(beep("read")).toBe(false);
    await audio.context.resume.mock.results[0].value;
    expect(beep("read")).toBe(true);
  });

  it("les événements de déblocage sont ceux qui activent la page — jamais pointerdown (review #429, B1)", async () => {
    stubBrowser({});
    const { SOUND_UNLOCK_EVENTS } = await freshModule();
    expect(SOUND_UNLOCK_EVENTS).toEqual(expect.arrayContaining(["touchend", "click"]));
    expect(SOUND_UNLOCK_EVENTS).not.toContain("pointerdown");
  });

  it("hors rafale, le contexte retourne au repos et ne sonne plus", async () => {
    const audio = fakeAudioContext("running");
    stubBrowser({ audio });
    const { beep, suspendSound } = await freshModule();
    beep("read");
    suspendSound();
    expect(audio.context.suspend).toHaveBeenCalledTimes(1);
    await audio.context.suspend.mock.results[0].value;
    expect(beep("error")).toBe(false);
  });

  it("iOS : la session audio se mêle au son de l'utilisateur (Safari 17+)", async () => {
    const audioSession = { type: "auto" };
    stubBrowser({ audio: fakeAudioContext("running"), audioSession });
    const { beep } = await freshModule();
    beep("read");
    expect(audioSession.type).toBe("ambient");
  });

  it("silence sans Web Audio, sans erreur", async () => {
    stubBrowser({});
    const { beep, unlockSound, suspendSound } = await freshModule();
    expect(beep("read")).toBe(false);
    expect(() => unlockSound()).not.toThrow();
    expect(() => suspendSound()).not.toThrow();
  });

  it("silence quand le bip est coupé — et le geste ne réveille rien", async () => {
    const audio = fakeAudioContext("suspended");
    stubBrowser({ audio, stored: "off" });
    const { beep, isSoundEnabled, unlockSound } = await freshModule();
    expect(isSoundEnabled()).toBe(false);
    unlockSound();
    expect(audio.context.resume).not.toHaveBeenCalled();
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

describe("scanFeedback — la vibration ET le bip (#332, #138)", () => {
  it("un signal part vers les deux, chacun selon son réglage", async () => {
    vi.resetModules();
    const vibrate = vi.fn();
    const beep = vi.fn();
    vi.doMock("./haptics", () => ({ vibrate }));
    vi.doMock("./beep", () => ({ beep }));
    const { scanFeedback } = await import("./feedback");
    scanFeedback("duplicate");
    expect(vibrate).toHaveBeenCalledWith("duplicate");
    expect(beep).toHaveBeenCalledWith("duplicate");
    vi.doUnmock("./haptics");
    vi.doUnmock("./beep");
  });
});
