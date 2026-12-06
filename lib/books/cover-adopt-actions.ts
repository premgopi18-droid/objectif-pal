"use server";

import { isKnownCoverImageUrl } from "@/lib/books/cover-repair";
import { isSharedCoverUrl } from "@/lib/books/cover-photo";
import { normalizePartialDate } from "@/lib/books/published-date";
import { getSessionOrError } from "@/lib/supabase/server";

/**
 * Adopte une couverture arrivée APRÈS l'enregistrement du livre (fluidité
 * #332, item 3) : au scan unitaire, l'identité est rendue avant l'image, et
 * l'utilisateur peut avoir tapé « je commence » avant qu'elle n'arrive — le
 * livre est alors créé sans `cover_url`. Quand la seconde phase répond, le
 * client pose l'image ici.
 *
 * Jamais par-dessus une couverture existante ni un choix (#275) : la mise à
 * jour ne porte que sur `cover_url IS NULL`. Et seulement une URL d'un hôte de
 * couverture connu ou du pool partagé — la même allowlist que la réparation.
 * Pas de `revalidatePath` : le client applique l'image localement.
 */
export type AdoptCoverResult = { ok: true } | { ok: false; error: string };

export async function adoptResolvedCover(bookId: string, coverUrl: string): Promise<AdoptCoverResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Session expirée — reconnecte-toi." };
  if (!isKnownCoverImageUrl(coverUrl) && !isSharedCoverUrl(coverUrl)) {
    return { ok: false, error: "Cette image ne vient pas d'une source de couverture connue." };
  }
  const { error } = await session.supabase
    .from("books")
    .update({ cover_url: coverUrl })
    .eq("id", bookId)
    .eq("user_id", session.user.id)
    .is("cover_url", null);
  if (error) {
    console.error("[covers] adoptResolvedCover:", error.message);
    return { ok: false, error: "La couverture n'a pas pu être enregistrée." };
  }
  return { ok: true };
}

/**
 * Adopte une date de parution arrivée APRÈS l'enregistrement (#357, review
 * #358) — même scène que la couverture : au scan unitaire VF, la BnF donne
 * l'année, la seconde phase précise au jour via Google Books, et
 * l'utilisateur a pu taper « je commence » entre les deux.
 *
 * En COMPARE-AND-SWAP sur la date ENVOYÉE à l'enregistrement (`savedDate`) :
 * si le livre existait déjà avec sa propre date (le rescan ne l'écrase pas),
 * ou si quelqu'un l'a éditée depuis, la ligne ne bouge pas.
 */
export async function adoptResolvedPublishedDate(
  bookId: string,
  publishedDate: string,
  savedDate: string | null,
): Promise<AdoptCoverResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: "Session expirée — reconnecte-toi." };
  const date = normalizePartialDate(publishedDate);
  if (date === null) return { ok: false, error: "Date de parution illisible." };
  const expected = normalizePartialDate(savedDate);
  const query = session.supabase
    .from("books")
    .update({ published_date: date })
    .eq("id", bookId)
    .eq("user_id", session.user.id);
  const { error } = await (expected === null ? query.is("published_date", null) : query.eq("published_date", expected));
  if (error) {
    console.error("[books] adoptResolvedPublishedDate:", error.message);
    return { ok: false, error: "La date de parution n'a pas pu être enregistrée." };
  }
  return { ok: true };
}
