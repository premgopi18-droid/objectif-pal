import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/auth/public-paths";
import {
  buildContentSecurityPolicy,
  CLIENT_SUPPLIED_POLICY_HEADERS,
  CONTENT_SECURITY_POLICY_HEADER,
  cspReportEndpointOf,
  CSP_REPORT_SAMPLE_RATE,
  generateNonce,
  NONCE_REQUEST_HEADER,
  reportingEndpointsOf,
} from "@/lib/security/content-security-policy";

// Calculé une fois par instance : le DSN et l'environnement ne changent pas
// d'une requête à l'autre. Il vaut null hors de Vercel (le dev local).
const CSP_REPORT_ENDPOINT = cspReportEndpointOf(
  process.env.NEXT_PUBLIC_SENTRY_DSN ?? null,
  process.env.VERCEL_ENV ?? null,
);

/**
 * Le proxy (l'ex-middleware, renommé en Next 16) : rafraîchit la session
 * Supabase à chaque requête et garde les pages derrière le login.
 *
 * - Pages : pas de session → redirection vers /login (et /login → / si connecté).
 * - /api/* : JAMAIS de redirection (un fetch recevrait du HTML) — chaque Route
 *   Handler se garde lui-même en 401 ; ici on ne fait que rafraîchir les cookies.
 * - Ressources PWA (manifest, sw.js, icônes) : publiques par nécessité — le
 *   navigateur les récupère sans cookies, une redirection rendrait l'app
 *   non installable. Exclues par le matcher ET par isPublicPath (défense en
 *   profondeur, piège vécu sur f1-pronostics).
 * - Pages : la CSP Report-Only (#216), avec un nonce neuf. Il est posé sur la
 *   REQUÊTE, où Next le lit pour ses propres scripts et où le layout racine le
 *   lit pour le sien, et sur la RÉPONSE, que le navigateur applique.
 */
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api");

  // Les APIs ne rendent pas de HTML : elles n'ont pas besoin de CSP.
  const nonce = isApi ? null : generateNonce();
  // Seule une partie des documents envoie ses rapports (le quota Sentry, cf.
  // CSP_REPORT_SAMPLE_RATE). La console du navigateur affiche quand même
  // toutes les violations.
  const reportEndpoint = CSP_REPORT_ENDPOINT && Math.random() < CSP_REPORT_SAMPLE_RATE ? CSP_REPORT_ENDPOINT : null;
  const contentSecurityPolicy =
    nonce === null
      ? null
      : buildContentSecurityPolicy({
          nonce,
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
          sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN ?? null,
          isDevelopment: process.env.NODE_ENV === "development",
          reportEndpoint,
        });

  // Les en-têtes sont relus de `request` à chaque appel : setAll ci-dessous
  // réécrit les cookies de la requête, et une copie faite d'avance les perdrait.
  const forwardRequest = () => {
    if (nonce === null || contentSecurityPolicy === null) return NextResponse.next({ request });
    const headers = new Headers(request.headers);
    for (const name of CLIENT_SUPPLIED_POLICY_HEADERS) headers.delete(name);
    headers.set(NONCE_REQUEST_HEADER, nonce);
    headers.set(CONTENT_SECURITY_POLICY_HEADER, contentSecurityPolicy);
    return NextResponse.next({ request: { headers } });
  };

  let supabaseResponse = forwardRequest();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = forwardRequest();
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims() (#125) : vérification LOCALE du JWT contre la clé publique
  // ES256 du projet (JWKS, mise en cache par le SDK) — plus d'aller-retour
  // réseau vers Supabase Auth à chaque requête (~100-150 ms gagnés). Le
  // REFRESH d'une session expirée reste déclenché par cet appel (c'est le
  // vrai rôle du proxy), et lui seul repart sur le réseau, quand il le faut.
  // La vérification serveur COMPLÈTE (révocation immédiate) reste dans les
  // server actions d'écriture via getUser() — cf. lib/supabase/server.ts.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  // La liste des chemins publics vit dans lib/auth/public-paths.ts — pure et
  // TESTÉE (le contrat anti-régression de l'issue #60).

  // Les APIs se gardent elles-mêmes (401) : on ne les redirige jamais.
  if (isApi) return supabaseResponse;

  // Les redirections repartent d'une réponse neuve : on y recopie les cookies
  // de session que getUser() vient éventuellement de rafraîchir, sinon le
  // refresh serait jeté (pattern canonique Supabase SSR).
  const redirectPreservingSession = (destination: string) => {
    const response = NextResponse.redirect(new URL(destination, request.url));
    supabaseResponse.cookies.getAll().forEach(({ name, value, ...options }) => {
      response.cookies.set(name, value, options as Parameters<typeof response.cookies.set>[2]);
    });
    return response;
  };

  if (!user && !isPublicPath(path)) {
    return redirectPreservingSession("/login");
  }
  if (user && path.startsWith("/login")) {
    return redirectPreservingSession("/");
  }

  if (contentSecurityPolicy !== null) {
    supabaseResponse.headers.set(CONTENT_SECURITY_POLICY_HEADER, contentSecurityPolicy);
    if (reportEndpoint) supabaseResponse.headers.set("Reporting-Endpoints", reportingEndpointsOf(reportEndpoint));
  }
  return supabaseResponse;
}

export const config = {
  // Exclut les assets statiques ; manifest, sw.js, wasm et images restent hors
  // gating (cf. isPublicPath pour la défense en profondeur).
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|sw\\.js|wasm/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
