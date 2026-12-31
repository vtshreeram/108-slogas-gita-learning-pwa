"use client";

import { lazy } from "react";
import { AuthenticatedPage } from "@/components/authenticated-page";

const FavoritePractice = lazy(() => import("@/components/favorite-practice"));

export default function FavoritePracticePage() {
  return <AuthenticatedPage><FavoritePractice /></AuthenticatedPage>;
}
