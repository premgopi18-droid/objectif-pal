import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Contrat anti-régression des garde-fous plateforme (#167), dans l'esprit de
 * celui du scanner (#60) : ces deux règles se cassent en SILENCE. Aucun test
 * fonctionnel ne bronche, le build passe, le lint passe — seul un iPhone voit
 * le bug, et seulement après installation en PWA. D'où des assertions sur la
 * forme du code lui-même.
 *
 * On lit les fichiers en texte plutôt que d'importer `app/layout.tsx` : celui-ci
 * tire `next/font/google`, qui ne se résout pas hors du build Next.
 */

// Commentaires retirés : ils PARLENT de `@layer` et du plancher (c'est même leur
// rôle), et feraient matcher les assertions structurelles sur de la prose.
const stripCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const globalsCss = stripCssComments(readFileSync(new URL("./globals.css", import.meta.url), "utf8"));

/**
 * Toutes les sources de l'arbre `app/` (tests exclus) : Next FUSIONNE les
 * viewports d'un segment à l'autre — un layout ou une page imbriqués qui
 * remettraient le plafond suffiraient (review #435).
 */
const appSources = (readdirSync(new URL("./", import.meta.url), { recursive: true }) as string[])
  .filter((path) => /\.(tsx?|mts)$/.test(path) && !/\.test\.tsx?$/.test(path))
  .map((path) => ({ path, source: readFileSync(new URL(`./${path.replaceAll("\\", "/")}`, import.meta.url), "utf8") }));

describe("les garde-fous plateforme (design-specs §6)", () => {
  it("impose un plancher de 16px sur les champs de saisie — sous ce seuil iOS zoome au focus", () => {
    expect(globalsCss).toMatch(/input,\s*select,\s*textarea\s*\{[^}]*font-size:\s*max\(16px/);
  });

  it("garde ce plancher HORS @layer — layeré, les utilitaires Tailwind reprendraient la main", () => {
    // Toutes les règles @layer du fichier, contenu compris (une seule imbrication :
    // pas de @layer dans @layer ici). Si le plancher atterrit dans l'une d'elles,
    // `text-sm` sur un champ redevient gagnant et le zoom iOS revient.
    const layerBlocks = globalsCss.match(/@layer[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g) ?? [];

    for (const block of layerBlocks) {
      expect(block).not.toMatch(/font-size:\s*max\(16px/);
    }
  });

  it("ne plafonne JAMAIS le zoom, nulle part dans app/ — le pinch reste libre (#169, WCAG 1.4.4)", () => {
    // Le plafond de #168 est retiré : le plancher 16px traite la cause. Le
    // remettre « pour régler un zoom iOS » casserait le pinch en PWA installée.
    // La FORME d'un réglage (`maximumScale:` d'un viewport, `maximum-scale` d'une
    // balise écrite à la main), pas le mot : les commentaires expliquent pourquoi.
    const ZOOM_CAPS = /\b(maximumScale|userScalable)\s*:|\b(maximum-scale|user-scalable)\s*=/;
    expect(appSources.length).toBeGreaterThan(10);
    expect(appSources.filter(({ source }) => ZOOM_CAPS.test(source)).map(({ path }) => path)).toEqual([]);
  });
});
