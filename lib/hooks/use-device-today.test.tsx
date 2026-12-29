import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCurrentMonth, useDeviceToday, useToday } from "./use-device-today";

/**
 * Au rendu serveur (et donc à l'hydratation, même instantané), la date de
 * l'appareil est inconnue : le Bilan, la PAL et les Stats rendent au fuseau
 * de l'app — jamais à l'horloge UTC du serveur (#408).
 */
function Probe() {
  return (
    <>
      {String(useDeviceToday())}|{useToday()}|{useCurrentMonth()}
    </>
  );
}

describe("useCurrentMonth / useToday (#408) — au rendu serveur", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("le 1ᵉʳ janvier à 00 h 30 à Paris : 2027, alors que l'horloge UTC dit le 31 décembre", () => {
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
    expect(renderToStaticMarkup(<Probe />)).toBe("null|2027-01-01|2027-01");
  });
});
