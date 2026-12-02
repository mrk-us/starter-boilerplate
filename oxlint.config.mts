import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";

export default defineConfig({
  env: core.env,
  extends: [core, react],
  // Installed agent skills are third-party files managed by skills-lock.json.
  ignorePatterns: [...core.ignorePatterns, ".agents/skills", ".claude/skills"],
});
