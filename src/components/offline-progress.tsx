"use client";
import { useEffect, useRef, useState } from "react";
import type { Job, Snapshot } from "@/lib/offline-downloads";
import { formatTimeLeft, secondsLeft } from "@/lib/offline-packs";

/** A download the learner can see: one they started (the automatic Essentials download stays silent unless it fails). */
export const visibleJob = (job: Job | undefined) => job && !(job.quiet && job.status !== "error") ? job : undefined;

/** Percentage and a time-left estimate for the current download, from the last ~20 seconds of progress. */
export function useDownloadProgress(job: Job | undefined) {
  const samples = useRef<[number, number][]>([]);
  const key = job && `${job.pack}:${job.bytesTotal}`;
  const [timeLeft, setTimeLeft] = useState<string | null>(null);
  useEffect(() => { samples.current = []; setTimeLeft(null); }, [key]);
  useEffect(() => {
    if (!job || job.status !== "running") { samples.current = []; setTimeLeft(null); return; }
    const now = Date.now();
    samples.current = [...samples.current.filter(([t]) => now - t <= 20_000), [now, job.bytesDone]];
    const seconds = secondsLeft(samples.current, job.bytesTotal - job.bytesDone);
    setTimeLeft(seconds === null ? null : formatTimeLeft(seconds));
  }, [job]);
  const pct = job?.bytesTotal ? Math.min(100, Math.floor((job.bytesDone / job.bytesTotal) * 100)) : 0;
  return { pct, timeLeft };
}

type Store = typeof import("@/lib/offline-downloads");

/**
 * On every screen: a 2 px gold line across the top while a download runs, and "✓ Ready offline" once, the first time
 * all text and the 108 recordings are saved. Loads the download code a few seconds after the app opens.
 */
export function OfflineIndicators() {
  const [store, setStore] = useState<Store>();
  const [state, setState] = useState<Snapshot>();
  const [whisper, setWhisper] = useState(false);
  useEffect(() => {
    if (!("caches" in window)) return;
    let unsubscribe: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      void import("@/lib/offline-downloads").then((m) => {
        setStore(m);
        unsubscribe = m.subscribe(() => setState(m.getSnapshot()));
        setState(m.getSnapshot());
      }).catch(() => {});
    }, 3000);
    return () => { window.clearTimeout(timer); unsubscribe?.(); };
  }, []);

  // "Ready offline", shown once per device when the learning loop first works without internet.
  useEffect(() => {
    if (!store || !state?.ready || state.job?.status === "running") return;
    void import("@/lib/offline-packs").then(({ offlineState }) => {
      if (offlineState(store.allPacks(), state.saved) !== "ready") return;
      try { if (localStorage.getItem("gita-offline-ready-shown")) return; localStorage.setItem("gita-offline-ready-shown", "1"); } catch { return; }
      setWhisper(true);
    });
  }, [store, state]);
  useEffect(() => { if (!whisper) return; const t = window.setTimeout(() => setWhisper(false), 3500); return () => window.clearTimeout(t); }, [whisper]);

  const job = visibleJob(state?.job);
  const { pct } = useDownloadProgress(job);
  const showLine = job && (job.status === "running" || job.status === "paused");
  return <>
    {showLine && <div className="offline-line" data-paused={job.status === "paused" || undefined} role="progressbar" aria-label={`Downloading for offline use: ${pct}%`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${pct}%` }} /></div>}
    {whisper && <p className="offline-whisper" role="status">✓ Ready offline</p>}
  </>;
}
