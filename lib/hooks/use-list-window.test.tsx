import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShowMoreButton } from "@/components/ui/show-more-button";
import {
  extendListWindow,
  initialListWindow,
  LIST_WINDOW_SIZE,
  listWindowFor,
  useListWindow,
  windowLimitFor,
} from "./use-list-window";

describe("la fenêtre des longues listes (#333, item 5)", () => {
  it("par pas entiers : la ligne visée est toujours rendue", () => {
    expect(windowLimitFor(-1)).toBe(LIST_WINDOW_SIZE);
    expect(windowLimitFor(0)).toBe(50);
    expect(windowLimitFor(49)).toBe(50);
    expect(windowLimitFor(50)).toBe(100);
    expect(windowLimitFor(237)).toBe(250);
  });

  it("« Afficher plus » ajoute un pas ; la même clé garde l'état (même identité)", () => {
    const state = extendListWindow(initialListWindow("k", -1));
    expect(state.limit).toBe(100);
    expect(listWindowFor(state, "k")).toBe(state);
  });

  it("une nouvelle recherche ou un nouveau tri repart d'un pas, même après un lien profond", () => {
    expect(listWindowFor(initialListWindow("k", 237), "k2")).toEqual({ resetKey: "k2", limit: 50 });
  });
});

function Probe({ count, mustShowIndex }: { count: number; mustShowIndex?: number }) {
  const items = Array.from({ length: count }, (_, index) => index);
  const { shown, hiddenCount, showMore } = useListWindow(items, { resetKey: "", mustShowIndex });
  return (
    <>
      <ul>{shown.map((item) => <li key={item}>{item}</li>)}</ul>
      <ShowMoreButton hiddenCount={hiddenCount} onShowMore={showMore} />
    </>
  );
}

const rowCount = (html: string) => html.match(/<li>/g)?.length ?? 0;
const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u202f/g, " ");

describe("useListWindow — au premier rendu", () => {
  it("409 livres : 50 rendus, le bouton dit ce qui reste", () => {
    const html = renderToStaticMarkup(<Probe count={409} />);
    expect(rowCount(html)).toBe(50);
    expect(textOf(html)).toContain("Afficher plus (359 livres restants)");
  });

  it("une liste courte : tout est rendu, pas de bouton", () => {
    const html = renderToStaticMarkup(<Probe count={12} />);
    expect(rowCount(html)).toBe(12);
    expect(html).not.toContain("<button");
  });

  it("un seul livre restant : au singulier", () => {
    expect(textOf(renderToStaticMarkup(<Probe count={51} />))).toContain("Afficher plus (1 livre restant)");
  });

  it("un lien profond (?livre=) vers la 238ᵉ ligne : rendue dès le montage", () => {
    const html = renderToStaticMarkup(<Probe count={409} mustShowIndex={237} />);
    expect(rowCount(html)).toBe(250);
    expect(html).toContain("<li>237</li>");
  });
});
