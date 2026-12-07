"use client";
import { useMemo, useState, useSyncExternalStore } from "react";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useDownloadProgress, visibleJob } from "@/components/offline-progress";
import { allPacks, dequeue, getServerSnapshot, getSnapshot, pause, remove, resume, start, subscribe, type Snapshot } from "@/lib/offline-downloads";
import { formatMB, offlineState, packStatus, type Pack, type PackStatus } from "@/lib/offline-packs";

const SHORT_TITLES: Record<string, string> = { essentials: "Text", verses108: "108 verses", verses657: "All 657 verses" };
const STATE_LINE = {
  ready: "Ready offline ✓",
  update: "Some saved files have an update",
  partial: "Save the text and the 108 verses to practise without internet",
  none: "Save the text and the 108 verses to practise without internet",
} as const;

/** Offline: what is saved on this device. One number while downloading, then plain rows. */
export default function OfflineContent() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const packs = useMemo(() => allPacks(), []);
  const statuses = useMemo(() => new Map(packs.map((p) => [p.id, packStatus(p, state.saved)])), [packs, state.saved]);
  const [main, chapters] = [packs.filter((p) => !p.id.startsWith("chapter-")), packs.filter((p) => p.id.startsWith("chapter-"))];
  const [showChapters, setShowChapters] = useState(false);
  const missingChapters = chapters.filter((p) => !statuses.get(p.id)!.complete);
  const chaptersSaved = chapters.length - missingChapters.length;
  const job = visibleJob(state.job);

  return <main id="main-content" className="inner-page offline-page">
    <PageHeader title="Offline" backHref="/profile" backLabel="Back to profile" />
    <div className="reading-shell offline-shell">
      {!state.supported && state.ready ? <p className="offline-note" role="alert">This browser cannot save files for offline use. Try Chrome or Safari, or add the app to your home screen.</p> : <>
        {job ? <Progress state={state} /> : state.ready && <p className="offline-state">{STATE_LINE[offlineState(packs, state.saved)]}</p>}

        <ul className="offline-rows">
          {main.map((pack) => <li key={pack.id}><Row pack={pack} title={SHORT_TITLES[pack.id] ?? pack.title} status={statuses.get(pack.id)!} state={state} /></li>)}
          <li>
            <button className="offline-row" aria-expanded={showChapters} onClick={() => setShowChapters((v) => !v)}>
              <span>Chapter recordings</span>
              <span className="offline-row-end">{chaptersSaved ? `${chaptersSaved} of ${chapters.length}` : ""}<ChevronRight className="offline-chevron h-4 w-4" aria-hidden="true" /></span>
            </button>
            {showChapters && <ul className="offline-subrows">
              {missingChapters.length > 0 && <li><button className="offline-row offline-row-sub" disabled={!state.ready} onClick={() => missingChapters.forEach((p) => start(p.id))}>
                <span>All chapters</span><span className="offline-action">Get · {formatMB(missingChapters.reduce((sum, p) => sum + statuses.get(p.id)!.totalBytes - statuses.get(p.id)!.savedBytes, 0))}</span>
              </button></li>}
              {chapters.map((pack) => <li key={pack.id}><Row pack={pack} title={pack.title} status={statuses.get(pack.id)!} state={state} sub /></li>)}
            </ul>}
          </li>
        </ul>

        <p className="offline-foot">{formatMB(state.estimate?.usage ?? 0)} used{state.persisted ? "" : " · the phone may clear downloads when it is low on space"}</p>
      </>}
    </div>
  </main>;
}

/** The current download: a large percentage, a hairline, size and time left, Pause or Resume. */
function Progress({ state }: { state: Snapshot }) {
  const job = visibleJob(state.job)!;
  const { pct, timeLeft } = useDownloadProgress(job);
  const active = job.status === "running" || job.status === "paused";
  return <section className="offline-progress" aria-live="polite">
    {active && <>
      <p className="offline-pct tabular-nums" aria-label={`${job.title}: ${pct}%`}>{pct}%</p>
      <div className="offline-hair" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
    </>}
    <div className="offline-progress-meta">
      <span className="tabular-nums">{active ? `${formatMB(job.bytesDone)} of ${formatMB(job.bytesTotal)}${job.status === "running" && timeLeft ? ` · ${timeLeft}` : ""}` : job.title}</span>
      {job.status === "running" ? <button className="offline-text-button" onClick={pause}>Pause</button>
        : job.status === "paused" || job.status === "error" ? <button className="offline-text-button" onClick={resume}>Resume</button> : null}
    </div>
    {job.message && job.status !== "running" && <p className="offline-message" role={job.status === "error" ? "alert" : undefined}>{job.message}</p>}
    {job.status === "running" && job.background && <p className="offline-message">Continues in the background. You can close the app.</p>}
  </section>;
}

/** One pack: its name on the left; on the right ✓, a percentage, or what tapping does. */
function Row({ pack, title, status, state, sub = false }: { pack: Pack; title: string; status: PackStatus; state: Snapshot; sub?: boolean }) {
  const job = state.job;
  const running = job?.status === "running" && (job.pack === pack.id || Boolean(job.packs?.includes(pack.id)));
  const pct = running && job.bytesTotal ? Math.floor((job.bytesDone / job.bytesTotal) * 100) : 0;
  const queued = state.queue.includes(pack.id);
  const left = Math.max(0, status.totalBytes - status.savedBytes);
  const className = `offline-row${sub ? " offline-row-sub" : ""}`;
  if (running) return <button className={className} onClick={pause} aria-label={`${title}: ${pct}%. Pause`}><span>{title}</span><span className="offline-row-end tabular-nums">{pct}%</span></button>;
  if (queued) return <button className={className} onClick={() => dequeue(pack.id)} aria-label={`${title}: waiting. Cancel`}><span>{title}</span><span className="offline-row-end">Waiting</span></button>;
  if (status.complete) return <button className={className} aria-label={`${title}: saved. Remove`} onClick={() => { if (window.confirm(`Remove ${title} from this device? You can download it again later.`)) void remove(pack.id); }}><span>{title}</span><span className="offline-row-end">✓</span></button>;
  const update = status.outdated.length > 0 && !status.missing.length;
  // "Resume" only for a download the learner paused (the 108 inside "All 657" do not make it a resume).
  const paused = (job?.status === "paused" || job?.status === "error") && (job.pack === pack.id || Boolean(job.packs?.includes(pack.id)));
  const verb = update ? "Update" : paused ? "Resume" : "Get";
  const size = pack.id === "essentials" ? "5 MB" : formatMB(left);
  return <button className={className} disabled={!state.ready} onClick={() => start(pack.id)} aria-label={`${title}: ${verb} ${size}`}>
    <span>{title}</span><span className="offline-action">{verb} · {size}</span>
  </button>;
}
