import { SHLOKAS } from "./shlokas";
import { VERSE_INDEX, indexOfReference } from "./verse-index";
import type { RecallRating } from "./constants";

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
 * Which starred verses are due for review today. A learned verse of the 108 follows its learning loop
 * (`dueIds`); any other starred verse (outside the 108, or one of the 108 not learned yet) is due when it has
 * never been reviewed or its review date has come. Without `learned`, every verse of the 108 counts as learned.
 */
export function favoriteDueIds(favorites: readonly string[], dueIds: ReadonlySet<string>, reviews: Readonly<Record<string, Review>>, today: string, learned?: ReadonlySet<string>): Set<string> {
  const ownSchedule = (id: string) => isExtraVerseId(id) || (learned !== undefined && SHLOKA_BY_ID.has(id) && !learned.has(id));
  return new Set(favorites.filter((id) => ownSchedule(id) ? !reviews[id] || reviews[id].dueDate <= today : dueIds.has(id)));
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

/**
 * "karmaṇy evādhikāras te" → "karmaṇy …": the first word(s) of a line, as a cue to recite the rest. A line no
 * longer than the cue keeps one word back, so the cue never gives the whole line away; a speaker line
 * ("śrī-bhagavān uvāca") is shown whole, since it is not part of the verse to recite.
 */
export function recallCue(line: string, words = 1): string {
  const all = line.trim().split(/\s+/);
  if (/uvāca$/.test(line.trim())) return all.join(" ");
  const shown = all.length > words ? words : Math.max(1, all.length - 1);
  return all.length <= shown ? all.join(" ") : `${all.slice(0, shown).join(" ")} …`;
}

// ------------------------------------------------------------ list: chapter filter, groups, pages

export const FAVORITES_PAGE_SIZE = 20;

/** Starred chapters with how many verses each, in chapter order (the filter chips). */
export function favoriteChapters(entries: readonly FavoriteEntry[]): { chapter: number; count: number; due: number }[] {
  const byChapter = new Map<number, { chapter: number; count: number; due: number }>();
  for (const e of entries) {
    const c = byChapter.get(e.chapter) ?? { chapter: e.chapter, count: 0, due: 0 };
    c.count += 1; c.due += Number(e.due);
    byChapter.set(e.chapter, c);
  }
  return [...byChapter.values()].sort((a, b) => a.chapter - b.chapter);
}

/** The verses the list shows: one chapter or all (`null`), in reading order. An emptied chapter falls back to all. */
export function filterFavorites(entries: readonly FavoriteEntry[], chapter: number | null): { chapter: number | null; entries: FavoriteEntry[] } {
  const ordered = [...entries].sort((a, b) => indexOfReference(a.reference) - indexOfReference(b.reference));
  const inChapter = chapter === null ? [] : ordered.filter((e) => e.chapter === chapter);
  return inChapter.length ? { chapter, entries: inChapter } : { chapter: null, entries: ordered };
}

export type FavoriteGroup = { chapter: number; continued: boolean; entries: FavoriteEntry[] };

/** One page of the list, grouped by chapter. A chapter that started on the previous page is marked `continued`. */
export function favoritesPage(entries: readonly FavoriteEntry[], page: number, size = FAVORITES_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(entries.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (current - 1) * size;
  const slice = entries.slice(start, start + size);
  const groups: FavoriteGroup[] = [];
  for (const e of slice) {
    const last = groups[groups.length - 1];
    if (last?.chapter === e.chapter) last.entries.push(e);
    else groups.push({ chapter: e.chapter, continued: !groups.length && start > 0 && entries[start - 1].chapter === e.chapter, entries: [e] });
  }
  return { page: current, pages, from: slice.length ? start + 1 : 0, to: start + slice.length, total: entries.length, groups };
}

// ------------------------------------------------------------ practice session

export const PRACTICE_SIZE = 10;

/**
 * Verses for one practice session: those due first (in reading order), then the rest, soonest review first
 * (never reviewed before reviewed), so a long list is worked through over the days. At most `size` verses.
 */
export function practiceQueue(entries: readonly FavoriteEntry[], reviews: Readonly<Record<string, Review>>, size = PRACTICE_SIZE): FavoriteEntry[] {
  const order = (e: FavoriteEntry) => indexOfReference(e.reference);
  const due = entries.filter((e) => e.due).sort((a, b) => order(a) - order(b));
  const rest = entries.filter((e) => !e.due).sort((a, b) => (reviews[a.id]?.dueDate ?? "").localeCompare(reviews[b.id]?.dueDate ?? "") || order(a) - order(b));
  return [...due, ...rest].slice(0, size);
}

/** Rough minutes for a session: about half a minute a verse. */
export const practiceMinutes = (count: number) => Math.max(1, Math.ceil(count / 2));

export type PracticeResult = { id: string; rating: RecallRating; interval: number };
/** `results`: each verse's last rating (its next review); `first`: each verse's first rating (the summary). */
export type PracticeSession = { queue: string[]; position: number; repeated: string[]; results: PracticeResult[]; first: Record<string, RecallRating> };

export const startPractice = (ids: readonly string[]): PracticeSession => ({ queue: [...ids], position: 0, repeated: [], results: [], first: {} });

/**
 * Records a rating and moves on. "Forgot" brings the verse back once at the end of the session; the
 * result kept for a verse is its last rating (what its next review is based on).
 */
export function answerPractice(session: PracticeSession, rating: RecallRating, interval: number): PracticeSession {
  const id = session.queue[session.position];
  if (id === undefined) return session;
  const again = rating === "forgot" && !session.repeated.includes(id);
  return {
    queue: again ? [...session.queue, id] : session.queue,
    position: session.position + 1,
    repeated: again ? [...session.repeated, id] : session.repeated,
    results: [...session.results.filter((r) => r.id !== id), { id, rating, interval }],
    first: id in session.first ? session.first : { ...session.first, [id]: rating },
  };
}

/** Moves past a verse without rating it (its text could not load). */
export const skipPractice = (session: PracticeSession): PracticeSession => ({ ...session, position: Math.min(session.position + 1, session.queue.length) });

export const practiceDone = (session: PracticeSession) => session.position >= session.queue.length;

/** Number of different verses in the session, and how many of them have been answered at least once. */
export function practiceProgress(session: PracticeSession) {
  const total = new Set(session.queue).size;
  const answered = new Set(session.queue.slice(0, session.position)).size;
  return { total, answered };
}

/** What a rating button says about the next review. */
export const intervalLabel = (days: number) => days <= 0 ? "Again this session" : days === 1 ? "Tomorrow" : `In ${days} days`;

/** "Dhṛtarāṣṭra said: O Sañjaya, …" → "O Sañjaya, …": drops a short speaker line for one-line previews. */
export const withoutSpeaker = (text: string) => text.replace(/^[^:.?!]{1,60}:\s+/, "");
