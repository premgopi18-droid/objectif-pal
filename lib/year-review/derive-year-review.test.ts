import { describe, expect, it } from "vitest";
import { computeMonthlyReport } from "@/lib/scoring/monthly-report";
import type { BookCategory } from "@/lib/scoring/types";
import {
  deriveYearReview,
  monthsOfYear,
  resolveYearWork,
  yearWorkCandidates,
  YEAR_REVIEW_THRESHOLDS,
  type YearReviewBookRecord,
  type YearReviewFacts,
} from "./derive-year-review";

let sequence = 0;

/** Un livre minimal : ses achats, lectures et possessions se passent en options. */
function book(options: {
  category?: BookCategory;
  title?: string;
  publisher?: string | null;
  seriesName?: string | null;
  pageCount?: number | null;
  purchasedAt?: string[];
  ownedSince?: string | null | undefined;
  disposedAt?: string | null;
  /** Le jour de la déclaration (#378) — par défaut bien avant 2026, l'étagère d'avant. */
  declaredAt?: string;
  /** La création de la ligne (#388) — par défaut, celle de la déclaration. */
  createdAt?: string;
  /** La frontière d'une possession rouverte (#413). */
  reopenedAfter?: string | null;
  readings?: {
    finishedAt: string | null;
    rating?: number | null;
    status?: "finished" | "reading" | "abandoned";
    lender?: YearReviewBookRecord["readings"][number]["lender"];
  }[];
  deletedAt?: string | null;
}): YearReviewBookRecord {
  sequence += 1;
  const id = `book-${sequence}`;
  return {
    id,
    title: options.title ?? `Titre ${sequence}`,
    category: options.category ?? "bd",
    publisher: options.publisher ?? null,
    seriesName: options.seriesName ?? null,
    pageCount: options.pageCount === undefined ? 48 : options.pageCount,
    coverUrl: null,
    deletedAt: options.deletedAt ?? null,
    purchases: (options.purchasedAt ?? []).map((purchasedAt) => ({ purchasedAt, deletedAt: null })),
    readings: (options.readings ?? []).map((reading, index) => ({
      id: `${id}-reading-${index}`,
      status: reading.status ?? "finished",
      startedAt: null,
      finishedAt: reading.finishedAt,
      rating: reading.rating ?? null,
      deletedAt: null,
      lender: reading.lender,
    })),
    ownerships:
      options.ownedSince === undefined
        ? []
        : [
            {
              ownedSince: options.ownedSince,
              disposedAt: options.disposedAt ?? null,
              deletedAt: null,
              declaredAt: options.declaredAt ?? "2025-01-01T12:00:00Z",
              createdAt: options.createdAt ?? options.declaredAt ?? "2025-01-01T12:00:00Z",
              reopenedAfter: options.reopenedAfter ?? null,
            },
          ],
  };
}

const facts = (books: YearReviewBookRecord[], overrides: Partial<YearReviewFacts> = {}): YearReviewFacts => ({
  books,
  objectivesByMonth: {},
  picks: [],
  readingEvents: [],
  yearWork: null,
  arrivalMonth: null,
  ...overrides,
});

/** Dix lectures de BD réparties sur trois mois : la story complète (de 2026 par défaut). */
const fullYearBooks = (year = "2026") =>
  ["03-10", "03-20", "05-02", "05-03", "05-04", "09-01", "09-02", "09-03", "09-04", "09-05"].map((day) =>
    book({ readings: [{ finishedAt: `${year}-${day}` }] }),
  );

const ready = (review: ReturnType<typeof deriveYearReview>) => {
  if (review.kind !== "ready") throw new Error(`attendu « ready », reçu « ${review.kind} »`);
  return review;
};

describe("deriveYearReview — quand la rétrospective existe", () => {
  it("l'année en cours n'est pas encore racontable : elle ouvre le 1ᵉʳ janvier suivant", () => {
    expect(deriveYearReview("2026", "2026-12", facts(fullYearBooks())).kind).toBe("not-yet");
    expect(deriveYearReview("2026", "2027-01", facts(fullYearBooks())).kind).toBe("ready");
  });

  it("aucune lecture datée dans l'année → pas de rétrospective, même avec des achats", () => {
    const review = deriveYearReview("2026", "2027-01", facts([book({ purchasedAt: ["2026-04-01"] }), book({ readings: [{ finishedAt: null }] })]));
    expect(review.kind).toBe("empty");
  });

  it("au-dessus des seuils : la story complète", () => {
    expect(ready(deriveYearReview("2026", "2027-01", facts(fullYearBooks()))).format).toBe("full");
  });

  it("sous les seuils : « Tes débuts » — trop peu de lectures", () => {
    const books = fullYearBooks().slice(0, YEAR_REVIEW_THRESHOLDS.fullMinFinished - 1);
    expect(ready(deriveYearReview("2026", "2027-01", facts(books))).format).toBe("debut");
  });

  it("sous les seuils : « Tes débuts » — dix lectures, mais sur deux mois seulement", () => {
    const books = Array.from({ length: 10 }, (_, index) => book({ readings: [{ finishedAt: index < 5 ? "2026-11-02" : "2026-12-02" }] }));
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.format).toBe("debut");
    expect(review.activeMonthCount).toBe(2);
  });
});

describe("deriveYearReview — le volume et les non-datés", () => {
  it("compte les lectures datées de l'année, et SEULEMENT elles ; les non-datées à part", () => {
    const books = [
      ...fullYearBooks(),
      book({ readings: [{ finishedAt: "2025-12-31" }] }),
      book({ readings: [{ finishedAt: "2027-01-01" }] }),
      book({ readings: [{ finishedAt: null }, { finishedAt: null }] }),
      book({ readings: [{ finishedAt: "2026-06-01", status: "abandoned" }] }),
    ];
    const review = ready(deriveYearReview("2026", "2027-02", facts(books)));
    expect(review.volume.finished).toBe(10);
    expect(review.volume.undatedFinished).toBe(2);
    expect(review.months.reduce((sum, month) => sum + month.finished, 0)).toBe(10);
  });

  it("pages : la somme des connues, et le compte des inconnues", () => {
    const books = [...fullYearBooks().slice(0, 9), book({ pageCount: null, readings: [{ finishedAt: "2026-09-09" }] })];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.volume.pages).toBe(9 * 48);
    expect(review.volume.withoutPageCount).toBe(1);
  });

  it("un livre retiré n'existe plus, ses lectures non plus", () => {
    const books = [...fullYearBooks(), book({ deletedAt: "2026-10-01", readings: [{ finishedAt: "2026-09-09" }] })];
    expect(ready(deriveYearReview("2026", "2027-01", facts(books))).volume.finished).toBe(10);
  });
});

describe("deriveYearReview — le score de l'année", () => {
  it("est EXACTEMENT la somme des douze bilans mensuels du moteur", () => {
    const books = [
      ...fullYearBooks(),
      book({ category: "roman", purchasedAt: ["2026-05-10"], readings: [{ finishedAt: "2026-05-20" }] }),
      book({ category: "manga", purchasedAt: ["2026-07-01"] }),
    ];
    const objectivesByMonth = { "2026-05": { bd: 3 }, "2026-09": { roman: 1 } };
    const review = ready(deriveYearReview("2026", "2027-01", facts(books, { objectivesByMonth })));

    const engineReadings = books.flatMap((item) =>
      item.readings.map((reading) => ({ bookId: item.id, category: item.category, status: reading.status, startedAt: null, finishedAt: reading.finishedAt })),
    );
    const enginePurchases = books.flatMap((item) => item.purchases.map((purchase) => ({ bookId: item.id, purchasedAt: purchase.purchasedAt })));
    const expected = monthsOfYear("2026").reduce(
      (sum, month) =>
        sum +
        computeMonthlyReport(month, {
          readings: engineReadings,
          purchases: enginePurchases,
          objective: objectivesByMonth[month as keyof typeof objectivesByMonth] ?? null,
        }).total,
      0,
    );
    expect(review.score.total).toBe(expected);
    expect(review.score.unreadPurchaseCount).toBe(1); // le manga de juillet
    expect(review.score.objectivesSet).toBe(2);
    expect(review.score.objectivesAchieved).toBe(1); // mai : 3 BD + le roman ; septembre : pas de roman
  });

  it("un livre retiré ne pèse plus au score : ni son achat, ni sa lecture (parité avec le volet Bilan)", () => {
    const kept = fullYearBooks();
    const removed = book({ category: "roman", purchasedAt: ["2026-05-10"], readings: [{ finishedAt: "2026-06-20" }], deletedAt: "2026-07-01" });
    const withRemoved = ready(deriveYearReview("2026", "2027-01", facts([...kept, removed])));
    const without = ready(deriveYearReview("2026", "2027-01", facts(kept)));
    expect(withRemoved.score).toEqual(without.score);
  });

  it("un malus effacé par une lecture d'un mois suivant… ne l'est pas (règle du moteur, inchangée)", () => {
    const books = [...fullYearBooks(), book({ purchasedAt: ["2026-04-01"], readings: [{ finishedAt: "2026-06-01" }] })];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.months.find((month) => month.month === "2026-04")?.score).toBe(-1);
  });
});

describe("deriveYearReview — les meilleurs mois (deux règles existantes, gardées)", () => {
  it("en lectures : à égalité, le plus ANCIEN", () => {
    // Mai et novembre à 3 lectures chacun, VRAIE égalité au maximum ; mars et décembre en dessous.
    const dates = ["2026-03-01", "2026-05-01", "2026-05-02", "2026-05-03", "2026-11-01", "2026-11-02", "2026-11-03", "2026-12-01", "2026-12-02", "2026-03-02"];
    const review = ready(deriveYearReview("2026", "2027-01", facts(dates.map((finishedAt) => book({ readings: [{ finishedAt }] })))));
    expect(review.bestMonthByFinished).toEqual({ month: "2026-05", finished: 3 });
  });

  it("au score : à égalité, le plus RÉCENT, parmi les mois d'activité seulement", () => {
    const books = Array.from({ length: 10 }, (_, index) =>
      book({ readings: [{ finishedAt: ["2026-02-01", "2026-06-01", "2026-10-01"][index % 3] }] }),
    );
    // 4 en février, 3 en juin, 3 en octobre → juin et octobre à 6 pts, février à 8.
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.bestMonthByScore).toEqual({ month: "2026-02", score: 8 });

    const tie = Array.from({ length: 10 }, (_, index) =>
      book({ readings: [{ finishedAt: index < 5 ? "2026-03-01" : index < 8 ? "2026-08-01" : "2026-08-02" }] }),
    );
    // mars 5 BD = 10 pts, août 5 BD = 10 pts → égalité : août, le plus récent.
    expect(ready(deriveYearReview("2026", "2027-01", facts(tie))).bestMonthByScore).toEqual({ month: "2026-08", score: 10 });
  });
});

describe("deriveYearReview — le voyage de la pile", () => {
  it("part de la ligne de base + l'avant-année, compte entrées, sorties lues et cessions à part", () => {
    const books = [
      ...fullYearBooks(),
      book({ ownedSince: null }), // étagère d'avant, jamais lue : base +1, toujours là
      // L'étagère déclarée en 2025, lue en avril (#378) : elle attendait dans la pile — départ +1, sortie lue.
      book({ ownedSince: null, readings: [{ finishedAt: "2026-04-01" }] }),
      // Déclarée « possédé, déjà lu » le jour de sa lecture : jamais dans la pile (§3.3) — ni départ, ni sortie.
      book({ ownedSince: null, declaredAt: "2026-04-01T12:00:00Z", readings: [{ finishedAt: "2026-04-01" }] }),
      book({ purchasedAt: ["2025-11-01"] }), // avant l'année : départ +1
      book({ purchasedAt: ["2026-02-01"] }), // entrée de l'année
      book({ purchasedAt: ["2026-03-01"], readings: [{ finishedAt: "2026-03-15" }] }), // entrée + sortie lue
      book({ ownedSince: "2026-05-01", disposedAt: "2026-08-01" }), // entrée + cession
      book({ purchasedAt: ["2027-01-05"] }), // après l'année : ignoré
    ];
    const review = ready(deriveYearReview("2026", "2027-02", facts(books)));
    expect(review.pile).toMatchObject({ start: 3, entries: 3, exitsRead: 2, disposals: 1 });
    expect(review.pile.end).toBe(3 + 3 - 2 - 1);
  });

  it("une sortie SANS date d'un livre entré dans l'année : ni retirée du départ, ni dans les sorties (review #375)", () => {
    // Quatre achats d'avril marqués « lecture passée » sans date (#256), un achat de juin resté en pile.
    const books = [
      ...fullYearBooks(),
      ...Array.from({ length: 4 }, () => book({ purchasedAt: ["2026-04-10"], readings: [{ finishedAt: null }] })),
      book({ purchasedAt: ["2026-06-01"] }),
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.pile).toMatchObject({ start: 0, entries: 5, exitsRead: 0, disposals: 0, undatedExits: 4, end: 1 });
    // Le solde dit la vérité : un livre de plus, pas cinq.
    expect(review.pile.end - review.pile.start).toBe(1);
  });

  it("une sortie sans date d'un livre entré AVANT l'année rejoint la ligne de base (comme la courbe des Stats)", () => {
    const books = [...fullYearBooks(), book({ purchasedAt: ["2025-06-01"], readings: [{ finishedAt: null }] })];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.pile).toMatchObject({ start: 0, entries: 0, undatedExits: 0, end: 0 });
  });

  it("un livre d'avant l'année lu dans l'année est une sortie lue", () => {
    const books = [...fullYearBooks(), book({ purchasedAt: ["2025-06-01"], readings: [{ finishedAt: "2026-02-01" }] })];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.pile).toMatchObject({ start: 1, entries: 0, exitsRead: 1, end: 0 });
  });

  it("l'étagère déclarée APRÈS l'année n'est pas dans son stock — elle l'est dans celui de l'année de sa déclaration (#388)", () => {
    const declaredIn2027 = book({ ownedSince: null, declaredAt: "2027-03-10T12:00:00Z" });
    const books = [...fullYearBooks(), declaredIn2027, book({ ownedSince: null })]; // + une étagère de 2025
    // La story 2026, relue en avril 2027 : l'app ne connaissait pas ce livre en 2026.
    expect(ready(deriveYearReview("2026", "2027-04", facts(books))).pile).toMatchObject({ start: 1, end: 1 });
    // La story 2027 : il est sur l'étagère d'avant, sans date — dans le stock de départ.
    expect(ready(deriveYearReview("2027", "2028-01", facts([...books, ...fullYearBooks("2027")]))).pile).toMatchObject({ start: 2, end: 2 });
  });

  it("déclarée après l'année puis lue ou cédée : absente de cette année-là, ses sorties comptent dans la suivante (#388)", () => {
    const books = [
      ...fullYearBooks(),
      ...fullYearBooks("2027"),
      book({ ownedSince: null, declaredAt: "2027-01-05T12:00:00Z", readings: [{ finishedAt: "2027-02-01" }] }),
      book({ ownedSince: null, declaredAt: "2027-01-05T12:00:00Z", disposedAt: "2027-02-01" }),
    ];
    // Sans la borne, 2026 partirait de 2 et arriverait à 2.
    expect(ready(deriveYearReview("2026", "2028-01", facts(books))).pile).toMatchObject({ start: 0, end: 0 });
    expect(ready(deriveYearReview("2027", "2028-01", facts(books))).pile).toMatchObject({
      start: 2,
      exitsRead: 1,
      disposals: 1,
      end: 0,
    });
  });

  it("rouvrir une possession close ne la rajeunit pas : la première trace borne le stock (review #406)", () => {
    // Déclarée en août 2026, donnée en février 2027, redéclarée en juin 2027 : même ligne,
    // `declared_at` remis à juin, `created_at` intact — 2026 la garde.
    const reopened = book({ ownedSince: null, createdAt: "2026-08-01T12:00:00Z", declaredAt: "2027-06-10T12:00:00Z" });
    expect(ready(deriveYearReview("2026", "2027-08", facts([...fullYearBooks(), reopened]))).pile).toMatchObject({ start: 1, end: 1 });
  });

  it("racheté après un emprunt lu (#413) : rien ne bouge en 2026, la cession reste en 2025", () => {
    // Acheté en 2020, donné le 10/06/2025 (la cession crée la ligne), emprunté et lu le
    // 15/03/2026, racheté le 10/09/2026 : la porte rouvre la ligne, la cession pour frontière.
    const rebought = book({
      purchasedAt: ["2020-01-01", "2026-09-10"],
      ownedSince: null,
      reopenedAfter: "2025-06-10",
      createdAt: "2025-06-10T12:00:00Z",
      declaredAt: "2026-09-10T12:00:00Z",
      readings: [{ finishedAt: "2026-03-15" }],
    });
    const year2026 = ready(deriveYearReview("2026", "2027-01", facts([...fullYearBooks(), rebought]))).pile;
    expect(year2026).toMatchObject({ start: 0, entries: 0, exitsRead: 0, disposals: 0, end: 0 });
    expect(ready(deriveYearReview("2025", "2027-01", facts([...fullYearBooks("2025"), rebought]))).pile).toMatchObject({
      start: 1,
      disposals: 1,
      end: 0,
    });
  });

  it("une fusion garde le plus ancien declared_at sur la ligne conservée : 2026 garde le livre (review #406)", () => {
    // merge_books, deux possessions ouvertes : la ligne conservée (créée en 2027) prend la plus
    // ancienne déclaration (#387 : une possession close, elle, ne prête pas la sienne).
    const merged = book({ ownedSince: null, createdAt: "2027-02-01T12:00:00Z", declaredAt: "2026-08-01T12:00:00Z" });
    expect(ready(deriveYearReview("2026", "2027-03", facts([...fullYearBooks(), merged]))).pile).toMatchObject({ start: 1, end: 1 });
  });

  it("une fusion close + ouverte garde la première trace : 2026 garde le livre, quelle que soit la fiche gardée (#387)", () => {
    // Déclarée en mars 2026 sur une fiche, donnée en janvier 2027, redéclarée en février 2027 sur
    // l'autre, puis fusion : l'épisode courant (février 2027), la création la plus ancienne (mars 2026).
    const merged = book({ ownedSince: null, createdAt: "2026-03-01T12:00:00Z", declaredAt: "2027-02-01T12:00:00Z" });
    expect(ready(deriveYearReview("2026", "2027-03", facts([...fullYearBooks(), merged]))).pile).toMatchObject({ start: 1, end: 1 });
  });

  it("des traces illisibles ne retirent rien : le livre reste au stock, comme avant la borne", () => {
    const unreadable = book({ ownedSince: null, createdAt: "garbage", declaredAt: "garbage" });
    expect(ready(deriveYearReview("2026", "2027-01", facts([...fullYearBooks(), unreadable]))).pile.start).toBe(1);
  });

  it("une lecture d'emprunt de l'année le reste quand le livre est déclaré possédé l'année suivante (review #406)", () => {
    const borrowedThenOwned = book({ ownedSince: null, declaredAt: "2027-01-10T12:00:00Z", readings: [{ finishedAt: "2026-06-01" }] });
    const boughtLater = book({ purchasedAt: ["2027-01-10"], readings: [{ finishedAt: "2026-07-01" }] });
    const ownedBefore = book({ purchasedAt: ["2026-02-01"], readings: [{ finishedAt: "2026-08-01" }] });
    const review = ready(deriveYearReview("2026", "2027-02", facts([...fullYearBooks(), borrowedThenOwned, boughtLater, ownedBefore])));
    // fullYearBooks : 10 emprunts ; + les deux possédés seulement en 2027 ; pas celui acheté en février 2026.
    expect(review.pile.borrowedRead).toBe(12);
  });

  it("le jour de déclaration se lit dans le fuseau de l'app : le 31 décembre à 23 h 30 UTC, c'est déjà 2027 à Paris (#388)", () => {
    const lateNewYearsEve = book({ ownedSince: null, declaredAt: "2026-12-31T23:30:00Z" });
    const lastDayOfYear = book({ ownedSince: null, declaredAt: "2026-12-31T20:00:00Z" });
    expect(ready(deriveYearReview("2026", "2027-01", facts([...fullYearBooks(), lateNewYearsEve]))).pile.start).toBe(0);
    expect(ready(deriveYearReview("2026", "2027-01", facts([...fullYearBooks(), lastDayOfYear]))).pile.start).toBe(1);
  });

  it("une possession DATÉE garde sa date, même déclarée plus tard : « je le possède depuis mai 2025 » (#388)", () => {
    const books = [...fullYearBooks(), book({ ownedSince: "2025-05-01", declaredAt: "2027-03-10T12:00:00Z" })];
    expect(ready(deriveYearReview("2026", "2027-04", facts(books))).pile).toMatchObject({ start: 1, end: 1 });
  });

  it("les emprunts de l'année : le décompte médiathèque et le prêteur de l'année, sans toucher au reste (#439)", () => {
    const lena = { kind: "person" as const, name: "Léna" };
    const library = { kind: "library" as const, name: null };
    const lent = [
      book({ readings: [{ finishedAt: "2026-03-01", lender: lena }, { finishedAt: "2026-09-01", lender: lena }] }),
      book({ readings: [{ finishedAt: "2026-04-01", lender: { kind: "person", name: "léna" } }] }),
      book({ readings: [{ finishedAt: "2026-05-01", lender: library }] }),
      // Une lecture d'une autre année ne compte pas, même prêtée.
      book({ readings: [{ finishedAt: "2025-05-01", lender: { kind: "person", name: "Paul" } }] }),
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts([...fullYearBooks(), ...lent])));
    expect(review.pile.borrowedRead).toBe(14);
    expect(review.pile.borrowedFromLibrary).toBe(1);
    // Deux livres différents (la relecture ne compte pas deux fois) ; la graphie la plus récente.
    expect(review.pile.topLender).toEqual({ name: "Léna", bookCount: 2 });
    const unlent = lent.map((record) => ({ ...record, readings: record.readings.map((reading) => ({ ...reading, lender: null })) }));
    const plain = ready(deriveYearReview("2026", "2027-01", facts([...fullYearBooks(), ...unlent])));
    expect(plain.pile).toEqual({ ...review.pile, borrowedFromLibrary: 0, topLender: null });
    expect(plain.score).toEqual(review.score);
  });

  it("une lecture de livre jamais possédé est un emprunt : des points, pas de pile", () => {
    const books = [...fullYearBooks(), book({ readings: [{ finishedAt: "2026-06-01" }] })];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.pile.borrowedRead).toBe(11); // fullYearBooks n'a ni achat ni possession
    expect(review.pile.entries).toBe(0);
  });
});

describe("deriveYearReview — goûts, distinctions, série, éditeur, rythme", () => {
  it("la catégorie reine : la plus lue ; à égalité, celle qui rapporte le plus", () => {
    const books = [
      ...Array.from({ length: 5 }, (_, index) => book({ category: "manga", readings: [{ finishedAt: `2026-0${index + 1}-01` }] })),
      ...Array.from({ length: 5 }, (_, index) => book({ category: "roman", readings: [{ finishedAt: `2026-0${index + 1}-02` }] })),
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.categories.top).toEqual({ category: "roman", count: 5, points: 25 });
    expect(review.categories.points.manga).toBe(5);
  });

  it("les mieux notés : toutes les lectures à la meilleure note, la plus récente d'abord", () => {
    const books = [
      ...fullYearBooks(),
      book({ title: "A", readings: [{ finishedAt: "2026-02-01", rating: 5 }] }),
      book({ title: "B", readings: [{ finishedAt: "2026-07-01", rating: 5 }] }),
      book({ title: "C", readings: [{ finishedAt: "2026-08-01", rating: 4 }] }),
      book({ title: "D", readings: [{ finishedAt: "2025-08-01", rating: 5 }] }),
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.topRated?.rating).toBe(5);
    expect(review.topRated?.readings.map((reading) => reading.title)).toEqual(["B", "A"]);
  });

  it("les distinctions de l'année, mois par mois puis dans l'ordre des types ; une lecture disparue ne se raconte plus", () => {
    const books = fullYearBooks();
    const picks = [
      { month: "2026-09", kind: "favorite" as const, readingId: books[5].readings[0].id },
      { month: "2026-03", kind: "bad_surprise" as const, readingId: books[0].readings[0].id },
      { month: "2026-03", kind: "favorite" as const, readingId: books[1].readings[0].id },
      { month: "2025-12", kind: "favorite" as const, readingId: books[2].readings[0].id },
      { month: "2026-05", kind: "good_surprise" as const, readingId: "lecture-disparue" },
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books, { picks })));
    expect(review.picks.map((pick) => `${pick.month} ${pick.kind}`)).toEqual(["2026-03 favorite", "2026-03 bad_surprise", "2026-09 favorite"]);
  });

  it("l'œuvre de l'année (#373) : élue parmi les coups de cœur de l'année, avec son mot", () => {
    const books = fullYearBooks();
    const favorite = books[1].readings[0].id;
    const picks = [
      { month: "2026-03", kind: "favorite" as const, readingId: favorite },
      { month: "2026-04", kind: "good_surprise" as const, readingId: books[3].readings[0].id },
      { month: "2025-12", kind: "favorite" as const, readingId: books[2].readings[0].id },
    ];
    const elected = ready(deriveYearReview("2026", "2027-01", facts(books, { picks, yearWork: { readingId: favorite, comment: "Un choc" } })));
    expect(elected.yearWork).toEqual({ readingId: favorite, comment: "Un choc", month: "2026-03", title: books[1].title, coverUrl: null });
    // Les candidates : les seuls coups de cœur de l'année.
    expect(yearWorkCandidates(elected.picks).map((pick) => pick.readingId)).toEqual([favorite]);
  });

  it("l'œuvre de l'année qui n'est plus candidate ne se raconte pas", () => {
    const books = fullYearBooks();
    const picks = [
      { month: "2026-04", kind: "good_surprise" as const, readingId: books[3].readings[0].id },
      { month: "2025-12", kind: "favorite" as const, readingId: books[2].readings[0].id },
    ];
    // Une bonne surprise, un coup de cœur d'une autre année, une lecture disparue : aucun n'est l'œuvre de l'année.
    for (const readingId of [books[3].readings[0].id, books[2].readings[0].id, "lecture-disparue"]) {
      expect(ready(deriveYearReview("2026", "2027-01", facts(books, { picks, yearWork: { readingId, comment: null } }))).yearWork).toBeNull();
    }
    expect(resolveYearWork([], null)).toBeNull();
  });

  it("une lecture coup de cœur de deux mois reste UNE candidate, au premier mois (review #423)", () => {
    const pick = (month: string, readingId: string) => ({ month, kind: "favorite" as const, readingId, title: readingId, coverUrl: null });
    const candidates = yearWorkCandidates([pick("2026-02", "a"), pick("2026-03", "b"), pick("2026-05", "a")]);
    expect(candidates.map(({ month, readingId }) => `${month}:${readingId}`)).toEqual(["2026-02:a", "2026-03:b"]);
  });

  it("la série : celle qui gagne le plus de tomes (livres, pas relectures), au-dessus du seuil", () => {
    const books = [
      ...fullYearBooks(),
      book({ seriesName: "Frieren", readings: [{ finishedAt: "2026-02-01" }, { finishedAt: "2026-03-01" }] }),
      book({ seriesName: "Frieren", readings: [{ finishedAt: "2026-04-01" }] }),
      book({ seriesName: "Frieren", readings: [{ finishedAt: "2025-04-01" }] }),
      book({ seriesName: "Blacksad", readings: [{ finishedAt: "2026-05-01" }] }),
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.series).toEqual({ name: "Frieren", readThisYear: 2, readTotal: 3 });
  });

  it("pas d'écran série sous le seuil, pas d'écran éditeur sous trois lectures", () => {
    const books = [
      ...fullYearBooks(),
      book({ seriesName: "Blacksad", publisher: "Dargaud", readings: [{ finishedAt: "2026-05-01" }] }),
      book({ publisher: "Dargaud", readings: [{ finishedAt: "2026-05-02" }] }),
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(books)));
    expect(review.series).toBeNull();
    expect(review.publisher).toBeNull();

    const more = [...books, book({ publisher: "Dargaud", readings: [{ finishedAt: "2026-06-02" }] })];
    expect(ready(deriveYearReview("2026", "2027-01", facts(more))).publisher).toEqual({ name: "Dargaud", count: 3 });
  });

  it("abandons et reprises de l'année seulement", () => {
    const readingEvents = [
      { id: 1, readingId: "r1", status: "reading" as const, occurredAt: "2026-02-01T00:00:00+00:00" },
      { id: 2, readingId: "r1", status: "abandoned" as const, occurredAt: "2026-03-01T00:00:00+00:00" },
      { id: 3, readingId: "r1", status: "reading" as const, occurredAt: "2026-06-01T00:00:00+00:00" },
      { id: 4, readingId: "r2", status: "reading" as const, occurredAt: "2025-02-01T00:00:00+00:00" },
      { id: 5, readingId: "r2", status: "abandoned" as const, occurredAt: "2025-03-01T00:00:00+00:00" },
    ];
    const review = ready(deriveYearReview("2026", "2027-01", facts(fullYearBooks(), { readingEvents })));
    expect(review.rhythm).toEqual({ abandons: 1, resumptions: 1 });
  });
});

describe("deriveYearReview — l'arrivée dans l'app", () => {
  it("arrivée dans l'année : le mois est connu, les mois d'avant sont marqués « daté après coup »", () => {
    const review = ready(deriveYearReview("2026", "2027-01", facts(fullYearBooks(), { arrivalMonth: "2026-07" })));
    expect(review.arrivalMonth).toBe("2026-07");
    expect(review.months.find((month) => month.month === "2026-03")?.beforeArrival).toBe(true);
    expect(review.months.find((month) => month.month === "2026-09")?.beforeArrival).toBe(false);
    // Les lectures rétrodatées d'avant l'arrivée COMPTENT (leurs points sont déjà dans leurs bilans).
    expect(review.volume.finished).toBe(10);
  });

  it("arrivée une année d'AVANT : rien à signaler", () => {
    const review = ready(deriveYearReview("2026", "2027-01", facts(fullYearBooks(), { arrivalMonth: "2025-03" })));
    expect(review.arrivalMonth).toBeNull();
    expect(review.arrivedAfterYear).toBe(false);
    expect(review.months.every((month) => !month.beforeArrival)).toBe(true);
  });

  it("arrivée une année d'APRÈS : l'app ne suivait pas encore, tous les mois sont « datés après coup »", () => {
    const review = ready(deriveYearReview("2025", "2027-01", facts(fullYearBooks().map((record) => ({
      ...record,
      readings: record.readings.map((reading) => ({ ...reading, finishedAt: reading.finishedAt?.replace("2026-", "2025-") ?? null })),
    })), { arrivalMonth: "2026-07" })));
    expect(review.arrivalMonth).toBeNull();
    expect(review.arrivedAfterYear).toBe(true);
    expect(review.months.every((month) => month.beforeArrival)).toBe(true);
  });
});
