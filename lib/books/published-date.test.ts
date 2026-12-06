import { describe, expect, it } from "vitest";
import {
  PUBLISHED_DATE_PATTERN,
  formatPublishedDate,
  normalizePartialDate,
  parsePublishedDateInput,
  pickPublishedDate,
  publishedDateToInput,
} from "./published-date";

describe("normalizePartialDate — les formes réelles des sources (#357)", () => {
  it.each([
    // Google Books, mesuré le 06/12/2026
    ["2021-02-04", "2021-02-04"],
    ["2023", "2023"],
    ["2026-10", "2026-10"],
    ["2027-02-11T00:00:00+01:00", "2027-02-11"], // Gallimard : heure + fuseau, le jour écrit fait foi
    // GCD : les zéros réduisent la précision
    ["2025-05-30", "2025-05-30"],
    ["2025-05-00", "2025-05"],
    ["1987-00-00", "1987"],
    ["0000-00-00", null],
    // BnF, texte libre de la 214/210 $d
    ["DL 2023", "2023"],
    ["cop. 2019", "2019"],
    ["[2019]", "2019"],
    ["impr. 2018", "2018"],
    ["DL 2015, cop. 2014", "2015"],
    // Le bruit
    ["", null],
    ["   ", null],
    ["s.d.", null],
    ["0042", null],
    ["2023-13-01", "2023"], // mois impossible : on garde ce qui est sûr
    ["2023-02-31", "2023-02"], // jour impossible
  ])("%s → %s", (raw, expected) => {
    expect(normalizePartialDate(raw)).toBe(expected);
  });

  it("null et undefined → null", () => {
    expect(normalizePartialDate(null)).toBeNull();
    expect(normalizePartialDate(undefined)).toBeNull();
  });

  it("tout ce qu'elle rend respecte le motif de la colonne", () => {
    for (const raw of ["2021-02-04", "2025-05-00", "DL 2023", "2027-02-11T00:00:00+01:00"]) {
      expect(normalizePartialDate(raw)).toMatch(PUBLISHED_DATE_PATTERN);
    }
  });
});

describe("pickPublishedDate — la plus précise, l'autorité borne l'année", () => {
  it("la plus précise gagne", () => {
    expect(pickPublishedDate(["2023", "2023-10-18", "2023-10"])).toBe("2023-10-18");
  });

  it("à précision égale, l'ordre de préférence départage", () => {
    expect(pickPublishedDate(["2023-10-18", "2023-10-20"])).toBe("2023-10-18");
  });

  it("ignore les candidates absentes ou illisibles", () => {
    expect(pickPublishedDate([null, undefined, "s.d.", "DL 2023"])).toBe("2023");
    expect(pickPublishedDate([])).toBeNull();
  });

  it("l'autorité seule suffit", () => {
    expect(pickPublishedDate([], "DL 2023")).toBe("2023");
  });

  it("une date précise de la même année que l'autorité l'emporte sur elle", () => {
    expect(pickPublishedDate(["2023-10-18"], "DL 2023")).toBe("2023-10-18");
  });

  it("le dépôt légal de fin décembre ne fait pas rejeter une sortie de janvier", () => {
    expect(pickPublishedDate(["2023-01-05"], "DL 2022")).toBe("2023-01-05");
  });

  it("une candidate à plus d'un an de l'autorité décrit une autre édition : écartée", () => {
    expect(pickPublishedDate(["2005-03-01"], "DL 2023")).toBe("2023");
  });
});

describe("parsePublishedDateInput — la saisie de l'édition de fiche", () => {
  it.each([
    ["2023", "2023"],
    ["03/2023", "2023-03"],
    ["3/2023", "2023-03"],
    ["17/03/2023", "2023-03-17"],
    ["7.3.2023", "2023-03-07"],
    ["17-03-2023", "2023-03-17"],
    ["2023-03-17", "2023-03-17"],
    ["2023-03", "2023-03"],
    [" 2023 ", "2023"],
  ])("%s → %s", (text, expected) => {
    expect(parsePublishedDateInput(text)).toEqual({ ok: true, value: expected });
  });

  it("vide = pas de date, c'est un choix", () => {
    expect(parsePublishedDateInput("")).toEqual({ ok: true, value: null });
    expect(parsePublishedDateInput("  ")).toEqual({ ok: true, value: null });
  });

  it.each(["31/02/2023", "13/2023", "00/2023", "1200", "demain", "2023/03/17", "17/03/23"])(
    "%s est refusée (une clé, pas une phrase)",
    (text) => {
      expect(parsePublishedDateInput(text)).toEqual({ ok: false, error: "published_date_invalid" });
    },
  );

  it("aller-retour stockage → champ → stockage", () => {
    for (const stored of ["2023", "2023-03", "2023-03-17"]) {
      const parsed = parsePublishedDateInput(publishedDateToInput(stored));
      expect(parsed).toEqual({ ok: true, value: stored });
    }
    expect(publishedDateToInput(null)).toBe("");
  });
});

describe("formatPublishedDate — à sa précision", () => {
  it("année, mois, jour", () => {
    expect(formatPublishedDate("2023")).toBe("2023");
    expect(formatPublishedDate("2023-10")).toBe("octobre 2023");
    expect(formatPublishedDate("2023-10-18")).toBe("18/10/2023");
  });
});
