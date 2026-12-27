import { app } from "@/lib/firebase";
import { parseState } from "@/lib/learning-progress";
import { profileSchema } from "@/lib/schemas";
import { cleanFavorites } from "@/lib/favorites";
import type { AppState } from "@/lib/constants";
import type { RemoteProgress } from "@/lib/progress-sync";
import type { ProfileData } from "@/hooks/use-profile";

/** NEXT_PUBLIC_ vars are inlined at build time: changing this needs a redeploy. */
export const SYNC_ENABLED = process.env.NEXT_PUBLIC_PROGRESS_SYNC === "1";

/** Firestore adapter for one per-user document. firebase/firestore is imported lazily so it stays out of the bundle when sync is off. */
function createRemote<T>(collection: string, parse: (raw: unknown) => T): RemoteProgress<T> | null {
  if (!SYNC_ENABLED) return null;
  const open = async () => {
    const fs = await import("firebase/firestore");
    return { fs, db: fs.getFirestore(app) };
  };
  return {
    async pull(uid) {
      const { fs, db } = await open();
      const snap = await fs.getDoc(fs.doc(db, collection, uid));
      if (!snap.exists()) return null;
      const data = snap.data();
      // An unreadable cloud copy throws, so it is never overwritten by a push.
      return { state: parse(JSON.parse(String(data.state))), updatedAt: Number(data.updatedAt) || 0 };
    },
    async push(uid, snapshot) {
      const { fs, db } = await open();
      await fs.setDoc(fs.doc(db, collection, uid), { state: JSON.stringify(snapshot.state), updatedAt: snapshot.updatedAt });
    },
  };
}

export function createFirestoreRemote(): RemoteProgress<AppState> | null {
  return createRemote("progress", (raw) => {
    const parsed = parseState(raw);
    if (!parsed.ok) throw new Error(`Cloud progress is invalid: ${parsed.error}`);
    return parsed.state;
  });
}

/** Favorites, display name and line timings follow the account too (`profiles/<uid>`). */
export function createProfileRemote(): RemoteProgress<ProfileData> | null {
  return createRemote("profiles", (raw) => {
    const parsed = profileSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`Cloud profile is invalid: ${parsed.error.message}`);
    return { ...parsed.data, favorites: cleanFavorites(parsed.data.favorites) };
  });
}
