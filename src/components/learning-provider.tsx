"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useSession } from "@/hooks/use-session";
import { useProfile } from "@/hooks/use-profile";
import { useShlokaState } from "@/hooks/use-shloka-state";
import { useReminder } from "@/hooks/use-reminder";
import { favoriteDueIds } from "@/lib/favorites";
import { todayIso } from "@/lib/constants";

type LearningContextValue = {
  session: ReturnType<typeof useSession>;
  learner: ReturnType<typeof useShlokaState>;
  profile: ReturnType<typeof useProfile>;
  reminder: ReturnType<typeof useReminder>;
  /** Starred verses due for review today (the header badge, Favorites and the reminder). */
  favoriteDue: Set<string>;
};

const LearningContext = createContext<LearningContextValue | null>(null);

/** Keep the account and its local progress alive when moving between study and profile. */
export function LearningProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const learner = useShlokaState(session.user?.uid ?? null);
  const profile = useProfile(session.user);
  const today = todayIso();
  const dueReviewIds = useMemo(() => new Set(learner.dueReviews.map((s) => s.id)), [learner.dueReviews]);
  const learnedIds = useMemo(() => new Set(learner.completedShlokas.map((s) => s.id)), [learner.completedShlokas]);
  const favoriteDue = useMemo(() => favoriteDueIds(profile.profile.favorites, dueReviewIds, learner.state.reviews, today, learnedIds), [profile.profile.favorites, dueReviewIds, learner.state.reviews, today, learnedIds]);
  // Due today: learned verses of the 108 plus starred verses with their own schedule.
  const extraDue = [...favoriteDue].filter((id) => !dueReviewIds.has(id)).length;
  const reminder = useReminder(session.user?.uid ?? null, learner.dueReviews.length + extraDue, learner.state.lastPracticeDate);
  return <LearningContext.Provider value={{ session, learner, profile, reminder, favoriteDue }}>{children}</LearningContext.Provider>;
}

export function useLearning() {
  const value = useContext(LearningContext);
  if (!value) throw new Error("LearningProvider is required");
  return value;
}

export function useLearningSession() {
  return useLearning().session;
}
