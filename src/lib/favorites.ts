import { SHLOKAS } from "./shlokas";
import { VERSE_INDEX, indexOfReference } from "./verse-index";

/**
 * Favourites are stored by verse id: the 108 keep their learning-loop id (GS-001…GS-108) and every
 * other verse uses "BG-<reference>" (BG-2.1, BG-1.32-35), the ids the chapter data already carries.
 */
const SHLOKA_BY_ID = new Map(SHLOKAS.map((s) => [s.id, s]));
const SHLOKA_BY_REFERENCE = new Map(SHLOKAS.map((s) => [s.reference, s]));

export const MAX_FAVORITES = VERSE_INDEX.length;

export function favoriteReference(id: string): string | null {
  const shloka = SHLOKA_BY_ID.get(id);
  if (shloka) return shloka.reference;
  const reference = /^BG-(\d+\.\d+(?:-\d+)?)$/.exec(id)?.[1];
  // A "BG-" id is only valid for a verse outside the 108 (those are always stored by their GS- id).
  return reference && indexOfReference(reference) >= 0 && !SHLOKA_BY_REFERENCE.has(reference) ? reference : null;
}

/** A verse outside the 108, stored as BG-<reference>. */
export const isExtraVerseId = (id: string) => id.startsWith("BG-") && favoriteReference(id) !== null;

export const favoriteId = (reference: string) => SHLOKA_BY_REFERENCE.get(reference)?.id ?? `BG-${reference}`;

/** Keeps only real verse ids, without duplicates, in the order they were starred. */
export const cleanFavorites = (ids: readonly string[]): string[] =>
  [...new Set(ids.filter((id) => favoriteReference(id) !== null))].slice(0, MAX_FAVORITES);

export type FavoriteEntry = { id: string; reference: string; chapter: number; important: boolean; due: boolean };
type Review = { dueDate: string };

/**
 * Which starred verses are due for review today. One of the 108 follows its learning loop (`dueIds`: learned
 * and due); any other verse is due when it has never been reviewed or its review date has come.
 */
export function favoriteDueIds(favorites: readonly string[], dueIds: ReadonlySet<string>, reviews: Readonly<Record<string, Review>>, today: string): Set<string> {
  return new Set(favorites.filter((id) => isExtraVerseId(id) ? !reviews[id] || reviews[id].dueDate <= today : dueIds.has(id)));
}

/** Starred verses for the Favourites screen: those due for review first, then in reading order. */
export function favoriteEntries(favorites: readonly string[], dueIds: ReadonlySet<string>): FavoriteEntry[] {
  return cleanFavorites(favorites)
    .map((id): FavoriteEntry => {
      const reference = favoriteReference(id)!;
      return { id, reference, chapter: Number(reference.split(".")[0]), important: SHLOKA_BY_ID.has(id), due: dueIds.has(id) };
    })
    .sort((a, b) => Number(b.due) - Number(a.due) || indexOfReference(a.reference) - indexOfReference(b.reference));
}

/** "karmaṇy evādhikāras te" → "karmaṇy …": the first word of a line, as a cue to recite the rest. */
export const recallCue = (line: string) => `${line.trim().split(/\s+/)[0] ?? ""} …`;
