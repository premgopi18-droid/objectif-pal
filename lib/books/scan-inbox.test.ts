import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { LIBRARY_LOAN_DAYS, NO_LENDER, NO_LOAN_DETAILS } from "@/lib/loans/lender";
import {
  captureDatesOf,
  captureLoanDetailsOf,
  datesReadBy,
  formatDismissOutcome,
  loanDetailsReadBy,
  sessionDueOf,
  sortByCompletionEffort,
  toScanInboxDraft,
  withSessionBorrowedAt,
  type ScanInboxItem,
} from "./scan-inbox";

/**
 * La boîte de finition lit du **jsonb non typé** : `resolved_metadata` est un
 * brouillon laissé par une source qui n'a répondu qu'à moitié, pas un contrat.
 * Ces tests fixent la règle : une forme inattendue donne un formulaire à
 * remplir, jamais une erreur ni un « undefined » affiché à l'écran.
 */

let counter = 0;

function item(overrides: Partial<ScanInboxItem> = {}): ScanInboxItem {
  counter += 1;
  return {
    id: `item-${counter}`,
    barcode_raw: "9782205087246",
    barcode_type: "isbn",
    cover_url: null,
    resolved_metadata: null,
    intent: "own",
    owned_since: null,
    finished_at: null,
    created_at: `2026-07-20T10:0${counter % 10}:00Z`,
    ...overrides,
  };
}

describe("toScanInboxDraft — le brouillon de finition", () => {
  it("sans métadonnées : tout est vide, le code et la couverture sont gardés", () => {
    const draft = toScanInboxDraft(item({ cover_url: "https://example.test/cover.jpg" }));
    expect(draft.title).toBe("");
    expect(draft.seriesName).toBeNull();
    expect(draft.category).toBeNull();
    // Le pont de re-résolution (§7) et la couverture montrée au scan survivent.
    expect(draft.barcodeRaw).toBe("9782205087246");
    expect(draft.coverUrl).toBe("https://example.test/cover.jpg");
  });

  it("pré-remplit ce que la cascade avait trouvé", () => {
    const draft = toScanInboxDraft(
      item({
        resolved_metadata: {
          title: "Le Chat du Rabbin",
          seriesName: "Le Chat du Rabbin",
          issueNumber: "1",
          authors: "Joann Sfar",
          publisher: "Dargaud",
          pageCount: 152,
          suggestedCategory: "bd",
        },
      }),
    );
    expect(draft.title).toBe("Le Chat du Rabbin");
    expect(draft.pageCount).toBe(152);
    expect(draft.category).toBe("bd");
    expect(draft.authors).toBe("Joann Sfar");
  });

  it("ignore les valeurs d'un type inattendu au lieu de les afficher", () => {
    // Le cas réel : une source rend un nombre là où on attend du texte, ou une
    // structure imbriquée. Sans garde, l'écran afficherait « [object Object] ».
    const draft = toScanInboxDraft(
      item({
        resolved_metadata: { title: 42, seriesName: { nested: true }, authors: ["a", "b"], pageCount: "beaucoup" },
      }),
    );
    expect(draft.title).toBe("");
    expect(draft.seriesName).toBeNull();
    expect(draft.authors).toBeNull();
    expect(draft.pageCount).toBeNull();
  });

  it("rejette une catégorie qui n'est pas du barème", () => {
    // Elle détermine les points (§3) : hors de question d'en accepter une
    // inventée par une source, même si elle ressemble à une catégorie.
    const draft = toScanInboxDraft(item({ resolved_metadata: { suggestedCategory: "graphic-novel" } }));
    expect(draft.category).toBeNull();
  });

  it("ne prend pas un nombre de pages nul ou négatif", () => {
    expect(toScanInboxDraft(item({ resolved_metadata: { pageCount: 0 } })).pageCount).toBeNull();
    expect(toScanInboxDraft(item({ resolved_metadata: { pageCount: -3 } })).pageCount).toBeNull();
  });

  it("les chaînes vides ou en espaces valent « pas de valeur »", () => {
    const draft = toScanInboxDraft(item({ resolved_metadata: { title: "   ", publisher: "" } }));
    expect(draft.title).toBe("");
    expect(draft.publisher).toBeNull();
  });

  it("un jsonb qui n'est pas un objet ne casse rien", () => {
    expect(toScanInboxDraft(item({ resolved_metadata: ["inattendu"] })).title).toBe("");
    expect(toScanInboxDraft(item({ resolved_metadata: "inattendu" })).title).toBe("");
  });

  it("un élément sans code-barres (photo seule) garde sa photo comme identité", () => {
    const draft = toScanInboxDraft(
      item({ barcode_raw: null, barcode_type: null, cover_url: "https://example.test/photo.jpg" }),
    );
    expect(draft.barcodeRaw).toBeNull();
    expect(draft.barcodeType).toBeNull();
    expect(draft.coverUrl).toBe("https://example.test/photo.jpg");
  });

  it("l'ISBN se déduit du code quand la source n'en donne pas", () => {
    expect(toScanInboxDraft(item()).isbn).toBe("9782205087246");
    // …mais pas d'un code UPC, qui n'est pas un ISBN.
    expect(toScanInboxDraft(item({ barcode_type: "upc", barcode_raw: "761941300221" })).isbn).toBeNull();
  });
});

describe("sortByCompletionEffort — vider la boîte vite", () => {
  it("les éléments déjà identifiés passent devant ceux à saisir entièrement", () => {
    const blank = item({ resolved_metadata: null, created_at: "2026-07-20T08:00:00Z" });
    const identified = item({ resolved_metadata: { title: "Akira" }, created_at: "2026-07-20T09:00:00Z" });
    const sorted = sortByCompletionEffort([blank, identified]);
    // L'identifié est pourtant plus RÉCENT : l'effort prime sur l'ancienneté.
    expect(sorted.map((entry) => entry.id)).toEqual([identified.id, blank.id]);
  });

  it("à effort égal, le plus ancien d'abord — on finit ce qu'on a commencé", () => {
    const older = item({ created_at: "2026-07-19T08:00:00Z" });
    const newer = item({ created_at: "2026-07-20T08:00:00Z" });
    expect(sortByCompletionEffort([newer, older]).map((entry) => entry.id)).toEqual([older.id, newer.id]);
  });

  it("ne mute pas la liste reçue", () => {
    const items = [item({ created_at: "2026-07-20T08:00:00Z" }), item({ created_at: "2026-07-19T08:00:00Z" })];
    const snapshot = items.map((entry) => entry.id);
    sortByCompletionEffort(items);
    expect(items.map((entry) => entry.id)).toEqual(snapshot);
  });
});

describe("formatDismissOutcome — le compte-rendu de l'écart groupé (#258)", () => {
  it("tout écarté : le compte, au pluriel qui va", () => {
    expect(formatDismissOutcome(3, 3)).toEqual({ kind: "all", message: "3 scans écartés" });
    expect(formatDismissOutcome(1, 1)).toEqual({ kind: "all", message: "1 scan écarté" });
  });

  it("écart partiel : on dit combien, sans inventer lesquels", () => {
    // L'UPDATE du lot est unique — le serveur connaît le compte, pas les ids
    // manquants : le message reste au niveau de ce qu'on sait vraiment.
    expect(formatDismissOutcome(4, 2)).toEqual({
      kind: "partial",
      message: "2 sur 4 écartés — les autres étaient déjà traités.",
    });
  });

  it("rien d'écarté : un fait annoncé, pas une erreur", () => {
    expect(formatDismissOutcome(2, 0)).toEqual({
      kind: "none",
      message: "Rien à écarter — ces éléments étaient déjà traités.",
    });
  });
});

describe("l'ISBN reconstitué du code (review #107)", () => {
  it("tronque le supplément prix : un ISBN fait 13 chiffres, pas 18", () => {
    // Le code scanné porte souvent 5 chiffres de supplément prix. Les garder
    // produirait un « ISBN » qui ne correspond à rien.
    const draft = toScanInboxDraft(item({ barcode_raw: "978220508724650695", barcode_type: "isbn" }));
    expect(draft.isbn).toBe("9782205087246");
    // Le code BRUT, lui, est conservé tel quel — c'est le pont de re-résolution (§7).
    expect(draft.barcodeRaw).toBe("978220508724650695");
  });

  it("un ISBN donné par la source l'emporte sur la reconstitution", () => {
    const draft = toScanInboxDraft(item({ resolved_metadata: { isbn: "9781234567897" } }));
    expect(draft.isbn).toBe("9781234567897");
  });
});

describe("loanDetailsReadBy et captureLoanDetailsOf — la source de session (#439)", () => {
  const library = { kind: "library" as const, name: "Faidherbe" };
  const details = { lender: library, dueAt: "2027-01-20" };

  it("la source pour les deux emprunts, l'échéance pour l'emprunt en cours seul, rien pour le reste", () => {
    expect(loanDetailsReadBy("loan", details)).toEqual(details);
    expect(loanDetailsReadBy("read", details)).toEqual({ lender: library, dueAt: null });
    for (const intent of ["own", "own_read", "purchase"] as const) expect(loanDetailsReadBy(intent, details)).toEqual(NO_LOAN_DETAILS);
  });

  it("l'échéance non touchée suit la médiathèque et la date d'emprunt ; touchée, elle reste telle quelle, vide comprise", () => {
    const today = "2026-12-31";
    expect(captureLoanDetailsOf("loan", { lender: library, chosenDueAt: null }, "2026-12-20", today).dueAt).toBe(
      addDays("2026-12-20", LIBRARY_LOAN_DAYS),
    );
    expect(captureLoanDetailsOf("loan", { lender: library, chosenDueAt: null }, null, today).dueAt).toBe(addDays(today, LIBRARY_LOAN_DAYS));
    expect(captureLoanDetailsOf("loan", { lender: NO_LENDER, chosenDueAt: null }, null, today).dueAt).toBeNull();
    expect(captureLoanDetailsOf("loan", { lender: library, chosenDueAt: { value: null } }, null, today).dueAt).toBeNull();
    expect(captureLoanDetailsOf("loan", { lender: library, chosenDueAt: { value: "2027-02-01" } }, null, today).dueAt).toBe("2027-02-01");
    expect(captureLoanDetailsOf("read", { lender: library, chosenDueAt: null }, null, today)).toEqual({ lender: library, dueAt: null });
  });

  it("une échéance choisie avant la date d'emprunt n'est jamais emportée : la capture retombe sur l'échéance par défaut (review #441)", () => {
    const today = "2026-12-31";
    const early = { value: "2026-12-10" };
    expect(sessionDueOf({ lender: library, chosenDueAt: early }, "2026-12-20", today)).toBe("2026-12-10");
    expect(captureLoanDetailsOf("loan", { lender: library, chosenDueAt: early }, "2026-12-20", today).dueAt).toBe(
      addDays("2026-12-20", LIBRARY_LOAN_DAYS),
    );
    const person = { kind: "person" as const, name: "Léna" };
    expect(captureLoanDetailsOf("loan", { lender: person, chosenDueAt: early }, "2026-12-20", today).dueAt).toBeNull();
    // Le même jour reste valable.
    expect(captureLoanDetailsOf("loan", { lender: person, chosenDueAt: { value: "2026-12-20" } }, "2026-12-20", today).dueAt).toBe("2026-12-20");
  });

  it("changer la date d'emprunt oublie une échéance qu'elle dépasse, garde les autres", () => {
    const session = { lender: library, chosenDueAt: { value: "2027-01-05" } };
    expect(withSessionBorrowedAt(session, "2027-01-10")).toEqual({ lender: library, chosenDueAt: null });
    expect(withSessionBorrowedAt(session, "2026-12-20")).toBe(session);
    expect(withSessionBorrowedAt(session, null)).toBe(session);
    const untouched = { lender: library, chosenDueAt: null };
    expect(withSessionBorrowedAt(untouched, "2027-01-10")).toBe(untouched);
  });
});

describe("captureDatesOf — la date de session, rangée selon l'intention (#164)", () => {
  const today = "2026-12-30";

  it("une acquisition pour « je possède », facultative ; toujours une date pour l'achat (#120)", () => {
    expect(captureDatesOf("own", "2026-12-01", today)).toEqual({ ownedSince: "2026-12-01", finishedAt: null, borrowedAt: null });
    expect(captureDatesOf("own", null, today)).toEqual({ ownedSince: null, finishedAt: null, borrowedAt: null });
    expect(captureDatesOf("purchase", null, today)).toEqual({ ownedSince: today, finishedAt: null, borrowedAt: null });
    expect(captureDatesOf("purchase", "2026-12-01", today).ownedSince).toBe("2026-12-01");
  });

  it("une fin de lecture pour les deux intentions de lecture", () => {
    expect(captureDatesOf("own_read", "2026-12-01", today)).toEqual({ ownedSince: null, finishedAt: "2026-12-01", borrowedAt: null });
    expect(captureDatesOf("read", null, today)).toEqual({ ownedSince: null, finishedAt: null, borrowedAt: null });
  });

  it("une date d'emprunt pour « Emprunté — à lire » — facultative, jamais inventée (§4.13)", () => {
    expect(captureDatesOf("loan", "2026-12-28", today)).toEqual({ ownedSince: null, finishedAt: null, borrowedAt: "2026-12-28" });
    expect(captureDatesOf("loan", null, today)).toEqual({ ownedSince: null, finishedAt: null, borrowedAt: null });
  });
});

describe("datesReadBy — seules les dates qu'une intention lit (review #427, N6)", () => {
  const all = { ownedSince: "2026-03-01", finishedAt: "2026-04-01", borrowedAt: "2026-05-01" };

  it("chaque intention garde sa date, et elle seule", () => {
    expect(datesReadBy("own", all)).toEqual({ ownedSince: "2026-03-01", finishedAt: null, borrowedAt: null });
    expect(datesReadBy("purchase", all)).toEqual({ ownedSince: "2026-03-01", finishedAt: null, borrowedAt: null });
    expect(datesReadBy("own_read", all)).toEqual({ ownedSince: null, finishedAt: "2026-04-01", borrowedAt: null });
    expect(datesReadBy("read", all)).toEqual({ ownedSince: null, finishedAt: "2026-04-01", borrowedAt: null });
    expect(datesReadBy("loan", all)).toEqual({ ownedSince: null, finishedAt: null, borrowedAt: "2026-05-01" });
  });
});
