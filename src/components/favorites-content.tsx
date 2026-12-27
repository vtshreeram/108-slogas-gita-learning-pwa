"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, Pause, Play, Star } from "lucide-react";
import { useLearning, useLearningSession } from "@/components/learning-provider";
import { AppLoader } from "@/components/app-loader";
import { PageHeader } from "@/components/page-header";
import { favoriteDueIds, favoriteEntries, recallCue, type FavoriteEntry } from "@/lib/favorites";
import { todayIso, type RecallRating } from "@/lib/constants";
import { addDays, nextInterval } from "@/lib/learning-progress";
import { loadChapter } from "@/lib/gita-verses";
import { SHLOKAS } from "@/lib/shlokas";
import { audioUrl } from "@/lib/offline-audio";
import { hasRecording } from "@/lib/verse-audio";
import { claimAudioFocus, onAudioFocus, releaseAudioFocus } from "@/lib/audio-focus";

const SHLOKA_TEXT = new Map(SHLOKAS.map((s) => [s.id, s.transliteration]));

const RATINGS: [RecallRating, string][] = [["forgot", "Forgot"], ["difficult", "Hard"], ["easy", "Got it"]];

export default function FavoritesContent() {
  const { learner, profile } = useLearning();
  const { user } = useLearningSession();
  const { ready, dueReviews, state, rateRecall } = learner;
  const today = todayIso();
  const dueIds = useMemo(() => favoriteDueIds(profile.profile.favorites, new Set(dueReviews.map((s) => s.id)), state.reviews, today), [profile.profile.favorites, dueReviews, state.reviews, today]);
  const entries = useMemo(() => favoriteEntries(profile.profile.favorites, dueIds), [profile.profile.favorites, dueIds]);
  const [rated, setRated] = useState<Record<string, string>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [hideText, setHideText] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  // Verses outside the 108 bring their text from their chapter (cached offline once opened).
  const chapters = useMemo(() => [...new Set(entries.filter((e) => !e.important).map((e) => e.chapter))].join(","), [entries]);
  useEffect(() => {
    let live = true;
    for (const chapter of chapters ? chapters.split(",").map(Number) : []) {
      loadChapter(chapter).then((verses) => {
        if (live) setTexts((prev) => ({ ...prev, ...Object.fromEntries(verses.map((v) => [v.id, v.transliteration])) }));
      }).catch(() => { /* the row shows its reference until the chapter can load */ });
    }
    return () => { live = false; };
  }, [chapters]);

  // One recording at a time: the chapter player taking the speaker pauses this list.
  useEffect(() => onAudioFocus((owner) => { if (owner !== "verse") { audio.current?.pause(); setPlaying(null); } }), []);
  useEffect(() => () => { audio.current?.pause(); releaseAudioFocus("verse"); }, []);

  if (!user || !ready || !profile.ready) return <AppLoader />;

  function toggle(entry: FavoriteEntry) {
    const player = audio.current ??= new Audio();
    if (playing === entry.id) { player.pause(); setPlaying(null); return; }
    player.onended = () => setPlaying(null);
    player.src = audioUrl(entry.reference);
    claimAudioFocus("verse");
    setPlaying(entry.id);
    player.play().catch(() => setPlaying(null));
  }

  function rate(entry: FavoriteEntry, rating: RecallRating) {
    const interval = nextInterval(state.reviews[entry.id]?.intervalDays, rating);
    rateRecall(entry.id, rating);
    setRated((prev) => ({ ...prev, [entry.id]: interval === 0 ? "Practise again today." : `Next review ${addDays(today, interval)}.` }));
  }

  const dueCount = entries.filter((e) => e.due).length;
  const textOf = (entry: FavoriteEntry) => SHLOKA_TEXT.get(entry.id) ?? texts[entry.id];

  return <main id="main-content" className="inner-page favorites-page">
    <PageHeader title="Favorites" action={entries.length ? <button className="icon-button" aria-pressed={hideText} aria-label={hideText ? "Show the verses" : "Hide the verses to recite from memory"} onClick={() => { setHideText(!hideText); setRevealed(new Set()); }}>{hideText ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}</button> : undefined} />
    <div className="reading-shell">
      {entries.length ? <>
        <p className="favorites-summary">{entries.length} {entries.length === 1 ? "verse" : "verses"}{dueCount ? <> · <strong>{dueCount} due for review</strong></> : null}</p>
        {hideText && <p className="favorites-hint" role="status">Recite each verse from its first words, then tap it to check.</p>}
        <ul className="favorites-list">
          {entries.map((entry) => {
            const text = textOf(entry);
            const lines = text ? text.split("\n").filter(Boolean) : [];
            const hidden = hideText && !revealed.has(entry.id);
            const href = entry.important ? `/?verse=${entry.id}` : `/?ref=${entry.reference}`;
            return <li key={entry.id} className="favorite-row">
              <div className="favorite-row-head">
                <Link href={href} className="favorite-ref">Chapter {entry.chapter} · Verse {entry.reference.split(".")[1]}</Link>
                {entry.due && <span className="favorite-due">Review due</span>}
                <span className="favorite-row-actions">
                  {hasRecording(entry.reference) && <button className="icon-button favorite-play" aria-label={playing === entry.id ? `Pause verse ${entry.reference}` : `Play verse ${entry.reference}`} onClick={() => toggle(entry)}>{playing === entry.id ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}</button>}
                  <button className="icon-button favorite-button" aria-label={`Remove verse ${entry.reference} from favorites`} onClick={() => profile.toggleFavorite(entry.id)}><Star className="h-4 w-4 fill-current" aria-hidden="true" /></button>
                </span>
              </div>
              {lines.length ? <button className="favorite-text" lang="sa-Latn" disabled={!hideText} aria-label={hidden ? `Show verse ${entry.reference}` : undefined} onClick={() => setRevealed((prev) => new Set(prev).add(entry.id))}>
                {lines.map((line, i) => <span key={i} className="block">{hidden ? recallCue(line) : line}</span>)}
              </button> : <p className="study-muted text-sm">{text === undefined ? "Loading…" : ""}</p>}
              {entry.due ? <div className="favorite-rate" role="group" aria-label={`How well did you recall verse ${entry.reference}?`}>
                {RATINGS.map(([rating, label]) => <button key={rating} className="study-button" onClick={() => rate(entry, rating)}>{label}</button>)}
              </div> : rated[entry.id] && <p className="favorite-next" role="status">{rated[entry.id]}</p>}
            </li>;
          })}
        </ul>
      </> : <div className="favorites-empty">
        <Star className="h-8 w-8" aria-hidden="true" />
        <p className="font-semibold">No favorites yet</p>
        <p className="study-muted text-sm">Tap the star on any verse to keep it here for quick listening and recall.</p>
        <Link className="study-button" href="/">Go to the verses</Link>
      </div>}
    </div>
  </main>;
}
