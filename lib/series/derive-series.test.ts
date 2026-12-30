import { describe, expect, it } from "vitest";
import {
  deriveSeries,
  deriveSeriesProgress,
  MAX_PLAUSIBLE_VOLUMES,
  MIN_BOOKS_TO_SHOW_SERIES,
  nextInPileBookIds,
  summarizeSeries,
  volumeByNumberOf,
  type SeriesBookFact,
  type SeriesFact,
} from "./derive-series";

/**
 * Les cas du proto (`docs/protos/proto-series.html`, données SERIES) transposés
 * en tests, plus les cas limites de #291 : total déclaré inférieur au possédé,
 * indice GCD, emprunt lu, tome lu sans numéro.
 */

const series = (overrides: Partial<SeriesFact> = {}): SeriesFact => ({
  id: "s1",
  name: "Lastman",
  category: "bd",
  totalVolumes: null,
  isOngoing: false,
  factDeclaredBy: null,
  factDeclaredAt: null,
  factSource: "human",
  humanTotalVolumes: null,
  humanIsOngoing: null,
  humanDeclaredBy: null,
  humanDeclaredAt: null,
  factLockedAt: null,
  factConfirmedBy: null,
  ...overrides,
});

const declared = (overrides: Partial<SeriesFact>): Partial<SeriesFact> => ({
  factDeclaredBy: "lena",
  factDeclaredAt: "2026-09-14T10:00:00Z",
  ...overrides,
});

type State = "read" | "pile" | "borrowed-read" | "disposed" | "wish" | "loan";

/** Un tome dans un état donné — les faits sont ceux de la règle de pile (§4.6/§4.13). */
const volume = (number: string | null, state: State, seriesId = "s1"): SeriesBookFact => ({
  id: `b-${seriesId}-${number ?? "x"}-${state}`,
  seriesId,
  title: `Tome ${number ?? "?"}`,
  category: "bd",
  issueNumber: number,
  coverUrl: null,
  publisher: null,
  purchases: [],
  readings:
    state === "read" || state === "borrowed-read"
      ? [{ status: "finished", startedAt: null, finishedAt: "2026-08-01", deletedAt: null }]
      : [],
  ownerships:
    state === "borrowed-read"
      ? []
      : state === "disposed"
        ? [{ ownedSince: "2026-01-01", disposedAt: "2026-06-01", deletedAt: null, declaredAt: "2026-01-01T12:00:00Z", reopenedAfter: null }]
        : state === "wish" || state === "loan"
          ? []
          : [{ ownedSince: "2026-01-01", disposedAt: null, deletedAt: null, declaredAt: "2026-01-01T12:00:00Z", reopenedAfter: null }],
  isWished: state === "wish",
});

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const volumes = (numbers: number[], state: State) => numbers.map((number) => volume(String(number), state));

describe("deriveSeriesProgress — lus · dans la pile · total", () => {
  it("Lastman : 8 lus, 2 en pile, total 12 → en cours, à lire ensuite le 9 qui est dans la pile", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 12 })), [
      ...volumes(range(1, 8), "read"),
      ...volumes([9, 10], "pile"),
    ]);
    expect(progress).toMatchObject({
      read: 8,
      pile: 2,
      totalVolumes: 12,
      gridMax: 12,
      status: "in-progress",
      next: { kind: "read-next", number: 9, bookId: "b-s1-9-pile" },
      isVisible: true,
    });
    expect(progress.readNumbers).toEqual(range(1, 8));
    expect(progress.pileNumbers).toEqual([9, 10]);
  });

  it("One Piece : parution en cours, 12 lus, 4 en pile → en cours, le 13 est dans la pile, grille jusqu'au plus grand possédé", () => {
    const progress = deriveSeriesProgress(series(declared({ isOngoing: true })), [
      ...volumes(range(1, 12), "read"),
      ...volumes(range(13, 16), "pile"),
    ]);
    expect(progress).toMatchObject({ status: "in-progress", gridMax: 16, next: { kind: "read-next", number: 13 } });
  });

  it("Saga : 3 lus, pas de total → « total à déclarer », aucun suivant annoncé", () => {
    const progress = deriveSeriesProgress(series(), volumes([1, 2, 3], "read"));
    expect(progress).toMatchObject({ status: "unknown-total", gridMax: 3, next: null, isVisible: true });
  });

  it("Saga, total déclaré 10 → « il te manque le tome 4 »", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 10 })), volumes([1, 2, 3], "read"));
    expect(progress).toMatchObject({ status: "in-progress", gridMax: 10, next: { kind: "missing", number: 4 } });
  });

  it("Le Trône de fer : un tome LU sans numéro → approximatif, jauge et suivant muets", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 15 })), [
      volume("1", "read"),
      volume(null, "read"),
      volume("3", "pile"),
    ]);
    expect(progress).toMatchObject({ status: "approximate", unnumberedRead: 1, next: null, read: 2, pile: 1 });
  });

  it("un tome EN PILE sans numéro ne bloque rien : il est juste hors grille", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 5 })), [
      volume("1", "read"),
      volume(null, "pile"),
      volume("2", "pile"),
    ]);
    expect(progress).toMatchObject({ status: "in-progress", unnumberedRead: 0, pile: 2, next: { kind: "read-next", number: 2 } });
  });

  it("Frieren : parution en cours, tout le possédé est lu → à jour", () => {
    const progress = deriveSeriesProgress(series(declared({ isOngoing: true })), volumes(range(1, 6), "read"));
    expect(progress).toMatchObject({ status: "up-to-date", next: { kind: "up-to-date" }, missing: null });
  });

  it("Absolute Superman (#307) : parution en cours, tome 1 lu, GCD en connaît 2 → le 2 manque, la grille va à 2", () => {
    const progress = deriveSeriesProgress(series(declared({ isOngoing: true, factSource: "gcd" })), volumes([1], "read"), [
      { source: "gcd", value: 2, label: null },
    ]);
    expect(progress).toMatchObject({ status: "in-progress", gridMax: 2, missing: 1, next: { kind: "missing", number: 2 } });
  });

  it("« À jour » exige d'avoir lu tout ce qui est paru et connu : tomes 1-2 lus, plancher 2 → à jour, rien ne manque", () => {
    const progress = deriveSeriesProgress(series(declared({ isOngoing: true })), volumes([1, 2], "read"), [{ source: "gcd", value: 2, label: null }]);
    expect(progress).toMatchObject({ status: "up-to-date", gridMax: 2, missing: 0 });
  });

  it("Dungeon Crawler Carl : un seul tome lu, aucun fait, mais la BnF en connaît 3 → visible, il te manque le tome 2", () => {
    const progress = deriveSeriesProgress(series(), volumes([1], "read"), [{ source: "bnf", value: 3, label: "Lorestone" }]);
    expect(progress).toMatchObject({ isVisible: true, gridMax: 3, missing: 2, next: { kind: "missing", number: 2 }, status: "unknown-total" });
    // Sans plancher ni fait : replié, comme avant.
    expect(deriveSeriesProgress(series(), volumes([1], "read")).isVisible).toBe(false);
  });

  it("un plancher d'édition plus bas que le possédé ne rétrécit rien", () => {
    const progress = deriveSeriesProgress(series(), volumes([1, 2, 3, 5], "read"), [{ source: "bnf", value: 3, label: "Lorestone" }]);
    expect(progress).toMatchObject({ gridMax: 5, missing: 1, next: { kind: "missing", number: 4 } });
  });

  it("avec un total déclaré, la grille reste bornée au total : le plancher qui dépasse est seulement signalé", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 12 })), volumes(range(1, 12), "read"), [{ source: "gcd", value: 15, label: null }]);
    expect(progress).toMatchObject({ status: "complete", gridMax: 12, missing: 0 });
    expect(progress.knownMax[0]).toEqual({ source: "gcd", value: 15, label: null });
  });

  it("un plancher GCD de 209 numéros (Wolverine Panini) borne la grille à 209 — le composant plafonne l'affichage", () => {
    const progress = deriveSeriesProgress(series(declared({ isOngoing: true })), volumes([1], "read"), [{ source: "gcd", value: 209, label: null }]);
    expect(progress).toMatchObject({ gridMax: 209, missing: 208 });
  });

  it("un plancher au-delà du plausible (erreur de saisie chez la source) ne borne pas la grille — il reste listé (review #310)", () => {
    const progress = deriveSeriesProgress(series(declared({ isOngoing: true })), volumes([1], "read"), [
      { source: "gcd", value: MAX_PLAUSIBLE_VOLUMES + 1, label: null },
    ]);
    expect(progress).toMatchObject({ gridMax: 1, missing: null, status: "up-to-date" });
    expect(progress.knownMax[0]?.value).toBe(MAX_PLAUSIBLE_VOLUMES + 1);
    expect(deriveSeriesProgress(series(declared({ isOngoing: true })), volumes([1], "read"), [{ source: "gcd", value: MAX_PLAUSIBLE_VOLUMES, label: null }]).gridMax).toBe(
      MAX_PLAUSIBLE_VOLUMES,
    );
  });

  it("l'éditeur de la série est celui de la majorité des tomes", () => {
    const books = [
      { ...volume("1", "read"), publisher: "Panini comics (Nice)" },
      { ...volume("2", "read"), publisher: "Panini comics (Nice)" },
      { ...volume("3", "pile"), publisher: "Urban comics" },
      { ...volume("4", "pile"), publisher: null },
    ];
    expect(deriveSeriesProgress(series(), books).publisher).toBe("Panini comics (Nice)");
    expect(deriveSeriesProgress(series(), [{ ...volume("1", "read"), publisher: null }]).publisher).toBeNull();
  });

  it("Blacksad : 7 tomes lus sur 7 déclarés → complète", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 7 })), volumes(range(1, 7), "read"));
    expect(progress).toMatchObject({ status: "complete", next: { kind: "complete" } });
  });

  it("un trou derrière : tomes 1 et 3 lus → c'est le 2 qu'on propose (règle #30), à acheter s'il manque", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 5 })), volumes([1, 3], "read"));
    expect(progress.next).toEqual({ kind: "missing", number: 2 });
  });

  it("total déclaré INFÉRIEUR au possédé : la grille suit le total, le surplus reste compté", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 3 })), [
      ...volumes([1, 2, 3], "read"),
      volume("4", "pile"),
    ]);
    // Les tomes 1..3 sont lus : complète au sens du total déclaré ; le 4 est
    // dans la pile et sera visible dans la fiche (gridMax = 3, mais pile = 1).
    expect(progress).toMatchObject({ status: "complete", gridMax: 3, pile: 1 });
  });

  it("un emprunt lu compte comme lu, sans jamais entrer dans la pile", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 3 })), [
      volume("1", "borrowed-read"),
      volume("2", "pile"),
    ]);
    expect(progress).toMatchObject({ read: 1, pile: 1, next: { kind: "read-next", number: 2 } });
  });

  it("un tome cédé n'est ni lu ni dans la pile", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 3 })), [
      volume("1", "read"),
      volume("2", "disposed"),
    ]);
    expect(progress).toMatchObject({ read: 1, pile: 0, next: { kind: "missing", number: 2 } });
    expect(progress.volumes.find((candidate) => candidate.number === 2)?.state).toBe("other");
  });

  it("deux exemplaires du même tome comptent deux livres lus mais un seul numéro", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 2 })), [
      volume("1", "read"),
      { ...volume("1", "read"), id: "b-dup" },
    ]);
    expect(progress).toMatchObject({ read: 2, readNumbers: [1], next: { kind: "missing", number: 2 } });
  });

  it("les planchers sont transportés tels quels, du plus grand au plus petit — jamais une vérité", () => {
    const progress = deriveSeriesProgress(series(), volumes([1, 2], "read"), [
      { source: "gcd", value: 15, label: null },
      { source: "bnf", value: 111, label: "Glénat" },
    ]);
    expect(progress.knownMax.map((known) => known.value)).toEqual([111, 15]);
    expect(progress.status).toBe("unknown-total");
  });

  it("les tomes pas possédés se comptent dès qu'un total ou un plancher dit ce qui existe — jamais sans (#307)", () => {
    const withTotal = deriveSeriesProgress(series(declared({ totalVolumes: 12 })), [...volumes([1, 2, 3], "read"), volume("5", "pile")]);
    expect(withTotal.missing).toBe(8); // 4, 6..12
    expect(deriveSeriesProgress(series(), volumes([1, 3], "read")).missing).toBeNull();
    expect(deriveSeriesProgress(series(declared({ isOngoing: true })), volumes([1, 2], "read")).missing).toBeNull();
    expect(deriveSeriesProgress(series(), volumes([1, 3], "read"), [{ source: "gcd", value: 4, label: null }]).missing).toBe(2); // 2, 4
  });

  it("un tome 0 lu (prologue) ne compte pas pour « complète » (review #295)", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 3 })), volumes([0, 1, 2], "read"));
    expect(progress).toMatchObject({ status: "in-progress", next: { kind: "missing", number: 3 } });
  });

  it("deux tomes cédés ne font pas une série à suivre : sous le seuil (review #295)", () => {
    const progress = deriveSeriesProgress(series(), [volume("1", "disposed"), volume("2", "disposed")]);
    expect(progress.isVisible).toBe(false);
    // Avec un tome lu et un dans la pile, si.
    expect(deriveSeriesProgress(series(), [volume("1", "read"), volume("2", "pile")]).isVisible).toBe(true);
  });

  it("la catégorie affichée est celle de la majorité des tomes, pas la colonne de la série (review #295)", () => {
    const progress = deriveSeriesProgress(series({ category: "comics" }), [
      { ...volume("1", "read"), category: "manga" },
      { ...volume("2", "read"), category: "manga" },
      { ...volume("3", "pile"), category: "bd" },
    ]);
    expect(progress.category).toBe("manga");
    // Sans livre, la colonne sert de repli.
    expect(deriveSeriesProgress(series({ category: "comics" }), []).category).toBe("comics");
  });

  it("un numéro non canonique (« Tome 02 ») est lu comme 2", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 3 })), [volume("Tome 02", "read")]);
    expect(progress.readNumbers).toEqual([2]);
  });
});

describe("summarizeSeries — la moisson pour les Stats (lot C)", () => {
  const list = [
    deriveSeriesProgress(series({ id: "lastman", name: "Lastman", ...declared({ totalVolumes: 12 }) }), [
      ...volumes(range(1, 8), "read").map((book) => ({ ...book, seriesId: "lastman" })),
      ...volumes([9, 10], "pile").map((book) => ({ ...book, seriesId: "lastman" })),
    ]),
    deriveSeriesProgress(series({ id: "saga", name: "Saga", ...declared({ totalVolumes: 10 }) }), volumes([1, 2, 3], "read").map((book) => ({ ...book, seriesId: "saga" }))),
    deriveSeriesProgress(series({ id: "frieren", name: "Frieren", ...declared({ isOngoing: true }) }), volumes(range(1, 6), "read").map((book) => ({ ...book, seriesId: "frieren" }))),
    deriveSeriesProgress(series({ id: "blacksad", name: "Blacksad", ...declared({ totalVolumes: 7 }) }), volumes(range(1, 7), "read").map((book) => ({ ...book, seriesId: "blacksad" }))),
    deriveSeriesProgress(series({ id: "onepiece", name: "One Piece", ...declared({ isOngoing: true }) }), [
      ...volumes(range(1, 12), "read").map((book) => ({ ...book, seriesId: "onepiece" })),
      ...volumes(range(13, 16), "pile").map((book) => ({ ...book, seriesId: "onepiece" })),
    ]),
  ];

  it("compte les états, la dette, les plus grosses dettes et les suivants — dans la pile d'abord", () => {
    const summary = summarizeSeries(list);
    expect(summary).toMatchObject({ inProgress: 3, upToDate: 1, complete: 1, debt: 6 });
    expect(summary.topDebt.map((entry) => [entry.name, entry.pile])).toEqual([
      ["One Piece", 4],
      ["Lastman", 2],
    ]);
    expect(summary.nextToRead.map((entry) => [entry.name, entry.next.kind])).toEqual([
      ["Lastman", "read-next"],
      ["One Piece", "read-next"],
      ["Saga", "missing"],
    ]);
  });

  it("« À jour » dans les Stats suit le plancher (#307) : Frieren avec 7 tomes parus d’après GCD n’est plus à jour", () => {
    const frieren = deriveSeriesProgress(
      series({ id: "frieren", name: "Frieren", ...declared({ isOngoing: true }) }),
      volumes(range(1, 6), "read").map((book) => ({ ...book, seriesId: "frieren" })),
      [{ source: "gcd", value: 7, label: null }],
    );
    const summary = summarizeSeries([...list.filter((progress) => progress.seriesId !== "frieren"), frieren]);
    expect(summary).toMatchObject({ inProgress: 4, upToDate: 0, complete: 1 });
    expect(summary.nextToRead.map((entry) => [entry.name, entry.next.kind])).toContainEqual(["Frieren", "missing"]);
  });

  it("le vivier « on continue une série » = les tomes suivants déjà dans la pile", () => {
    // Les ids viennent de la fixture `volume()` (série par défaut « s1 » dans l'id, remappée ensuite).
    expect(nextInPileBookIds(list)).toEqual(new Set(["b-s1-9-pile", "b-s1-13-pile"]));
  });

  it("une liste vide donne une moisson vide", () => {
    expect(summarizeSeries([])).toEqual({ inProgress: 0, upToDate: 0, complete: 0, debt: 0, topDebt: [], nextToRead: [] });
  });
});

describe("deriveSeries — la liste", () => {
  const a = series({ id: "a", name: "One Piece" });
  const b = series({ id: "b", name: "Blacksad" });
  const single = series({ id: "c", name: "Solo" });
  const singleDeclared = series(declared({ id: "d", name: "Déclarée", totalVolumes: 3 }));

  it(`ignore les séries de moins de ${MIN_BOOKS_TO_SHOW_SERIES} livres, sauf celles qui ont un fait déclaré`, () => {
    const list = deriveSeries(
      [a, b, single, singleDeclared],
      [
        ...volumes([1, 2], "read").map((book) => ({ ...book, seriesId: "a" })),
        ...volumes([1, 2], "read").map((book) => ({ ...book, seriesId: "b" })),
        { ...volume("1", "read"), seriesId: "c" },
        { ...volume("1", "read"), seriesId: "d" },
      ],
    );
    expect(list.map((progress) => progress.seriesId)).toEqual(["b", "a", "d"]); // 2 lus, 2 lus (nom), puis 1 lu
  });

  it("un tome isolé avec un fait — humain ou posé par GCD — passe le seuil (décision du 14/09/2026)", () => {
    const gcdDeclared = series(declared({ id: "g", name: "Ippo", isOngoing: true, factSource: "gcd" }));
    expect(deriveSeries([gcdDeclared], [{ ...volume("1", "read"), seriesId: "g" }]).map((progress) => progress.seriesId)).toEqual(["g"]);
    expect(deriveSeries([singleDeclared], [{ ...volume("1", "read"), seriesId: "d" }]).map((progress) => progress.seriesId)).toEqual(["d"]);
  });

  it("avec includeHidden, les séries sous le seuil sont rendues APRÈS les visibles", () => {
    const list = deriveSeries(
      [a, single],
      [...volumes([1, 2], "read").map((book) => ({ ...book, seriesId: "a" })), { ...volume("1", "read"), seriesId: "c" }],
      new Map(),
      { includeHidden: true },
    );
    expect(list.map((progress) => [progress.seriesId, progress.isVisible])).toEqual([
      ["a", true],
      ["c", false],
    ]);
  });

  it("une série à commencer (rien de lu, des tomes en pile) vient après les en cours, avant les à jour (#323/#325)", () => {
    const list = deriveSeries(
      [a, b],
      [
        ...volumes([1], "read").map((book) => ({ ...book, seriesId: "a" })),
        ...volumes([2, 3, 4], "pile").map((book) => ({ ...book, seriesId: "a" })),
        ...volumes([1], "pile").map((book) => ({ ...book, seriesId: "b" })),
        ...volumes([2], "pile").map((book) => ({ ...book, seriesId: "b" })),
      ],
    );
    expect(list.map((progress) => [progress.seriesId, progress.isNotStarted])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    // Par groupe (#325) : en cours, à commencer, à jour, complètes.
    const grouped = deriveSeries(
      [
        series({ id: "done", name: "Done", ...declared({ totalVolumes: 2 }) }),
        series({ id: "upd", name: "Upd", ...declared({ isOngoing: true }) }),
        series({ id: "run", name: "Run", ...declared({ totalVolumes: 5 }) }),
        series({ id: "new", name: "New", ...declared({ totalVolumes: 5 }) }),
      ],
      [
        ...volumes([1, 2], "read").map((book) => ({ ...book, seriesId: "done" })),
        ...volumes([1, 2], "read").map((book) => ({ ...book, seriesId: "upd" })),
        ...volumes([1], "read").map((book) => ({ ...book, seriesId: "run" })),
        ...volumes([1, 2, 3], "pile").map((book) => ({ ...book, seriesId: "new" })),
      ],
    );
    expect(grouped.map((progress) => progress.seriesId)).toEqual(["run", "new", "upd", "done"]);
    expect(deriveSeriesProgress(series(), volumes([1, 2], "read")).isNotStarted).toBe(false);
    expect(deriveSeriesProgress(series(), [volume("1", "disposed")]).isNotStarted).toBe(false);
  });

  it("trie par dette décroissante, puis lus décroissants, puis nom", () => {
    const list = deriveSeries(
      [a, b],
      [
        ...volumes([1], "read").map((book) => ({ ...book, seriesId: "a" })),
        ...volumes([2, 3, 4], "pile").map((book) => ({ ...book, seriesId: "a" })),
        ...volumes([1, 2, 3], "read").map((book) => ({ ...book, seriesId: "b" })),
        ...volumes([4], "pile").map((book) => ({ ...book, seriesId: "b" })),
      ],
    );
    expect(list.map((progress) => [progress.seriesId, progress.pile, progress.read])).toEqual([
      ["a", 3, 1],
      ["b", 1, 3],
    ]);
  });

  it("l'indice GCD se lit par série", () => {
    const list = deriveSeries([a], volumes([1, 2], "read").map((book) => ({ ...book, seriesId: "a" })), new Map([["a", [{ source: "gcd" as const, value: 108, label: null }]]]));
    expect(list[0].knownMax[0]?.value).toBe(108);
  });
});

describe("les envies dans une série (#384, §4.22) — affichées, ni comptées, ni manquantes", () => {
  it("un tome en envie est « ♡ Envie » dans la grille, hors des lus et de la pile", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 4 })), [...volumes([1, 2], "read"), volume("3", "wish")]);
    expect(progress.volumes.find((entry) => entry.number === 3)?.state).toBe("wish");
    expect(progress.read).toBe(2);
    expect(progress.pile).toBe(0);
  });

  it("une envie ne manque pas : « il te manque » la saute, et le compte des manquants aussi", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 4 })), [...volumes([1, 2], "read"), volume("3", "wish")]);
    expect(progress.next).toEqual({ kind: "wished", number: 3, bookId: "b-s1-3-wish" });
    expect(progress.missing).toBe(1); // le T.4 seul
  });

  it("Blacksad : 6 lus, le T.7 convoité, rien de déclaré — le suivant est l'envie, sans élargir la grille", () => {
    const progress = deriveSeriesProgress(series(), [...volumes(range(1, 6), "read"), volume("7", "wish")]);
    expect(progress.gridMax).toBe(6);
    expect(progress.next).toEqual({ kind: "wished", number: 7, bookId: "b-s1-7-wish" });
    expect(progress.missing).toBeNull();
  });

  it("une envie lointaine ne déclenche jamais « il te manque » pour les tomes d'entre-deux", () => {
    const progress = deriveSeriesProgress(series(), [...volumes([1, 2], "read"), volume("9", "wish")]);
    expect(progress.gridMax).toBe(2);
    expect(progress.next).toBeNull();
    expect(progress.missing).toBeNull();
  });

  it("le seuil ne compte pas l'envie : un lu + une envie restent sous le seuil", () => {
    expect(deriveSeriesProgress(series(), [volume("1", "read"), volume("2", "wish")]).isVisible).toBe(false);
  });

  it("une série d'envies seules n'apparaît nulle part — même avec un fait, même repliée", () => {
    const wishOnly = series(declared({ id: "s1", totalVolumes: 10 }));
    const progress = deriveSeriesProgress(wishOnly, [volume("1", "wish"), volume("2", "wish")]);
    expect(progress.isWishOnly).toBe(true);
    expect(progress.isVisible).toBe(false);
    expect(deriveSeries([wishOnly], [volume("1", "wish"), volume("2", "wish")], new Map(), { includeHidden: true })).toEqual([]);
  });

  it("un emprunt en cours n'est pas un tome : ni série visible, ni manquant compté (review #425, B1)", () => {
    // One Piece : AniList connaît 107 tomes, j'emprunte le T.5 — la fiche n'a aucune trace.
    const onePiece = series(declared({ id: "s1", totalVolumes: 107 }));
    const loanOnly = deriveSeriesProgress(onePiece, [volume("5", "loan")], [{ source: "gcd", value: 107, label: null }]);
    expect(loanOnly.volumes).toEqual([]);
    expect(loanOnly.isWishOnly).toBe(true);
    expect(loanOnly.isVisible).toBe(false);
    expect(deriveSeries([onePiece], [volume("5", "loan")], new Map(), { includeHidden: true })).toEqual([]);
    // À côté de tomes à soi, l'emprunt ne s'affiche pas : il ne compte ni ne figure dans la grille.
    const mixed = deriveSeriesProgress(onePiece, [...volumes([1, 2], "read"), volume("5", "loan")]);
    expect(mixed.volumes.map((candidate) => candidate.number)).toEqual([1, 2]);
    expect(mixed.read).toBe(2);
    expect(mixed.isVisible).toBe(true);
  });

  it("un tome cédé laisse une trace : il reste un tome de sa série", () => {
    expect(deriveSeriesProgress(series(), [volume("1", "disposed")]).volumes).toHaveLength(1);
  });

  it("la moisson des Stats ne propose jamais une envie comme « à lire ensuite »", () => {
    const progress = deriveSeriesProgress(series(declared({ totalVolumes: 4 })), [...volumes([1, 2], "read"), volume("3", "wish")]);
    expect(summarizeSeries([progress]).nextToRead).toEqual([]);
    expect(nextInPileBookIds([progress]).size).toBe(0);
  });
});

describe("les envies dans une série — suites de la review #395", () => {
  it("deux fiches au même numéro : la plus avancée l'emporte dans la grille, quel que soit l'ordre (M1)", () => {
    const wished = volume("3", "wish");
    const inPile = volume("3", "pile");
    for (const books of [[wished, inPile], [inPile, wished]]) {
      const progress = deriveSeriesProgress(series(declared({ totalVolumes: 4 })), [...volumes([1, 2], "read"), ...books]);
      expect(volumeByNumberOf(progress.volumes).get(3)?.state).toBe("pile");
    }
    const readAndWished = deriveSeriesProgress(series(), [volume("2", "wish"), volume("2", "read")]);
    expect(volumeByNumberOf(readAndWished.volumes).get(2)?.state).toBe("read");
  });

  it("la pile l'emporte sur l'envie pour un même livre (une envie sur un livre possédé, par erreur)", () => {
    const owned = { ...volume("1", "pile"), isWished: true };
    expect(deriveSeriesProgress(series(), [owned]).volumes[0].state).toBe("pile");
  });

  it("la catégorie de la série suit les tomes lus ou dans la pile, pas les envies devinées (N1)", () => {
    const manga = { ...volume("1", "read"), category: "manga" as const };
    const wishes = [volume("2", "wish"), volume("3", "wish")]; // devinées « bd » par le builder
    expect(deriveSeriesProgress(series({ category: "bd" }), [manga, ...wishes]).category).toBe("manga");
  });

  it("le décompte porte les envies à part", () => {
    expect(deriveSeriesProgress(series(), [...volumes([1, 2], "read"), volume("3", "wish")]).wished).toBe(1);
  });
});
