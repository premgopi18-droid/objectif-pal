import { describe, expect, it } from "vitest";
import {
  buildContentSecurityPolicy,
  cspReportEndpointOf,
  CSP_REPORT_GROUP,
  generateNonce,
  PERMISSIONS_POLICY,
  reportingEndpointsOf,
  sentrySecurityReportUrlOf,
  type ContentSecurityPolicyInput,
} from "./content-security-policy";

const DSN = "https://abc123@o456.ingest.de.sentry.io/789";

const BASE: ContentSecurityPolicyInput = {
  nonce: "bm9uY2U=",
  supabaseUrl: "https://reqtckmawllprisvrzlb.supabase.co",
  sentryDsn: DSN,
  isDevelopment: false,
  reportEndpoint: null,
};

/** La politique en dictionnaire directive → sources. */
function directivesOf(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(";").map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

describe("buildContentSecurityPolicy", () => {
  it("n'autorise un script inline que par le nonce, jamais par unsafe-inline", () => {
    const scriptSources = directivesOf(buildContentSecurityPolicy(BASE)).get("script-src");
    expect(scriptSources).toEqual(["'self'", "'nonce-bm9uY2U='", "'strict-dynamic'", "'wasm-unsafe-eval'"]);
  });

  it("n'ajoute unsafe-eval qu'en développement", () => {
    const development = directivesOf(buildContentSecurityPolicy({ ...BASE, isDevelopment: true }));
    expect(development.get("script-src")).toContain("'unsafe-eval'");
    expect(directivesOf(buildContentSecurityPolicy(BASE)).get("script-src")).not.toContain("'unsafe-eval'");
  });

  it("ouvre connect-src à Supabase et à Sentry par leur seule origine", () => {
    const connectSources = directivesOf(buildContentSecurityPolicy(BASE)).get("connect-src");
    expect(connectSources).toEqual([
      "'self'",
      "https://reqtckmawllprisvrzlb.supabase.co",
      "https://o456.ingest.de.sentry.io",
    ]);
  });

  it("garde connect-src à l'origine seule si Supabase et Sentry manquent ou sont mal formés", () => {
    const policy = buildContentSecurityPolicy({ ...BASE, supabaseUrl: null, sentryDsn: "pas une url" });
    expect(directivesOf(policy).get("connect-src")).toEqual(["'self'"]);
  });

  it("ferme les plugins et borne base-uri, form-action et les workers", () => {
    const directives = directivesOf(buildContentSecurityPolicy(BASE));
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("form-action")).toEqual(["'self'"]);
    expect(directives.get("worker-src")).toEqual(["'self'"]);
    expect(directives.get("default-src")).toEqual(["'self'"]);
  });

  it("ne met pas de nonce dans style-src, qui garde unsafe-inline pour les attributs style", () => {
    const styleSources = directivesOf(buildContentSecurityPolicy(BASE)).get("style-src");
    expect(styleSources).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it("omet les directives que le Report-Only ignore", () => {
    const directives = directivesOf(buildContentSecurityPolicy(BASE));
    expect(directives.has("frame-ancestors")).toBe(false);
    expect(directives.has("upgrade-insecure-requests")).toBe(false);
  });

  it("n'ajoute report-uri et report-to qu'aux documents de l'échantillon", () => {
    expect(directivesOf(buildContentSecurityPolicy(BASE)).has("report-uri")).toBe(false);
    const sampled = directivesOf(buildContentSecurityPolicy({ ...BASE, reportEndpoint: "https://report.example/x" }));
    expect(sampled.get("report-uri")).toEqual(["https://report.example/x"]);
    expect(sampled.get("report-to")).toEqual([CSP_REPORT_GROUP]);
  });

  it("produit une ligne sans saut, que Next relit pour trouver le nonce", () => {
    const policy = buildContentSecurityPolicy(BASE);
    expect(policy).not.toMatch(/[\r\n]/);
    // Le motif exact de next/dist/server/app-render/get-script-nonce-from-header.js.
    const scriptDirective = policy.split(";").map((directive) => directive.trim()).find((d) => d.startsWith("script-src"));
    const nonce = scriptDirective
      ?.split(/\s+/)
      .map((source) => source.match(/^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/)?.[1])
      .find(Boolean);
    expect(nonce).toBe("bm9uY2U=");
  });
});

describe("sentrySecurityReportUrlOf", () => {
  it("construit le point de rapport de sécurité depuis le DSN public", () => {
    expect(sentrySecurityReportUrlOf(DSN)).toBe("https://o456.ingest.de.sentry.io/api/789/security/?sentry_key=abc123");
  });

  it("ajoute l'environnement pour séparer les previews de la prod", () => {
    expect(sentrySecurityReportUrlOf(DSN, "preview")).toBe(
      "https://o456.ingest.de.sentry.io/api/789/security/?sentry_key=abc123&sentry_environment=preview",
    );
  });

  it("garde le préfixe de chemin d'un Sentry auto-hébergé", () => {
    expect(sentrySecurityReportUrlOf("https://key@sentry.example.org/prefix/42")).toBe(
      "https://sentry.example.org/prefix/api/42/security/?sentry_key=key",
    );
  });

  it("renvoie null pour un DSN absent ou mal formé, sans lever", () => {
    expect(sentrySecurityReportUrlOf(null)).toBeNull();
    expect(sentrySecurityReportUrlOf("")).toBeNull();
    expect(sentrySecurityReportUrlOf("pas une url")).toBeNull();
    expect(sentrySecurityReportUrlOf("https://o456.ingest.de.sentry.io/789")).toBeNull();
    expect(sentrySecurityReportUrlOf("https://key@o456.ingest.de.sentry.io/")).toBeNull();
  });
});

describe("cspReportEndpointOf", () => {
  it("reprend le nom d'environnement du SDK Sentry sur Vercel", () => {
    expect(cspReportEndpointOf(DSN, "production")).toBe(
      "https://o456.ingest.de.sentry.io/api/789/security/?sentry_key=abc123&sentry_environment=vercel-production",
    );
  });

  it("n'envoie aucun rapport hors de Vercel, même avec un DSN (le dev local)", () => {
    expect(cspReportEndpointOf(DSN, null)).toBeNull();
    expect(cspReportEndpointOf(DSN, "")).toBeNull();
  });
});

describe("reportingEndpointsOf", () => {
  it("nomme le même groupe que report-to", () => {
    expect(reportingEndpointsOf("https://report.example/x")).toBe(`${CSP_REPORT_GROUP}="https://report.example/x"`);
  });
});

describe("generateNonce", () => {
  it("tire un nonce base64 de 128 bits, neuf à chaque appel", () => {
    const nonces = new Set(Array.from({ length: 50 }, generateNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) {
      expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    }
  });
});

describe("PERMISSIONS_POLICY", () => {
  it("garde la caméra à l'origine de l'app, et ferme micro et géolocalisation", () => {
    const features = new Map(
      PERMISSIONS_POLICY.split(",").map((feature) => {
        const [name, allowlist] = feature.trim().split("=");
        return [name, allowlist];
      }),
    );
    expect(features.get("camera")).toBe("(self)");
    expect(features.get("microphone")).toBe("()");
    expect(features.get("geolocation")).toBe("()");
  });
});
