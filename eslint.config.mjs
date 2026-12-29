import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Prêt pour l'i18n (specs §4.18, lot 0 #329) : la langue ne se pose qu'à
  // un endroit. Une collation, une casse ou un nombre « à la locale » passe
  // par lib/locale.ts (compareText, compareNames, toUpperText, toLowerText,
  // formatNumber) ; une date ISO se compare par compareIsoDates (lib/dates.ts).
  // Sans locale, ces méthodes suivent la langue du NAVIGATEUR — le même parc
  // ne se rangerait pas pareil au serveur et chez un lecteur suédois.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "scripts/**/*.mts"],
    ignores: ["lib/locale.ts", "**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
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
      ],
    },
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
