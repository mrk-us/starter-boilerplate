import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...ultracite.ignorePatterns,
    // Installed agent skills are third-party files managed by skills-lock.json.
    ".agents/skills",
    ".claude/skills",
    // Convex, Next.js and TanStack Intent write managed blocks into AGENTS.md
    // files and rewrite them on update, so the files stay as the tools write them.
    "**/AGENTS.md",
  ],
});
