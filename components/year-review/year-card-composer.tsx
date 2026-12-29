"use client";

import { type CardComposerProps, type CardKind, ThemedCardComposer } from "@/components/share/themed-card-composer";
import { renderYearCard } from "@/lib/share/render-year-card";
import { thumbnailPath } from "@/lib/share/theme-thumbnail";
import type { YearShareCardData } from "@/lib/share/year-card-data";
import { versionedYearBackgroundUrl, YEAR_SHARE_THEMES, type YearShareTheme } from "@/lib/share/year-themes";

/** La carte de l'ANNÉE (#371) dans le composeur commun : ses 3 thèmes, son moteur, sa mémoire. */
const YEAR_CARD: CardKind<YearShareTheme, YearShareCardData> = {
  themes: YEAR_SHARE_THEMES,
  storageKey: "objectif-pal:year-share-card-theme",
  thumbnailUrl: (theme) => versionedYearBackgroundUrl(thumbnailPath(theme.background)),
  render: renderYearCard,
};

export function YearCardComposer(props: CardComposerProps<YearShareCardData>) {
  return <ThemedCardComposer kind={YEAR_CARD} {...props} />;
}
