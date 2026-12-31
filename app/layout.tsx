import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { SplashScreen } from "@/components/splash-screen";
import "./globals.css";
import { APP_LANG } from "@/lib/locale";
import { NONCE_REQUEST_HEADER } from "@/lib/security/content-security-policy";

// Capte beforeinstallprompt dès le parsing du <body>, avant que React n'attache
// ses listeners : Chrome peut émettre l'event pendant le chargement, il serait
// sinon perdu et l'installation guidée (#89) resterait muette. useInstallPrompt
// (lib/hooks/use-install-prompt.ts) relit window.__deferredInstallPrompt au
// montage. Script inline via dangerouslySetInnerHTML — l'idiome Next pour le
// code d'avant-hydratation (docs locales : guides/preventing-flash-before-hydration).
// Purement additif : ne touche ni au service worker ni au scan (post-mortem #60).
// Il porte le nonce de la CSP (#216) : Next pose le sien sur ses propres
// scripts, mais pas sur celui-ci. `suppressHydrationWarning` : le navigateur
// masque l'attribut `nonce` une fois la page chargée (getAttribute rend ""),
// et React signalerait en dev une différence avec le rendu serveur.
const installPromptBootScript =
  "window.__deferredInstallPrompt=null;" +
  "addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__deferredInstallPrompt=e})";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Objectif PAL",
  description: "Scanne tes lectures, fais fondre ta pile à lire.",
  appleWebApp: {
    capable: true,
    title: "Objectif PAL",
    statusBarStyle: "black-translucent",
  },
};

// Thème sombre unique (design-specs §2) : une seule couleur de barre système,
// alignée sur --bg0, plus de variante claire/sombre.
// JAMAIS de maximumScale ni de userScalable (#169, WCAG 1.4.4) : en PWA
// installée, iOS applique ce plafond au pinch — plus personne ne zoomerait sur
// une couverture. L'auto-zoom au focus d'un champ (#167) se règle à la CAUSE, par
// le plancher 16px de globals.css ; le plafond temporaire de #168, qui
// désamorçait l'échelle déjà mémorisée sur les appareils touchés, est retiré.
export const viewport: Viewport = {
  themeColor: "#120826",
};

/**
 * Lire le nonce rend toutes les pages dynamiques, et c'est voulu : une page
 * prérendue au build n'aurait pas de nonce (docs Next, guide CSP). Seules
 * /login et la page 404 étaient statiques ; les autres lisent déjà la session.
 */
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get(NONCE_REQUEST_HEADER) ?? undefined;
  return (
    <html
      lang={APP_LANG}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* En tête de <body>, pas dans un <head> manuel : Next gère le <head>
            lui-même (meta theme-color du viewport) — et parser le script avant
            tout contenu suffit à capter l'event. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: installPromptBootScript }} />
        {children}
        <SplashScreen />
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
