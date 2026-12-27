import { useState, useEffect, useRef, useCallback } from "react";
import { User } from "firebase/auth";
import { cleanFavorites, profileSchema } from "@/lib/schemas";
import { localKV, touchMeta, type SyncMeta } from "@/lib/progress-store";
import { createProgressSync } from "@/lib/progress-sync";
import { createProfileRemote } from "@/lib/firestore-remote";
import { mergeProfiles } from "@/lib/backup";

export type ProfileData = {
  customName: string | null;
  favorites: string[];
  lineCues: Record<string, number[]>;
};

export const PROFILE_STORAGE_KEY = "gita-profile-v1";
const PROFILE_CLAIM_KEY = `${PROFILE_STORAGE_KEY}-claimed-by`;
/** Sync metadata for the profile, like progress: time of the last edit and whether this device has met the cloud copy. */
export const profileMetaKey = (uid: string) => `${PROFILE_STORAGE_KEY}-meta:${uid}`;
export function readProfileMeta(uid: string): SyncMeta {
  try {
    const m = JSON.parse(localKV.get(profileMetaKey(uid)) ?? "null");
    if (m && typeof m.updatedAt === "number") return { updatedAt: m.updatedAt, linked: Boolean(m.linked) };
  } catch { /* fall through */ }
  return { updatedAt: 0, linked: false };
}
export const writeProfileMeta = (uid: string, meta: SyncMeta) => { try { localKV.set(profileMetaKey(uid), JSON.stringify(meta)); } catch { /* best effort */ } };

const defaultProfile = (): ProfileData => ({
  customName: null,
  favorites: [],
  lineCues: {},
});

export function useProfile(user: User | null) {
  const uid = user?.uid ?? null;
  const [profile, setProfile] = useState<ProfileData>(defaultProfile());
  // Which uid `profile` was loaded for; saves only happen when it matches the current uid.
  const [loadedUid, setLoadedUid] = useState<string | null>(null);
  const ready = uid !== null && loadedUid === uid;
  const profileRef = useRef(profile);
  const metaRef = useRef<SyncMeta>({ updatedAt: 0, linked: false });
  const syncRef = useRef<ReturnType<typeof createProgressSync<ProfileData>> | null>(null);

  // Load this user's profile. The first account on a device adopts the legacy shared copy.
  useEffect(() => {
    if (!uid) {
      setProfile(defaultProfile());
      setLoadedUid(null);
      return;
    }
    let next = defaultProfile();
    try {
      const key = `${PROFILE_STORAGE_KEY}:${uid}`;
      let raw = localStorage.getItem(key);
      let adopted = false;
      if (raw === null && !localStorage.getItem(PROFILE_CLAIM_KEY)) {
        raw = localStorage.getItem(PROFILE_STORAGE_KEY);
        adopted = raw !== null;
      }
      if (raw) {
        const validated = profileSchema.safeParse(JSON.parse(raw));
        if (validated.success) {
          next = { ...validated.data, favorites: cleanFavorites(validated.data.favorites) };
          if (adopted) localStorage.setItem(PROFILE_CLAIM_KEY, uid);
        } else {
          console.warn("Failed to validate profile data:", validated.error);
        }
      }
    } catch (e) {
      console.warn("Failed to load profile:", e);
    }
    profileRef.current = next;
    metaRef.current = readProfileMeta(uid);
    setProfile(next);
    setLoadedUid(uid);

    // With cloud sync on, favorites, name and line timings follow the account (same rules as progress).
    syncRef.current = null;
    const remote = createProfileRemote();
    if (!remote) return;
    const sync = createProgressSync<ProfileData>({
      uid,
      remote,
      merge: (local, cloud) => mergeProfiles(local, cloud),
      getLocal: () => ({ state: profileRef.current, meta: metaRef.current }),
      apply: (state, meta) => { profileRef.current = state; metaRef.current = meta; writeProfileMeta(uid, meta); setProfile(state); },
      setMeta: (meta) => { metaRef.current = meta; writeProfileMeta(uid, meta); },
    });
    syncRef.current = sync;
    const onOnline = () => { void sync.syncNow(); };
    window.addEventListener("online", onOnline);
    void sync.syncNow();
    return () => { window.removeEventListener("online", onOnline); sync.dispose(); syncRef.current = null; };
  }, [uid]);

  /** Every profile edit goes through here: it advances `updatedAt` and schedules a push. */
  const edit = useCallback((fn: (prev: ProfileData) => ProfileData) => {
    const next = fn(profileRef.current);
    profileRef.current = next;
    if (uid) { metaRef.current = touchMeta(metaRef.current, Date.now()); writeProfileMeta(uid, metaRef.current); }
    syncRef.current?.markDirty();
    setProfile(next);
  }, [uid]);

  // Save whenever the profile changes (only for the user it was loaded for)
  useEffect(() => {
    if (!uid || loadedUid !== uid) return;
    try {
      localStorage.setItem(`${PROFILE_STORAGE_KEY}:${uid}`, JSON.stringify(profile));
    } catch (e) {
      console.warn("Failed to save profile:", e);
    }
  }, [uid, loadedUid, profile]);

  const setCustomName = (name: string | null) => {
    edit((prev) => ({ ...prev, customName: name && name.trim() ? name.trim() : null }));
  };

  const toggleFavorite = (shlokaId: string) => {
    edit((prev) => ({
      ...prev,
      favorites: prev.favorites.includes(shlokaId)
        ? prev.favorites.filter((id) => id !== shlokaId)
        : [...prev.favorites, shlokaId],
    }));
  };

  const isFavorite = (shlokaId: string): boolean => profile.favorites.includes(shlokaId);
  const setLineCues = (id: string, cues: number[] | null) => edit((prev) => {
    const lineCues = { ...prev.lineCues };
    if (cues) lineCues[id] = cues; else delete lineCues[id];
    return { ...prev, lineCues };
  });

  // Resolve display name: custom > Firebase displayName > Firebase email > "Learner"
  const displayName = profile.customName || user?.displayName || user?.email?.split("@")[0] || "Learner";

  return {
    ready,
    profile,
    displayName,
    setCustomName,
    toggleFavorite,
    isFavorite,
    setLineCues,
  };
}
