"use client";

import Link from "next/link";
import * as offline from "@/lib/offline-downloads";
import { offlineState } from "@/lib/offline-packs";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Download, Upload, LogOut, ChevronRight, Pencil, Flame } from "lucide-react";
import { useLearning, useLearningSession } from "@/components/learning-provider";
import { AppLoader } from "@/components/app-loader";
import { PageHeader } from "@/components/page-header";
import { SaveStatus } from "@/components/save-status";
import { ReviewQueue } from "@/components/review-queue";
import { useBackupRestore } from "@/hooks/use-backup-restore";
import { TOTAL_SHLOKAS } from "@/lib/shlokas";
import { fullDone } from "@/lib/constants";
import { REMINDER_HOURS } from "@/lib/reminder";

export default function ProfileContent() {
  const { learner, profile, reminder } = useLearning();
  const { user, signOut } = useLearningSession();
  const { ready, state, completedCount, completedShlokas, streak, winRatePct, learnedToday, dailyGoal, dueReviews, rateRecall, goToShloka, setActiveMode, syncStatus, storageError, online, retrySave } = learner;
  const { displayName, setCustomName } = profile;
  const backup = useBackupRestore(user?.uid ?? null);
  const { theme, setTheme } = useTheme();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [signOutError, setSignOutError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const joined = state.startedAt ? new Date(`${state.startedAt}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "Today";
  const badges = [
    ...(completedCount >= 1 ? ["First verse learned"] : []),
    ...(completedCount >= 10 ? ["10 verses learned"] : []),
    ...(completedCount >= 25 ? ["25 verses learned"] : []),
    ...(completedCount >= 50 ? ["50 verses learned"] : []),
    ...(completedCount >= 75 ? ["75 verses learned"] : []),
    ...(completedCount === TOTAL_SHLOKAS ? ["All 108 learned"] : []),
    ...(streak >= 7 ? ["7-day practice streak"] : []),
    ...(streak >= 30 ? ["30-day practice streak"] : []),
  ];

  if (!user || !ready) return <AppLoader />;

  async function logout() {
    setSigningOut(true); setSignOutError("");
    try { await signOut(); router.replace("/"); }
    catch { setSignOutError("Could not sign out. Please try again."); setSigningOut(false); }
  }

  const pace = state.activeMode;
  return <main id="main-content" className="inner-page profile-page">
    <PageHeader title="Profile" />
    <div className="reading-shell">
      <section className="pf-head" aria-label="You">
        <div className="profile-initial" aria-hidden="true">{displayName.charAt(0).toUpperCase()}</div>
        {editing ? <form className="pf-name-form" onSubmit={(e) => { e.preventDefault(); setCustomName(name); setEditing(false); }}><label htmlFor="display-name" className="sr-only">Display name</label><input id="display-name" className="study-input w-full" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus /><div className="flex justify-center gap-2"><button className="study-button study-primary" type="submit">Save</button><button className="study-button" type="button" onClick={() => setEditing(false)}>Cancel</button></div></form>
          : <button className="pf-name" aria-label={`${displayName}. Edit name`} onClick={() => { setName(displayName); setEditing(true); }}>{displayName}<Pencil className="h-3.5 w-3.5" aria-hidden="true" /></button>}
        <p className="pf-sub">{streak > 0 ? <><Flame className="h-4 w-4" aria-hidden="true" />{streak}-day streak</> : `Practicing since ${joined}`}</p>
      </section>

      <dl className="pf-stats">
        <div><dd>{completedCount}</dd><dt>learned</dt></div>
        <div><dd>{learnedToday}/{dailyGoal}</dd><dt>today</dt></div>
        <div><dd>{state.recallAttempts ? `${winRatePct}%` : "—"}</dd><dt>recall</dt></div>
      </dl>
      <div className="pf-progress"><progress className="learning-progress w-full" value={completedCount} max={TOTAL_SHLOKAS} aria-label="Verses learned" /><span>{completedCount} / {TOTAL_SHLOKAS}</span></div>
      {badges.length > 0 && <ul className="pf-badges" aria-label="Achievements">{badges.map((badge) => <li className="achievement" key={badge}>{badge}</li>)}</ul>}

      <div className="pf-review"><ReviewQueue due={dueReviews} reviews={state.reviews} onRate={rateRecall} onJump={(id) => { goToShloka(id); router.push(`/?verse=${id}`); }} /></div>

      <h2 className="pf-group-title">Practice</h2>
      <div className="pf-group">
        <div className="pf-row"><span>Daily pace</span><Segmented label="Daily pace" value={pace} options={[["normal", "2 a day"], ["lite", "1 a day"]]} onChange={(v) => setActiveMode(v as typeof pace)} /></div>
        <div className="pf-row"><span>Appearance</span><Segmented label="Appearance" value={theme ?? "system"} options={[["light", "Light"], ["dark", "Dark"], ["system", "Auto"]]} onChange={setTheme} /></div>
        <div className="pf-row pf-row-wrap"><span>Daily reminder</span>{reminder.supported
          ? <Segmented label="Daily reminder" value={reminder.settings.enabled ? String(reminder.settings.hour) : "off"} options={[["off", "Off"], ...REMINDER_HOURS.map(([h, name]): [string, string] => [String(h), name])]} onChange={(v) => void reminder.update(v === "off" ? { ...reminder.settings, enabled: false } : { enabled: true, hour: Number(v) })} />
          : <span className="pf-end text-sm">Not on this device</span>}</div>
        {reminder.message && <p className="pf-inline-note" role="alert">{reminder.message}</p>}
        <Link href="/favorites" className="pf-row pf-link"><span>Favorites</span><span className="pf-end">{profile.profile.favorites.length}<ChevronRight className="h-4 w-4" aria-hidden="true" /></span></Link>
        <details className="pf-details"><summary className="pf-row pf-link"><span>Learned verses</span><span className="pf-end">{completedCount}<ChevronRight className="pf-chevron h-4 w-4" aria-hidden="true" /></span></summary>
          {completedShlokas.length ? <ul>{completedShlokas.map((verse) => <li key={verse.id}><Link href={`/?verse=${verse.id}`} className="verse-result"><span className="font-semibold">Verse {verse.reference}</span><span lang="sa-Latn" className="study-muted block text-sm">{verse.transliteration.split("\n")[0]}</span></Link></li>)}</ul> : <p className="study-muted px-4 py-3 text-sm">Verses you finish appear here.</p>}
        </details>
      </div>

      <h2 className="pf-group-title">This device</h2>
      <div className="pf-group">
        <OfflineRow />
        <button className="pf-row pf-link" onClick={backup.handleExportBackup}><span>Export backup</span><Download className="h-4 w-4 study-muted" aria-hidden="true" /></button>
        <button className="pf-row pf-link" onClick={backup.handleImportBackup}><span>Import backup</span><Upload className="h-4 w-4 study-muted" aria-hidden="true" /></button>
      </div>
      <div className="pf-note"><SaveStatus status={syncStatus} storageError={storageError} online={online} onRetry={retrySave} /><p>A backup holds learned verses, review dates, favorites, your name and line timings.</p></div>
      {backup.message && <p className="mt-3 text-sm" role="status">{backup.message}</p>}
      {backup.candidate && <section className="study-panel mt-4" aria-label="Backup preview"><h3 className="font-semibold">Restore this backup?</h3><p className="my-2 text-sm">{Object.values(backup.candidate.progress.completed).filter(fullDone).length} learned verses · {backup.candidate.profile ? `${backup.candidate.profile.favorites.length} favorites` : "Progress-only backup; your favorites will stay"}</p><p className="study-muted text-sm">Merge keeps completed steps from both copies. Replace uses the backup’s progress. A recovery copy is saved first.</p><div className="mt-3 flex flex-wrap gap-2"><button className="study-button study-primary" onClick={() => backup.confirmRestore("merge")}>Merge backup</button><button className="study-button" onClick={() => backup.confirmRestore("replace")}>Replace progress</button><button className="study-button" onClick={backup.cancelRestore}>Cancel</button></div></section>}

      <div className="pf-group pf-signout"><button className="pf-row pf-link" disabled={signingOut} onClick={() => void logout()}><span>{signingOut ? "Signing out…" : "Sign out"}</span><LogOut className="h-4 w-4" aria-hidden="true" /></button></div>
      {signOutError && <p role="alert" className="mt-3 text-sm">{signOutError}</p>}
      <p className="pf-account">{user.email}</p>
    </div>
  </main>;
}

/** A small inline choice (Light · Dark · Auto) instead of a dropdown. */
function Segmented({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <div className="pf-seg" role="radiogroup" aria-label={label}>
    {options.map(([v, text]) => <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{text}</button>)}
  </div>;
}

/** One plain row: "Offline · Ready ✓ ›", opening the Offline screen. */
function OfflineRow() {
  const state = useSyncExternalStore(offline.subscribe, offline.getSnapshot, offline.getServerSnapshot);
  const status = state.ready ? offlineState(offline.allPacks(), state.saved) : undefined;
  const label = !state.ready ? "" : status === "ready" ? "Ready ✓" : status === "update" ? "Update" : status === "partial" ? "Not ready" : "Not saved";
  return <Link href="/offline" className="pf-row pf-link">
    <span>Offline</span><span className="pf-end">{label}<ChevronRight className="h-4 w-4" aria-hidden="true" /></span>
  </Link>;
}
