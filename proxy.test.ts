import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONTENT_SECURITY_POLICY_HEADER, NONCE_REQUEST_HEADER } from "@/lib/security/content-security-policy";

/**
 * Le proxy (#216) : la CSP s'ajoute à un fichier qui garde aussi la session.
 * Il faut vérifier trois choses :
 * - le nonce de la requête et celui de la réponse sont les mêmes ;
 * - le cookie rafraîchi par Supabase survit à la réécriture des en-têtes ;
 * - les APIs et les redirections ne reçoivent pas de CSP.
 *
 * `NextResponse.next({ request: { headers } })` transmet les en-têtes de la
 * requête réécrite sous la forme `x-middleware-request-<nom>` : c'est ce que
 * Next relit côté rendu.
 */

const supabase = vi.hoisted(() => ({
  claims: null as { sub: string } | null,
  refreshedCookie: null as { name: string; value: string } | null,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: { cookies: { setAll: (cookies: { name: string; value: string; options: object }[]) => void } },
  ) => ({
    auth: {
      getClaims: async () => {
        if (supabase.refreshedCookie) options.cookies.setAll([{ ...supabase.refreshedCookie, options: {} }]);
        return { data: supabase.claims ? { claims: supabase.claims } : null };
      },
    },
  }),
}));

const { proxy } = await import("./proxy");

function requestTo(path: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(path, "https://objectif-pal.example"), { headers });
}

function nonceOf(policy: string | null): string | undefined {
  return policy?.match(/'nonce-([^']+)'/)?.[1];
}

beforeEach(() => {
  supabase.claims = { sub: "user-1" };
  supabase.refreshedCookie = null;
});

describe("proxy — la CSP Report-Only (#216)", () => {
  it("pose le même nonce sur la requête (pour Next et le layout) et sur la réponse", async () => {
    const response = await proxy(requestTo("/journal"));
    const responsePolicy = response.headers.get(CONTENT_SECURITY_POLICY_HEADER);
    const nonce = nonceOf(responsePolicy);
    expect(nonce).toBeDefined();
    expect(response.headers.get(`x-middleware-request-${NONCE_REQUEST_HEADER}`)).toBe(nonce);
    expect(response.headers.get(`x-middleware-request-${CONTENT_SECURITY_POLICY_HEADER.toLowerCase()}`)).toBe(responsePolicy);
  });

  it("tire un nonce neuf à chaque requête", async () => {
    const first = nonceOf((await proxy(requestTo("/journal"))).headers.get(CONTENT_SECURITY_POLICY_HEADER));
    const second = nonceOf((await proxy(requestTo("/journal"))).headers.get(CONTENT_SECURITY_POLICY_HEADER));
    expect(first).not.toBe(second);
  });

  it("garde le cookie rafraîchi par Supabase sur la requête réécrite ET sur la réponse", async () => {
    supabase.refreshedCookie = { name: "sb-session", value: "fresh" };
    const response = await proxy(requestTo("/journal", { cookie: "sb-session=stale" }));
    expect(response.headers.get("x-middleware-request-cookie")).toContain("sb-session=fresh");
    expect(response.cookies.get("sb-session")?.value).toBe("fresh");
    expect(response.headers.get(`x-middleware-request-${NONCE_REQUEST_HEADER}`)).toBe(
      nonceOf(response.headers.get(CONTENT_SECURITY_POLICY_HEADER)),
    );
  });

  it("supprime une politique envoyée par le client, que Next lirait avant la sienne", async () => {
    const response = await proxy(requestTo("/journal", { "content-security-policy": "script-src 'nonce-forged'" }));
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBeNull();
  });

  it("ne pose aucune CSP sur une API, ni sur une redirection", async () => {
    const api = await proxy(requestTo("/api/catalog/search?q=x"));
    expect(api.headers.get(CONTENT_SECURITY_POLICY_HEADER)).toBeNull();
    expect(api.headers.get(`x-middleware-request-${NONCE_REQUEST_HEADER}`)).toBeNull();

    supabase.claims = null;
    const redirect = await proxy(requestTo("/journal"));
    expect(redirect.status).toBe(307);
    expect(redirect.headers.get(CONTENT_SECURITY_POLICY_HEADER)).toBeNull();
  });

  it("n'envoie aucun rapport hors de Vercel (pas de Reporting-Endpoints en local)", async () => {
    supabase.claims = null;
    const policies = await Promise.all(Array.from({ length: 20 }, () => proxy(requestTo("/login"))));
    for (const response of policies) {
      expect(response.headers.get("Reporting-Endpoints")).toBeNull();
      expect(response.headers.get(CONTENT_SECURITY_POLICY_HEADER)).toMatch(/^default-src/);
      expect(response.headers.get(CONTENT_SECURITY_POLICY_HEADER)).not.toMatch(/report-uri/);
    }
  });
});
