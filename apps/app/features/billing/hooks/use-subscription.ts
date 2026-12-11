"use client";

import type { UserSubscription } from "@repo/backend/convex/billing/types";

import { useCurrentUser } from "@/features/user/hooks";

export const useSubscription = (): UserSubscription | { state: "loading" } =>
  useCurrentUser().user?.subscription ?? { state: "loading" };
