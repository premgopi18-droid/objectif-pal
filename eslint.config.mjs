import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Prêt pour l'i18n (specs §4.18, lot 0 #329) : la langue ne se pose qu'à
// un endroit. Une collation, une casse ou un nombre « à la locale » passe
// par lib/locale.ts (compareText, compareNames, toUpperText, toLowerText,
// formatNumber) ; une date ISO se compare par compareIsoDates (lib/dates.ts).
// Sans locale, ces méthodes suivent la langue du NAVIGATEUR — le même parc
// ne se rangerait pas pareil au serveur et chez un lecteur suédois.
const I18N_RESTRICTIONS = [
  {
    selector:
      "CallExpression[callee.property.name=/^(localeCompare|toLocaleUpperCase|toLocaleLowerCase|toLocaleString|toLocaleDateString|toLocaleTimeString)$/]",
    message:
      "La langue passe par lib/locale.ts (compareText, compareNames, toUpperText, toLowerText, formatNumber) — une date ISO par compareIsoDates (specs §4.18).",
  },
  {
    // `new Intl.Collator("fr")`, `Intl.NumberFormat("fr-FR")`… — la forme la plus
    // probable d'un retour en arrière (review #417). Exception justifiée sur place.
    selector:
      "NewExpression[callee.object.name='Intl'], CallExpression[callee.object.name='Intl'][callee.property.name!='getCanonicalLocales']",
    message: "Un formateur Intl se crée dans lib/locale.ts, sur APP_LOCALE (specs §4.18).",
  },
  {
    // Le pluriel « à la main » : `n > 1 ? "s" : ""`, `… ? "pts" : "pt"` (#329, PR 2).
    selector:
      "ConditionalExpression[consequent.value='s'][alternate.value=''], ConditionalExpression[consequent.value=''][alternate.value='s'], ConditionalExpression[consequent.value=/^pts?$/][alternate.value=/^pts?$/], ConditionalExpression[consequent.type='TemplateLiteral'][consequent.expressions.length=0][consequent.quasis.0.value.cooked='s']",
    message: "Le pluriel vient de la locale : pluralize, pluralNoun ou pluralSelect (lib/locale.ts, specs §4.18).",
  },
  {
    // « lecture(s) », et un « pt » posé après un nombre (review #418).
    selector: "Literal[value=/\\(s\\)/], TemplateElement[value.cooked=/\\(s\\)/], TemplateElement[value.cooked=/^ pts?\\b/], JSXText[value=/^\\s*pts?\\s*$/]",
    message: "Le pluriel vient de la locale : pluralize, pluralNoun ou pluralSelect (lib/locale.ts, specs §4.18).",
  },
  {
    // `lang="fr"`, `lang={"fr"}`, `lang={\`fr\`}` (review #417).
    selector: "JSXAttribute[name.name='lang'] Literal, JSXAttribute[name.name='lang'] TemplateLiteral",
    message: "La langue du document vient de APP_LANG (lib/locale.ts, specs §4.18).",
  },
];

// Les scripts inline et la CSP (#216, specs §8) : un script sans le nonce
// passe le build et les tests sans rien signaler. En Report-Only, il
// remplirait Sentry ; en mode strict, il ne s'exécuterait plus. On vérifie
// donc l'arbre syntaxique du code lui-même.
const CSP_RESTRICTIONS = [
  {
    selector: "JSXOpeningElement[name.name=/^(script|Script)$/]:not(:has(JSXAttribute[name.name='nonce']))",
    message: "Un <script> porte le nonce de la CSP : nonce={(await headers()).get(NONCE_REQUEST_HEADER)} (specs §8, #216).",
  },
  {
    selector: "CallExpression[callee.property.name='createElement'][arguments.0.value='script']",
    message: "Un script injecté par le code n'a pas de nonce et serait bloqué par la CSP (specs §8, #216).",
  },
  {
    // Le composant de Next peut être importé sous un autre nom, que le
    // sélecteur JSX ne reconnaîtrait pas : c'est l'import lui-même qui
    // passe en revue. Exception justifiée sur place, nonce compris.
    selector: "ImportDeclaration[source.value='next/script']",
    message: "next/script exige le nonce de la CSP (prop nonce) : exception à justifier sur place (specs §8, #216).",
  },
];

// Un second bloc `no-restricted-syntax` sur les mêmes fichiers REMPLACERAIT le
// premier (la config « flat » ne fusionne pas les options d'une règle) : chaque
// famille de fichiers reçoit donc la liste complète qui la concerne.
const SOURCES = ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"];
const TESTS = ["**/*.test.{ts,tsx}"];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: SOURCES,
    ignores: [...TESTS, "lib/locale.ts"],
    rules: { "no-restricted-syntax": ["error", ...I18N_RESTRICTIONS, ...CSP_RESTRICTIONS] },
  },
  {
    // lib/locale.ts est le seul endroit où la langue se pose.
    files: ["lib/locale.ts"],
    rules: { "no-restricted-syntax": ["error", ...CSP_RESTRICTIONS] },
  },
  {
    files: ["scripts/**/*.mts"],
    ignores: TESTS,
    rules: { "no-restricted-syntax": ["error", ...I18N_RESTRICTIONS] },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
