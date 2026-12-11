"use client";

import { useSubscription } from "@/features/billing/hooks";

import { CustomerPortalButton } from "./customer-portal-button";

export const ManageSubscription = () => {
  const { state } = useSubscription();

  if (state === "loading" || state === "free") {
    return null;
  }

  return <CustomerPortalButton>Manage Subscription</CustomerPortalButton>;
};
