import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useCurrentMonth, useDeviceToday, useToday } from "./use-device-today";

/**
 * Au rendu serveur (et donc à l'hydratation, même instantané), la date de
 * l'appareil est inconnue : les vues rendent le jour que la PAGE a calculé
 * (`renderedToday`) — la valeur exacte du serveur, jamais une horloge relue
 * côté client (#408, review #409).
 */
function Probe({ renderedToday }: { renderedToday: string }) {
  return (
    <>
      {String(useDeviceToday())}|{useToday(renderedToday)}|{useCurrentMonth(renderedToday)}
    </>
  );
}

describe("useCurrentMonth / useToday (#408) — au rendu serveur", () => {
  it("rendent le jour transmis par la page, pas l'horloge", () => {
    expect(renderToStaticMarkup(<Probe renderedToday="2027-01-01" />)).toBe("null|2027-01-01|2027-01");
  });
});
