import { defineConfig } from "oxlint";
import next from "ultracite/oxlint/next";

import root, {
  rawInputExempt,
  boundaryRelaxedRules,
} from "../../oxlint.config.mts";

// Oxlint lints each file with its nearest config alone, so this extends the
// root config and repeats the properties that extends doesn't carry over.
export default defineConfig({
  env: root.env,
  extends: [root, next],
  ignorePatterns: root.ignorePatterns,
  overrides: [
    {
      files: [
        ...rawInputExempt,
        "app/callback/route.ts",
        "features/auth/server/actions.ts",
        "features/shared/providers/convex.tsx",
      ],
      rules: boundaryRelaxedRules,
    },
  ],
});
