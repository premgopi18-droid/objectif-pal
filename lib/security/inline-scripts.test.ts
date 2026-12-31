import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Le contrat des scripts inline (#216). Un `<script>` écrit à la main sans le
 * nonce de la CSP passe le build et les tests sans rien signaler. En
 * Report-Only, il remplirait Sentry. En mode strict, il ne s'exécuterait plus :
 * pour le script du layout, c'est l'installation guidée (#89) qui deviendrait
 * muette. On vérifie donc la forme du code lui-même : chaque balise `<script`
 * ou `<Script` des sources de l'app reçoit un `nonce=`.
 */

const ROOTS = ["app", "components"] as const;

const sources = ROOTS.flatMap((root) =>
  (readdirSync(new URL(`../../${root}/`, import.meta.url), { recursive: true }) as string[])
    .filter((path) => /\.tsx$/.test(path) && !/\.test\.tsx$/.test(path))
    .map((path) => ({
      path: `${root}/${path.replaceAll("\\", "/")}`,
      source: readFileSync(new URL(`../../${root}/${path.replaceAll("\\", "/")}`, import.meta.url), "utf8"),
    })),
);

/** Les balises de script ouvrantes, jusqu'au premier `>` qui les ferme. */
const SCRIPT_TAG = /<(script|Script)\b[^>]*>/g;

describe("les scripts inline portent le nonce de la CSP (#216)", () => {
  it("lit bien les sources (un parcours cassé passerait au vert sans rien vérifier)", () => {
    expect(sources.length).toBeGreaterThan(50);
    expect(sources.some(({ path }) => path === "app/layout.tsx")).toBe(true);
  });

  it("trouve au moins le script du layout racine, et chaque balise reçoit un nonce", () => {
    const tags = sources.flatMap(({ path, source }) =>
      [...source.matchAll(SCRIPT_TAG)].map((match) => ({ path, tag: match[0] })),
    );
    expect(tags.some(({ path }) => path === "app/layout.tsx")).toBe(true);
    expect(tags.filter(({ tag }) => !/\bnonce=\{/.test(tag))).toEqual([]);
  });
});
