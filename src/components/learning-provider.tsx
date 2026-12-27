"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useSession } from "@/hooks/use-session";
import { useProfile } from "@/hooks/use-profile";
import { useShlokaState } from "@/hooks/use-shloka-state";
import { useReminder } from "@/hooks/use-reminder";
import { favoriteDueIds, isExtraVerseId } from "@/lib/favorites";
import { todayIso } from "@/lib/constants";

type LearningContextValue = {
  session: ReturnType<typeof useSession>;
  learner: ReturnType<typeof useShlokaState>;
  profile: ReturnType<typeof useProfile>;
  reminder: ReturnType<typeof useReminder>;
};

const LearningContext = createContext<LearningContextValue | null>(null);

/** Keep the account and its local progress alive when moving between study and profile. */
export function LearningProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const learner = useShlokaState(session.user?.uid ?? null);
  const profile = useProfile(session.user);
  // Due today: learned verses of the 108 plus starred verses outside them.
  const extraDue = [...favoriteDueIds(profile.profile.favorites, new Set(), learner.state.reviews, todayIso())].filter(isExtraVerseId).length;
  const reminder = useReminder(session.user?.uid ?? null, learner.dueReviews.length + extraDue, learner.state.lastPracticeDate);
  return <LearningContext.Provider value={{ session, learner, profile, reminder }}>{children}</LearningContext.Provider>;
}

export function useLearning() {
  const value = useContext(LearningContext);
  if (!value) throw new Error("LearningProvider is required");
  return value;
}

export function useLearningSession() {
  return useLearning().session;
}
