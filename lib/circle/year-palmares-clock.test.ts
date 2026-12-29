import { describe, expect, it } from "vitest";
import { isElapsedYear, yearPalmaresClock } from "./year-palmares-clock";

describe("yearPalmaresClock (#410) — l'année au jour de Paris, le reveal au mois UTC", () => {
  it("le 1ᵉʳ janvier à 00 h 30 à Paris (31/12, 23 h 30 UTC) : janvier, en clôture, reveal encore de décembre", () => {
    expect(yearPalmaresClock(new Date("2026-12-31T23:30:00Z"))).toEqual({
      currentMonth: "2027-01",
      revealCurrentMonth: "2026-12",
      closingWindow: true,
    });
  });

  it("à 01 h 30 à Paris (00 h 30 UTC) : les deux mois coïncident, la fenêtre du serveur continue", () => {
    expect(yearPalmaresClock(new Date("2027-01-01T00:30:00Z"))).toEqual({
      currentMonth: "2027-01",
      revealCurrentMonth: "2027-01",
      closingWindow: true,
    });
  });

  it("une fois les agrégats écrits (07:00 UTC), plus de fenêtre", () => {
    expect(yearPalmaresClock(new Date("2027-01-01T07:00:00Z")).closingWindow).toBe(false);
  });

  it("en pleine journée du 31 décembre, ni trou ni fenêtre", () => {
    expect(yearPalmaresClock(new Date("2026-12-31T12:00:00Z"))).toEqual({
      currentMonth: "2026-12",
      revealCurrentMonth: "2026-12",
      closingWindow: false,
    });
  });

  it("l'été aussi (UTC+2) : le 1ᵉʳ août à 01 h 30 à Paris, le trou dure deux heures", () => {
    expect(yearPalmaresClock(new Date("2026-07-31T23:30:00Z"))).toEqual({
      currentMonth: "2026-08",
      revealCurrentMonth: "2026-07",
      closingWindow: true,
    });
  });
});

describe("isElapsedYear (#410) — l'année écoulée de la rétrospective", () => {
  it("le 1ᵉʳ janvier à 00 h 30 à Paris, 2026 est écoulée — alors que l'horloge UTC dit encore 2026", () => {
    expect(isElapsedYear("2026", yearPalmaresClock(new Date("2026-12-31T23:30:00Z")))).toBe(true);
  });

  it("le 31 décembre à 23 h à Paris, pas encore", () => {
    expect(isElapsedYear("2026", yearPalmaresClock(new Date("2026-12-31T22:00:00Z")))).toBe(false);
  });

  it("l'année en cours ne l'est jamais, une année ancienne toujours", () => {
    const midYear = yearPalmaresClock(new Date("2027-06-15T12:00:00Z"));
    expect(isElapsedYear("2027", midYear)).toBe(false);
    expect(isElapsedYear("2025", midYear)).toBe(true);
  });
});
