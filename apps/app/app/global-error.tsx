"use client";

import "@repo/ui/globals.css";
import ErrorPage from "./error";

export default function GlobalError() {
  return (
    <html lang="en">
      {/* The app font comes from the root layout, which this page replaces */}
      <body style={{ fontFamily: "system-ui, sans-serif" }}>
        <ErrorPage />
      </body>
    </html>
  );
}
