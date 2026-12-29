"use client";

import { type CardComposerProps, type CardKind, ThemedCardComposer } from "@/components/share/themed-card-composer";
import type { ShareCardData } from "@/lib/share/card-data";
import { renderShareCard } from "@/lib/share/render-card";
import { themeThumbnailUrl } from "@/lib/share/theme-thumbnail";
import { SHARE_THEMES, type ShareTheme } from "@/lib/share/themes";

/**
 * La carte du MOIS (§4.15) dans le composeur commun — le bilan et la carte
 * d'invité s'en servent. La clé de mémoire du thème est celle d'avant #371 :
 * le dernier choix de chacun est conservé.
 */
const MONTH_CARD: CardKind<ShareTheme, ShareCardData> = {
  themes: SHARE_THEMES,
  storageKey: "objectif-pal:share-card-theme",
  thumbnailUrl: (theme) => themeThumbnailUrl(theme.background),
  render: renderShareCard,
};

export function CardComposer(props: CardComposerProps<ShareCardData>) {
  return <ThemedCardComposer kind={MONTH_CARD} {...props} />;
}
