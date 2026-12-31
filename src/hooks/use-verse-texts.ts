"use client";

import { useEffect, useMemo, useState } from "react";
import { loadChapter } from "@/lib/gita-verses";
import { SHLOKAS } from "@/lib/shlokas";

export type VerseText = { transliteration: string; english: string; tamil: string };

const BUNDLED: Record<string, VerseText> = Object.fromEntries(SHLOKAS.map((s) => [s.id, { transliteration: s.transliteration, english: s.english, tamil: s.tamil }]));

/**
 * Text for a set of verses by id. The 108 are in the bundle; any other verse brings its chapter (downloaded
 * once, then kept offline). `failed` lists chapters that could not load (offline and never opened).
 */
export function useVerseTexts(verses: readonly { id: string; chapter: number }[]) {
  const [loaded, setLoaded] = useState<Record<string, VerseText>>({});
  const [failed, setFailed] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);
  // Coming back online retries chapters that failed.
  useEffect(() => {
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);
  const chapters = useMemo(() => [...new Set(verses.filter((v) => !BUNDLED[v.id]).map((v) => v.chapter))].sort((a, b) => a - b).join(","), [verses]);

  useEffect(() => {
    let live = true;
    for (const chapter of chapters ? chapters.split(",").map(Number) : []) {
      loadChapter(chapter).then((list) => {
        if (!live) return;
        setLoaded((prev) => ({ ...prev, ...Object.fromEntries(list.map((v) => [v.id, { transliteration: v.transliteration, english: v.english, tamil: v.tamil }])) }));
        setFailed((prev) => prev.filter((c) => c !== chapter));
      }).catch(() => { if (live) setFailed((prev) => prev.includes(chapter) ? prev : [...prev, chapter]); });
    }
    return () => { live = false; };
  }, [chapters, attempt]);

  const textOf = (id: string): VerseText | undefined => BUNDLED[id] ?? loaded[id];
  return { textOf, failed };
}
