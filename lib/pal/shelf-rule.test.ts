import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isBookInPile } from "@/lib/books/pile-guard";
import type { IsoDate } from "@/lib/scoring/types";
import { bookToMovement, derivePal, derivePileStatus, isInPileNow, type PalBookRecord, type PileInput } from "./derive-pal";

/**
 * La règle de l'étagère (#378, specs §4.13) : un livre déclaré « je possède »
 * SANS date, pas encore lu, puis terminé STRICTEMENT après le jour de sa
 * déclaration, ÉTAIT dans la pile — entrée sans date (le stock), sortie datée
 * (une lecture). Déjà lu au moment de la déclaration, il n'y a jamais été.
 * Le jour MÊME (#389) : une lecture commencée et finie ce jour-là (vécue) est
 * une sortie, toute autre fin du jour (un rattrapage) dit « déjà lu » — pour
 * une déclaration comme pour un achat daté.
 *
 * Le jour de déclaration se lit dans le fuseau FIXE de l'app (Europe/Paris,
 * review #386) : le test ne dépend pas du fuseau de la machine qui le lance
 * (Paris en local, UTC en CI) — c'est même ce qu'il prouve près de minuit.
 */

const shelf = (declaredOn: IsoDate | null, disposedAt: IsoDate | null = null): PileInput["ownership"] => ({
  ownedSince: null,
  disposedAt,
  declaredOn,
  reopenedAfter: null,
});

const status = (input: Partial<PileInput>) =>
  derivePileStatus({
    purchaseDates: [],
    ownership: null,
    finishedDates: [],
    sameDayReadDates: [],
    hasUndatedFinish: false,
    ...input,
  });

describe("derivePileStatus — l'étagère lue après sa déclaration (#378)", () => {
  it("terminé le lendemain de la déclaration : entré sans date, sorti par une lecture datée", () => {
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-03-02"] })).toEqual({
      entered: true,
      entryDate: null,
      exited: true,
      exitDate: "2026-03-02",
      exitVia: "finish",
    });
  });

  it("terminé avant, ou le jour même sans être commencé ce jour-là (un rattrapage) : « déjà lu », jamais en pile", () => {
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-03-01"] }).entered).toBe(false);
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2025-12-24"] }).entered).toBe(false);
    // Une lecture vécue AVANT la déclaration reste un « déjà lu ».
    expect(
      status({ ownership: shelf("2026-03-01"), finishedDates: ["2025-12-24"], sameDayReadDates: ["2025-12-24"] }).entered,
    ).toBe(false);
  });

  it("acheté, commencé et fini le même jour (#389) : entré et sorti ce jour-là ; sans début du jour, déjà lu", () => {
    expect(status({ purchaseDates: ["2026-06-01"], finishedDates: ["2026-06-01"], sameDayReadDates: ["2026-06-01"] })).toEqual({
      entered: true,
      entryDate: "2026-06-01",
      exited: true,
      exitDate: "2026-06-01",
      exitVia: "finish",
    });
    expect(status({ purchaseDates: ["2026-06-01"], finishedDates: ["2026-06-01"] }).entered).toBe(false);
    // Le rachat (#117) suit la même règle : racheté après la cession, lu dans la journée.
    expect(
      status({
        purchaseDates: ["2026-01-05", "2026-06-01"],
        ownership: { ownedSince: "2026-01-05", disposedAt: "2026-03-01", declaredOn: "2026-01-05", reopenedAfter: null },
        finishedDates: ["2026-06-01"],
        sameDayReadDates: ["2026-06-01"],
      }),
    ).toMatchObject({ entryDate: "2026-06-01", exitDate: "2026-06-01", exitVia: "finish" });
  });

  it("déclaré, commencé et fini le même jour (#389) : entré sans date, sorti par une lecture du jour", () => {
    expect(
      status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-03-01"], sameDayReadDates: ["2026-03-01"] }),
    ).toEqual({ entered: true, entryDate: null, exited: true, exitDate: "2026-03-01", exitVia: "finish" });
  });

  it("le jour même, un seul rattrapage suffit à dire « déjà lu » — compté par lecture", () => {
    expect(
      status({
        ownership: shelf("2026-03-01"),
        finishedDates: ["2026-03-01", "2026-03-01"],
        sameDayReadDates: ["2026-03-01"],
      }).entered,
    ).toBe(false);
  });

  it("une fin sans date (« je l'avais lu autrefois », même ajoutée après coup) ne vaut jamais sortie", () => {
    expect(status({ ownership: shelf("2026-03-01"), hasUndatedFinish: true }).entered).toBe(false);
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-05-01"], hasUndatedFinish: true }).entered).toBe(false);
  });

  it("une fin antérieure suffit à dire « déjà lu », même suivie d'une relecture", () => {
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-02-01", "2026-06-01"] }).entered).toBe(false);
  });

  it("une relecture après la déclaration : UNE sortie, la première fin", () => {
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-09-01", "2026-04-01"] }).exitDate).toBe("2026-04-01");
  });

  it("cédé avant d'être lu : la cession sort le livre ; à date égale, la lecture l'emporte", () => {
    expect(status({ ownership: shelf("2026-03-01", "2026-04-01"), finishedDates: ["2026-05-01"] })).toMatchObject({
      exitDate: "2026-04-01",
      exitVia: "disposal",
    });
    expect(status({ ownership: shelf("2026-03-01", "2026-05-01"), finishedDates: ["2026-05-01"] })).toMatchObject({
      exitDate: "2026-05-01",
      exitVia: "finish",
    });
  });

  it("jour de déclaration inconnu : le comportement d'avant #378, par prudence", () => {
    expect(status({ ownership: shelf(null), finishedDates: ["2026-05-01"] }).entered).toBe(false);
  });

  it("jamais lu : inchangé — dans la pile, sans date", () => {
    expect(status({ ownership: shelf("2026-03-01") })).toEqual({
      entered: true,
      entryDate: null,
      exited: false,
      exitDate: null,
      exitVia: null,
    });
  });
});

describe("bookToMovement — le jour de déclaration vient de l'horodatage", () => {
  const ownership = (declaredAt: string) => ({ ownedSince: null, disposedAt: null, deletedAt: null, declaredAt, reopenedAfter: null });
  const read = (finishedAt: string) => ({ status: "finished", startedAt: null, finishedAt, deletedAt: null });

  it("l'horodatage est ramené au jour, comparé aux fins", () => {
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("2026-03-01T12:00:00Z")] })).toMatchObject({
      entryDate: null,
      exitDate: "2026-03-02",
      exitVia: "finish",
      entryVia: { kind: "ownership" },
    });
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-01")], ownerships: [ownership("2026-03-01T12:00:00Z")] })).toBeNull();
  });

  it("près de minuit, le jour est celui de Paris — partout, serveur UTC compris", () => {
    // 22 h 30 UTC le 1ᵉʳ mars = 23 h 30 à Paris : déclaré le 1ᵉʳ, lu le 2 → une sortie.
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("2026-03-01T22:30:00Z")] })).toMatchObject({
      exitDate: "2026-03-02",
      exitVia: "finish",
    });
    // 23 h 30 UTC le 1ᵉʳ mars = 00 h 30 le 2 à Paris : déclaré le 2, lu le 2 → « déjà lu ».
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("2026-03-01T23:30:00Z")] })).toBeNull();
  });

  it("une lecture au début connu, finie le jour de la déclaration, sort le livre (#389)", () => {
    const lived = { status: "finished", startedAt: "2026-03-01", finishedAt: "2026-03-01", deletedAt: null };
    expect(bookToMovement({ purchases: [], readings: [lived], ownerships: [ownership("2026-03-01T08:00:00Z")] })).toMatchObject({
      entryDate: null,
      exitDate: "2026-03-01",
      exitVia: "finish",
    });
    // Commencée AVANT la déclaration, finie le jour même : l'ordre fin / déclaration est inconnu
    // (« Terminé » à midi, « je possède » le soir) — la prudence dit « déjà lu » (review #390).
    expect(
      bookToMovement({ purchases: [], readings: [{ ...lived, startedAt: "2026-02-20" }], ownerships: [ownership("2026-03-01T08:00:00Z")] }),
    ).toBeNull();
    // Une lecture vécue ET un rattrapage le même jour, au niveau des lignes : « déjà lu ».
    expect(
      bookToMovement({ purchases: [], readings: [lived, { ...lived, startedAt: null }], ownerships: [ownership("2026-03-01T08:00:00Z")] }),
    ).toBeNull();
  });

  it("un achat lu dans la journée, au niveau des lignes (#389)", () => {
    const lived = { status: "finished", startedAt: "2026-06-01", finishedAt: "2026-06-01", deletedAt: null };
    expect(bookToMovement({ purchases: [{ purchasedAt: "2026-06-01", deletedAt: null }], readings: [lived] })).toMatchObject({
      entryDate: "2026-06-01",
      exitDate: "2026-06-01",
      exitVia: "finish",
      entryVia: { kind: "purchase" },
    });
    // Emprunt commencé avant, fini et acheté le même jour : déjà lu, pas de passage par la pile.
    expect(
      bookToMovement({ purchases: [{ purchasedAt: "2026-06-01", deletedAt: null }], readings: [{ ...lived, startedAt: "2026-05-20" }] }),
    ).toBeNull();
  });

  it("un achat le jour où l'on finit un livre de l'étagère n'en devient pas l'entrée — il reste au stock (review #390)", () => {
    const lived = { status: "finished", startedAt: "2026-06-10", finishedAt: "2026-06-10", deletedAt: null };
    expect(
      bookToMovement({ purchases: [{ purchasedAt: "2026-06-10", deletedAt: null }], readings: [lived], ownerships: [ownership("2026-03-01T12:00:00Z")] }),
    ).toMatchObject({ entryDate: null, exitDate: "2026-06-10", exitVia: "finish", entryVia: { kind: "ownership" } });
  });

  it("un achat du jour avec une lecture vécue ET un rattrapage ce jour-là : déjà lu", () => {
    const lived = { status: "finished", startedAt: "2026-06-01", finishedAt: "2026-06-01", deletedAt: null };
    expect(
      bookToMovement({ purchases: [{ purchasedAt: "2026-06-01", deletedAt: null }], readings: [lived, { ...lived, startedAt: null }] }),
    ).toBeNull();
  });

  it("acquisition datée, lecture d'autrefois sans date et relecture vécue le jour même : entrée et sortie ce jour-là", () => {
    // La fin sans date ne bloque pas une entrée datée (règle d'avant #378, inchangée) ; seule l'étagère sans date s'y arrête.
    const lived = { status: "finished", startedAt: "2026-06-01", finishedAt: "2026-06-01", deletedAt: null };
    expect(
      bookToMovement({
        purchases: [{ purchasedAt: "2026-06-01", deletedAt: null }],
        readings: [lived, { status: "finished", startedAt: null, finishedAt: null, deletedAt: null }],
      }),
    ).toMatchObject({ entryDate: "2026-06-01", exitDate: "2026-06-01", exitVia: "finish" });
  });

  it("un horodatage illisible retombe sur la prudence", () => {
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("")] })).toBeNull();
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("pas une date")] })).toBeNull();
  });
});

/**
 * L'invariant de non-régression (#378, #389) : l'appartenance du JOUR ne change
 * pour aucun livre. Une matrice croisée — achats, possession (datée ou non,
 * déclarée avant ou après, cédée), fins (aucune, datées avant / le jour d'une
 * acquisition / après, vécues dans la journée ou non, sans date) — comparée à
 * la règle d'avant #378 (`declaredOn: null`, aucune lecture du jour) et à celle
 * de #378 (aucune lecture du jour).
 */
describe("l'appartenance du jour est inchangée sur toute la matrice", () => {
  const purchaseOptions: IsoDate[][] = [[], ["2026-02-01"], ["2026-03-01"], ["2026-06-01"], ["2026-02-01", "2026-07-01"]];
  const ownershipOptions: PileInput["ownership"][] = [
    null,
    shelf("2026-03-01"),
    shelf("2026-03-01", "2026-04-15"),
    shelf("2026-03-01", "2026-08-01"),
    { ownedSince: "2026-01-10", disposedAt: null, declaredOn: "2026-03-01", reopenedAfter: null },
    { ownedSince: "2026-01-10", disposedAt: "2026-04-15", declaredOn: "2026-03-01", reopenedAfter: null },
  ];
  const finish = (finishedDates: IsoDate[], hasUndatedFinish = false, sameDayReadDates: IsoDate[] = []) => ({
    finishedDates,
    sameDayReadDates,
    hasUndatedFinish,
  });
  const finishOptions = [
    finish([]),
    finish(["2026-02-15"]),
    finish(["2026-02-15"], false, ["2026-02-15"]),
    finish(["2026-03-01"]),
    finish(["2026-03-01"], false, ["2026-03-01"]), // vécue le jour de la déclaration (#389)
    finish(["2026-03-01", "2026-03-01"], false, ["2026-03-01"]), // un rattrapage ET une lecture vécue, le même jour
    finish(["2026-03-02"]),
    finish(["2026-03-02"], false, ["2026-03-02"]),
    finish(["2026-05-01"]),
    finish(["2026-05-01", "2026-09-01"]),
    finish(["2026-06-01"]), // le jour d'un achat, rattrapage
    finish(["2026-06-01"], false, ["2026-06-01"]), // le jour d'un achat, vécue (#389)
    finish(["2026-01-10"], false, ["2026-01-10"]), // le jour d'une acquisition datée déclarée
    finish(["2026-02-01", "2026-07-01"], false, ["2026-07-01"]), // relecture vécue au jour du rachat
    finish([], true),
    finish(["2026-05-01"], true),
    finish(["2026-03-01"], true, ["2026-03-01"]),
    finish(["2026-06-01"], true, ["2026-06-01"]),
  ];

  const cases = purchaseOptions.flatMap((purchaseDates) =>
    ownershipOptions.flatMap((ownership) => finishOptions.map((finish) => ({ purchaseDates, ownership, ...finish }))),
  );
  const beforeShelfRule = (input: PileInput): PileInput => ({
    ...input,
    ownership: input.ownership && { ...input.ownership, declaredOn: null },
    sameDayReadDates: [],
  });
  const shelfRule = (input: PileInput): PileInput => ({ ...input, sameDayReadDates: [] });

  it(`${cases.length} cas : dans la pile aujourd'hui — avant #378 ⇔ #378 ⇔ maintenant`, () => {
    const drift = cases.filter((input) => {
      const now = isInPileNow(derivePileStatus(input));
      return isInPileNow(derivePileStatus(beforeShelfRule(input))) !== now || isInPileNow(derivePileStatus(shelfRule(input))) !== now;
    });
    expect(drift).toEqual([]);
  });

  it("sans lecture vécue dans la journée, rien ne bouge par rapport à #378", () => {
    const drift = cases.filter(
      (input) =>
        input.sameDayReadDates.length === 0 &&
        JSON.stringify(derivePileStatus(input)) !== JSON.stringify(derivePileStatus(shelfRule(input))),
    );
    expect(drift).toEqual([]);
  });

  it("ce qui bouge (#389) : une sortie par lecture, datée d'un jour de lecture vécue, l'entrée ce jour-là ou au stock", () => {
    const changed = cases.filter(
      (input) => JSON.stringify(derivePileStatus(input)) !== JSON.stringify(derivePileStatus(shelfRule(input))),
    );
    expect(changed.some((input) => input.ownership?.ownedSince === null)).toBe(true); // l'étagère
    expect(changed.some((input) => input.purchaseDates.includes("2026-06-01"))).toBe(true); // l'achat du jour
    for (const input of changed) {
      const now = derivePileStatus(input);
      const before = derivePileStatus(shelfRule(input));
      expect(now.exitVia).toBe("finish");
      expect(input.sameDayReadDates).toContain(now.exitDate);
      // Entré au stock ⇒ reste au stock (review #390) ; sinon, l'entrée tombe le jour de la lecture vécue.
      // Sauf si l'étagère a été cédée AVANT : le rachat du jour ouvre un nouvel épisode, qui la raconte (#413).
      const shelfDisposedBefore = before.exitVia === "disposal" && before.exitDate !== null && before.exitDate < (now.exitDate as IsoDate);
      if (before.entered && before.entryDate === null && !shelfDisposedBefore) expect(now.entryDate).toBeNull();
      else expect([null, now.exitDate]).toContain(now.entryDate);
    }
  });

  it("le garde du doublon (« déjà possédé ») suit la même appartenance — aucune décision serveur ne change", () => {
    const toRows = (input: (typeof cases)[number], declaredAt: string, withSameDayReads: boolean) => {
      // Une ligne par fin : les lectures vécues dans la journée commencent le jour de leur fin, les autres sans début.
      const remaining = withSameDayReads ? [...input.sameDayReadDates] : [];
      return {
        purchases: input.purchaseDates.map((purchasedAt) => ({ purchased_at: purchasedAt, deleted_at: null })),
        readings: [
          ...input.finishedDates.map((finishedAt) => {
            const index = remaining.indexOf(finishedAt);
            if (index >= 0) remaining.splice(index, 1);
            return { status: "finished" as const, started_at: index >= 0 ? finishedAt : null, finished_at: finishedAt, deleted_at: null };
          }),
          ...(input.hasUndatedFinish ? [{ status: "finished" as const, started_at: null, finished_at: null, deleted_at: null }] : []),
        ],
        ownerships:
          input.ownership === null
            ? []
            : [{ owned_since: input.ownership.ownedSince, disposed_at: input.ownership.disposedAt, deleted_at: null, declared_at: declaredAt, reopened_after: null }],
      };
    };
    const drift = cases.filter((input) => {
      const now = toRows(input, "2026-03-01T12:00:00Z", true);
      // Une déclaration postérieure à toute fin, sans lecture du jour, reproduit la règle d'avant (« déjà lu »).
      const before = toRows(input, "2099-01-01T12:00:00Z", false);
      return isBookInPile(now.purchases, now.readings, now.ownerships) !== isBookInPile(before.purchases, before.readings, before.ownerships);
    });
    expect(drift).toEqual([]);
  });
});

/**
 * La frontière d'épisode (#413) sur la MÊME matrice : chaque cas « cédé puis
 * racheté » (un achat strictement postérieur à la cession) se rejoue rouvert
 * par la porte — cession effacée, frontière posée, déclaration gardée (review
 * #424). Le filet (la réouverture qui a échoué) et le chemin nominal racontent
 * la même pile : même statut, mêmes dates, même cause de sortie. Et quand le
 * rachat ne fait pas entrer le livre, l'histoire est celle d'AVANT le rachat.
 */
describe("la réouverture : le filet et la porte racontent la même pile (#413)", () => {
  const purchaseOptions: IsoDate[][] = [["2026-06-01"], ["2026-02-01", "2026-07-01"], ["2026-05-01", "2026-09-01"]];
  const closedOptions: NonNullable<PileInput["ownership"]>[] = [
    { ownedSince: null, disposedAt: "2026-04-15", declaredOn: "2026-03-01", reopenedAfter: null },
    { ownedSince: "2026-01-10", disposedAt: "2026-04-15", declaredOn: "2026-03-01", reopenedAfter: null },
    { ownedSince: null, disposedAt: "2026-08-01", declaredOn: "2026-03-01", reopenedAfter: null },
    // Un deuxième cycle : la ligne avait déjà été rouverte une fois (frontière posée), puis recédée.
    { ownedSince: null, disposedAt: "2026-04-15", declaredOn: "2026-01-05", reopenedAfter: "2026-01-20" },
  ];
  const finishOptions = [
    { finishedDates: [], sameDayReadDates: [], hasUndatedFinish: false },
    { finishedDates: ["2026-02-15"], sameDayReadDates: [], hasUndatedFinish: false },
    { finishedDates: ["2026-04-01"], sameDayReadDates: [], hasUndatedFinish: false }, // l'étagère lue AVANT sa cession
    { finishedDates: ["2026-05-01"], sameDayReadDates: [], hasUndatedFinish: false }, // un emprunt lu entre cession et rachat
    { finishedDates: ["2026-06-01"], sameDayReadDates: ["2026-06-01"], hasUndatedFinish: false },
    { finishedDates: ["2026-10-01"], sameDayReadDates: [], hasUndatedFinish: false },
    { finishedDates: ["2026-03-01", "2026-10-01"], sameDayReadDates: [], hasUndatedFinish: false },
    { finishedDates: [], sameDayReadDates: [], hasUndatedFinish: true },
  ];
  const cases = purchaseOptions.flatMap((purchaseDates) =>
    closedOptions.flatMap((ownership) =>
      finishOptions
        .map((finish) => ({ purchaseDates, ownership, ...finish }))
        .filter((input) => input.purchaseDates.some((acquiredAt) => acquiredAt > (input.ownership.disposedAt as IsoDate))),
    ),
  );
  // Ce que la porte écrit : la cession devient la frontière, la déclaration ne bouge pas.
  const reopened = (input: (typeof cases)[number]): PileInput => {
    const disposal = input.ownership.disposedAt as IsoDate;
    return { ...input, ownership: { ...input.ownership, disposedAt: null, reopenedAfter: disposal } };
  };
  // Le livre juste AVANT le rachat : la ligne close, sans les achats qui la suivent.
  const beforeRebuy = (input: (typeof cases)[number]): PileInput => {
    const disposal = input.ownership.disposedAt as IsoDate;
    return { ...input, purchaseDates: input.purchaseDates.filter((acquiredAt) => acquiredAt <= disposal) };
  };

  it(`${cases.length} cas : même statut par le filet et par la porte`, () => {
    expect(cases.length).toBeGreaterThan(40);
    const drift = cases.filter((input) => JSON.stringify(derivePileStatus(input)) !== JSON.stringify(derivePileStatus(reopened(input))));
    expect(drift).toEqual([]);
  });

  it("quand le rachat ne fait pas entrer le livre, l'histoire ne bouge pas (review #424)", () => {
    const singleCycle = cases.filter((input) => input.ownership.reopenedAfter === null);
    let unchangedCount = 0;
    for (const input of singleCycle) {
      const disposal = input.ownership.disposedAt as IsoDate;
      const now = derivePileStatus(reopened(input));
      // Le rachat fait entrer le livre : c'est l'épisode courant qui raconte (décision 3).
      if (now.entryDate !== null && now.entryDate > disposal) continue;
      expect(now).toEqual(derivePileStatus(beforeRebuy(input)));
      unchangedCount += 1;
    }
    expect(unchangedCount).toBeGreaterThan(10);
  });

  it("aucun cas ne fait d'une lecture d'avant le rachat (l'emprunt) une sortie de pile", () => {
    for (const input of cases) {
      const now = derivePileStatus(reopened(input));
      const disposal = input.ownership.disposedAt as IsoDate;
      const reacquiredAt = input.purchaseDates.find((acquiredAt) => acquiredAt > disposal) as IsoDate;
      if (now.exitVia === "finish" && now.exitDate !== null) {
        expect(now.exitDate > disposal && now.exitDate < reacquiredAt).toBe(false);
      }
    }
  });
});

describe("derivePal — la sortie entre dans les flux, l'entrée reste au stock", () => {
  const shelfBook = (finishedAt: string | null): PalBookRecord => ({
    id: `shelf-${finishedAt}`,
    title: "De l'étagère",
    created_at: "2026-03-01T12:00:00Z",
    series_name: null,
    issue_number: null,
    category: "roman",
    cover_url: null,
    deleted_at: null,
    purchases: [],
    readings: [{ status: "finished", started_at: null, finished_at: finishedAt, deleted_at: null }],
    ownerships: [{ id: "o-1", owned_since: null, disposed_at: null, deleted_at: null, declared_at: "2026-03-01T12:00:00Z", reopened_after: null }],
  });

  it("lu après la déclaration : une entrée sans date, une sortie lue datée, absent de la pile", () => {
    const pal = derivePal([shelfBook("2026-04-10")]);
    expect(pal.entries).toEqual([]);
    expect(pal.undatedEntryCount).toBe(1);
    expect(pal.exitDates).toEqual(["2026-04-10"]);
    expect(pal.entryDates).toEqual([]); // scanner 80 livres n'affiche toujours aucun pic
  });

  it("déjà lu à la déclaration : ni stock ni flux, comme avant", () => {
    const pal = derivePal([shelfBook("2026-03-01"), shelfBook(null)]);
    expect(pal).toMatchObject({ entries: [], undatedEntryCount: 0, exitDates: [], undatedExitCount: 0 });
  });

  it("acheté, commencé et fini le même jour (#389) : une entrée et une sortie ce jour-là, solde intact", () => {
    const boughtAndRead = (startedAt: string | null): PalBookRecord => ({
      ...shelfBook("2026-06-01"),
      id: `bought-${startedAt}`,
      purchases: [{ id: "p-1", purchased_at: "2026-06-01", deleted_at: null }],
      readings: [{ status: "finished", started_at: startedAt, finished_at: "2026-06-01", deleted_at: null }],
      ownerships: [],
    });
    expect(derivePal([boughtAndRead("2026-06-01")])).toMatchObject({ entries: [], entryDates: ["2026-06-01"], exitDates: ["2026-06-01"] });
    // Sans début du jour (rattrapage, ou emprunt commencé avant) : déjà lu à l'achat, ni entrée ni sortie.
    expect(derivePal([boughtAndRead(null), boughtAndRead("2026-05-20")])).toMatchObject({ entryDates: [], exitDates: [] });
  });
});

/**
 * Le barème ne lit pas la règle de pile (#378) : aucun bilan, aucun agrégat du
 * cercle ne bouge, aucune rematérialisation à prévoir. Si un import de
 * `lib/pal/` entrait un jour dans `lib/scoring/`, ce test le dirait.
 */
describe("le barème est figé", () => {
  it("lib/scoring n'importe rien de lib/pal", () => {
    const root = join(process.cwd(), "lib", "scoring");
    const offenders = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => /from\s+["'](@\/lib\/pal|\.\.\/pal)/.test(readFileSync(join(root, file), "utf8")));
    expect(offenders).toEqual([]);
  });
});
