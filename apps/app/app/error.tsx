"use client";

import { ErrorPage } from "@/features/shared/components/error-page";

export default function AppError() {
  // `reset` re-renders only on the client, so it cannot recover a failed
  // server render
  return <ErrorPage onRetry={() => window.location.reload()} />;
}
