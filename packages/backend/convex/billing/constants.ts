export const BILLING_ERROR_CODE = {
  ALREADY_SUBSCRIBED: "ALREADY_SUBSCRIBED",
  BILLING_CHANGE_IN_PROGRESS: "BILLING_CHANGE_IN_PROGRESS",
  CHECKOUT_FAILED: "CHECKOUT_FAILED",
  CUSTOMER_DELETE_FAILED: "CUSTOMER_DELETE_FAILED",
  PRODUCTS_SYNC_FAILED: "PRODUCTS_SYNC_FAILED",
  SUBSCRIPTION_CANCEL_FAILED: "SUBSCRIPTION_CANCEL_FAILED",
} as const;

// Matches Convex's 10-minute action limit so a lock never expires under a running action.
export const BILLING_LOCK_DURATION_MS = 10 * 60 * 1000;

export const SUBSCRIPTION_INTERVAL = {
  MONTH: "month",
  YEAR: "year",
} as const;

export const STRIPE_API_VERSION = "2026-11-18.endive" as const;

export const STRIPE_PRICE_LOOKUP_KEY = {
  PRO_MONTHLY: "pro_monthly",
  PRO_YEARLY: "pro_yearly",
} as const;

export const SUBSCRIPTION_PRICING = {
  // $8.00
  PRO_MONTHLY: 800,
  // $80.00
  PRO_YEARLY: 8000,
} as const;
