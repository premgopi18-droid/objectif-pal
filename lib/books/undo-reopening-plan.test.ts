import { describe, expect, it } from "vitest";
import { planReopeningUndo } from "./undo-reopening-plan";

// Acheté en 2020, donné le 10/06/2025, racheté le 10/09/2026 : la porte a rouvert la ligne
// en gardant la cession comme frontière, et le jour de déclaration de l'étagère close.
const reopenedByRebuy = {
  owned_since: null,
  disposed_at: null,
  deleted_at: null,
  declared_at: "2024-01-01T12:00:00Z",
  reopened_after: "2025-06-10",
};

describe("planReopeningUndo — annuler le rachat qui avait rouvert une possession (review #424)", () => {
  it("le rachat annulé était la seule acquisition de l'épisode : la cession revient", () => {
    expect(planReopeningUndo(reopenedByRebuy, ["2020-01-01"], "2026-09-10")).toEqual({ disposedAt: "2025-06-10" });
  });

  it("un autre achat tient l'épisode courant : rien ne bouge", () => {
    expect(planReopeningUndo(reopenedByRebuy, ["2020-01-01", "2026-10-01"], "2026-09-10")).toBeNull();
  });

  it("l'achat annulé appartient à l'épisode clos (au plus tard à la frontière) : rien ne bouge", () => {
    expect(planReopeningUndo(reopenedByRebuy, ["2026-09-10"], "2020-01-01")).toBeNull();
    expect(planReopeningUndo(reopenedByRebuy, [], "2025-06-10")).toBeNull();
  });

  it("une date d'acquisition déclarée après la frontière tient l'épisode : rien ne bouge", () => {
    expect(planReopeningUndo({ ...reopenedByRebuy, owned_since: "2026-08-01" }, [], "2026-09-10")).toBeNull();
    // …une date d'avant la frontière, elle, est celle de l'épisode clos.
    expect(planReopeningUndo({ ...reopenedByRebuy, owned_since: "2020-01-01" }, [], "2026-09-10")).toEqual({ disposedAt: "2025-06-10" });
  });

  it("une réouverture par DÉCLARATION (jour de déclaration après la frontière) n'est pas défaite par un achat", () => {
    expect(planReopeningUndo({ ...reopenedByRebuy, declared_at: "2026-08-01T12:00:00Z" }, [], "2026-09-10")).toBeNull();
  });

  it("rien à défaire : possession jamais rouverte, close, supprimée, ou absente", () => {
    expect(planReopeningUndo({ ...reopenedByRebuy, reopened_after: null }, [], "2026-09-10")).toBeNull();
    expect(planReopeningUndo({ ...reopenedByRebuy, disposed_at: "2026-12-01" }, [], "2026-09-10")).toBeNull();
    expect(planReopeningUndo({ ...reopenedByRebuy, deleted_at: "2026-12-01T12:00:00Z" }, [], "2026-09-10")).toBeNull();
    expect(planReopeningUndo(null, [], "2026-09-10")).toBeNull();
  });
});
