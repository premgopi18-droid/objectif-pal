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
 * Le jour MÊME (#389) : une lecture au début connu (vécue) est une sortie, une
 * lecture sans début (un rattrapage) dit « déjà lu ».
 *
 * Le jour de déclaration se lit dans le fuseau FIXE de l'app (Europe/Paris,
 * review #386) : le test ne dépend pas du fuseau de la machine qui le lance
 * (Paris en local, UTC en CI) — c'est même ce qu'il prouve près de minuit.
 */

const shelf = (declaredOn: IsoDate | null, disposedAt: IsoDate | null = null): PileInput["ownership"] => ({
  ownedSince: null,
  disposedAt,
  declaredOn,
});

const status = (input: Partial<PileInput>) =>
  derivePileStatus({
    purchaseDates: [],
    ownership: null,
    finishedDates: [],
    finishedDatesWithKnownStart: [],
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

  it("terminé avant, ou le jour même sans début connu (un rattrapage) : « déjà lu », jamais en pile", () => {
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-03-01"] }).entered).toBe(false);
    expect(status({ ownership: shelf("2026-03-01"), finishedDates: ["2025-12-24"] }).entered).toBe(false);
    // Une lecture vécue AVANT la déclaration reste un « déjà lu », début connu ou non.
    expect(
      status({ ownership: shelf("2026-03-01"), finishedDates: ["2025-12-24"], finishedDatesWithKnownStart: ["2025-12-24"] }).entered,
    ).toBe(false);
  });

  it("déclaré, commencé et fini le même jour (#389) : entré sans date, sorti par une lecture du jour", () => {
    expect(
      status({ ownership: shelf("2026-03-01"), finishedDates: ["2026-03-01"], finishedDatesWithKnownStart: ["2026-03-01"] }),
    ).toEqual({ entered: true, entryDate: null, exited: true, exitDate: "2026-03-01", exitVia: "finish" });
  });

  it("le jour même, un seul rattrapage suffit à dire « déjà lu » — compté par lecture", () => {
    expect(
      status({
        ownership: shelf("2026-03-01"),
        finishedDates: ["2026-03-01", "2026-03-01"],
        finishedDatesWithKnownStart: ["2026-03-01"],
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
  const ownership = (declaredAt: string) => ({ ownedSince: null, disposedAt: null, deletedAt: null, declaredAt });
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
    // Commencée avant la déclaration (le livre était en cours), finie le jour même : aussi une sortie.
    expect(
      bookToMovement({ purchases: [], readings: [{ ...lived, startedAt: "2026-02-20" }], ownerships: [ownership("2026-03-01T08:00:00Z")] }),
    ).toMatchObject({ exitDate: "2026-03-01", exitVia: "finish" });
  });

  it("un horodatage illisible retombe sur la prudence", () => {
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("")] })).toBeNull();
    expect(bookToMovement({ purchases: [], readings: [read("2026-03-02")], ownerships: [ownership("pas une date")] })).toBeNull();
  });
});

/**
 * L'invariant de non-régression (#378) : l'appartenance du JOUR ne change pour
 * aucun livre. Une matrice croisée — achats, possession (datée ou non,
 * déclarée avant ou après, cédée), fins (aucune, datées avant/le jour/après,
 * sans date) — comparée à la règle d'avant, que `declaredOn: null` reproduit
 * à l'identique (c'est le garde de prudence, testé plus haut).
 */
describe("l'appartenance du jour est inchangée sur toute la matrice", () => {
  const purchaseOptions: IsoDate[][] = [[], ["2026-02-01"], ["2026-06-01"], ["2026-02-01", "2026-07-01"]];
  const ownershipOptions: PileInput["ownership"][] = [
    null,
    shelf("2026-03-01"),
    shelf("2026-03-01", "2026-04-15"),
    shelf("2026-03-01", "2026-08-01"),
    { ownedSince: "2026-01-10", disposedAt: null, declaredOn: "2026-03-01" },
    { ownedSince: "2026-01-10", disposedAt: "2026-04-15", declaredOn: "2026-03-01" },
  ];
  const finish = (finishedDates: IsoDate[], hasUndatedFinish = false, finishedDatesWithKnownStart: IsoDate[] = []) => ({
    finishedDates,
    finishedDatesWithKnownStart,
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
    finish([], true),
    finish(["2026-05-01"], true),
    finish(["2026-03-01"], true, ["2026-03-01"]),
  ];

  const cases = purchaseOptions.flatMap((purchaseDates) =>
    ownershipOptions.flatMap((ownership) => finishOptions.map((finish) => ({ purchaseDates, ownership, ...finish }))),
  );

  it(`${cases.length} cas : dans la pile aujourd'hui avant ⇔ après`, () => {
    const drift = cases.filter((input) => {
      const before = derivePileStatus({ ...input, ownership: input.ownership && { ...input.ownership, declaredOn: null } });
      return isInPileNow(before) !== isInPileNow(derivePileStatus(input));
    });
    expect(drift).toEqual([]);
  });

  it("seul l'historique bouge : les cas qui changent sont exactement l'étagère lue après sa déclaration", () => {
    const changed = cases.filter((input) => {
      const before = derivePileStatus({ ...input, ownership: input.ownership && { ...input.ownership, declaredOn: null } });
      return JSON.stringify(before) !== JSON.stringify(derivePileStatus(input));
    });
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.some((input) => input.finishedDates.includes("2026-03-01"))).toBe(true); // le jour même vécu (#389) en fait partie
    const countOn = (dates: IsoDate[], day: IsoDate) => dates.filter((end) => end === day).length;
    for (const input of changed) {
      expect(input.ownership?.ownedSince).toBeNull();
      expect(input.hasUndatedFinish).toBe(false);
      // Toutes les fins après la déclaration — ou le jour même, chacune vécue (#389).
      expect(input.finishedDates.every((end) => end >= "2026-03-01")).toBe(true);
      expect(countOn(input.finishedDates, "2026-03-01")).toBeLessThanOrEqual(countOn(input.finishedDatesWithKnownStart, "2026-03-01"));
    }
  });

  it("le garde du doublon (« déjà possédé ») suit la même appartenance — aucune décision serveur ne change", () => {
    const toRows = (input: (typeof cases)[number], declaredAt: string) => ({
      purchases: input.purchaseDates.map((purchasedAt) => ({ purchased_at: purchasedAt, deleted_at: null })),
      readings: [
        // Une ligne par fin : les fins au début connu reçoivent leur début (le jour même), les autres non.
        ...input.finishedDates.map((finishedAt, index) => ({
          status: "finished" as const,
          started_at:
            input.finishedDates.slice(0, index + 1).filter((end) => end === finishedAt).length <=
            input.finishedDatesWithKnownStart.filter((end) => end === finishedAt).length
              ? finishedAt
              : null,
          finished_at: finishedAt,
          deleted_at: null,
        })),
        ...(input.hasUndatedFinish ? [{ status: "finished" as const, started_at: null, finished_at: null, deleted_at: null }] : []),
      ],
      ownerships:
        input.ownership === null
          ? []
          : [{ owned_since: input.ownership.ownedSince, disposed_at: input.ownership.disposedAt, deleted_at: null, declared_at: declaredAt }],
    });
    const drift = cases.filter((input) => {
      const withDay = toRows(input, "2026-03-01T12:00:00Z");
      // Une déclaration postérieure à toute fin reproduit la règle d'avant (« déjà lu »).
      const unknownDay = toRows(input, "2099-01-01T12:00:00Z");
      return (
        isBookInPile(withDay.purchases, withDay.readings, withDay.ownerships) !==
        isBookInPile(unknownDay.purchases, unknownDay.readings, unknownDay.ownerships)
      );
    });
    expect(drift).toEqual([]);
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
    ownerships: [{ id: "o-1", owned_since: null, disposed_at: null, deleted_at: null, declared_at: "2026-03-01T12:00:00Z" }],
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
