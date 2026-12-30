import { describe, expect, it } from "vitest";
import { planOwnershipRedeclaration } from "./redeclare-ownership-plan";

const NOW = "2026-12-27T12:00:00.000Z";

describe("planOwnershipRedeclaration — « je possède » sur une déclaration existante", () => {
  it("déclaration close, sans date : un nouvel épisode, rouvert et déclaré maintenant", () => {
    expect(planOwnershipRedeclaration({ owned_since: "2025-01-01", disposed_at: "2026-03-01" }, null, NOW)).toEqual({
      kind: "update",
      values: { owned_since: null, disposed_at: null, declared_at: NOW, reopened_after: "2026-03-01" },
    });
    // Une date au plus tard à la cession n'ouvre pas l'épisode courant : il reste sans date.
    expect(planOwnershipRedeclaration({ owned_since: null, disposed_at: "2026-03-01" }, "2026-03-01", NOW)).toEqual({
      kind: "update",
      values: { owned_since: "2026-03-01", disposed_at: null, declared_at: NOW, reopened_after: "2026-03-01" },
    });
  });

  it("déclaration close, datée après la cession : la date ouvre l'épisode, la déclaration de l'étagère close reste (review #424)", () => {
    expect(planOwnershipRedeclaration({ owned_since: null, disposed_at: "2026-03-01" }, "2026-12-01", NOW)).toEqual({
      kind: "update",
      values: { owned_since: "2026-12-01", disposed_at: null, reopened_after: "2026-03-01" },
    });
  });

  it("déclaration ouverte, rescannée sans date : rien ne bouge — la sortie de pile datée survit au rescan", () => {
    expect(planOwnershipRedeclaration({ owned_since: null, disposed_at: null }, null, NOW)).toEqual({ kind: "unchanged" });
    // …et une date d'acquisition connue n'est jamais effacée par un rescan sans date.
    expect(planOwnershipRedeclaration({ owned_since: "2025-05-01", disposed_at: null }, null, NOW)).toEqual({ kind: "unchanged" });
    expect(planOwnershipRedeclaration({ owned_since: "2025-05-01", disposed_at: null }, "2025-05-01", NOW)).toEqual({ kind: "unchanged" });
  });

  it("déclaration ouverte, nouvelle date d'acquisition : seule la date change, jamais la déclaration", () => {
    expect(planOwnershipRedeclaration({ owned_since: null, disposed_at: null }, "2025-05-01", NOW)).toEqual({
      kind: "update",
      values: { owned_since: "2025-05-01" },
    });
  });
});
