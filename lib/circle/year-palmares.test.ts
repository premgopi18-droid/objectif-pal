import { describe, expect, it } from "vitest";
import type { StoredMonthlyReport } from "@/lib/scoring/closed-months";
import { ALL_CATEGORIES, type BookCategory, type Month } from "@/lib/scoring/types";
import { deriveYearPalmares, hasCircleContent, yearPalmaresClock, type PalmaresParticipant } from "./year-palmares";

function stored(month: Month, total: number, finished: Partial<Record<BookCategory, number>> = {}): StoredMonthlyReport {
  return {
    report: {
      month,
      finishedByCategory: Object.fromEntries(ALL_CATEGORIES.map((category) => [category, finished[category] ?? 0])) as Record<
        BookCategory,
        number
      >,
      readingPoints: total,
      unreadPurchaseCount: 0,
      purchasePenalty: 0,
      objective: null,
      total,
    },
    finishedReadings: [],
  };
}

function participant(
  id: string,
  reports: StoredMonthlyReport[],
  extra: Partial<Pick<PalmaresParticipant, "isMe" | "lockedMonths" | "unreadableMonths">> = {},
): PalmaresParticipant {
  return {
    id,
    displayName: id,
    avatarUrl: null,
    isMe: false,
    reportsByMonth: Object.fromEntries(reports.map((entry) => [entry.report.month, entry])),
    unreadableMonths: [],
    lockedMonths: [],
    ...extra,
  };
}

/** Une année entière, janvier → décembre, au même score mensuel. */
const fullYear = (year: string, monthlyTotal: number, finished: Partial<Record<BookCategory, number>> = { bd: 1 }) =>
  Array.from({ length: 12 }, (_, index) => stored(`${year}-${String(index + 1).padStart(2, "0")}`, monthlyTotal, finished));

const summary = (rows: ReturnType<typeof deriveYearPalmares>["rows"]) =>
  rows.map((row) => [row.participantId, row.state, row.rank, row.score]);

describe("deriveYearPalmares (#372)", () => {
  it("en janvier, l'ami dont décembre est 🔒 est hors classement — jamais classé sur onze mois", () => {
    const lena = participant("lena", fullYear("2026", 10).slice(0, 11), { lockedMonths: ["2026-12"] });
    const tom = participant("tom", fullYear("2026", 2));
    const palmares = deriveYearPalmares([lena, tom], "2026", "2027-01", []);

    expect(summary(palmares.rows)).toEqual([
      ["tom", "ranked", 1, 24],
      ["lena", "locked", null, null],
    ]);
    expect(palmares.rows[1].waitingMonth).toBe("2026-12");
    expect(palmares.rows[1].readingCount).toBeNull();
    expect(palmares.isComplete).toBe(false);
  });

  it("le palmarès se remplit au reveal : décembre servi, l'ami est classé sur ses douze mois", () => {
    const lena = participant("lena", fullYear("2026", 10));
    const tom = participant("tom", fullYear("2026", 2));
    expect(summary(deriveYearPalmares([lena, tom], "2026", "2027-01", []).rows)).toEqual([
      ["lena", "ranked", 1, 120],
      ["tom", "ranked", 2, 24],
    ]);
  });

  it("au 1ᵉʳ février, le décembre auto-révélé est servi : l'ami jadis 🔒 est classé sur ses douze mois", () => {
    // Le même cercle qu'en janvier : Léna n'a jamais révélé à la main, la bascule l'a fait.
    const lena = participant("lena", fullYear("2026", 10));
    const me = participant("moi", fullYear("2026", 4), { isMe: true });
    const palmares = deriveYearPalmares([lena, me], "2026", "2027-02", []);
    expect(summary(palmares.rows)).toEqual([
      ["lena", "ranked", 1, 120],
      ["moi", "ranked", 2, 48],
    ]);
    expect(palmares.rows[1].pendingRevealMonth).toBeNull(); // mon décembre aussi, auto-révélé
    expect([palmares.isComplete, palmares.isFilling]).toEqual([true, false]);
  });

  it("janvier : le palmarès se remplit tant qu'un 🔒 ou mon reveal attend, et annonce la bascule de février", () => {
    const lena = participant("lena", fullYear("2026", 10).slice(0, 11), { lockedMonths: ["2026-12"] });
    const me = participant("moi", fullYear("2026", 4), { isMe: true });
    const filling = deriveYearPalmares([lena, me], "2026", "2027-01", []);
    expect([filling.isComplete, filling.isFilling, filling.autoRevealMonth]).toEqual([false, true, "2027-02"]);
    // Tout le monde a révélé à la main : plus rien n'attend, avant même la bascule.
    const revealedLena = participant("lena", fullYear("2026", 10));
    expect(deriveYearPalmares([revealedLena, me], "2026", "2027-01", ["2026-12"]).isFilling).toBe(false);
  });

  it("un ami 🔒 ET illisible dans l'année : le 🔒 l'emporte (l'état d'attente, pas l'erreur)", () => {
    const friend = participant("lena", fullYear("2026", 3).slice(1, 11), { lockedMonths: ["2026-12"], unreadableMonths: ["2026-01"] });
    const row = deriveYearPalmares([friend], "2026", "2027-01", []).rows[0];
    expect([row.state, row.waitingMonth, row.score]).toEqual(["locked", "2026-12", null]);
  });

  it("un ami sans ligne dans l'année est « — », après les classés et les 🔒", () => {
    const none = participant("aaa-sans-bilan", [stored("2025-06", 4)]);
    const locked = participant("lena", [], { lockedMonths: ["2026-12"] });
    const ranked = participant("tom", [stored("2026-03", 1)]);
    expect(summary(deriveYearPalmares([none, locked, ranked], "2026", "2027-01", []).rows)).toEqual([
      ["tom", "ranked", 1, 1],
      ["lena", "locked", null, null],
      ["aaa-sans-bilan", "none", null, null],
    ]);
  });

  it("une ligne illisible dans l'année : hors classement, jamais un total partiel", () => {
    const broken = participant("broken", fullYear("2026", 5).slice(0, 11), { unreadableMonths: ["2026-12"] });
    const row = deriveYearPalmares([broken], "2026", "2027-02", []).rows[0];
    expect([row.state, row.rank, row.score]).toEqual(["unavailable", null, null]);
  });

  it("égalités : même rang, le rang suivant saute, l'ordre d'entrée départage", () => {
    const palmares = deriveYearPalmares(
      [participant("a", [stored("2026-05", 8)]), participant("b", [stored("2026-07", 8)]), participant("c", [stored("2026-02", 3)])],
      "2026",
      "2027-02",
      [],
    );
    expect(palmares.rows.map((row) => [row.participantId, row.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ]);
  });

  it("lectures et catégorie reine viennent des terminées des agrégats de l'année", () => {
    const mangavore = participant("mangavore", [
      stored("2025-12", 99, { roman: 40 }), // une autre année : ignorée
      stored("2026-01", 5, { manga: 5 }),
      stored("2026-02", 6, { bd: 3 }),
      stored("2026-03", 2, { manga: 2 }),
    ]);
    const row = deriveYearPalmares([mangavore], "2026", "2027-02", []).rows[0];
    expect([row.score, row.readingCount, row.topCategory]).toEqual([13, 10, "manga"]);
  });

  it("un ami arrivé en cours d'année est classé, avec son premier mois (« depuis oct. »)", () => {
    const newcomer = participant("bdphile", [stored("2026-10", 20), stored("2026-11", 21)]);
    const veteran = participant("veteran", [stored("2025-11", 1), stored("2026-04", 3)]);
    const january = participant("janvier", [stored("2026-01", 2)]);
    const rows = deriveYearPalmares([newcomer, veteran, january], "2026", "2027-02", []).rows;
    const sinceOf = (id: string) => rows.find((row) => row.participantId === id)?.sinceMonth;

    expect(rows[0]).toMatchObject({ participantId: "bdphile", state: "ranked", rank: 1, sinceMonth: "2026-10" });
    expect(sinceOf("veteran")).toBeNull(); // premier bilan avant l'année
    expect(sinceOf("janvier")).toBeNull(); // là dès janvier : toute l'année
  });

  it("le premier mois 🔒 compte aussi comme arrivée", () => {
    const row = deriveYearPalmares([participant("late", [], { lockedMonths: ["2026-12"] })], "2026", "2027-01", []).rows[0];
    expect(row.sinceMonth).toBe("2026-12");
  });

  it("mon décembre non révélé : ma ligne garde mes chiffres et porte le raccourci", () => {
    const me = participant("moi", fullYear("2026", 4), { isMe: true });
    const row = deriveYearPalmares([me], "2026", "2027-01", []).rows[0];
    expect([row.state, row.rank, row.score, row.pendingRevealMonth]).toEqual(["ranked", 1, 48, "2026-12"]);
  });

  it("mon décembre révélé à la main, ou auto-révélé au 1ᵉʳ février : plus de raccourci", () => {
    const me = participant("moi", fullYear("2026", 4), { isMe: true });
    expect(deriveYearPalmares([me], "2026", "2027-01", ["2026-12"]).rows[0].pendingRevealMonth).toBeNull();
    expect(deriveYearPalmares([me], "2026", "2027-02", []).rows[0].pendingRevealMonth).toBeNull();
  });

  it("sans bilan en décembre, rien à révéler : pas de raccourci", () => {
    const me = participant("moi", [stored("2026-06", 4)], { isMe: true });
    expect(deriveYearPalmares([me], "2026", "2027-01", []).rows[0].pendingRevealMonth).toBeNull();
  });

  it("le raccourci ne vise jamais un ami", () => {
    const friend = participant("lena", fullYear("2026", 4));
    expect(deriveYearPalmares([friend], "2026", "2027-01", []).rows[0].pendingRevealMonth).toBeNull();
  });
});

describe("hasCircleContent", () => {
  it("un palmarès où seuls moi et des « — » figurent n'a rien à raconter", () => {
    const me = participant("moi", [stored("2026-06", 4)], { isMe: true });
    const absent = participant("tom", []);
    expect(hasCircleContent(deriveYearPalmares([me, absent], "2026", "2027-01", []))).toBe(false);
  });

  it("un ami classé ou 🔒 suffit", () => {
    const me = participant("moi", [], { isMe: true });
    expect(hasCircleContent(deriveYearPalmares([me, participant("lena", [], { lockedMonths: ["2026-12"] })], "2026", "2027-01", []))).toBe(
      true,
    );
    expect(hasCircleContent(deriveYearPalmares([me, participant("tom", [stored("2026-02", 1)])], "2026", "2027-01", []))).toBe(true);
  });
});

describe("deriveYearPalmares — la nuit du 1ᵉʳ, avant le job des agrégats (review #405)", () => {
  const closing = { closingWindow: true };

  it("l'ami dont décembre n'est pas encore écrit est « en cours de clôture », hors classement — pas classé sur onze mois", () => {
    const sleepy = participant("sleepy", fullYear("2026", 10).slice(0, 11)); // n'a pas rouvert son Bilan
    const early = participant("early", fullYear("2026", 2)); // décembre déjà écrit
    const palmares = deriveYearPalmares([sleepy, early], "2026", "2027-01", [], closing);
    expect(summary(palmares.rows)).toEqual([
      ["early", "ranked", 1, 24],
      ["sleepy", "pending", null, null],
    ]);
    expect(palmares.rows[1].waitingMonth).toBe("2026-12");
    expect(palmares.isFilling).toBe(true);
  });

  it("un décembre 🔒 ou illisible est déjà écrit : ce n'est pas « en cours »", () => {
    const locked = participant("lena", [], { lockedMonths: ["2026-12"] });
    const broken = participant("broken", [stored("2026-03", 1)], { unreadableMonths: ["2026-12"] });
    const states = deriveYearPalmares([locked, broken], "2026", "2027-01", [], closing).rows.map((row) => row.state);
    expect(states).toEqual(["locked", "unavailable"]);
  });

  it("hors de la fenêtre, une ligne absente veut dire « pas de bilan » : l'ami est classé", () => {
    const sleepy = participant("sleepy", fullYear("2026", 10).slice(0, 11));
    expect(deriveYearPalmares([sleepy], "2026", "2027-01", []).rows[0].state).toBe("ranked");
  });

  it("la fenêtre de février vise janvier : elle ne touche pas le palmarès de l'année écoulée", () => {
    const friend = participant("lena", fullYear("2026", 10));
    expect(deriveYearPalmares([friend], "2026", "2027-02", [], closing).rows[0].state).toBe("ranked");
  });

  it("un ami seulement « en cours » suffit à montrer l'écran du cercle", () => {
    const me = participant("moi", [], { isMe: true });
    const sleepy = participant("sleepy", [stored("2026-03", 1)]);
    expect(hasCircleContent(deriveYearPalmares([me, sleepy], "2026", "2027-01", [], closing))).toBe(true);
  });
});

describe("yearPalmaresClock (#410) — l'année au jour de Paris, le reveal au mois UTC", () => {
  it("le 1ᵉʳ janvier à 00 h 30 à Paris (31/12, 23 h 30 UTC) : janvier, en clôture, reveal encore de décembre", () => {
    expect(yearPalmaresClock(new Date("2026-12-31T23:30:00Z"))).toEqual({
      currentMonth: "2027-01",
      revealMonth: "2026-12",
      closingWindow: true,
    });
  });

  it("à 01 h 30 à Paris (00 h 30 UTC) : les deux mois coïncident, la fenêtre du serveur continue", () => {
    expect(yearPalmaresClock(new Date("2027-01-01T00:30:00Z"))).toEqual({
      currentMonth: "2027-01",
      revealMonth: "2027-01",
      closingWindow: true,
    });
  });

  it("une fois les agrégats écrits (07:00 UTC), plus de fenêtre", () => {
    expect(yearPalmaresClock(new Date("2027-01-01T07:00:00Z")).closingWindow).toBe(false);
  });

  it("l'été aussi (UTC+2) : le 1ᵉʳ août à 01 h 30 à Paris, le trou dure deux heures", () => {
    expect(yearPalmaresClock(new Date("2026-07-31T23:30:00Z"))).toEqual({
      currentMonth: "2026-08",
      revealMonth: "2026-07",
      closingWindow: true,
    });
  });
});

describe("deriveYearPalmares — le trou du 1ᵉʳ janvier, Paris déjà en 2027 (#410)", () => {
  // Ce que le serveur sert le 31/12 à 23 h 30 UTC : pas de ligne de décembre
  // (le mois n'est pas clos en UTC) ; novembre, dernier mois clos, 🔒 sauf reveal.
  const gap = yearPalmaresClock(new Date("2026-12-31T23:30:00Z"));
  const derive = (participants: PalmaresParticipant[], myManualReveals: Month[] = []) =>
    deriveYearPalmares(participants, "2026", gap.currentMonth, myManualReveals, {
      closingWindow: gap.closingWindow,
      revealMonth: gap.revealMonth,
    });

  it("l'ami qui a révélé novembre n'est pas classé sur onze mois : décembre « en cours » ", () => {
    const lena = participant("lena", fullYear("2026", 10).slice(0, 11));
    const palmares = derive([lena]);
    expect(summary(palmares.rows)).toEqual([["lena", "pending", null, null]]);
    expect(palmares.rows[0].waitingMonth).toBe("2026-12");
    expect(hasCircleContent(palmares)).toBe(true);
  });

  it("l'ami dont novembre est encore 🔒 côté serveur attend novembre", () => {
    const tom = participant("tom", fullYear("2026", 2).slice(0, 10), { lockedMonths: ["2026-11"] });
    const [row] = derive([tom]).rows;
    expect([row.state, row.waitingMonth]).toEqual(["locked", "2026-11"]);
  });

  it("mon novembre n'est pas encore révélé au cercle (SQL en UTC) : le raccourci le vise toujours", () => {
    const me = participant("moi", fullYear("2026", 3).slice(0, 11), { isMe: true });
    expect(derive([me]).rows[0].pendingRevealMonth).toBe("2026-11");
    // Au mois de Paris seul, novembre passerait pour auto-révélé : le raccourci disparaîtrait à tort.
    expect(deriveYearPalmares([me], "2026", gap.currentMonth, []).rows[0].pendingRevealMonth).toBeNull();
  });

  it("révélé à la main, plus de raccourci ; l'année n'est jamais « complète » avant février", () => {
    const me = participant("moi", fullYear("2026", 3).slice(0, 11), { isMe: true });
    const palmares = derive([me], ["2026-11"]);
    expect(palmares.rows[0].pendingRevealMonth).toBeNull();
    expect(palmares.isComplete).toBe(false);
  });
});
