import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { YearReviewPick } from "@/lib/year-review/derive-year-review";
import { YearWorkPicker } from "./year-work-picker";

/**
 * L'élection de l'œuvre de l'année (#373) : une candidate est un bouton qui dit
 * son état (élue ou non) ; sans élue, l'invitation ; avec, son mot facultatif.
 */
const candidates: YearReviewPick[] = [
  { month: "2026-03", kind: "favorite", readingId: "r-monster", title: "Monster", coverUrl: null },
  { month: "2026-09", kind: "favorite", readingId: "r-frieren", title: "Frieren", coverUrl: null },
];
const render = (elected: Parameters<typeof YearWorkPicker>[0]["elected"]) =>
  renderToStaticMarkup(<YearWorkPicker candidates={candidates} elected={elected} onToggle={() => undefined} onSaveComment={() => undefined} />);

describe("YearWorkPicker (#373)", () => {
  it("sans élue : chaque coup de cœur s'élit d'un tap, l'invitation est dite", () => {
    const html = render(null);
    expect(html.match(/aria-pressed="false"/g)?.length).toBe(2);
    expect(html).toContain("« Monster », œuvre de l&#x27;année");
    expect(html).toContain("Touche un coup de cœur pour l&#x27;élire œuvre de l&#x27;année.");
    // La story ne tourne pas d'écran sous un tap d'élection.
    expect(html).toContain("data-no-tap");
  });

  it("avec une élue : elle est marquée, son libellé ne change pas (aria-pressed dit l'état), et son mot s'affiche", () => {
    const html = render({ readingId: "r-monster", comment: "Un choc", month: "2026-03", title: "Monster", coverUrl: null });
    expect(html.match(/aria-pressed="true"/g)?.length).toBe(1);
    // Le libellé d'un bouton bascule reste fixe (ARIA APG, review #423).
    expect(html).toContain("« Monster », œuvre de l&#x27;année");
    expect(html).not.toContain("Retirer");
    expect(html).toContain("👑 Œuvre de l&#x27;année");
    expect(html).toContain("« Un choc »");
    expect(html).toContain("Modifier le mot");
    expect(html).not.toContain("Touche un coup de cœur");
  });
});
