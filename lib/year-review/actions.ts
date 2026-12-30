"use server";

import { revalidatePath } from "next/cache";
import { GENERIC_ERROR_MESSAGE } from "@/lib/books/errors";
import { getSessionOrError } from "@/lib/supabase/server";
import { YEAR_REVIEW_COPY } from "./copy";
import { YEAR_WORK_COMMENT_MAX_LENGTH, YEAR_WORK_PICK_KIND, YEAR_WORK_YEAR_RANGE } from "./derive-year-review";
import { yearReviewHref } from "./routes";

/**
 * L'œuvre de l'année (#373, specs §4.19) — élire, changer d'avis, retirer.
 * Un choix ÉDITORIAL, comme les distinctions du mois (§4.4) : la base ne garde
 * que le fait (`yearly_picks`), le récit se dérive. Privée en v1 : aucune RPC
 * du cercle ne la sert. Pas de RPC non plus : la RLS garde la propriété de la
 * lecture, et la candidature (un coup de cœur de l'année) se vérifie ici, avec
 * un message clair — le patron de `saveMonthlyPick`.
 *
 * `revalidatePath`, comme les distinctions du mois et les objectifs : le geste
 * est rare (quelques taps par an) et c'est lui qui garde honnête le cache du
 * routeur — un retour arrière servirait sinon l'élection d'avant.
 */

export type YearWorkActionResult = { ok: true } | { ok: false; error: string };

const ERRORS = YEAR_REVIEW_COPY.yearWork.errors;
const AUTH_REQUIRED = "Authentification requise.";

/** Une année `YYYY` dans les bornes de la contrainte SQL, ou `null`. */
function parseYear(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) return null;
  const year = Number(value);
  return year >= YEAR_WORK_YEAR_RANGE.min && year <= YEAR_WORK_YEAR_RANGE.max ? year : null;
}

/** Élire (ou ré-élire, avec un autre mot) l'œuvre de l'année — une par année, l'upsert remplace la précédente. */
export async function electYearWork(year: string, readingId: string, comment: string | null): Promise<YearWorkActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: AUTH_REQUIRED };
  const parsedYear = parseYear(year);
  if (parsedYear === null) return { ok: false, error: ERRORS.invalidYear };
  // Une Server Action est un point d'entrée public : les types se revérifient.
  if (typeof readingId !== "string" || (comment !== null && typeof comment !== "string")) {
    return { ok: false, error: ERRORS.notCandidate };
  }
  const trimmedComment = comment?.trim() || null;
  if (trimmedComment !== null && trimmedComment.length > YEAR_WORK_COMMENT_MAX_LENGTH) {
    return { ok: false, error: ERRORS.commentTooLong(YEAR_WORK_COMMENT_MAX_LENGTH) };
  }

  // La candidature : un coup de cœur d'un mois de CETTE année, sur une lecture
  // vivante d'un livre vivant — les mêmes exclusions que la dérivation, sinon
  // l'élection serait enregistrée mais invisible (review #423). La RLS garantit
  // déjà que la distinction et la lecture sont à moi.
  const { data: candidate, error: candidateError } = await session.supabase
    .from("monthly_picks")
    .select("id, reading:readings!inner (deleted_at, book:books!inner (deleted_at))")
    .eq("user_id", session.user.id)
    .eq("kind", YEAR_WORK_PICK_KIND)
    .eq("reading_id", readingId)
    .gte("month", `${year}-01-01`)
    .lte("month", `${year}-12-01`)
    .is("reading.deleted_at", null)
    .is("reading.book.deleted_at", null)
    .limit(1)
    .maybeSingle();
  if (candidateError) {
    console.error("[year-review] electYearWork:", candidateError.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!candidate) return { ok: false, error: ERRORS.notCandidate };

  const { error } = await session.supabase
    .from("yearly_picks")
    .upsert(
      { user_id: session.user.id, year: parsedYear, reading_id: readingId, comment: trimmedComment },
      { onConflict: "user_id,year" },
    );
  if (error) {
    console.error("[year-review] electYearWork:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }

  revalidatePath(yearReviewHref(year));
  return { ok: true };
}

/** Retirer l'œuvre de l'année — un choix éditorial se dédit sans trace (§4.4). */
export async function removeYearWork(year: string): Promise<YearWorkActionResult> {
  const session = await getSessionOrError();
  if (!session) return { ok: false, error: AUTH_REQUIRED };
  const parsedYear = parseYear(year);
  if (parsedYear === null) return { ok: false, error: ERRORS.invalidYear };

  const { error, count } = await session.supabase
    .from("yearly_picks")
    .delete({ count: "exact" })
    .eq("user_id", session.user.id)
    .eq("year", parsedYear);
  if (error) {
    console.error("[year-review] removeYearWork:", error.message);
    return { ok: false, error: GENERIC_ERROR_MESSAGE };
  }
  if (!count) return { ok: false, error: ERRORS.notFound };

  revalidatePath(yearReviewHref(year));
  return { ok: true };
}
