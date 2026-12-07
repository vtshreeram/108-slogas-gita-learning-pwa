import { describe, it, expect } from "vitest";
import { buildChapters, neighbour, parsePositions, withPosition, resumeAt, formatLength, chapterAudioUrl, chapterProgress, nextSleep, sleepExpired, sleepLabel, END_ACTIONS, MINI_BAR_IDLE_MS, afterChapter, miniBarHidesAt, miniBarVisible, nextEndAction, parseEndAction, parseRate, sleepVolume } from "@/lib/chapter-audio";

const measured = [{ chapter: 2, key: "chapter-02.mp3", seconds: 100, bytes: 1 }, { chapter: 1, key: "chapter-01.mp3", seconds: 50, bytes: 1 }, { chapter: 99, key: "x.mp3", seconds: 1, bytes: 1 }];

describe("chapter list", () => {
  it("is sorted, named and drops unknown chapters", () => {
    const list = buildChapters(measured);
    expect(list.map((c) => c.chapter)).toEqual([1, 2]);
    expect(list[0].title).toMatch(/Arjuna/);
  });
  it("finds neighbours and stops at the ends", () => {
    const list = buildChapters(measured);
    expect(neighbour(list, 1, 1)?.chapter).toBe(2);
    expect(neighbour(list, 1, -1)).toBeUndefined();
    expect(neighbour(list, 2, 1)).toBeUndefined();
    expect(neighbour(list, 7, 1)).toBeUndefined();
  });
  it("builds track URLs from the configured base", () => {
    expect(chapterAudioUrl("chapter-01.mp3", "https://audio.example.com/")).toBe("https://audio.example.com/chapter-01.mp3");
  });
});

describe("resume positions", () => {
  it("ignores corrupt storage", () => {
    expect(parsePositions("nope")).toEqual({});
    expect(parsePositions("[1]")).toEqual({});
    expect(parsePositions('{"1":30,"2":"x","3":-4}')).toEqual({ "1": 30 });
  });
  it("saves mid-chapter positions", () => {
    expect(resumeAt(withPosition({}, 3, 90.7, 600), 3)).toBe(90);
  });
  it("forgets the start and the finished tail", () => {
    expect(withPosition({ "3": 90 }, 3, 2, 600)).toEqual({});
    expect(withPosition({ "3": 90 }, 3, 595, 600)).toEqual({});
  });
  it("keeps other chapters untouched", () => {
    expect(withPosition({ "1": 40 }, 2, 60, 600)).toEqual({ "1": 40, "2": 60 });
  });
});

describe("formatLength", () => {
  it("shows minutes, then hours", () => {
    expect(formatLength(38 * 60)).toBe("38 min");
    expect(formatLength(72 * 60)).toBe("1 h 12 min");
  });
});

describe("chapter progress", () => {
  it("is the saved position as a share of the chapter", () => {
    expect(chapterProgress({ "4": 300 }, 4, 1200)).toBe(25);
    expect(chapterProgress({}, 4, 1200)).toBe(0);
    expect(chapterProgress({ "4": 300 }, 4, 0)).toBe(0);
  });
});

describe("sleep timer", () => {
  it("cycles off, 15, 30, 60 minutes, end of chapter, off", () => {
    const now = 1_000_000;
    const t15 = nextSleep(null, now);
    expect(t15).toEqual({ choice: 15, until: now + 15 * 60_000 });
    const t30 = nextSleep(t15, now + 5_000);
    expect(t30).toEqual({ choice: 30, until: now + 5_000 + 30 * 60_000 });
    const t60 = nextSleep(t30, now);
    expect(t60?.choice).toBe(60);
    const end = nextSleep(t60, now);
    expect(end).toEqual({ choice: "end" });
    expect(nextSleep(end, now)).toBeNull();
  });
  it("expires only timed choices, once their time has passed", () => {
    expect(sleepExpired({ choice: 15, until: 10 }, 9)).toBe(false);
    expect(sleepExpired({ choice: 15, until: 10 }, 10)).toBe(true);
    expect(sleepExpired({ choice: "end" }, 1e12)).toBe(false);
    expect(sleepExpired(null, 1e12)).toBe(false);
  });
  it("labels the remaining time", () => {
    expect(sleepLabel(null, 0)).toBe("Sleep");
    expect(sleepLabel({ choice: "end" }, 0)).toBe("Ch. end");
    expect(sleepLabel({ choice: 15, until: 14 * 60_000 + 1 }, 0)).toBe("15 min");
    expect(sleepLabel({ choice: 15, until: 10 }, 9)).toBe("1 min");
  });
});


describe("what happens when a chapter ends", () => {
  it("stops by default, and cycles Stop → Play next → Repeat", () => {
    expect(parseEndAction(null)).toBe("stop");
    expect(parseEndAction("junk")).toBe("stop");
    expect(parseEndAction("repeat")).toBe("repeat");
    expect(END_ACTIONS.map(nextEndAction)).toEqual(["next", "repeat", "stop"]);
  });
  it("plays the next chapter only when asked and one exists; an end-of-chapter sleep timer always stops", () => {
    expect(afterChapter("stop", true, null)).toBe("stop");
    expect(afterChapter("next", true, null)).toBe("next");
    expect(afterChapter("next", false, null)).toBe("stop");
    expect(afterChapter("repeat", false, null)).toBe("repeat");
    expect(afterChapter("next", true, { choice: "end" })).toBe("stop");
    expect(afterChapter("repeat", true, { choice: "end" })).toBe("stop");
    expect(afterChapter("next", true, { choice: 15, until: 0 })).toBe("next");
  });
});

describe("sleep timer fade", () => {
  it("keeps full volume, then fades over the last 30 seconds", () => {
    expect(sleepVolume(null, 0, 5)).toBe(1);
    expect(sleepVolume({ choice: 15, until: 100_000 }, 0, 5)).toBe(1);
    expect(sleepVolume({ choice: 15, until: 100_000 }, 85_000, 999)).toBeCloseTo(0.5);
    expect(sleepVolume({ choice: 15, until: 100_000 }, 101_000, 999)).toBe(0);
    expect(sleepVolume({ choice: "end" }, 0, 300)).toBe(1);
    expect(sleepVolume({ choice: "end" }, 0, 6)).toBeCloseTo(0.2);
  });
});

describe("now-playing bar", () => {
  it("shows while playing and for 10 minutes after a pause, then hides", () => {
    expect(miniBarVisible(true, null, 0)).toBe(true);
    expect(miniBarVisible(false, null, 0)).toBe(false);
    expect(miniBarVisible(false, 1000, 1000 + MINI_BAR_IDLE_MS - 1)).toBe(true);
    expect(miniBarVisible(false, 1000, 1000 + MINI_BAR_IDLE_MS)).toBe(false);
    expect(miniBarHidesAt(false, 1000)).toBe(1000 + MINI_BAR_IDLE_MS);
    expect(miniBarHidesAt(true, 1000)).toBeNull();
  });
});

describe("saved playback speed", () => {
  it("restores a valid speed and falls back to 1×", () => {
    const options = [0.5, 0.75, 1, 1.25, 1.5];
    expect(parseRate("0.75", options)).toBe(0.75);
    expect(parseRate("3", options)).toBe(1);
    expect(parseRate(null, options)).toBe(1);
  });
});
