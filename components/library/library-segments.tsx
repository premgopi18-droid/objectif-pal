"use client";

import dynamic from "next/dynamic";

/**
 * Les volets secondaires de la Bibliothèque, chacun dans SON paquet (#439).
 *
 * La page est un composant serveur qui ne rend qu'un volet à la fois (`?vue=`),
 * mais importés directement, les cinq volets clients partaient tous au premier
 * chargement : tout ajout à l'un faisait déborder le budget de la route. Next ne
 * découpe pas un import dynamique fait DEPUIS un composant serveur ; il le fait
 * depuis un composant client — ce module. Le serveur rend toujours le volet (SSR
 * par défaut) : le HTML arrive tel quel, seul son JS se charge à part.
 *
 * La Pile, volet par défaut, reste importée directement : c'est elle qu'on ouvre.
 */
export const LibrarySegment = dynamic(() => import("@/components/library/library-view").then((module) => module.LibraryView));
export const SeriesSegment = dynamic(() => import("@/components/series/series-view").then((module) => module.SeriesView));
export const WishlistSegment = dynamic(() => import("@/components/wishlist/wishlist-view").then((module) => module.WishlistView));
export const LoansSegment = dynamic(() => import("@/components/loans/loans-view").then((module) => module.LoansView));
