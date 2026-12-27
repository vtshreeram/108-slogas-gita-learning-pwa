/**
 * Cloud sync for Learning progress: pure merge/reconcile rules plus a small
 * controller. The only seam is `RemoteProgress` (Firestore in the app, a fake
 * in tests). Conflict rule: newest write wins; the first sync on a device
 * merges instead, so nothing local is lost when an account is first linked.
 */
import type { AppState } from "@/lib/constants";
import { fullDone } from "@/lib/constants";
import type { SyncMeta } from "@/lib/progress-store";

export type RemoteSnapshot<T = AppState> = { state: T; updatedAt: number };

/** A per-user cloud copy: progress, or the profile (favorites, name, line timings). */
export type RemoteProgress<T = AppState> = {
  pull(uid: string): Promise<RemoteSnapshot<T> | null>;
  push(uid: string, snapshot: RemoteSnapshot<T>): Promise<void>;
};

const doneCount = (s: AppState) => Object.values(s.completed).filter((p) => fullDone(p)).length;

/** Union of two progress copies; never loses a completed step. */
export function mergeProgress(local: AppState, remote: AppState): AppState {
  const completed: AppState["completed"] = {};
  for (const id of new Set([...Object.keys(local.completed), ...Object.keys(remote.completed)])) {
    const a = local.completed[id];
    const b = remote.completed[id];
    completed[id] = {
      listen: Boolean(a?.listen || b?.listen),
      repeat: Boolean(a?.repeat || b?.repeat),
      understand: Boolean(a?.understand || b?.understand),
      recall: Boolean(a?.recall || b?.recall),
    };
  }
  // Streak follows whichever copy practiced last (ISO dates compare as strings).
  let streakSide = local;
  if (remote.lastPracticeDate > local.lastPracticeDate) streakSide = remote;
  const streakCount =
    remote.lastPracticeDate === local.lastPracticeDate ? Math.max(local.streakCount, remote.streakCount) : streakSide.streakCount;
  // Preferences and position come from the copy with more progress (tie: local).
  const prefSide = doneCount(remote) > doneCount(local) ? remote : local;
  const recallAttempts = Math.max(local.recallAttempts, remote.recallAttempts);
  const completionDates = { ...remote.completionDates };
  for (const [id, date] of Object.entries(local.completionDates)) {
    completionDates[id] = completionDates[id] && completionDates[id] < date ? completionDates[id] : date;
  }
  const reviews = { ...remote.reviews };
  for (const [id, review] of Object.entries(local.reviews)) {
    const other = reviews[id];
    // On a same-day conflict keep the earlier review date, favouring more practice.
    if (!other || review.lastReviewed > other.lastReviewed || (review.lastReviewed === other.lastReviewed && review.dueDate < other.dueDate)) reviews[id] = review;
  }
  return {
    schemaVersion: local.schemaVersion,
    startedAt: local.startedAt < remote.startedAt ? local.startedAt : remote.startedAt,
    lastActiveDate: local.lastActiveDate > remote.lastActiveDate ? local.lastActiveDate : remote.lastActiveDate,
    lastPracticeDate: streakSide.lastPracticeDate,
    streakCount,
    activeMode: prefSide.activeMode,
    completed,
    completionDates,
    reviews,
    recallAttempts,
    recallWins: Math.min(Math.max(local.recallWins, remote.recallWins), recallAttempts),
    activeIndex: prefSide.activeIndex,
    contentMode: prefSide.contentMode,
  };
}

export type Decision<T = AppState> = {
  state: T;
  updatedAt: number;
  /** Replace local state with `state`. */
  applyLocally: boolean;
  /** Write `state` to the cloud. */
  push: boolean;
};

export function reconcile<T = AppState>(local: { state: T; meta: SyncMeta }, remote: RemoteSnapshot<T> | null, now: number, merge: (local: T, remote: T) => T = mergeProgress as unknown as (local: T, remote: T) => T): Decision<T> {
  if (!remote) {
    return { state: local.state, updatedAt: local.meta.updatedAt || now, applyLocally: false, push: true };
  }
  if (!local.meta.linked) {
    // First sync of this device/account: merge, then publish the union.
    return { state: merge(local.state, remote.state), updatedAt: now, applyLocally: true, push: true };
  }
  if (remote.updatedAt > local.meta.updatedAt) {
    return { state: remote.state, updatedAt: remote.updatedAt, applyLocally: true, push: false };
  }
  if (local.meta.updatedAt > remote.updatedAt) {
    return { state: local.state, updatedAt: local.meta.updatedAt, applyLocally: false, push: true };
  }
  return { state: local.state, updatedAt: local.meta.updatedAt, applyLocally: false, push: false };
}

export type ProgressSyncOptions<T = AppState> = {
  uid: string;
  remote: RemoteProgress<T>;
  getLocal: () => { state: T; meta: SyncMeta };
  /** Replace local state and metadata with the reconciled result. */
  apply: (state: T, meta: SyncMeta) => void;
  /** How the first sync on a device combines the two copies (default: progress merge). */
  merge?: (local: T, remote: T) => T;
  /** Update metadata only (after a successful push). */
  setMeta: (meta: SyncMeta) => void;
  debounceMs?: number;
  now?: () => number;
  onStatus?: (status: "pending" | "syncing" | "synced" | "error") => void;
};

export function createProgressSync<T = AppState>(opts: ProgressSyncOptions<T>) {
  const { uid, remote, getLocal, apply, setMeta } = opts;
  const debounceMs = opts.debounceMs ?? 1500;
  const now = opts.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;
  let rerun = false;
  let disposed = false;

  async function once() {
    const snapshot = await remote.pull(uid);
    if (disposed) return;
    const d = reconcile(getLocal(), snapshot, now(), opts.merge);
    // After a merge/adopt, local holds the union, so the device counts as linked from here on.
    if (d.applyLocally) apply(d.state, { updatedAt: d.updatedAt, linked: true });
    if (d.push) {
      await remote.push(uid, { state: d.state, updatedAt: d.updatedAt });
      if (disposed) return;
      const now2 = getLocal();
      // Linked from now on; keep whatever updatedAt a mid-flight edit set.
      setMeta({ updatedAt: Math.max(now2.meta.updatedAt, d.updatedAt), linked: true });
      if (now2.state !== d.state) rerun = true; // edited while pushing: go again
    }
  }

  /** Pull, reconcile, push if needed. Failures are kept for the next trigger (edit or `online`). */
  function syncNow(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (inflight) { rerun = true; return inflight; }
    opts.onStatus?.("syncing");
    inflight = (async () => {
      try {
        do {
          rerun = false;
          await once();
        } while (rerun && !disposed);
        if (!disposed) opts.onStatus?.("synced");
      } catch (e) {
        if (!disposed) opts.onStatus?.("error");
        console.warn("Progress sync failed; will retry:", e);
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  /** Call after a user edit: pushes shortly after the last change. */
  function markDirty() {
    if (disposed) return;
    opts.onStatus?.("pending");
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void syncNow(); }, debounceMs);
  }

  function dispose() {
    disposed = true;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  return { syncNow, markDirty, dispose };
}
