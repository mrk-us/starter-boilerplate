import { defineConfig } from "oxlint";

import root, { boundaryRelaxedRules } from "../oxlint.config.mts";

// units/app-tanstack imports this path, which is the root config once the unit
// becomes apps/app in a generated project.
export default defineConfig({
  env: root.env,
  extends: [root],
  ignorePatterns: root.ignorePatterns,
  overrides: [
    {
      // A command-line script, which reports to the terminal.
      files: ["compose.ts"],
      rules: { "no-console": "off" },
    },
    {
      files: [
        "compose.ts",
        "variants/app-next/convex/features/shared/providers/convex.tsx",
      ],
      rules: boundaryRelaxedRules,
    },
  ],
});
