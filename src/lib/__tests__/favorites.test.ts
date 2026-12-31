import { describe, expect, it } from "vitest";
import { SHLOKAS } from "../shlokas";
import { VERSE_INDEX } from "../verse-index";
import { profileSchema } from "../schemas";
import { initialState, nextInterval, parseState, rateRecall } from "../learning-progress";
import {
  MAX_FAVORITES, cleanFavorites, recallCue, favoriteDueIds, favoriteEntries, favoriteId, favoriteReference,
  favoriteChapters, filterFavorites, favoritesPage, practiceQueue, startPractice, answerPractice, skipPractice, practiceDone, practiceProgress,
  intervalLabel, practiceMinutes, withoutSpeaker,
} from "../favorites";

const gs = (reference: string) => SHLOKAS.find((s) => s.reference === reference)!.id;

describe("favourites", () => {
  it("star any of the 657 verses: the 108 by their learning id, the rest as BG-<reference>", () => {
    expect(MAX_FAVORITES).toBe(657);
    expect(favoriteId("2.47")).toBe(gs("2.47"));
    expect(favoriteId("2.1")).toBe("BG-2.1");
    expect(favoriteId("1.32-35")).toBe("BG-1.32-35");
    expect(favoriteReference(gs("2.47"))).toBe("2.47");
    expect(favoriteReference("BG-1.32-35")).toBe("1.32-35");
    // Every verse round-trips.
    expect(VERSE_INDEX.every((v) => favoriteReference(favoriteId(v.reference)) === v.reference)).toBe(true);
  });

  it("drops ids that name no verse, duplicates, and a BG- id for one of the 108", () => {
    expect(cleanFavorites(["BG-2.1", "BG-2.1", "BG-99.1", "BG-1.33", "BG-2.47", "GS-999", "x", gs("2.47")])).toEqual(["BG-2.1", gs("2.47")]);
  });

  it("lists verses due for review first, then in reading order", () => {
    const favorites = ["BG-18.1", gs("2.47"), "BG-2.1", gs("18.66")];
    const due = new Set([gs("18.66")]);
    expect(favoriteEntries(favorites, due).map((e) => [e.reference, e.due, e.important])).toEqual([
      ["18.66", true, true], ["2.1", false, false], ["2.47", false, true], ["18.1", false, false],
    ]);
  });

  it("saves up to 657 favourites in a profile", () => {
    const all = VERSE_INDEX.map((v) => favoriteId(v.reference));
    expect(profileSchema.safeParse({ customName: null, favorites: all, lineCues: {} }).success).toBe(true);
    expect(profileSchema.safeParse({ customName: null, favorites: [...all, "BG-2.1"], lineCues: {} }).success).toBe(false);
  });

  it("hides a line behind its first word for recall", () => {
    expect(recallCue("  karmaṇy evādhikāras te")).toBe("karmaṇy …");
    // Practice shows the first two words; a short line (a speaker line) shows whole.
    expect(recallCue("mā karma-phala-hetur bhūr", 2)).toBe("mā karma-phala-hetur …");
    expect(recallCue("śrī-bhagavān uvāca", 2)).toBe("śrī-bhagavān uvāca");
    expect(recallCue("sarva-dharmān parityajya", 2)).toBe("sarva-dharmān …");
    expect(recallCue("om", 2)).toBe("om");
  });

  it("drops a speaker line for one-line previews, in English and Tamil", () => {
    expect(withoutSpeaker("Dhṛtarāṣṭra said: O Sañjaya, after assembling")).toBe("O Sañjaya, after assembling");
    expect(withoutSpeaker("அர்ஜுனன் கூறினான்: ஜனார்தனனே")).toBe("ஜனார்தனனே");
    expect(withoutSpeaker("You have a right to perform your prescribed duty")).toBe("You have a right to perform your prescribed duty");
  });
});

describe("review schedule for starred verses", () => {
  const today = "2026-12-27";
  it("one of the 108 follows its learning loop; any other starred verse is due until reviewed, then on its date", () => {
    const favs = [gs("2.47"), gs("18.66"), "BG-2.1", "BG-2.2", "BG-2.3"];
    const reviews = { "BG-2.2": { dueDate: "2026-12-30" }, "BG-2.3": { dueDate: "2026-12-27" } };
    expect([...favoriteDueIds(favs, new Set([gs("18.66")]), reviews, today)]).toEqual([gs("18.66"), "BG-2.1", "BG-2.3"]);
  });
  it("rating a starred verse outside the 108 schedules it and counts as recall practice; an unstarred-unlearned 108 verse is still ignored", () => {
    const s0 = initialState(today);
    const s1 = rateRecall(s0, "BG-2.1", "easy", today);
    expect(s1.reviews["BG-2.1"]).toEqual({ dueDate: "2026-12-30", lastReviewed: today, intervalDays: 3, lastRating: "easy" });
    expect([s1.recallAttempts, s1.recallWins]).toEqual([1, 1]);
    expect(rateRecall(s0, gs("2.47"), "easy", today)).toBe(s0);
    expect(rateRecall(s0, "BG-99.1", "easy", today)).toBe(s0);
    expect(rateRecall(rateRecall(s1, "BG-2.1", "forgot", today), "BG-2.1", "easy", today).reviews["BG-2.1"].intervalDays).toBe(3);
    // The schedule survives saving and loading.
    expect(parseState(JSON.parse(JSON.stringify(s1)))).toMatchObject({ ok: true, state: { reviews: { "BG-2.1": s1.reviews["BG-2.1"] } } });
  });
  it("next review gaps", () => {
    expect([nextInterval(undefined, "forgot"), nextInterval(4, "difficult"), nextInterval(undefined, "easy"), nextInterval(4, "easy"), nextInterval(300, "easy")]).toEqual([0, 1, 3, 10, 365]);
  });
});

describe("favorites list: chapter filter, groups and pages", () => {
  const refs = ["1.1", "2.7", "2.11", "2.13", "2.47", "3.27", "18.66"];
  const entries = favoriteEntries(refs.map(favoriteId), new Set([favoriteId("2.47"), favoriteId("18.66")]));

  it("chips list starred chapters with counts and due counts", () => {
    expect(favoriteChapters(entries)).toEqual([{ chapter: 1, count: 1, due: 0 }, { chapter: 2, count: 4, due: 1 }, { chapter: 3, count: 1, due: 0 }, { chapter: 18, count: 1, due: 1 }]);
  });

  it("filters to one chapter in reading order, and falls back to all when that chapter has no stars", () => {
    expect(filterFavorites(entries, 2)).toMatchObject({ chapter: 2, entries: ["2.7", "2.11", "2.13", "2.47"].map((reference) => ({ reference })) });
    const all = filterFavorites(entries, 9);
    expect(all.chapter).toBeNull();
    expect(all.entries.map((e) => e.reference)).toEqual(refs);
  });

  it("pages of 20 grouped by chapter; a chapter carried over is marked continued", () => {
    const many = favoriteEntries(VERSE_INDEX.filter((v) => v.reference.startsWith("2.")).slice(0, 25).map((v) => favoriteId(v.reference)).concat(favoriteId("3.1")), new Set());
    const { entries: ordered } = filterFavorites(many, null);
    const p1 = favoritesPage(ordered, 1);
    expect([p1.page, p1.pages, p1.from, p1.to, p1.total]).toEqual([1, 2, 1, 20, 26]);
    expect(p1.groups.map((g) => [g.chapter, g.continued, g.entries.length])).toEqual([[2, false, 20]]);
    const p2 = favoritesPage(ordered, 2);
    expect(p2.groups.map((g) => [g.chapter, g.continued, g.entries.length])).toEqual([[2, true, 5], [3, false, 1]]);
    expect(favoritesPage(ordered, 9).page).toBe(2);
    expect(favoritesPage([], 1)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, groups: [] });
  });
});

describe("favorites practice", () => {
  const today = "2026-12-31";

  it("practises due verses first, then the soonest reviews, at most 10", () => {
    const ids = ["1.1", "2.7", "2.11", "2.13", "2.47", "18.66"].map(favoriteId);
    const entries = favoriteEntries(ids, new Set([favoriteId("18.66"), favoriteId("2.47")]));
    const reviews = { [favoriteId("1.1")]: { dueDate: "2027-01-09" }, [favoriteId("2.7")]: { dueDate: "2027-01-02" } };
    expect(practiceQueue(entries, reviews).map((e) => e.reference)).toEqual(["2.47", "18.66", "2.11", "2.13", "2.7", "1.1"]);
    expect(practiceQueue(entries, reviews, 3)).toHaveLength(3);
    expect(practiceMinutes(7)).toBe(4);
  });

  it("forgot brings a verse back once at the end; the summary keeps first ratings, the schedule the last", () => {
    let s = startPractice(["a", "b"]);
    s = answerPractice(s, "forgot", 0);
    expect(s.queue).toEqual(["a", "b", "a"]);
    s = answerPractice(s, "easy", 3);
    expect(practiceProgress(s)).toEqual({ total: 2, answered: 2 });
    expect(practiceDone(s)).toBe(false);
    s = answerPractice(s, "forgot", 0); // forgotten again: not repeated a second time
    expect(s.queue).toEqual(["a", "b", "a"]);
    expect(practiceDone(s)).toBe(true);
    expect(s.first).toEqual({ a: "forgot", b: "easy" });
    expect(s.results).toEqual([{ id: "b", rating: "easy", interval: 3 }, { id: "a", rating: "forgot", interval: 0 }]);
    expect(practiceDone(skipPractice(startPractice(["x"])))).toBe(true);
  });

  it("rating buttons say when the verse returns", () => {
    expect([0, 1, 3, 10].map(intervalLabel)).toEqual(["Again this session", "Tomorrow", "In 3 days", "In 10 days"]);
  });

  it("a starred verse of the 108 can be practised before it is learned, and then has its own schedule", () => {
    const id = gs("2.47");
    const s0 = initialState(today);
    expect(rateRecall(s0, id, "easy", today)).toBe(s0); // the review queue still ignores it
    const s1 = rateRecall(s0, id, "easy", today, true);
    expect(s1.reviews[id]).toMatchObject({ dueDate: "2027-01-03", intervalDays: 3 });
    // Unlearned and starred: due until practised, then on its date. Learned verses keep following the learning loop.
    expect([...favoriteDueIds([id], new Set(), {}, today, new Set())]).toEqual([id]);
    expect([...favoriteDueIds([id], new Set(), s1.reviews, today, new Set())]).toEqual([]);
    expect([...favoriteDueIds([id], new Set(), {}, today, new Set([id]))]).toEqual([]);
  });
});

describe("verse coverage", () => {
  it("the 657 entries hold all 700 verses of the Gita, each once (30 entries combine verses, e.g. 1.16-18)", () => {
    const counts = new Map<number, number[]>();
    for (const { reference } of VERSE_INDEX) {
      const [chapter, verses] = reference.split(".");
      const [first, last = first] = verses.split("-").map(Number);
      for (let v = Number(first); v <= Number(last); v++) counts.set(Number(chapter), [...(counts.get(Number(chapter)) ?? []), v]);
    }
    const perChapter = [46, 72, 43, 42, 29, 47, 30, 28, 34, 42, 55, 20, 35, 27, 20, 24, 28, 78];
    perChapter.forEach((n, i) => expect(counts.get(i + 1)).toEqual(Array.from({ length: n }, (_, k) => k + 1)));
    expect(perChapter.reduce((a, b) => a + b)).toBe(700);
  });
});
