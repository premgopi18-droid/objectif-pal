import { describe, expect, it } from "vitest";
import { bookToMovement, derivePal, type PalBookRecord } from "./derive-pal";

/**
 * La pile doit raconter la MÊME histoire que le bilan (specs §4.5) : chaque
 * règle de pile a son test, y compris le rachat d'un déjà-lu (§3.3) et la
 * relecture qui ne re-vide rien (décision du 14/07/2026). Les fabriques
 * gardent les cas lisibles : un test = une situation de lecteur.
 */

let bookCounter = 0;
let purchaseCounter = 0;

function book(overrides: Partial<PalBookRecord> = {}): PalBookRecord {
  bookCounter += 1;
  return {
    id: `book-${bookCounter}`,
    title: `Livre ${bookCounter}`,
    series_name: null,
    issue_number: null,
    category: "bd",
    cover_url: null,
    deleted_at: null,
    purchases: [],
    readings: [],
    ...overrides,
  };
}

function bought(purchasedAt: string) {
  purchaseCounter += 1;
  return { id: `purchase-${purchaseCounter}`, purchased_at: purchasedAt, deleted_at: null };
}

function finished(finishedAt: string, overrides: Partial<NonNullable<PalBookRecord["readings"]>[number]> = {}) {
  return { status: "finished" as const, started_at: null, finished_at: finishedAt, deleted_at: null, ...overrides };
}

function inProgress() {
  return { status: "reading" as const, started_at: null, finished_at: null, deleted_at: null };
}

let ownershipCounter = 0;

/** « Je possède » (#101) — sans date par défaut : l'étagère d'avant l'app. */
function owns(
  overrides: {
    ownedSince?: string | null;
    disposedAt?: string | null;
    deletedAt?: string | null;
    declaredAt?: string;
    reopenedAfter?: string | null;
  } = {},
) {
  ownershipCounter += 1;
  return {
    id: `ownership-${ownershipCounter}`,
    owned_since: overrides.ownedSince ?? null,
    disposed_at: overrides.disposedAt ?? null,
    deleted_at: overrides.deletedAt ?? null,
    declared_at: overrides.declaredAt ?? "2024-01-01T12:00:00Z", // l'étagère déclarée il y a longtemps (#378)
    reopened_after: overrides.reopenedAfter ?? null,
  };
}

/** « Je l'ai déjà lu », sans savoir quand (#101). */
function finishedUndated() {
  return { status: "finished" as const, started_at: null, finished_at: null, deleted_at: null };
}

describe("les cas nominaux", () => {
  it("un achat sans lecture : le livre est dans la pile, une entrée, aucune sortie", () => {
    const purchase = bought("2026-07-03");
    const result = derivePal([book({ purchases: [purchase] })]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].enteredAt).toBe("2026-07-03");
    // L'entrée porte l'id de l'achat d'entrée — celui qu'annule « je ne l'ai pas acheté ».
    expect(result.entries[0].entrySource).toEqual({ kind: "purchase", purchaseId: purchase.id });
    expect(result.entryDates).toEqual(["2026-07-03"]);
    expect(result.exitDates).toEqual([]);
  });

  it("acheté puis lu : le livre sort de la pile — une entrée, une sortie", () => {
    const result = derivePal([
      book({ purchases: [bought("2026-07-03")], readings: [finished("2026-07-20")] }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-07-03"]);
    expect(result.exitDates).toEqual(["2026-07-20"]);
  });

  it("une lecture sans achat (emprunt) : jamais dans la PAL, ni entrée ni sortie", () => {
    // Le piège des deux dénominateurs (§4.5) : compter cette fin comme une
    // sortie ferait dire à la courbe qu'on vide une pile qui n'a pas bougé.
    const result = derivePal([book({ readings: [finished("2026-07-10")] })]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual([]);
    expect(result.exitDates).toEqual([]);
  });

  it("un achat avec une lecture en cours reste dans la pile, marqué en cours", () => {
    const result = derivePal([book({ purchases: [bought("2026-07-03")], readings: [inProgress()] })]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].isInProgress).toBe(true);
  });
});

describe("le rachat d'un livre déjà lu (§3.3 — le cas de l'audit)", () => {
  it("fini en juin (emprunt), racheté en juillet : juillet affiche 0 entrée · 0 sortie", () => {
    const result = derivePal([
      book({ purchases: [bought("2026-07-05")], readings: [finished("2026-06-12")] }),
    ]);
    // Pas d'entrée : le livre était déjà lu, il ne fait pas grossir la pile.
    expect(result.entryDates).toEqual([]);
    // Pas de sortie : une fin antérieure à toute entrée ne vide rien.
    expect(result.exitDates).toEqual([]);
    // Et il ne s'affiche pas dans la pile : il n'y est jamais entré.
    expect(result.entries).toEqual([]);
  });

  it("fini le jour même de l'achat : c'est un rachat de déjà-lu, pas une entrée", () => {
    const result = derivePal([
      book({ purchases: [bought("2026-07-05")], readings: [finished("2026-07-05")] }),
    ]);
    expect(result.entryDates).toEqual([]);
    expect(result.exitDates).toEqual([]);
  });
});

describe("la relecture — une seule sortie par livre (décision du 14/07/2026)", () => {
  it("acheté, lu, relu : deux fins mais UNE sortie, la première", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-05-01")],
        readings: [finished("2026-05-10"), finished("2026-07-02")],
      }),
    ]);
    expect(result.exitDates).toEqual(["2026-05-10"]);
  });
});

describe("les achats multiples du même livre", () => {
  it("deux exemplaires achetés sans lecture : UNE entrée, un seul livre dans la pile", () => {
    // La pile compte des livres à lire, pas des exemplaires (review #22) :
    // le solde du mois doit dire la même chose que la liste en dessous.
    const later = bought("2026-07-08");
    const earlier = bought("2026-07-02");
    const result = derivePal([book({ purchases: [later, earlier] })]);
    expect(result.entryDates).toEqual(["2026-07-02"]);
    expect(result.entries).toHaveLength(1);
    // Le plus ancien achat date l'entrée dans la pile — et c'est son id qui remonte.
    expect(result.entries[0].enteredAt).toBe("2026-07-02");
    expect(result.entries[0].entrySource).toEqual({ kind: "purchase", purchaseId: earlier.id });
  });

  it("deux exemplaires puis une lecture : 1 entrée · 1 sortie — solde nul, comme le bilan (§3.3)", () => {
    // Le cas de la review #22 : compter les entrées par ACHAT donnerait
    // « 2 entrées · 1 sortie », un +1 fantôme que ni la pile affichée (le
    // livre en est sorti) ni le bilan (une lecture annule les deux malus)
    // ne racontent.
    const result = derivePal([
      book({
        purchases: [bought("2026-07-02"), bought("2026-07-08")],
        readings: [finished("2026-07-20")],
      }),
    ]);
    expect(result.entryDates).toEqual(["2026-07-02"]);
    expect(result.exitDates).toEqual(["2026-07-20"]);
    expect(result.entries).toEqual([]);
  });

  it("acheté, lu, puis racheté : la première entrée sort, le rachat n'entre pas", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-06-01"), bought("2026-07-15")],
        readings: [finished("2026-06-20")],
      }),
    ]);
    expect(result.entryDates).toEqual(["2026-06-01"]);
    expect(result.exitDates).toEqual(["2026-06-20"]);
    expect(result.entries).toEqual([]);
  });
});

describe("la suppression douce", () => {
  it("un livre soft-deleted est exclu, achats compris", () => {
    const result = derivePal([book({ deleted_at: "2026-07-01T10:00:00Z", purchases: [bought("2026-06-15")] })]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual([]);
  });

  it("un achat soft-deleted ne compte ni comme possession ni comme entrée", () => {
    const result = derivePal([
      book({ purchases: [{ id: "purchase-deleted", purchased_at: "2026-07-03", deleted_at: "2026-07-04T09:00:00Z" }] }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual([]);
  });

  it("une lecture soft-deleted ne sort pas le livre de la pile", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-07-03")],
        readings: [finished("2026-07-10", { deleted_at: "2026-07-11T08:00:00Z" })],
      }),
    ]);
    expect(result.entries).toHaveLength(1);
    expect(result.exitDates).toEqual([]);
  });
});

describe("l'ordre d'affichage", () => {
  it("la pile est triée du plus ancien achat au plus récent", () => {
    const result = derivePal([
      book({ purchases: [bought("2026-07-10")] }),
      book({ purchases: [bought("2026-06-02")] }),
    ]);
    expect(result.entries.map((entry) => entry.enteredAt)).toEqual(["2026-06-02", "2026-07-10"]);
  });
});

describe("« je possède » — la possession sans achat (#101)", () => {
  it("possédé sans date : dans la pile, en STOCK, sans jamais toucher les flux", () => {
    // Le cœur du ticket : scanner son étagère un samedi ne doit pas afficher
    // 80 entrées ce mois-là. Le livre compte, sa date non — elle n'existe pas.
    const ownership = owns();
    const result = derivePal([book({ ownerships: [ownership] })]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].enteredAt).toBeNull();
    expect(result.entries[0].entrySource).toEqual({ kind: "ownership", ownershipId: ownership.id });
    // Aucun mouvement DATÉ : les flux du mois restent vierges.
    expect(result.entryDates).toEqual([]);
    expect(result.undatedEntryCount).toBe(1);
  });

  it("possédé AVEC une date : entrée datée normale, comme un achat", () => {
    const result = derivePal([book({ ownerships: [owns({ ownedSince: "2024-03-15" })] })]);
    expect(result.entryDates).toEqual(["2024-03-15"]);
    expect(result.undatedEntryCount).toBe(0);
    expect(result.entries[0].enteredAt).toBe("2024-03-15");
  });

  it("possédé ET déjà lu sans date : hors pile, et AUCUN mouvement daté", () => {
    // Le geste de la rafale (interrupteur « déjà lu ») : le livre rejoint la
    // bibliothèque sans jamais avoir été une pile à lire. Le compter en entrée
    // puis en sortie datée ferait plonger la courbe dans un mois au hasard.
    const result = derivePal([book({ ownerships: [owns()], readings: [finishedUndated()] })]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual([]);
    expect(result.exitDates).toEqual([]);
    expect(result.undatedEntryCount).toBe(0);
    expect(result.undatedExitCount).toBe(0);
  });

  it("possédé sans date, lu APRÈS sa déclaration : il attendait dans la pile — entrée au stock, sortie lue datée (#378)", () => {
    // Avant #378 : « jamais entré », et la lecture de l'étagère ne comptait
    // nulle part. L'entrée reste sans date — le stock, jamais un flux — et la
    // sortie est une lecture, comptée dans son mois.
    const result = derivePal([book({ ownerships: [owns()], readings: [finished("2025-02-10")] })]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual([]);
    expect(result.undatedEntryCount).toBe(1);
    expect(result.exitDates).toEqual(["2025-02-10"]);
  });

  it("possédé sans date, déjà lu au jour de sa déclaration : jamais entré (§3.3)", () => {
    const declaredSameDay = { ...owns(), declared_at: "2025-02-10T12:00:00Z" };
    const result = derivePal([book({ ownerships: [declaredSameDay], readings: [finished("2025-02-10")] })]);
    expect(result).toMatchObject({ entries: [], entryDates: [], exitDates: [], undatedEntryCount: 0 });
  });

  it("acheté puis « déjà lu » sans date : entrée datée, sortie NON datée", () => {
    const result = derivePal([
      book({ purchases: [bought("2026-07-03")], readings: [finishedUndated()] }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-07-03"]);
    expect(result.exitDates).toEqual([]);
    expect(result.undatedExitCount).toBe(1);
  });

  it("une possession supprimée (soft delete) ne possède plus rien", () => {
    const result = derivePal([book({ ownerships: [owns({ deletedAt: "2026-07-19T10:00:00Z" })] })]);
    expect(result.entries).toEqual([]);
    expect(result.undatedEntryCount).toBe(0);
  });
});

describe("« je ne le possède plus » — la sortie de possession (#101)", () => {
  it("possédé puis donné : sorti du STOCK à la date du don, jamais du flux (#142)", () => {
    // La cession fait maigrir la pile et la courbe (physique de l'étagère),
    // mais la tuile du mois ne raconte que le jeu : acheté vs LU.
    const result = derivePal([
      book({ ownerships: [owns({ ownedSince: "2026-05-01", disposedAt: "2026-07-12" })] }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-05-01"]);
    expect(result.exitDates).toEqual([]);
    expect(result.disposalExitDates).toEqual(["2026-07-12"]);
  });

  it("acheté puis revendu sans l'avoir lu : la possession déclarée fait autorité", () => {
    // La ligne d'ownership est créée par le geste « je ne le possède plus » sur
    // un livre acheté : l'achat n'est JAMAIS touché (son malus reste acquis).
    const result = derivePal([
      book({ purchases: [bought("2026-06-02")], ownerships: [owns({ disposedAt: "2026-07-12" })] }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-06-02"]);
    expect(result.exitDates).toEqual([]);
    expect(result.disposalExitDates).toEqual(["2026-07-12"]);
  });

  it("lu PUIS donné : c'est la lecture qui a vidé la pile, pas le don", () => {
    // Dater la sortie au don placerait le mouvement dans le mauvais mois.
    const result = derivePal([
      book({
        purchases: [bought("2026-05-01")],
        readings: [finished("2026-05-20")],
        ownerships: [owns({ disposedAt: "2026-07-12" })],
      }),
    ]);
    expect(result.exitDates).toEqual(["2026-05-20"]);
  });

  it("possédé sans date puis donné : entrée inconnue, cession datée hors flux (#142)", () => {
    const result = derivePal([book({ ownerships: [owns({ disposedAt: "2026-07-12" })] })]);
    expect(result.entries).toEqual([]);
    expect(result.undatedEntryCount).toBe(1);
    expect(result.exitDates).toEqual([]);
    expect(result.disposalExitDates).toEqual(["2026-07-12"]);
  });
});

describe("le rachat d'un livre cédé (#117) — la cession ne condamne pas le livre", () => {
  // Avant le fix, la sortie de possession primait sur tout : un livre cédé non
  // lu puis racheté était « sorti avant d'être entré » — absent d'une pile où
  // il est physiquement. Une acquisition datée à/depuis la cession ROUVRE la
  // pile. Les portes d'écriture rouvrent d'ailleurs la possession au rachat
  // (`recordOwnership` et `recordPurchase`) : ceci est le filet dérivé, pour
  // les faits qui n'y seraient pas passés.

  it("l'étagère d'avant cédée, puis rachetée : de retour en pile, entrée au rachat", () => {
    const result = derivePal([
      book({
        ownerships: [owns({ disposedAt: "2026-07-20" })],
        purchases: [bought("2027-01-10")],
      }),
    ]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].enteredAt).toBe("2027-01-10");
    // UN mouvement par livre : c'est l'épisode COURANT qui l'emporte — la
    // paire historique entrée/sortie (qui s'annulait dans le solde) ne compte
    // plus dans les flux.
    expect(result.entryDates).toEqual(["2027-01-10"]);
    expect(result.exitDates).toEqual([]);
  });

  it("acheté, revendu non lu, racheté : de retour en pile", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-06-01"), bought("2027-01-10")],
        ownerships: [owns({ disposedAt: "2026-07-20" })],
      }),
    ]);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].enteredAt).toBe("2027-01-10");
  });

  it("un achat le jour même de la cession n'est PAS un rachat : la cession suit l'acquisition (#162)", () => {
    // On ne cède que ce qu'on possède : à date égale, l'achat a PRÉCÉDÉ la
    // cession — c'est « acheté puis retiré le même jour ». Le vrai rachat du
    // jour même passe par les portes d'écriture, qui rouvrent la ligne
    // (`disposed_at` remis à null) : il n'atteint jamais ce filet.
    const result = derivePal([
      book({
        ownerships: [owns({ ownedSince: "2026-05-01", disposedAt: "2026-07-20" })],
        purchases: [bought("2026-07-20")],
      }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-05-01"]);
    expect(result.disposalExitDates).toEqual(["2026-07-20"]);
  });
});

describe("acquis et retiré le même jour (#162 — le bug Monster, vu en prod)", () => {
  // Le scénario réel : « je possède » (ou un achat) le matin, « Retirer de ma
  // bibliothèque » l'après-midi. Avant le fix, le filet du rachat (#117) lisait
  // l'acquisition du jour comme un rachat À la cession : le livre restait en
  // pile et à l'inventaire (Biblio, scan « déjà dans ta bibliothèque »),
  // pendant que le geste « Retirer » voyait la ligne close et répondait
  // « pas dans ta bibliothèque ». Coincé des deux côtés.

  it("« je possède » puis « retirer » le même jour : sorti de la pile, par cession", () => {
    const result = derivePal([
      book({ ownerships: [owns({ ownedSince: "2026-07-24", disposedAt: "2026-07-24" })] }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-07-24"]);
    expect(result.exitDates).toEqual([]); // pas une lecture : rien pour le flux du mois
    expect(result.disposalExitDates).toEqual(["2026-07-24"]);
  });

  it("le cas prod exact : possédé, lecture abandonnée, retiré le même jour — sorti", () => {
    // L'abandon n'est pas une fin (§4.6) : il ne doit ni sortir le livre ni
    // empêcher la cession de le sortir.
    const result = derivePal([
      book({
        ownerships: [owns({ ownedSince: "2026-07-24", disposedAt: "2026-07-24" })],
        readings: [{ status: "abandoned", started_at: null, finished_at: null, deleted_at: null }],
      }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.disposalExitDates).toEqual(["2026-07-24"]);
  });

  it("acheté puis retiré le même jour : sorti de la pile, l'achat reste l'entrée", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-07-24")],
        ownerships: [owns({ disposedAt: "2026-07-24" })],
      }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-07-24"]);
    expect(result.disposalExitDates).toEqual(["2026-07-24"]);
  });

  it("le rachat STRICTEMENT postérieur à la cession rouvre toujours la pile (#117 préservé)", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-07-24")],
        ownerships: [owns({ disposedAt: "2026-07-24" })],
        // Racheté le lendemain sans passer par les portes : le filet le voit.
      }),
      book({
        purchases: [bought("2026-07-24"), bought("2026-07-25")],
        ownerships: [owns({ disposedAt: "2026-07-24" })],
      }),
    ]);
    // Le premier reste sorti, le second est de retour en pile, entré au rachat.
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].enteredAt).toBe("2026-07-25");
    // Le premier livre est bien SORTI par cession (pas absent pour une autre
    // raison) : sa sortie datée est au stock, le second n'en a pas.
    expect(result.disposalExitDates).toEqual(["2026-07-24"]);
  });

  it("lu, cédé, puis racheté : toujours pas d'entrée — racheter un déjà-lu ne remplit pas la pile (§3.3)", () => {
    const result = derivePal([
      book({
        purchases: [bought("2026-05-01"), bought("2027-01-10")],
        readings: [finished("2026-05-20")],
        ownerships: [owns({ disposedAt: "2026-07-12" })],
      }),
    ]);
    expect(result.entries).toEqual([]);
    // L'histoire simple reste racontée : entré à l'achat, sorti par la lecture.
    expect(result.exitDates).toEqual(["2026-05-20"]);
  });
});

/**
 * La frontière d'épisode (#413) : une possession ROUVERTE (rachat, « possédé,
 * déjà lu », redéclaration) garde la cession qu'elle referme. Les acquisitions
 * au plus tard ce jour-là sont celles de l'épisode clos.
 */
describe("la possession rouverte et sa frontière d'épisode (#413)", () => {
  // Le scénario du ticket : acheté en 2020, jamais lu, donné le 10/06/2025,
  // emprunté et lu le 15/03/2026, racheté le 10/09/2026.
  const ticketBook = (ownership: ReturnType<typeof owns>) =>
    book({
      purchases: [bought("2020-01-01"), bought("2026-09-10")],
      readings: [finished("2026-03-15")],
      ownerships: [ownership],
    });

  it("racheté après un emprunt lu : rien en 2026 — la lecture d'emprunt n'est pas une sortie, la cession reste", () => {
    // Le rachat garde le jour de déclaration (review #424) : seule la frontière s'ajoute.
    const result = derivePal([ticketBook(owns({ reopenedAfter: "2025-06-10" }))]);
    // Possédé aujourd'hui, déjà lu : hors pile.
    expect(result.entries).toEqual([]);
    // L'épisode clos se raconte tel quel : entré en 2020, sorti par la cession de 2025.
    expect(result.entryDates).toEqual(["2020-01-01"]);
    expect(result.exitDates).toEqual([]);
    expect(result.disposalExitDates).toEqual(["2025-06-10"]);
  });

  it("le filet (réouverture échouée, cession encore là) raconte la MÊME histoire", () => {
    const nominal = derivePal([ticketBook(owns({ reopenedAfter: "2025-06-10" }))]);
    const failed = derivePal([ticketBook(owns({ disposedAt: "2025-06-10" }))]);
    const { entries, ...flows } = nominal;
    const { entries: failedEntries, ...failedFlows } = failed;
    expect(failedEntries).toEqual(entries);
    expect(failedFlows).toEqual(flows);
  });

  it("racheté NON lu : entrée au rachat, comme avant — les achats d'avant la cession ne comptent plus", () => {
    const result = derivePal([
      book({
        purchases: [bought("2020-01-01"), bought("2026-09-10")],
        ownerships: [owns({ reopenedAfter: "2025-06-10" })],
      }),
    ]);
    expect(result.entries.map((entry) => entry.enteredAt)).toEqual(["2026-09-10"]);
    expect(result.entryDates).toEqual(["2026-09-10"]);
    expect(result.disposalExitDates).toEqual([]);
  });

  it("racheté non lu, puis lu : sortie à la lecture d'après le rachat", () => {
    const result = derivePal([
      book({
        purchases: [bought("2020-01-01"), bought("2026-09-10")],
        readings: [finished("2026-11-02")],
        ownerships: [owns({ ownedSince: "2020-01-01", reopenedAfter: "2025-06-10" })],
      }),
    ]);
    expect(result.entryDates).toEqual(["2026-09-10"]);
    expect(result.exitDates).toEqual(["2026-11-02"]);
  });

  it("« possédé, déjà lu » après une cession (owned_since remis à null) : l'épisode clos reste, rien au jour de la réouverture", () => {
    const result = derivePal([
      book({
        purchases: [bought("2020-01-01")],
        readings: [finished("2026-03-15")],
        ownerships: [owns({ reopenedAfter: "2025-06-10", declaredAt: "2026-09-10T10:00:00Z" })],
      }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2020-01-01"]);
    expect(result.exitDates).toEqual([]);
    expect(result.disposalExitDates).toEqual(["2025-06-10"]);
  });

  it("redéclaré « je possède » sans date, pas lu : de retour en pile, au stock (entrée sans date)", () => {
    const result = derivePal([
      book({
        purchases: [bought("2020-01-01")],
        ownerships: [owns({ reopenedAfter: "2025-06-10", declaredAt: "2026-09-10T10:00:00Z" })],
      }),
    ]);
    expect(result.entries.map((entry) => entry.enteredAt)).toEqual([null]);
    expect(result.entryDates).toEqual([]);
    expect(result.undatedEntryCount).toBe(1);
  });

  it("racheté le jour même de la cession : la frontière l'emporte à date égale, le rachat entre au stock", () => {
    // La porte sait que l'achat suit la cession, la frontière (une date) ne le dit pas :
    // le livre est bien en pile, son entrée sans date (cas rare, assumé — specs §4.13).
    const result = derivePal([
      book({
        purchases: [bought("2020-01-01"), bought("2026-09-10")],
        ownerships: [owns({ reopenedAfter: "2026-09-10" })],
      }),
    ]);
    expect(result.entries.map((entry) => entry.enteredAt)).toEqual([null]);
    expect(result.entryDates).toEqual([]);
  });

  it("rouverte puis cédée de nouveau : l'épisode courant entre au rachat et sort à la nouvelle cession", () => {
    const result = derivePal([
      book({
        purchases: [bought("2020-01-01"), bought("2026-09-10")],
        ownerships: [owns({ reopenedAfter: "2025-06-10", disposedAt: "2026-12-01" })],
      }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2026-09-10"]);
    expect(result.disposalExitDates).toEqual(["2026-12-01"]);
  });

  it("l'étagère sans date lue AVANT sa cession, puis rachetée : sa sortie lue reste — le rachat ne réécrit rien (review #424)", () => {
    // Déclarée le 05/01/2026 sans date, lue le 10/02, donnée le 01/04, rachetée le 10/09.
    const shelfBook = (purchases: ReturnType<typeof bought>[], ownership: ReturnType<typeof owns>) =>
      book({ purchases, readings: [finished("2026-02-10")], ownerships: [ownership] });
    const declaredAt = "2026-01-05T12:00:00Z";
    const beforeRebuy = derivePal([shelfBook([], owns({ disposedAt: "2026-04-01", declaredAt }))]);
    const nominal = derivePal([shelfBook([bought("2026-09-10")], owns({ reopenedAfter: "2026-04-01", declaredAt }))]);
    const failed = derivePal([shelfBook([bought("2026-09-10")], owns({ disposedAt: "2026-04-01", declaredAt }))]);
    expect(beforeRebuy.exitDates).toEqual(["2026-02-10"]);
    expect(beforeRebuy.undatedEntryCount).toBe(1);
    expect(nominal).toEqual(beforeRebuy);
    expect(failed).toEqual(beforeRebuy);
  });

  it("limite assumée (specs §4.13) : au deuxième cycle, l'épisode clos raconté va de la première acquisition à la dernière cession", () => {
    // Acheté 2018, donné 2019, emprunt lu 2020, racheté 2021, redonné 2022, racheté 2024 :
    // la ligne ne garde que la dernière frontière (2022).
    const result = derivePal([
      book({
        purchases: [bought("2018-01-01"), bought("2021-01-01"), bought("2024-01-01")],
        readings: [finished("2020-03-01")],
        ownerships: [owns({ reopenedAfter: "2022-06-01" })],
      }),
    ]);
    expect(result.entries).toEqual([]);
    expect(result.entryDates).toEqual(["2018-01-01"]);
    expect(result.exitDates).toEqual(["2020-03-01"]);
    expect(result.disposalExitDates).toEqual([]);
  });
});

describe("l'ordre d'affichage avec des entrées non datées (#101)", () => {
  it("l'étagère d'avant (sans date) passe avant les entrées datées", () => {
    const result = derivePal([
      book({ purchases: [bought("2026-07-10")] }),
      book({ ownerships: [owns()] }),
      book({ purchases: [bought("2026-06-02")] }),
    ]);
    expect(result.entries.map((entry) => entry.enteredAt)).toEqual([null, "2026-06-02", "2026-07-10"]);
  });
});

describe("bookToMovement — le réducteur partagé faits → mouvement (#78)", () => {
  // Fabriques camelCase : la langue du réducteur (les Rows snake_case passent
  // par l'adaptateur de derivePal, testé au-dessus).
  const purchase = (purchasedAt: string, overrides: { id?: string; deletedAt?: string | null } = {}) => ({
    id: overrides.id ?? `purchase-at-${purchasedAt}`,
    purchasedAt,
    deletedAt: overrides.deletedAt ?? null,
  });
  const reading = (
    status: "finished" | "reading" | "abandoned",
    finishedAt: string | null = null,
    deletedAt: string | null = null,
  ) => ({ status, startedAt: null, finishedAt, deletedAt });

  it("aucun achat (emprunt) : pas de mouvement — le livre n'entre jamais en pile", () => {
    expect(bookToMovement({ purchases: [], readings: [reading("finished", "2026-07-10")] })).toBeNull();
  });

  it("un achat annulé (soft-deleted) ne compte pas comme possession", () => {
    expect(
      bookToMovement({ purchases: [purchase("2026-07-03", { deletedAt: "2026-07-04T09:00:00Z" })], readings: [] }),
    ).toBeNull();
  });

  it("un achat sans lecture : une entrée, pas de sortie, l'achat d'entrée remonte avec ses champs propres", () => {
    const entry = purchase("2026-07-03", { id: "the-entry-purchase" });
    const movement = bookToMovement({ purchases: [entry], readings: [] });
    expect(movement).toEqual({
      entryDate: "2026-07-03",
      exited: false,
      exitDate: null,
      exitVia: null,
      entryVia: { kind: "purchase", purchase: entry },
    });
  });

  it("deux exemplaires en désordre : l'entrée est datée et portée par le PLUS ANCIEN achat actif", () => {
    const later = purchase("2026-07-08", { id: "later" });
    const earlier = purchase("2026-07-02", { id: "earlier" });
    const movement = bookToMovement({ purchases: [later, earlier], readings: [] });
    expect(movement?.entryDate).toBe("2026-07-02");
    expect(movement?.entryVia).toEqual({ kind: "purchase", purchase: earlier });
  });

  it("acheté puis lu : la fin terminée fait la sortie", () => {
    const movement = bookToMovement({
      purchases: [purchase("2026-07-03")],
      readings: [reading("finished", "2026-07-20")],
    });
    expect(movement?.entryDate).toBe("2026-07-03");
    expect(movement?.exitDate).toBe("2026-07-20");
  });

  it("racheter un déjà-lu (§3.3) : pas de mouvement du tout", () => {
    expect(
      bookToMovement({ purchases: [purchase("2026-07-05")], readings: [reading("finished", "2026-06-12")] }),
    ).toBeNull();
  });

  it("ni l'abandon ni la lecture supprimée ne comptent comme fin : le livre reste en pile", () => {
    const movement = bookToMovement({
      purchases: [purchase("2026-07-03")],
      readings: [reading("abandoned"), reading("finished", "2026-07-10", "2026-07-11T08:00:00Z")],
    });
    expect(movement?.exitDate).toBeNull();
  });
});

describe("l'ordre de la pile (#146) — les en-cours en tête", () => {
  it("le livre qu'on lit passe devant la file d'attente, qui garde son ordre", () => {
    const result = derivePal([
      book({ id: "attente-ancienne", purchases: [bought("2026-06-01")] }),
      book({
        id: "en-cours",
        purchases: [bought("2026-07-10")],
        readings: [{ status: "reading", started_at: null, finished_at: null, deleted_at: null }],
      }),
      book({ id: "etagere-sans-date", ownerships: [owns()] }),
    ]);
    expect(result.entries.map((entry) => entry.bookId)).toEqual([
      "en-cours",
      "etagere-sans-date", // la file : sans-date d'abord (l'étagère d'avant)...
      "attente-ancienne", // ...puis les plus anciens
    ]);
  });
});
