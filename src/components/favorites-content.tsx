"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowRight, ChevronRight, Pause, Play, Star } from "lucide-react";
import { useLearning, useLearningSession } from "@/components/learning-provider";
import { AppLoader } from "@/components/app-loader";
import { PageHeader } from "@/components/page-header";
import { favoriteChapters, favoriteEntries, favoritesPage, filterFavorites, practiceMinutes, practiceQueue, withoutSpeaker, type FavoriteEntry } from "@/lib/favorites";
import { chapterName } from "@/lib/chapter-audio";
import { audioUrl } from "@/lib/offline-audio";
import { hasRecording } from "@/lib/verse-audio";
import { claimAudioFocus, onAudioFocus, releaseAudioFocus } from "@/lib/audio-focus";
import { useVerseTexts, type VerseText } from "@/hooks/use-verse-texts";

/** The chapter chosen in the filter is remembered per user. */
const filterKey = (uid: string) => `gita-favorites-chapter:${uid}`;
function readFilter(uid: string): number | null {
  try { const n = Number(localStorage.getItem(filterKey(uid))); return Number.isInteger(n) && n >= 1 && n <= 18 ? n : null; } catch { return null; }
}
function writeFilter(uid: string, chapter: number | null) {
  try { if (chapter === null) localStorage.removeItem(filterKey(uid)); else localStorage.setItem(filterKey(uid), String(chapter)); } catch { /* private mode: not remembered */ }
}

const verseNumber = (reference: string) => reference.split(".")[1];
const hrefOf = (e: FavoriteEntry) => e.important ? `/?verse=${e.id}` : `/?ref=${e.reference}`;
const verses = (n: number) => `${n} ${n === 1 ? "verse" : "verses"}`;

export default function FavoritesContent() {
  const { learner, profile, favoriteDue } = useLearning();
  const { user } = useLearningSession();
  const uid = user?.uid ?? null;
  const { ready, state } = learner;
  const entries = useMemo(() => favoriteEntries(profile.profile.favorites, favoriteDue), [profile.profile.favorites, favoriteDue]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [undo, setUndo] = useState<FavoriteEntry | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);
  const listTop = useRef<HTMLDivElement | null>(null);

  useEffect(() => { if (uid) setChosen(readFilter(uid)); }, [uid]);
  const { chapter, entries: shown } = useMemo(() => filterFavorites(entries, chosen), [entries, chosen]);
  const chapters = useMemo(() => favoriteChapters(entries), [entries]);
  const listing = useMemo(() => favoritesPage(shown, page), [shown, page]);
  const pageEntries = useMemo(() => listing.groups.flatMap((g) => g.entries), [listing]);
  const { textOf } = useVerseTexts(pageEntries);
  const session = useMemo(() => practiceQueue(shown, state.reviews), [shown, state.reviews]);
  const tamil = state.contentMode === "tamil";

  // One recording at a time: the chapter player taking the speaker pauses this list.
  useEffect(() => onAudioFocus((owner) => { if (owner !== "verse") { audio.current?.pause(); setPlaying(null); } }), []);
  useEffect(() => () => { audio.current?.pause(); releaseAudioFocus("verse"); window.clearTimeout(undoTimer.current); }, []);

  const choose = useCallback((next: number | null) => {
    setChosen(next); setPage(1); setOpenRow(null);
    if (uid) writeFilter(uid, next);
  }, [uid]);

  if (!user || !ready || !profile.ready) return <AppLoader />;

  function goToPage(next: number) {
    setPage(next); setOpenRow(null);
    listTop.current?.scrollIntoView({ block: "start" });
  }

  function toggle(entry: FavoriteEntry) {
    const player = audio.current ??= new Audio();
    if (playing === entry.id) { player.pause(); setPlaying(null); return; }
    player.onended = () => setPlaying(null);
    player.src = audioUrl(entry.reference);
    claimAudioFocus("verse");
    setPlaying(entry.id);
    player.play().catch(() => setPlaying(null));
  }

  function remove(entry: FavoriteEntry) {
    if (playing === entry.id) { audio.current?.pause(); setPlaying(null); }
    profile.toggleFavorite(entry.id);
    setOpenRow(null);
    setUndo(entry);
    window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 6000);
  }

  function restore() {
    if (undo && !profile.profile.favorites.includes(undo.id)) profile.toggleFavorite(undo.id);
    window.clearTimeout(undoTimer.current);
    setUndo(null);
  }

  const dueCount = entries.filter((e) => e.due).length;
  const sessionDue = session.filter((e) => e.due).length;
  const practiseHref = chapter === null ? "/favorites/practice" : `/favorites/practice?chapter=${chapter}`;
  const subtitle = [sessionDue ? `${sessionDue} due first` : "Nothing due today", `about ${practiceMinutes(session.length)} min`].join(" · ");

  return <main id="main-content" className="inner-page favorites-page">
    <PageHeader title="Favorites" />
    <div className="reading-shell">
      {entries.length ? <>
        <p className="favorites-summary">{verses(entries.length)}{dueCount ? <> · <strong>{dueCount} due today</strong></> : null}</p>

        <Link href={practiseHref} className="fav-practise">
          <span>
            <span className="fav-practise-title">{chapter === null ? `Practise ${verses(session.length)}` : `Practise Chapter ${chapter} · ${verses(session.length)}`}</span>
            <span className="fav-practise-sub">{subtitle}</span>
          </span>
          <span className="fav-practise-go" aria-hidden="true"><ArrowRight className="h-5 w-5" /></span>
        </Link>

        {chapters.length > 1 && <div className="fav-chips" role="group" aria-label="Show chapter">
          <button className="fav-chip" aria-pressed={chapter === null} onClick={() => choose(null)}>All <span>{entries.length}</span></button>
          {chapters.map((c) => <button key={c.chapter} className="fav-chip" aria-pressed={chapter === c.chapter} aria-label={`Chapter ${c.chapter}, ${verses(c.count)}`} onClick={() => choose(c.chapter)}>Ch {c.chapter} <span>{c.count}</span></button>)}
        </div>}

        <div ref={listTop} className="fav-list-top" />
        {listing.groups.map((group) => {
          const info = chapters.find((c) => c.chapter === group.chapter);
          return <section key={`${group.chapter}-${group.continued}`} className="fav-group" aria-labelledby={`fav-ch-${group.chapter}`}>
            <div className="fav-group-head">
              <div>
                <h2 id={`fav-ch-${group.chapter}`}>Chapter {group.chapter}{group.continued && <span className="fav-continued"> (continued)</span>}</h2>
                <p>{chapterName(group.chapter)}</p>
              </div>
              <p className="fav-group-count">{info?.count}{info?.due ? <> · <strong>{info.due} due</strong></> : null}</p>
            </div>
            <ul className="fav-list">
              {group.entries.map((entry) => <FavoriteRow key={entry.id} entry={entry} text={textOf(entry.id)} tamil={tamil}
                open={openRow === entry.id} onOpen={(open) => setOpenRow(open ? entry.id : null)}
                playing={playing === entry.id} onPlay={() => toggle(entry)} onRemove={() => remove(entry)} />)}
            </ul>
          </section>;
        })}

        {listing.pages > 1 && <>
          <nav className="fav-pager" aria-label="Pages">
            <button disabled={listing.page <= 1} onClick={() => goToPage(listing.page - 1)}>‹ Previous</button>
            <span aria-live="polite">Page {listing.page} of {listing.pages}</span>
            <button disabled={listing.page >= listing.pages} onClick={() => goToPage(listing.page + 1)}>Next ›</button>
          </nav>
          <p className="fav-showing">Showing {listing.from}–{listing.to} of {listing.total}</p>
        </>}
      </> : <div className="favorites-empty">
        <Star className="h-8 w-8" aria-hidden="true" />
        <p className="font-semibold">No favorites yet</p>
        <p className="study-muted text-sm">Tap the star on any verse to keep it here, then practise reciting it from memory.</p>
        <Link className="study-button" href="/">Go to the verses</Link>
      </div>}
    </div>
    {undo && <div className="fav-toast" role="status">
      <span>Removed Chapter {undo.chapter} · Verse {verseNumber(undo.reference)}</span>
      <button onClick={restore}>Undo</button>
    </div>}
  </main>;
}

const SWIPE_OPEN = 92;

/**
 * A verse row: tap opens the verse, the round button plays it. On a touch screen, swiping the row to the left
 * shows Remove; with a mouse or keyboard the star button removes it. Removing always offers Undo.
 */
function FavoriteRow({ entry, text, tamil, open, onOpen, playing, onPlay, onRemove }: {
  entry: FavoriteEntry; text: VerseText | undefined; tamil: boolean; open: boolean; onOpen: (open: boolean) => void;
  playing: boolean; onPlay: () => void; onRemove: () => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; base: number; horizontal: boolean | null } | null>(null);
  const moved = useRef(false);

  function down(e: ReactPointerEvent) {
    if (e.pointerType !== "touch") return;
    start.current = { x: e.clientX, y: e.clientY, base: open ? -SWIPE_OPEN : 0, horizontal: null };
    moved.current = false;
  }
  function move(e: ReactPointerEvent) {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (s.horizontal === null && Math.hypot(dx, dy) > 8) s.horizontal = Math.abs(dx) > Math.abs(dy);
    if (!s.horizontal) return;
    moved.current = true;
    setDrag(Math.max(-SWIPE_OPEN - 24, Math.min(0, s.base + dx)));
  }
  function up() {
    start.current = null;
    if (drag !== null) onOpen(drag < -SWIPE_OPEN / 2);
    setDrag(null);
  }

  const offset = drag ?? (open ? -SWIPE_OPEN : 0);
  const first = text?.transliteration.split("\n").find(Boolean);
  const meaning = text ? withoutSpeaker(tamil ? text.tamil : text.english) : undefined;

  return <li className="fav-row-wrap">
    <button className="fav-remove" tabIndex={open ? 0 : -1} aria-hidden={!open} onClick={onRemove}>Remove</button>
    <div className="fav-row" style={{ transform: offset ? `translateX(${offset}px)` : undefined, transition: drag === null ? undefined : "none" }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <Link href={hrefOf(entry)} className="fav-row-main" draggable={false}
        onClick={(e) => { if (moved.current || open) { e.preventDefault(); if (open) onOpen(false); } moved.current = false; }}>
        <span className="fav-row-ref">Verse {verseNumber(entry.reference)}{entry.due && <span className="fav-due">Due</span>}</span>
        <span className="fav-row-first" lang="sa-Latn">{first ?? "…"}</span>
        {meaning && <span className={`fav-row-meaning${tamil ? " tamil-text" : ""}`} lang={tamil ? "ta" : "en"}>{meaning}</span>}
      </Link>
      {hasRecording(entry.reference) && <button className="fav-play" aria-label={playing ? `Pause verse ${entry.reference}` : `Play verse ${entry.reference}`} onClick={onPlay}>
        {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
      </button>}
      <button className="fav-unstar" aria-label={`Remove verse ${entry.reference} from favorites`} onClick={onRemove}><Star className="h-4 w-4 fill-current" aria-hidden="true" /></button>
      <ChevronRight className="fav-chev h-4 w-4" aria-hidden="true" />
    </div>
  </li>;
}
