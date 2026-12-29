import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { SplashScreen } from "@/components/splash-screen";
import "./globals.css";
import { APP_LANG } from "@/lib/locale";

// Capte beforeinstallprompt dès le parsing du <body>, avant que React n'attache
// ses listeners : Chrome peut émettre l'event pendant le chargement, il serait
// sinon perdu et l'installation guidée (#89) resterait muette. useInstallPrompt
// (lib/hooks/use-install-prompt.ts) relit window.__deferredInstallPrompt au
// montage. Script inline via dangerouslySetInnerHTML — l'idiome Next pour le
// code d'avant-hydratation (docs locales : guides/preventing-flash-before-hydration).
// Purement additif : ne touche ni au service worker ni au scan (post-mortem #60).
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
// maximumScale: 1 — TEMPORAIRE, à retirer (#169). iOS zoome au focus d'un champ
// < 16px et, en PWA installée, mémorise cette échelle entre les lancements
// (« ça ouvre zoomé à chaque fois », #167). La cause est traitée par le plancher
// 16px de globals.css ; ce plafond ne sert qu'à désamorcer l'échelle DÉJÀ
// mémorisée sur les appareils touchés, sans rien demander à l'utilisatrice.
// Son coût est réel : en standalone, iOS l'applique aussi au pinch manuel, donc
// plus de zoom utilisateur (WCAG 1.4.4) — d'où le retrait prévu une fois le
// plancher vérifié en prod.
export const viewport: Viewport = {
  themeColor: "#120826",
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang={APP_LANG}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/* En tête de <body>, pas dans un <head> manuel : Next gère le <head>
            lui-même (meta theme-color du viewport) — et parser le script avant
            tout contenu suffit à capter l'event. */}
        <script dangerouslySetInnerHTML={{ __html: installPromptBootScript }} />
        {children}
        <SplashScreen />
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
