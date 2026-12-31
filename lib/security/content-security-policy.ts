/**
 * La politique de sécurité du contenu (#216) : une défense en profondeur
 * contre l'injection de script. On ne connaît aujourd'hui aucun vecteur
 * d'injection : React échappe le texte, et les URL de couverture sont validées.
 *
 * Pure et testée : le proxy ne fait que tirer le nonce et poser les en-têtes.
 *
 * Elle est d'abord déployée en `Content-Security-Policy-Report-Only` : le
 * navigateur signale les violations sans rien bloquer. La bascule en mode
 * strict viendra après une période sans signalement (specs §8).
 *
 * Les choix, directive par directive :
 * - `script-src` : un nonce par requête, plus `'strict-dynamic'`, et jamais
 *   `'unsafe-inline'`.
 *   - Next pose lui-même le nonce sur ses scripts : il le lit dans l'en-tête
 *     CSP de la requête, version Report-Only comprise (`app-render.js`).
 *   - Les chunks qu'ils chargent héritent de la confiance.
 *   - `'wasm-unsafe-eval'` sert au repli du scanner sur le thread principal
 *     (zxing-wasm, `barcode-decoder-client.ts`).
 * - `worker-src 'self'` : le Worker du décodeur (un chunk de `_next/static`) et
 *   le service worker. Cette directive est posée à part, pour que
 *   `'strict-dynamic'` ne s'y applique pas.
 * - `style-src` : `'unsafe-inline'`, sans nonce. Les attributs `style=` sont
 *   partout (jauges, couleurs de thème), et un nonce dans `style-src` y ferait
 *   ignorer `'unsafe-inline'`. Une feuille de style injectée ne peut pas
 *   exécuter de code.
 * - `img-src https:` : une couverture peut venir d'un hôte que personne n'a
 *   listé. `components/circle/finished-covers.tsx` sert alors l'image en
 *   direct, et les avatars Google font de même. Les données sensibles ne
 *   passent pas par les images.
 * - `connect-src` : l'origine elle-même, Supabase (auth, Storage) et l'hôte
 *   d'ingestion de Sentry. Rien d'autre ne part du navigateur : toute la chaîne
 *   externe tourne côté serveur (`/api/lookup`, `/api/catalog`).
 * - `frame-ancestors` et `upgrade-insecure-requests` ne figurent PAS dans la
 *   version Report-Only : les navigateurs les y ignorent. L'anti-clickjacking
 *   reste appliqué par l'en-tête `frame-ancestors 'none'` de `next.config.ts`.
 */

/**
 * La part des documents qui envoient leurs violations à Sentry. Un écart
 * systématique se déclencherait à chaque page ouverte, or le quota d'erreurs
 * gratuit est de 5 000 par mois. Un échantillon d'un quart suffit à voir un
 * écart sans épuiser ce quota.
 */
export const CSP_REPORT_SAMPLE_RATE = 0.25;

/**
 * L'en-tête qui porte la politique, sur la requête comme sur la réponse. La
 * bascule en mode strict (specs §8) changera cette ligne pour
 * `Content-Security-Policy`, et ajoutera `frame-ancestors` et
 * `upgrade-insecure-requests` à la politique.
 */
export const CONTENT_SECURITY_POLICY_HEADER = "Content-Security-Policy-Report-Only";

/**
 * Les en-têtes que le proxy réécrit sur la requête. Ceux qu'enverrait le
 * client sont supprimés : Next lit l'en-tête `content-security-policy` AVANT
 * la variante Report-Only pour y trouver le nonce.
 */
export const CLIENT_SUPPLIED_POLICY_HEADERS = [
  "content-security-policy",
  "content-security-policy-report-only",
] as const;

/** Le nom du point de rapport, partagé par `report-to` et `Reporting-Endpoints`. */
export const CSP_REPORT_GROUP = "csp-endpoint";

/**
 * L'en-tête de requête qui transmet le nonce au layout racine : il le pose sur
 * son script inline (`app/layout.tsx`).
 */
export const NONCE_REQUEST_HEADER = "x-nonce";

/**
 * Les fonctionnalités du navigateur que l'app s'autorise. Cet en-tête est
 * APPLIQUÉ dès le premier déploiement, sans phase d'observation.
 * - `camera=(self)` : le scanner, sur l'origine de l'app seule, jamais une
 *   iframe. La photo de couverture passe par `<input capture>` : ce sélecteur
 *   natif ne dépend pas de cet en-tête.
 * - Le reste est fermé : l'app n'en a pas l'usage.
 * - On ne liste ni le partage (`navigator.share`) ni le presse-papier : leur
 *   valeur par défaut (l'origine de l'app) suffit.
 */
export const PERMISSIONS_POLICY = [
  "camera=(self)",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "display-capture=()",
].join(", ");

export type ContentSecurityPolicyInput = {
  nonce: string;
  /** `NEXT_PUBLIC_SUPABASE_URL` ; null si absente. */
  supabaseUrl: string | null;
  /** `NEXT_PUBLIC_SENTRY_DSN` ; null si absente. */
  sentryDsn: string | null;
  isDevelopment: boolean;
  /** Le point de rapport, pour un document de l'échantillon ; null sinon. */
  reportEndpoint: string | null;
};

/** L'origine d'une URL, ou null si elle est absente ou mal formée. */
function originOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Le point de rapport CSP de Sentry, construit à partir du DSN public
 * (`https://<clé>@<hôte>/<projet>`). Renvoie null si le DSN est absent ou mal
 * formé : la politique est alors posée sans rapport, jamais cassée.
 */
export function sentrySecurityReportUrlOf(dsn: string | null, environment: string | null = null): string | null {
  if (!dsn) return null;
  let parsed: URL;
  try {
    parsed = new URL(dsn);
  } catch {
    return null;
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  const projectId = segments.pop();
  if (!parsed.username || !projectId || !/^\d+$/.test(projectId)) return null;
  const pathPrefix = segments.length > 0 ? `/${segments.join("/")}` : "";
  const query = new URLSearchParams({ sentry_key: parsed.username });
  if (environment) query.set("sentry_environment", environment);
  return `${parsed.protocol}//${parsed.host}${pathPrefix}/api/${projectId}/security/?${query}`;
}

/**
 * Le point de rapport d'un déploiement Vercel, ou null ailleurs. En local, le
 * DSN de `.env.local` enverrait des rapports de dev qui compteraient dans le
 * quota. L'environnement reprend le nom que le SDK Sentry donne aux erreurs
 * (`vercel-production`, `vercel-preview`, cf. `getVercelEnv` de
 * `@sentry/nextjs`), pour que violations et erreurs se filtrent ensemble.
 */
export function cspReportEndpointOf(dsn: string | null, vercelEnvironment: string | null): string | null {
  if (!vercelEnvironment) return null;
  return sentrySecurityReportUrlOf(dsn, `vercel-${vercelEnvironment}`);
}

/** La politique Report-Only, en une ligne prête pour l'en-tête. */
export function buildContentSecurityPolicy(input: ContentSecurityPolicyInput): string {
  const connectSources = ["'self'", originOf(input.supabaseUrl), originOf(input.sentryDsn)].filter(
    (source): source is string => source !== null,
  );
  const directives = [
    "default-src 'self'",
    [
      "script-src 'self'",
      `'nonce-${input.nonce}'`,
      "'strict-dynamic'",
      "'wasm-unsafe-eval'",
      // React se sert de eval en développement seulement (docs Next, guide CSP).
      ...(input.isDevelopment ? ["'unsafe-eval'"] : []),
    ].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    `connect-src ${connectSources.join(" ")}`,
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(input.reportEndpoint ? [`report-uri ${input.reportEndpoint}`, `report-to ${CSP_REPORT_GROUP}`] : []),
  ];
  return directives.join("; ");
}

/** La valeur de `Reporting-Endpoints`, le pendant de `report-to`. */
export function reportingEndpointsOf(reportEndpoint: string): string {
  return `${CSP_REPORT_GROUP}="${reportEndpoint}"`;
}

/**
 * Un nonce de 128 bits, en base64. Le navigateur ne le compare qu'à lui-même :
 * il doit être imprévisible et neuf à chaque requête.
 */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}
