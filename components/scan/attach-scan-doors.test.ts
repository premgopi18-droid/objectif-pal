import { describe, expect, it, vi } from "vitest";
import type { BookInput } from "@/lib/books/actions";
import { ATTACH_SCAN_TO } from "./attach-scan-doors";

const attachScanToLoan = vi.fn(async () => ({ ok: false as const, error: "loan" }));
const attachScanToWish = vi.fn(async () => ({ ok: false as const, error: "wish" }));
vi.mock("@/lib/books/loan-actions", () => ({ attachScanToLoan: (...args: unknown[]) => attachScanToLoan(...(args as [])) }));
vi.mock("@/lib/books/wishlist-actions", () => ({ attachScanToWish: (...args: unknown[]) => attachScanToWish(...(args as [])) }));

describe("ATTACH_SCAN_TO — une porte par nature (#426, review #432 S2)", () => {
  const input = { title: "Blacksad" } as BookInput;

  it("un « oui » à l'emprunt passe par la porte des emprunts, et seulement elle", async () => {
    expect(await ATTACH_SCAN_TO.loan("loan-1", input)).toEqual({ ok: false, error: "loan" });
    expect(attachScanToLoan).toHaveBeenCalledWith("loan-1", input);
    expect(attachScanToWish).not.toHaveBeenCalled();
  });

  it("un « oui » à l'envie passe par la porte des envies", async () => {
    attachScanToLoan.mockClear();
    expect(await ATTACH_SCAN_TO.wish("wish-1", input)).toEqual({ ok: false, error: "wish" });
    expect(attachScanToWish).toHaveBeenCalledWith("wish-1", input);
    expect(attachScanToLoan).not.toHaveBeenCalled();
  });
});
