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

  it("« Voir plus » ajoute un pas ; la même clé garde l'état (même identité)", () => {
    const state = extendListWindow(initialListWindow("k", -1));
    expect(state.limit).toBe(100);
    expect(listWindowFor(state, "k")).toBe(state);
  });

  it("une nouvelle recherche ou un nouveau tri repart d'un pas, même après un lien profond", () => {
    expect(listWindowFor(initialListWindow("k", 237), "k2")).toEqual({ resetKey: "k2", limit: 50 });
  });

  it("la fiche ouverte reste rendue quand un tri la déplace hors de la fenêtre (review #414)", () => {
    const state = initialListWindow("titre", -1);
    // Elle était 12ᵉ ; triée autrement, elle passe 120ᵉ : la fenêtre la suit.
    expect(listWindowFor(state, "parution", 119)).toEqual({ resetKey: "parution", limit: 150 });
    // Dans la fenêtre, rien ne bouge — même identité, la convergence en une passe.
    const settled = listWindowFor(state, "titre", 12);
    expect(settled).toBe(state);
    expect(listWindowFor(listWindowFor(state, "titre", 119), "titre", 119)).toEqual({ resetKey: "titre", limit: 150 });
  });

  it("une fiche ouverte qui n'est plus dans les résultats (-1) ne retient rien", () => {
    expect(listWindowFor(initialListWindow("a", 119), "b", -1)).toEqual({ resetKey: "b", limit: 50 });
  });
});

function Probe({ count, pinnedIndex }: { count: number; pinnedIndex?: number }) {
  const items = Array.from({ length: count }, (_, index) => index);
  const { shown, totalCount, showMore } = useListWindow(items, { resetKey: "", pinnedIndex });
  return (
    <>
      <ul>{shown.map((item) => <li key={item}>{item}</li>)}</ul>
      <ShowMoreButton shownCount={shown.length} totalCount={totalCount} onShowMore={showMore} />
    </>
  );
}

const rowCount = (html: string) => html.match(/<li>/g)?.length ?? 0;
const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u202f/g, " ");

describe("useListWindow — au premier rendu", () => {
  it("409 livres : 50 rendus, le bouton dit ce qui reste ; rien d'annoncé avant un clic", () => {
    const html = renderToStaticMarkup(<Probe count={409} />);
    expect(rowCount(html)).toBe(50);
    expect(textOf(html)).toBe(`${Array.from({ length: 50 }, (_, index) => index).join("")}Voir plus (359 livres restants)`);
    expect(html).toContain('aria-live="polite"');
  });

  it("une liste courte : tout est rendu, pas de bouton", () => {
    const html = renderToStaticMarkup(<Probe count={12} />);
    expect(rowCount(html)).toBe(12);
    expect(html).not.toContain("<button");
  });

  it("un seul livre restant : au singulier", () => {
    expect(textOf(renderToStaticMarkup(<Probe count={51} />))).toContain("Voir plus (1 livre restant)");
  });

  it("un lien profond (?livre=) vers la 238ᵉ ligne, ouverte au montage : rendue d'emblée", () => {
    const html = renderToStaticMarkup(<Probe count={409} pinnedIndex={237} />);
    expect(rowCount(html)).toBe(250);
    expect(html).toContain("<li>237</li>");
  });
});
