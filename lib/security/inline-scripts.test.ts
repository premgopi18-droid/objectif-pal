import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

/**
 * Le contrat des scripts inline (#216), porté par ESLint (`eslint.config.mjs`,
 * CSP_RESTRICTIONS) et vérifié ici sur des extraits.
 *
 * Un `<script>` sans le nonce de la CSP passe le build et les tests sans rien
 * signaler. En Report-Only, il remplirait Sentry. En mode strict, il ne
 * s'exécuterait plus : pour le script du layout, c'est l'installation guidée
 * (#89) qui deviendrait muette.
 *
 * On vérifie aussi que les deux familles de règles cohabitent. Un second bloc
 * `no-restricted-syntax` remplacerait le premier sans prévenir, et la langue
 * (specs §4.18) ne serait plus gardée.
 */

const eslint = new ESLint({ cwd: fileURLToPath(new URL("../../", import.meta.url)) });

async function restrictedSyntaxMessages(code: string, filePath = "components/fixture.tsx"): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(({ ruleId }) => ruleId === "no-restricted-syntax").map(({ message }) => message);
}

describe("les scripts inline portent le nonce de la CSP (#216)", () => {
  it("refuse un <script> sans nonce, même écrit sur plusieurs lignes", async () => {
    const messages = await restrictedSyntaxMessages(`
      export function Boot() {
        return (
          <script
            id="boot"
            dangerouslySetInnerHTML={{ __html: "1" }}
          />
        );
      }
    `);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/nonce/);
  });

  it("accepte un <script> qui porte le nonce, une fonction fléchée avant lui comprise", async () => {
    const messages = await restrictedSyntaxMessages(`
      export function Boot({ nonce }: { nonce?: string }) {
        return <script onLoad={() => undefined} nonce={nonce} dangerouslySetInnerHTML={{ __html: "1" }} />;
      }
    `);
    expect(messages).toEqual([]);
  });

  it("ne se laisse pas tromper par un commentaire qui parle de <script>", async () => {
    expect(await restrictedSyntaxMessages(`// un <script> sans nonce serait bloqué\nexport const value = 1;\n`)).toEqual([]);
  });

  it("refuse un script injecté par createElement, et l'import de next/script", async () => {
    expect(await restrictedSyntaxMessages(`export const tag = document.createElement("script");\n`)).toHaveLength(1);
    expect(await restrictedSyntaxMessages(`import Loader from "next/script";\nexport { Loader };\n`)).toHaveLength(1);
  });

  it("garde ensemble les règles de la langue et celles de la CSP, jusque dans lib/", async () => {
    const messages = await restrictedSyntaxMessages(
      `export const sorted = ["b", "a"].sort((left, right) => left.localeCompare(right));\nexport const tag = document.createElement("script");\n`,
      "lib/fixture.ts",
    );
    expect(messages).toHaveLength(2);
  });

  it("garde la CSP dans lib/locale.ts, où la langue a le droit de se poser", async () => {
    const messages = await restrictedSyntaxMessages(
      `export const sorted = ["b", "a"].sort((left, right) => left.localeCompare(right));\nexport const tag = document.createElement("script");\n`,
      "lib/locale.ts",
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(/CSP/);
  });
});
