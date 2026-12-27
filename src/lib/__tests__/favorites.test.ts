import { describe, expect, it } from "vitest";
import { SHLOKAS } from "../shlokas";
import { VERSE_INDEX } from "../verse-index";
import { profileSchema } from "../schemas";
import { MAX_FAVORITES, cleanFavorites, recallCue, dueFavoriteCount, favoriteEntries, favoriteId, favoriteReference } from "../favorites";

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
    expect(dueFavoriteCount(favorites, due)).toBe(1);
  });

  it("saves up to 657 favourites in a profile", () => {
    const all = VERSE_INDEX.map((v) => favoriteId(v.reference));
    expect(profileSchema.safeParse({ customName: null, favorites: all, lineCues: {} }).success).toBe(true);
    expect(profileSchema.safeParse({ customName: null, favorites: [...all, "BG-2.1"], lineCues: {} }).success).toBe(false);
  });

  it("hides a line behind its first word for recall", () => {
    expect(recallCue("  karmaṇy evādhikāras te")).toBe("karmaṇy …");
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
