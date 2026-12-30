import { describe, expect, it } from "vitest";
import {
  dumpEntryOf,
  freshnessRefusal,
  GCD_DUMP_REMINDER_DAYS,
  csvRowIdOf,
  missingLiveIds,
  refreshOptionsOf,
  reminderDecision,
} from "./gcd-refresh-plan.mjs";

describe("dumpEntryOf — le dump dans l'archive (#360)", () => {
  it("lit la date du dump dans son nom, au format SQLite comme MySQL, dossier compris", () => {
    expect(dumpEntryOf(["2026-12-01.db"])).toEqual({ entry: "2026-12-01.db", dumpDate: "2026-12-01" });
    expect(dumpEntryOf(["current/", "current/2026-07-01.sql"])).toEqual({ entry: "current/2026-07-01.sql", dumpDate: "2026-07-01" });
  });

  it("un nom inattendu, aucun dump ou deux : une erreur claire qui dit ce qu'on a trouvé", () => {
    expect(() => dumpEntryOf(["readme.txt", "dump.db"])).toThrow("trouvé : readme.txt, dump.db");
    expect(() => dumpEntryOf([])).toThrow("une archive vide");
    expect(() => dumpEntryOf(["2026-12-01.db", "2026-12-15.db"])).toThrow("exactement un dump");
    // Une date impossible n'est pas une date.
    expect(() => dumpEntryOf(["2026-13-45.db"])).toThrow("exactement un dump");
  });
});

describe("freshnessRefusal — un dump plus récent, ou rien", () => {
  it("accepte un dump postérieur au dernier chargé, ou le tout premier", () => {
    expect(freshnessRefusal("2027-03-01", "2026-12-01", false)).toBeNull();
    expect(freshnessRefusal("2027-03-01", null, false)).toBeNull();
  });

  it("refuse le même dump, ou un plus vieux — sauf --force", () => {
    expect(freshnessRefusal("2026-12-01", "2026-12-01", false)).toContain("n'est pas plus récent que le dernier chargé (2026-12-01)");
    expect(freshnessRefusal("2026-11-15", "2026-12-01", false)).not.toBeNull();
    expect(freshnessRefusal("2026-12-01", "2026-12-01", true)).toBeNull();
  });
});

describe("missingLiveIds — rien ne se perd", () => {
  it("rend les fascicules insérés en direct absents du nouveau dump, triés et sans doublon", () => {
    expect(missingLiveIds([2_889_210, 2_889_105, 2_889_105, 2_889_150], new Set([2_889_150]))).toEqual([2_889_105, 2_889_210]);
  });

  it("rien à perdre quand le dump contient tout", () => {
    expect(missingLiveIds([2_889_105], new Set([2_889_105, 2_889_106]))).toEqual([]);
    expect(missingLiveIds([], new Set())).toEqual([]);
  });
});

describe("reminderDecision — le rappel trimestriel", () => {
  it(`rappelle au-delà de ${GCD_DUMP_REMINDER_DAYS} jours seulement`, () => {
    expect(reminderDecision("2026-12-01", "2027-02-28")).toEqual({ isDue: false, ageDays: 89 });
    expect(reminderDecision("2026-12-01", "2027-03-01")).toEqual({ isDue: false, ageDays: 90 });
    expect(reminderDecision("2026-12-01", "2027-03-02")).toEqual({ isDue: true, ageDays: 91 });
  });

  it("aucun chargement tracé : on rappelle", () => {
    expect(reminderDecision(null, "2027-03-02")).toEqual({ isDue: true, ageDays: null });
  });
});

describe("refreshOptionsOf — la ligne de commande", () => {
  it("le zip par défaut, ou celui de --zip ; --force à part", () => {
    expect(refreshOptionsOf([], "/home/prem/Downloads/current.zip")).toEqual({
      zipPath: "/home/prem/Downloads/current.zip",
      force: false,
      acceptMissing: false,
    });
    expect(refreshOptionsOf(["--zip", "D:/gcd.zip", "--force"], "x")).toEqual({ zipPath: "D:/gcd.zip", force: true, acceptMissing: false });
    expect(refreshOptionsOf(["--accept-missing"], "x")).toMatchObject({ zipPath: "x", acceptMissing: true });
  });

  it("--zip sans chemin est une erreur, pas un chemin « --force »", () => {
    expect(() => refreshOptionsOf(["--zip"], "x")).toThrow("--zip attend un chemin");
    expect(() => refreshOptionsOf(["--zip", "--force"], "x")).toThrow("--zip attend un chemin");
  });

  it("une option inconnue ou mal formée est refusée — le zip par défaut ne part jamais à sa place (review #434, 9)", () => {
    expect(() => refreshOptionsOf(["--zip=D:/gcd.zip"], "x")).toThrow("Option inconnue : --zip=D:/gcd.zip");
    expect(() => refreshOptionsOf(["--forse"], "x")).toThrow("Option inconnue");
    expect(() => refreshOptionsOf(["D:/gcd.zip"], "x")).toThrow("Option inconnue");
  });
});

describe("csvRowIdOf — la première colonne des CSV", () => {
  it("lit l'identifiant, ignore l'en-tête", () => {
    expect(csvRowIdOf("2889100,0761941300894,076194130089,12,1,32,2026-11,,Titre,2026-11-05")).toBe(2_889_100);
    expect(csvRowIdOf("gcd_id,barcode,barcode_prefix")).toBeNull();
  });
});
