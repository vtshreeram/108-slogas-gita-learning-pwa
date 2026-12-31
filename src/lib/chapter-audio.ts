/** Pure rules for the "All Chapter Audios" player: the chapter list, neighbours and resume positions (no DOM, no React). */
import durations from "@/data/chapter-audio.json";

export type ChapterAudio = { chapter: number; title: string; meaning: string; key: string; seconds: number; bytes: number };

/** Tracks are served from R2 (set NEXT_PUBLIC_CHAPTER_AUDIO_BASE at build time); local dev falls back to public/chapter-audio. */
export const CHAPTER_AUDIO_BASE = (process.env.NEXT_PUBLIC_CHAPTER_AUDIO_BASE || "/chapter-audio").replace(/\/+$/, "");
export const chapterAudioUrl = (key: string, base = CHAPTER_AUDIO_BASE) => `${base.replace(/\/+$/, "")}/${key}`;

const NAMES: readonly [string, string][] = [
  ["Arjuna Viṣāda Yoga", "The yoga of Arjuna's dejection"],
  ["Sāṅkhya Yoga", "The yoga of knowledge"],
  ["Karma Yoga", "The yoga of action"],
  ["Jñāna Karma Sannyāsa Yoga", "Knowledge and the renunciation of action"],
  ["Karma Sannyāsa Yoga", "The yoga of renunciation"],
  ["Ātma Saṃyama Yoga", "The yoga of self-control"],
  ["Jñāna Vijñāna Yoga", "Knowledge and realization"],
  ["Akṣara Brahma Yoga", "The imperishable Brahman"],
  ["Rāja Vidyā Rāja Guhya Yoga", "The royal knowledge and royal secret"],
  ["Vibhūti Yoga", "The divine glories"],
  ["Viśvarūpa Darśana Yoga", "The vision of the universal form"],
  ["Bhakti Yoga", "The yoga of devotion"],
  ["Kṣetra Kṣetrajña Vibhāga Yoga", "The field and the knower of the field"],
  ["Guṇatraya Vibhāga Yoga", "The three modes of nature"],
  ["Puruṣottama Yoga", "The supreme person"],
  ["Daivāsura Sampad Vibhāga Yoga", "The divine and demoniac natures"],
  ["Śraddhātraya Vibhāga Yoga", "The three kinds of faith"],
  ["Mokṣa Sannyāsa Yoga", "Liberation through renunciation"],
];

/** "Sāṅkhya Yoga": a chapter's name. */
export const chapterName = (chapter: number) => NAMES[chapter - 1]?.[0] ?? "";

type Measured = { chapter: number; key: string; seconds: number; bytes: number };
export function buildChapters(measured: readonly Measured[] = durations): ChapterAudio[] {
  return [...measured].sort((a, b) => a.chapter - b.chapter).flatMap((m) => {
    const name = NAMES[m.chapter - 1];
    return name ? [{ ...m, title: name[0], meaning: name[1] }] : [];
  });
}
export const CHAPTER_AUDIO = buildChapters();

/** The chapter `delta` steps from `chapter`, or undefined past either end of the list. */
export function neighbour(chapters: readonly ChapterAudio[], chapter: number, delta: number) {
  const at = chapters.findIndex((c) => c.chapter === chapter);
  return at < 0 ? undefined : chapters[at + delta];
}

export type Positions = Record<string, number>;
const RESUME_MIN = 5; // under this the learner has barely started
const RESUME_TAIL = 10; // inside this tail the chapter counts as finished

export function parsePositions(raw: string | null): Positions {
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v >= 0)) as Positions;
  } catch { return {}; }
}

/** Remember where the learner stopped; drops the entry when they are at the very start or have finished. */
export function withPosition(positions: Positions, chapter: number, seconds: number, duration: number): Positions {
  const next = { ...positions };
  const finished = duration > 0 && seconds >= duration - RESUME_TAIL;
  if (seconds < RESUME_MIN || finished) delete next[String(chapter)];
  else next[String(chapter)] = Math.floor(seconds);
  return next;
}
export const resumeAt = (positions: Positions, chapter: number) => positions[String(chapter)] ?? 0;

/** "1 h 12 min" / "38 min" for list rows. */
export function formatLength(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/** How far into a chapter the learner is (0-100), from the saved resume position. */
export function chapterProgress(positions: Positions, chapter: number, seconds: number) {
  const at = resumeAt(positions, chapter);
  return seconds > 0 && at > 0 ? Math.min(100, Math.round((at / seconds) * 100)) : 0;
}

/** Sleep timer: minutes, or "end" to stop when the current chapter finishes. */
export type SleepChoice = 15 | 30 | 60 | "end";
export const SLEEP_OPTIONS: readonly (SleepChoice | null)[] = [null, 15, 30, 60, "end"];
export type SleepTimer = { choice: Exclude<SleepChoice, "end">; until: number } | { choice: "end" } | null;

/** The next timer when the learner taps the sleep button (off → 15 → 30 → 60 min → end of chapter → off). */
export function nextSleep(timer: SleepTimer, now: number): SleepTimer {
  const choice = SLEEP_OPTIONS[(SLEEP_OPTIONS.indexOf(timer?.choice ?? null) + 1) % SLEEP_OPTIONS.length];
  if (choice === null) return null;
  return choice === "end" ? { choice } : { choice, until: now + choice * 60_000 };
}
export const sleepExpired = (timer: SleepTimer, now: number) => !!timer && timer.choice !== "end" && now >= timer.until;

/** Short label for the sleep button: "Sleep", "12 min", "Ch. end" (the button's aria-label spells it out). */
export function sleepLabel(timer: SleepTimer, now: number) {
  if (!timer) return "Sleep";
  if (timer.choice === "end") return "Ch. end";
  return `${Math.max(1, Math.ceil((timer.until - now) / 60_000))} min`;
}

/** What happens when a chapter finishes: stop (default, so a night's listening does not run through the Gita), play the next one, or play it again. */
export type EndAction = "stop" | "next" | "repeat";
export const END_ACTIONS: readonly EndAction[] = ["stop", "next", "repeat"];
export const END_ACTION_LABELS: Record<EndAction, string> = { stop: "Stop at end", next: "Play next", repeat: "Repeat" };
export const parseEndAction = (raw: string | null): EndAction => (END_ACTIONS as readonly string[]).includes(raw ?? "") ? raw as EndAction : "stop";
export const nextEndAction = (action: EndAction): EndAction => END_ACTIONS[(END_ACTIONS.indexOf(action) + 1) % END_ACTIONS.length];

/** The step to take when the current chapter ends. An "end of chapter" sleep timer always stops. */
export function afterChapter(action: EndAction, hasNext: boolean, sleep: SleepTimer): EndAction {
  if (sleep?.choice === "end") return "stop";
  if (action === "next" && !hasNext) return "stop";
  return action;
}

/** Seconds over which a sleep timer fades the sound out before stopping, so it does not cut off mid-word. */
export const SLEEP_FADE_S = 30;
/**
 * Volume (0-1) while a sleep timer runs: full until its last 30 seconds, then falling to silence.
 * A timed sleep fades towards its end time; "end of chapter" fades over the chapter's last 30 seconds.
 */
export function sleepVolume(timer: SleepTimer, now: number, secondsLeftInChapter: number): number {
  if (!timer) return 1;
  const left = timer.choice === "end" ? secondsLeftInChapter : (timer.until - now) / 1000;
  if (!Number.isFinite(left) || left >= SLEEP_FADE_S) return 1;
  return Math.max(0, Math.min(1, left / SLEEP_FADE_S));
}

/** The now-playing bar on other screens: while playing, and for 10 minutes after the last pause. */
export const MINI_BAR_IDLE_MS = 10 * 60_000;
export const miniBarVisible = (playing: boolean, lastActive: number | null, now: number) =>
  playing || (lastActive !== null && now - lastActive < MINI_BAR_IDLE_MS);
/** When the bar should next be re-checked (it hides itself after the idle time), or null when nothing will change. */
export const miniBarHidesAt = (playing: boolean, lastActive: number | null) =>
  !playing && lastActive !== null ? lastActive + MINI_BAR_IDLE_MS : null;

/** Saved playback speed, or 1× when nothing valid is saved. */
export function parseRate(raw: string | null, options: readonly number[]): number {
  const value = Number(raw);
  return options.includes(value) ? value : 1;
}
