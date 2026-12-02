import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";
import tanstack from "ultracite/oxlint/tanstack";

// This file becomes apps/app/oxlint.config.ts in generated projects, so it
// repeats the root presets instead of importing the root config by a relative
// path that differs between the two locations. Oxlint lints each file with its
// nearest config alone.
export default defineConfig({
  env: core.env,
  extends: [core, react, tanstack],
  ignorePatterns: core.ignorePatterns,
});
