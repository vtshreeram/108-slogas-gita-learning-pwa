"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, Volume2, X } from "lucide-react";
import { useLearning, useLearningSession } from "@/components/learning-provider";
import { AppLoader } from "@/components/app-loader";
import {
  answerPractice, favoriteEntries, filterFavorites, intervalLabel, practiceDone, practiceProgress, practiceQueue, recallCue, skipPractice, startPractice,
  type FavoriteEntry, type PracticeSession,
} from "@/lib/favorites";
import { nextInterval } from "@/lib/learning-progress";
import type { RecallRating } from "@/lib/constants";
import { audioUrl } from "@/lib/offline-audio";
import { hasRecording } from "@/lib/verse-audio";
import { resolveLineCues } from "@/lib/line-practice";
import { claimAudioFocus, onAudioFocus, releaseAudioFocus } from "@/lib/audio-focus";
import { useVerseTexts } from "@/hooks/use-verse-texts";

const RATINGS: [RecallRating, string][] = [["forgot", "Forgot"], ["difficult", "Hard"], ["easy", "Got it"]];
const verseLabel = (reference: string) => `Chapter ${reference.split(".")[0]} · Verse ${reference.split(".")[1]}`;
const clock = (s: number) => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00";

function chapterParam(): number | null {
  const n = Number(new URLSearchParams(window.location.search).get("chapter"));
  return Number.isInteger(n) && n >= 1 && n <= 18 ? n : null;
}

/**
 * Practise starred verses one at a time: the meaning (in the app's language) and the first words of each
 * line as cues → recite → Show verse (plays the recording) → Forgot / Hard / Got it → next. Forgot brings the
 * verse back once at the end. Ends with what was remembered and when each verse returns.
 */
export default function FavoritePractice() {
  const { learner, profile, favoriteDue } = useLearning();
  const { user } = useLearningSession();
  const { ready, state, rateRecall } = learner;
  // Read in the browser only (the page is prerendered); undefined until then.
  const [chapter, setChapter] = useState<number | null | undefined>(undefined);
  useEffect(() => setChapter(chapterParam()), []);
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [playback, setPlayback] = useState<{ playing: boolean; time: number; duration: number; part: "line" | "verse" | null }>({ playing: false, time: 0, duration: 0, part: null });
  const audio = useRef<HTMLAudioElement | null>(null);
  const stopAt = useRef<number | null>(null);

  const entries = useMemo(() => favoriteEntries(profile.profile.favorites, favoriteDue), [profile.profile.favorites, favoriteDue]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  // The session is fixed when it starts; removing a star meanwhile does not change it.
  const [sessionEntries, setSessionEntries] = useState<FavoriteEntry[]>([]);
  useEffect(() => {
    if (session || chapter === undefined || !ready || !profile.ready || !user) return;
    const queue = practiceQueue(filterFavorites(entries, chapter ?? null).entries, state.reviews);
    setSessionEntries(queue);
    setSession(startPractice(queue.map((e) => e.id)));
  }, [session, ready, profile.ready, user, entries, chapter, state.reviews]);
  const { textOf, failed } = useVerseTexts(sessionEntries);

  useEffect(() => onAudioFocus((owner) => { if (owner !== "verse") { audio.current?.pause(); } }), []);
  useEffect(() => () => { audio.current?.pause(); releaseAudioFocus("verse"); }, []);

  if (!user || !ready || !profile.ready || !session) return <AppLoader />;

  const tamil = state.contentMode === "tamil";
  const done = practiceDone(session);
  const id = session.queue[session.position];
  const entry = id ? sessionEntries.find((e) => e.id === id) ?? byId.get(id) : undefined;
  const text = id ? textOf(id) : undefined;
  const { total, answered } = practiceProgress(session);
  const again = id !== undefined && session.queue.indexOf(id) < session.position;

  function player() {
    const a = audio.current ??= new Audio();
    a.ontimeupdate = () => {
      if (stopAt.current !== null && a.currentTime >= stopAt.current) { a.pause(); stopAt.current = null; }
      setPlayback((p) => ({ ...p, time: a.currentTime, duration: a.duration }));
    };
    a.onplay = () => setPlayback((p) => ({ ...p, playing: true }));
    a.onpause = a.onended = () => setPlayback((p) => ({ ...p, playing: false }));
    a.onloadedmetadata = () => setPlayback((p) => ({ ...p, duration: a.duration }));
    return a;
  }

  function play(part: "line" | "verse", from = 0, until: number | null = null) {
    if (!entry) return;
    const a = player();
    const src = audioUrl(entry.reference);
    if (!a.src.endsWith(src)) a.src = src;
    a.currentTime = from;
    stopAt.current = until;
    claimAudioFocus("verse");
    setPlayback((p) => ({ ...p, part }));
    a.play().catch(() => setPlayback((p) => ({ ...p, playing: false })));
  }

  function stop() { audio.current?.pause(); stopAt.current = null; setPlayback({ playing: false, time: 0, duration: 0, part: null }); }

  function reveal() {
    setRevealed(true);
    if (entry && hasRecording(entry.reference)) play("verse");
  }

  function rate(rating: RecallRating) {
    if (!id || !session) return;
    const interval = nextInterval(state.reviews[id]?.intervalDays, rating);
    rateRecall(id, rating, true);
    stop();
    setRevealed(false);
    setSession(answerPractice(session, rating, interval));
    window.scrollTo({ top: 0 });
  }

  function skip() { if (session) { stop(); setRevealed(false); setSession(skipPractice(session)); } }

  function restart() { stop(); setRevealed(false); setSession(null); }

  if (!session.queue.length) return <main id="main-content" className="practice-page">
    <PracticeTop answered={0} total={0} />
    <div className="practice-body practice-empty">
      <p className="font-semibold">No favorites to practise</p>
      <p className="study-muted text-sm">Star a verse first, then come back here to recite it from memory.</p>
      <Link className="study-button" href="/favorites">Back to favorites</Link>
    </div>
  </main>;

  if (done) return <PracticeSummary session={session} entries={sessionEntries} onRestart={restart} />;

  const lines = text?.transliteration.split("\n").filter(Boolean) ?? [];
  const meaning = text ? (tamil ? text.tamil : text.english) : "";
  const cues = entry ? resolveLineCues(profile.profile.lineCues[entry.id], entry.id) : undefined;
  const firstLine = cues && cues.length >= 2 ? [cues[0], cues[1]] as const : null;
  const unavailable = !text && entry && failed.includes(entry.chapter);
  const options = id ? RATINGS.map(([rating, label]) => ({ rating, label, interval: nextInterval(state.reviews[id]?.intervalDays, rating) })) : [];

  return <main id="main-content" className="practice-page">
    <PracticeTop answered={answered} total={total} />
    <div className="practice-body">
      <p className="practice-ref">{entry ? verseLabel(entry.reference) : ""}{again && <span className="practice-again">Once more</span>}</p>

      {!text ? <div className="practice-loading">
        {unavailable ? <>
          <p>This verse isn&apos;t saved on this device yet. Connect to the internet once to practise it offline.</p>
          <button className="study-button" onClick={skip}>Skip this verse</button>
        </> : <p className="study-muted">Loading the verse…</p>}
      </div> : !revealed ? <>
        <h2 className="practice-label">Meaning</h2>
        <p className={`practice-meaning${tamil ? " tamil-text" : ""}`} lang={tamil ? "ta" : "en"}>{meaning}</p>
        <h2 className="practice-label">Starts with</h2>
        <p className="practice-cues" lang="sa-Latn">{lines.map((line, i) => <span key={i}>{recallCue(line, 2)}</span>)}</p>
        <p className="practice-hint">Recite the whole verse aloud, then check.</p>
      </> : <>
        <h2 className="practice-label">The verse</h2>
        <p className="practice-verse" lang="sa-Latn">{lines.map((line, i) => <span key={i}>{line}</span>)}</p>
        {entry && hasRecording(entry.reference) && <div className="practice-listen">
          <button className="fav-play" aria-label={playback.playing ? "Pause the recording" : "Play the recording"} onClick={() => playback.playing ? audio.current?.pause() : play("verse", playback.part === "verse" && playback.time < (playback.duration || Infinity) - 0.3 ? playback.time : 0)}>
            {playback.playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
          </button>
          <span>{playback.playing ? "Playing" : "Listen"}{playback.duration ? ` · ${clock(playback.time)} / ${clock(playback.duration)}` : ""}</span>
        </div>}
        <h2 className="practice-label">Meaning</h2>
        <p className={`practice-meaning practice-meaning-quiet${tamil ? " tamil-text" : ""}`} lang={tamil ? "ta" : "en"}>{meaning}</p>
      </>}
    </div>

    {text && <div className="practice-actions">
      {!revealed ? <>
        <button className="practice-primary" onClick={reveal}>Show verse</button>
        {firstLine && <button className="practice-ghost" onClick={() => play("line", firstLine[0], firstLine[1])}><Volume2 className="h-4 w-4" aria-hidden="true" />Hear the first line</button>}
      </> : <>
        <p className="practice-question" id="practice-question">How well did you remember it?</p>
        <div className="practice-rates" role="group" aria-labelledby="practice-question">
          {options.map((o) => <button key={o.rating} className={`practice-rate${o.rating === "easy" ? " practice-rate-good" : ""}`} onClick={() => rate(o.rating)}>
            <span>{o.label}</span><small>{intervalLabel(o.interval)}</small>
          </button>)}
        </div>
      </>}
    </div>}
  </main>;
}

function PracticeTop({ answered, total }: { answered: number; total: number }) {
  return <header className="practice-top">
    <Link href="/favorites" className="icon-button" aria-label="End practice"><X className="h-6 w-6" aria-hidden="true" /></Link>
    {total > 0 && <>
      <div className="practice-bar" role="progressbar" aria-label="Practice progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}><i style={{ width: `${(100 * answered) / total}%` }} /></div>
      <span className="practice-count">{Math.min(answered + 1, total)} of {total}</span>
    </>}
  </header>;
}

function PracticeSummary({ session, entries, onRestart }: { session: PracticeSession; entries: FavoriteEntry[]; onRestart: () => void }) {
  const refOf = (id: string) => entries.find((e) => e.id === id)?.reference ?? id;
  const first = Object.values(session.first);
  const count = (rating: RecallRating) => first.filter((r) => r === rating).length;
  // When each verse comes back, from its last rating.
  const byInterval = new Map<number, string[]>();
  for (const r of session.results) byInterval.set(r.interval, [...(byInterval.get(r.interval) ?? []), refOf(r.id)]);
  const rows = [...byInterval.entries()].sort((a, b) => a[0] - b[0]);
  const practised = session.results.length;

  return <main id="main-content" className="practice-page">
    <header className="practice-top"><Link href="/favorites" className="icon-button" aria-label="Back to favorites"><X className="h-6 w-6" aria-hidden="true" /></Link></header>
    <div className="practice-body practice-done">
      <p className="practice-om" aria-hidden="true">ॐ</p>
      <h1>{practised} {practised === 1 ? "verse" : "verses"} practised</h1>
      <p className="study-muted">{count("forgot") ? "Each forgotten verse came back once. Keep going tomorrow." : "Well done. Come back when the next ones are due."}</p>
      <div className="practice-stats">
        <div><strong>{count("easy")}</strong><span>Got it</span></div>
        <div><strong>{count("difficult")}</strong><span>Hard</span></div>
        <div><strong>{count("forgot")}</strong><span>Forgot</span></div>
      </div>
      {rows.length > 0 && <ul className="practice-next">
        {rows.map(([days, refs]) => <li key={days}><span>{days <= 0 ? "Due again today" : days === 1 ? "Due tomorrow" : `Due in ${days} days`}</span><span>{refs.length > 3 ? `${refs.length} verses` : refs.join(", ")}</span></li>)}
      </ul>}
    </div>
    <div className="practice-actions">
      <Link className="practice-primary" href="/favorites">Back to favorites</Link>
      <button className="practice-ghost" onClick={onRestart}>Practise again</button>
    </div>
  </main>;
}
