import { describe, expect, it } from "vitest";
import {
  PUBLISHED_DATE_PATTERN,
  formatPublishedDate,
  normalizeFreeTextDate,
  extendsPublishedDate,
  truncateToMonth,
  withoutFillerFirstDay,
  normalizePartialDate,
  publishedDatePrecision,
  parsePublishedDateInput,
  pickPublishedDate,
  publishedDateRowLabel,
  publishedDateToInput,
  refinePublishedDate,
} from "./published-date";

describe("normalizePartialDate — robuste à ce qu'un client envoie (review #358)", () => {
  it("une valeur qui n'est pas une chaîne ne fait rien échouer", () => {
    expect(normalizePartialDate(2023)).toBeNull();
    expect(normalizePartialDate({ date: "2023" })).toBeNull();
  });
});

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

  it("une autre année n'est admise qu'à trois mois du changement d'année (review #358)", () => {
    // Onze mois d'écart : une autre édition, pas un dépôt de décembre.
    expect(pickPublishedDate(["2022-02-01"], "2023")).toBe("2023");
    expect(pickPublishedDate(["2022-10-15"], "2023")).toBe("2022-10-15");
    expect(pickPublishedDate(["2022-09-30"], "2023")).toBe("2023");
    expect(pickPublishedDate(["2024-03-31"], "2023")).toBe("2024-03-31");
    expect(pickPublishedDate(["2024-04-01"], "2023")).toBe("2023");
  });

  it("une année SEULE différente ne dit pas de quel côté elle tombe : écartée", () => {
    expect(pickPublishedDate(["2022"], "2023-06")).toBe("2023-06");
  });
});

describe("refinePublishedDate — l'affinage au scan, une mise en vente ne cède qu'à plus précis (review #358)", () => {
  const sale = (date: string | null) => ({ date, isSaleDate: true });
  const other = (date: string | null) => ({ date, isSaleDate: false });

  it("à précision égale, la candidate passe devant une date de couverture ou un dépôt légal", () => {
    expect(refinePublishedDate(other("2021-06-14"), other("2021-04-20"))).toEqual(other("2021-04-20"));
  });

  it("à précision égale, une mise en vente en place ne cède pas", () => {
    expect(refinePublishedDate(sale("2021-04-14"), other("2021-04-20"))).toEqual(sale("2021-04-14"));
  });

  it("plus précise, la candidate gagne même face à une mise en vente", () => {
    expect(refinePublishedDate(sale("2021-04"), other("2021-04-20"))).toEqual(other("2021-04-20"));
  });

  it("la date en place borne l'année ; rien en place = la candidate ; rien de neuf = la date en place", () => {
    expect(refinePublishedDate(other("2023"), other("2009-04-01"))).toEqual(other("2023"));
    expect(refinePublishedDate(other(null), sale("2019-10-16"))).toEqual(sale("2019-10-16"));
    expect(refinePublishedDate(sale("2019-10"), other(null))).toEqual(sale("2019-10"));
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

describe("publishedDateRowLabel — la phrase entière vit dans la copy (§4.18)", () => {
  it("date connue ou inconnue", () => {
    expect(publishedDateRowLabel("2023")).toBe("Parution : 2023");
    expect(publishedDateRowLabel(null)).toBe("Date de parution inconnue");
  });
});

describe("normalizeFreeTextDate — la forme libre d'OpenLibrary (#361)", () => {
  it("les formes anglaises mesurées", () => {
    expect(normalizeFreeTextDate("Sep 23, 2015")).toBe("2015-09-23");
    expect(normalizeFreeTextDate("Jul 15, 2013")).toBe("2013-07-15");
    expect(normalizeFreeTextDate("23 September 2015")).toBe("2015-09-23");
    expect(normalizeFreeTextDate("September 2015")).toBe("2015-09");
    expect(normalizeFreeTextDate("Sept. 2015")).toBe("2015-09");
  });

  it("les formes françaises", () => {
    expect(normalizeFreeTextDate("1er juillet 2013")).toBe("2013-07-01");
    expect(normalizeFreeTextDate("février 2020")).toBe("2020-02");
    expect(normalizeFreeTextDate("3 août 2021")).toBe("2021-08-03");
  });

  it("le numérique : jamais de mois inventé sur une forme ambiguë", () => {
    expect(normalizeFreeTextDate("22/12/2007")).toBe("2007-12-22");
    expect(normalizeFreeTextDate("12/22/2007")).toBe("2007-12-22");
    expect(normalizeFreeTextDate("05/05/2015")).toBe("2015-05-05");
    expect(normalizeFreeTextDate("03/04/2015")).toBe("2015");
    expect(normalizeFreeTextDate("09/2015")).toBe("2015-09");
  });

  it("l'ISO et l'année seule passent tels quels", () => {
    expect(normalizeFreeTextDate("2015-09-23")).toBe("2015-09-23");
    expect(normalizeFreeTextDate("2013")).toBe("2013");
    expect(normalizeFreeTextDate("[2015]")).toBe("2015");
    expect(normalizeFreeTextDate("c2015")).toBe("2015");
  });

  it("une phrase qui n'est pas qu'une date ne donne que l'année", () => {
    expect(normalizeFreeTextDate("Vol 2 Sep 2015")).toBe("2015");
    expect(normalizeFreeTextDate("Spring 2015")).toBe("2015");
  });

  it("le reste : null, jamais une date fausse", () => {
    expect(normalizeFreeTextDate("")).toBeNull();
    expect(normalizeFreeTextDate("n.d.")).toBeNull();
    expect(normalizeFreeTextDate(2015)).toBeNull();
  });
});

describe("publishedDatePrecision", () => {
  it("0 sans date, 1 année, 2 mois, 3 jour", () => {
    expect(publishedDatePrecision(null)).toBe(0);
    expect(publishedDatePrecision("2015")).toBe(1);
    expect(publishedDatePrecision("2015-09")).toBe(2);
    expect(publishedDatePrecision("2015-09-23")).toBe(3);
  });
});

describe("normalizeFreeTextDate — l'année en tête et l'heure (review #362)", () => {
  it("année, mois, jour sans ambiguïté, séparateurs variés", () => {
    expect(normalizeFreeTextDate("2015/09/23")).toBe("2015-09-23");
    expect(normalizeFreeTextDate("2015.09.23")).toBe("2015-09-23");
    expect(normalizeFreeTextDate("2015-9-5")).toBe("2015-09-05");
    expect(normalizeFreeTextDate("2015/09")).toBe("2015-09");
  });

  it("une heure derrière ne fait pas perdre la date", () => {
    expect(normalizeFreeTextDate("2015-09-23 10:00")).toBe("2015-09-23");
    expect(normalizeFreeTextDate("2027-02-11T00:00:00+01:00")).toBe("2027-02-11");
  });

  it("un jour impossible garde le mois, un mois impossible garde l'année", () => {
    expect(normalizeFreeTextDate("31/04/2015")).toBe("2015-04");
    expect(normalizeFreeTextDate("2015-13-02")).toBe("2015");
  });
});

describe("withoutFillerFirstDay et truncateToMonth (review #362)", () => {
  it("un 1er de remplissage ne vaut que le mois ; l'epoch Unix ne vaut rien", () => {
    expect(withoutFillerFirstDay("1989-10-01")).toBe("1989-10");
    expect(withoutFillerFirstDay("2015-09-23")).toBe("2015-09-23");
    expect(withoutFillerFirstDay("2015")).toBe("2015");
    expect(withoutFillerFirstDay("1970-01-01")).toBeNull();
    expect(withoutFillerFirstDay(null)).toBeNull();
  });

  it("la cover_date Metron, toujours au 1er, ramenée au mois", () => {
    expect(truncateToMonth("2022-11-01")).toBe("2022-11");
    expect(truncateToMonth("2022")).toBe("2022");
    expect(truncateToMonth(null)).toBeNull();
  });

  it("extendsPublishedDate : égale ou prolonge", () => {
    expect(extendsPublishedDate("2019-10-16", "2019-10")).toBe(true);
    expect(extendsPublishedDate("2019-10", "2019-10")).toBe(true);
    expect(extendsPublishedDate("2019-12-01", "2019-10")).toBe(false);
    expect(extendsPublishedDate("2019-1", "2019-10")).toBe(false);
  });
});

describe("refinePublishedDate — une mise en vente ne cède qu'à ce qui la prolonge (review #362)", () => {
  it("un jour d'un AUTRE mois venu d'une source ouverte ne remplace pas une mise en vente au mois", () => {
    expect(refinePublishedDate({ date: "2019-10", isSaleDate: true }, { date: "2019-12-01", isSaleDate: false })).toEqual({ date: "2019-10", isSaleDate: true });
  });

  it("un jour qui la prolonge, si", () => {
    expect(refinePublishedDate({ date: "2019-10", isSaleDate: true }, { date: "2019-10-16", isSaleDate: false })).toEqual({ date: "2019-10-16", isSaleDate: false });
  });

  it("une autre mise en vente (Metron contre GCD) reste en concurrence à la précision", () => {
    expect(refinePublishedDate({ date: "2019-10", isSaleDate: true }, { date: "2019-11-06", isSaleDate: true })).toEqual({ date: "2019-11-06", isSaleDate: true });
  });
});
