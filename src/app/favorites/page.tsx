"use client";

import { lazy } from "react";
import { AuthenticatedPage } from "@/components/authenticated-page";

const FavoritesContent = lazy(() => import("@/components/favorites-content"));

export default function FavoritesPage() {
  return <AuthenticatedPage><FavoritesContent /></AuthenticatedPage>;
}
