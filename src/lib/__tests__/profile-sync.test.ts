import { describe, expect, it } from "vitest";
import { createProgressSync, type RemoteProgress, type RemoteSnapshot } from "../progress-sync";
import { mergeProfiles } from "../backup";
import { touchMeta, type SyncMeta } from "../progress-store";
import type { ProfileData } from "@/hooks/use-profile";

type Device = { profile: ProfileData; meta: SyncMeta };

function cloud() {
  let doc: RemoteSnapshot<ProfileData> | null = null;
  const remote: RemoteProgress<ProfileData> = { pull: async () => doc && structuredClone(doc), push: async (_uid, s) => { doc = structuredClone(s); } };
  return { remote, read: () => doc };
}

function device(remote: RemoteProgress<ProfileData>, profile: ProfileData, clock: { t: number }) {
  const d: Device = { profile, meta: { updatedAt: 0, linked: false } };
  const sync = createProgressSync<ProfileData>({
    uid: "u", remote, merge: mergeProfiles, now: () => clock.t, debounceMs: 0,
    getLocal: () => ({ state: d.profile, meta: d.meta }),
    apply: (state, meta) => { d.profile = state; d.meta = meta; },
    setMeta: (meta) => { d.meta = meta; },
  });
  const edit = (fn: (p: ProfileData) => ProfileData) => { d.profile = fn(d.profile); d.meta = touchMeta(d.meta, clock.t++); };
  return { d, sync, edit };
}

describe("profile sync (favorites, name, line timings)", () => {
  it("first sign-in on a second phone merges stars from both; afterwards an unstar on one phone reaches the other", async () => {
    const { remote } = cloud();
    const clock = { t: 1000 };
    const phoneA = device(remote, { customName: "Shreeram", favorites: ["GS-001", "BG-2.1"], lineCues: {} }, clock);
    await phoneA.sync.syncNow();
    const phoneB = device(remote, { customName: null, favorites: ["BG-18.1"], lineCues: {} }, clock);
    await phoneB.sync.syncNow();
    expect(phoneB.d.profile).toEqual({ customName: "Shreeram", favorites: ["BG-18.1", "GS-001", "BG-2.1"], lineCues: {} });

    clock.t += 10;
    phoneB.edit((p) => ({ ...p, favorites: p.favorites.filter((id) => id !== "BG-2.1") }));
    await phoneB.sync.syncNow();
    await phoneA.sync.syncNow();
    expect(phoneA.d.profile.favorites).toEqual(["BG-18.1", "GS-001"]);
  });
});
