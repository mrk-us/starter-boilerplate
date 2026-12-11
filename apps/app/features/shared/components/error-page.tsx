"use client";

import { Button } from "@repo/ui/components/button";

export const ErrorPage = ({ onRetry }: { onRetry: () => void }) => (
  <main className="mx-auto flex max-w-md flex-col items-center gap-4 p-6 text-center">
    <h1>Something went wrong</h1>
    <p>Please try again.</p>
    <Button onClick={onRetry}>Try again</Button>
  </main>
);
