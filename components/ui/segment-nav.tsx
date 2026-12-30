"use client";

import { usePathname, useRouter } from "next/navigation";
import { useOptimistic, useTransition, type ReactNode } from "react";

import { SegmentedControl } from "@/components/ui/segmented-control";

/**
 * Le SegmentedControl piloté par l'URL : changer de segment écrit `?vue=` dans
 * la route (état partageable et rechargeable — décision design §3, param en
 * français assumé). Le SegmentedControl (#66) reste agnostique de la nav ;
 * c'est ce wrapper qui traduit un choix en navigation.
 *
 * `replace` plutôt que `push` : un segment est un filtre de vue, pas une
 * destination — on ne veut pas empiler l'historique à chaque bascule (le bouton
 * retour ramène à l'écran précédent, pas au segment précédent).
 *
 * Le retour immédiat (fluidité #331, item 2) : la page est dynamique et le
 * `loading.tsx` ne se redéclenche pas pour un changement de `?vue=` (même
 * segment de route), donc sans ça RIEN ne bougeait à l'écran pendant tout
 * l'aller-retour serveur — l'utilisateur retapait. La pill se déplace AU TAP
 * (`useOptimistic`, qui retombe sur la valeur serveur à la fin de la
 * transition), et le contenu du volet quitté s'atténue après 150 ms
 * (délai à l'entrée seulement : une réponse rapide ne fait rien clignoter, et
 * le volet frais n'arrive jamais atténué — le patron du voile temporisé de
 * `card-composer`). Le volet quitté RESTE cliquable pendant la bascule
 * (200-800 ms) : bloquer les taps coûterait plus que le cas rare d'un geste
 * sur une ligne qu'on ne regarde plus (review #335). Pas de `<Link>` : sur une
 * route dynamique, le prefetch ne rapporterait que le squelette, inutile au
 * même segment (doc locale « linking-and-navigating », Dynamic Route).
 */
/** La query du volet `next` : `?vue=` et les seuls paramètres gardés de la query courante. */
export function segmentQuery(currentSearch: string, next: string, keptParams: readonly string[]): string {
  const current = new URLSearchParams(currentSearch);
  const query = new URLSearchParams({ vue: next });
  for (const name of keptParams) {
    const kept = current.get(name);
    if (kept !== null) query.set(name, kept);
  }
  return query.toString();
}

type SegmentNavProps<T extends string> = {
  options: readonly { value: T; label: string }[];
  value: T;
  /** Décrit le groupe pour les lecteurs d'écran (ex. « Vue de la bibliothèque »). */
  label: string;
  /** Le volet affiché — atténué pendant la navigation vers le volet suivant. */
  children?: ReactNode;
  /**
   * Les paramètres de query qui SURVIVENT à la bascule (tous les autres
   * tombent : un filtre d'un volet n'a pas de sens dans l'autre). Le Bilan y
   * garde `?jour=` (#333, item 11) : sans lui, revenir aux Stats rendrait d'abord
   * au jour de Paris, puis une seconde fois au jour de l'appareil.
   */
  keptParams?: readonly string[];
};

export function SegmentNav<T extends string>({ options, value, label, children, keptParams = [] }: SegmentNavProps<T>) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [shownValue, setShownValue] = useOptimistic(value);

  const change = (next: T) => {
    if (next === shownValue) return;
    startTransition(() => {
      setShownValue(next);
      router.replace(`${pathname}?${segmentQuery(window.location.search, next, keptParams)}`);
    });
  };

  return (
    <>
      <SegmentedControl options={options} value={shownValue} label={label} onChange={change} />
      <div
        aria-busy={isPending || undefined}
        // Le délai vit dans l'état ATTÉNUÉ seulement (review #335) : une
        // transition CSS prend les réglages de sa destination — à l'entrée le
        // dim attend 150 ms, à la sortie le volet frais remonte tout de suite.
        className={`transition-opacity duration-200 ${isPending ? "opacity-60 delay-150" : ""}`}
      >
        {children}
      </div>
    </>
  );
}
