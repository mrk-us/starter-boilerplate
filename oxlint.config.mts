import { withBaseline } from "outtrue";
import outtrue from "outtrue/configs/recommended.json" with { type: "json" };
import { defineConfig } from "oxlint";
import type { OxlintConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";

import outtrueBaseline from "./lint/outtrue-baseline.json" with { type: "json" };

type Rules = NonNullable<OxlintConfig["rules"]>;

interface ImportBoundary {
  /** Whole package specifiers, such as "desktop". */
  names: string[];
  /** Specifier globs, matched like .gitignore lines. */
  globs: string[];
  message: string;
  /** Let `import type` through, since types never reach the bundle. */
  allowTypeImports?: boolean;
}

// Oxlint matches a glob without a slash, such as "desktop", against every
// path segment, so it would also reject "@repo/shared/desktop". Bare package
// names go in `paths`, which matches whole specifiers only.
const restrictImports = ({
  allowTypeImports,
  globs,
  message,
  names,
}: ImportBoundary): Rules => ({
  "no-restricted-imports": [
    "error",
    {
      paths: names.map((name) => ({ allowTypeImports, message, name })),
      patterns: [{ allowTypeImports, group: globs, message }],
    },
  ],
});

// Tests, scripts and tool configs read the environment and raw JSON directly.
export const rawInputExempt = [
  "**/*.{test,spec,testkit}.{ts,tsx}",
  "**/{test,tests,testkit,fixtures}/**",
  "**/scripts/**",
  "**/*.config.{ts,mts,js,mjs}",
];

// The files that read process.env or JSON.parse raw text and parse it into
// typed values for the code behind them. apps/app lists its own.
const boundaryFiles = [
  "apps/desktop/src/main.ts",
  "packages/backend/convex/env.ts",
  "packages/shared/src/utils/parse-errors.ts",
];

export const boundaryRelaxedRules: Rules = {
  "no-restricted-properties": "off",
  "node/no-process-env": "off",
  "repo/no-unknown-returns": "off",
  "repo/no-unsafe-dictionary-type": "off",
};

const config = defineConfig({
  env: core.env,
  extends: [core, react, outtrue],
  // Installed agent skills are third-party files managed by skills-lock.json.
  ignorePatterns: [...core.ignorePatterns, ".agents/skills", ".claude/skills"],
  // Package names, because the nested configs that extend this one reject
  // relative plugin paths. They inherit the plugins and their rules.
  jsPlugins: [
    "@mrk-us/oxlint-plugin",
    "eslint-plugin-regexp",
    { name: "ai-guard", specifier: "eslint-plugin-ai-guard" },
  ],
  // Oxlint reads options only from the root config, and they apply to files
  // linted with the nested configs too.
  options: {
    reportUnusedDisableDirectives: "error",
  },
  overrides: [
    {
      files: [...rawInputExempt, ...boundaryFiles],
      rules: boundaryRelaxedRules,
    },
    {
      files: rawInputExempt,
      rules: {
        "ai-guard/no-placeholder-implementation": "off",
        "ai-guard/no-silent-fallback": "off",
        "ai-guard/no-test-env-branch": "off",
      },
    },
    {
      files: ["**/scripts/**"],
      rules: { "no-console": "off" },
    },
    {
      files: ["**/*.{test,spec,testkit}.{ts,tsx}", "**/testkit/**"],
      rules: {
        "ai-guard/no-tautological-assertion": "error",
        "repo/no-em-dash-copy": "off",
      },
    },
    {
      // Backend code logs through convex/log.ts, which keeps SDK secrets out.
      files: ["packages/backend/convex/**"],
      excludeFiles: ["packages/backend/convex/log.ts"],
      rules: { "no-console": "error" },
    },
    {
      // packages/shared holds the contract between the Electron main process
      // (apps/desktop) and the browser app (apps/app).
      files: ["packages/shared/**"],
      rules: restrictImports({
        globs: [
          "node:*",
          "node:*/**",
          "react-dom/**",
          "@repo/*",
          "@repo/*/**",
          "app/**",
          "desktop/**",
          "**/apps/**",
        ],
        message:
          "packages/shared is loaded by both the Electron main process and the browser app: keep it free of runtime-specific, UI and app imports.",
        names: ["electron", "bun", "react", "react-dom", "app", "desktop"],
      }),
    },
    {
      files: ["apps/desktop/**"],
      rules: restrictImports({
        globs: [
          "app/**",
          "**/apps/app/**",
          "**/apps/web/**",
          "**/packages/shared/**",
        ],
        message:
          "The desktop app reaches the browser app only through the contracts in @repo/shared, imported by its package exports.",
        names: ["app"],
      }),
    },
    {
      files: ["packages/backend/convex/**"],
      excludeFiles: [
        "packages/backend/convex/auth/workos.ts",
        "packages/backend/convex/billing/stripe.ts",
      ],
      rules: restrictImports({
        allowTypeImports: true,
        globs: ["stripe/**", "@workos-inc/node/**", "resend/**"],
        message: "Use stripeApi or workosApi for provider calls.",
        names: ["stripe", "@workos-inc/node", "resend"],
      }),
    },
  ],
  rules: {
    "ai-guard/no-placeholder-implementation": "error",
    "ai-guard/no-silent-fallback": "error",
    "ai-guard/no-test-env-branch": "error",
    // Polls, retries and queues await one step after another on purpose: each
    // step waits for the one before it.
    "no-await-in-loop": "off",
    "no-console": ["error", { allow: ["warn", "error"] }],
    "no-restricted-properties": [
      "error",
      {
        message:
          "Parse external text in a boundary file listed in oxlint.config.mts, check its shape there, and pass typed values on.",
        object: "JSON",
        property: "parse",
      },
    ],
    "node/no-process-env": "error",
    // A regex a crafted input can make backtrack for polynomial or exponential
    // time. Its sibling no-super-linear-move flags almost every unanchored
    // quantifier, so it stays off.
    "regexp/no-super-linear-backtracking": "error",
    "repo/no-chained-type-assertions": "error",
    "repo/no-dev-env-branch": "error",
    // Copy that users read uses a period, comma, colon or parentheses instead.
    "repo/no-em-dash-copy": "error",
    "repo/no-low-value-comments": "error",
    "repo/no-mock-own-module": "error",
    "repo/no-object-parameters": "error",
    "repo/no-polling-loop-in-tests": "error",
    "repo/no-process-env-passthrough": "error",
    "repo/no-real-time-wait-in-tests": "error",
    "repo/no-test-code-in-prod": "error",
    "repo/no-test-in-loop": "error",
    "repo/no-test-timeout-or-unreasoned-skip": "error",
    "repo/no-to-throw-message": "error",
    "repo/no-unknown-returns": "error",
    "repo/no-unknown-type-aliases": "error",
    "repo/no-unsafe-dictionary-type": "error",
    "repo/no-wall-clock-in-tests": "error",
    "repo/no-widen-then-assert": "error",
    "repo/require-suppression-reason": "error",
  },
});

export default withBaseline(config, outtrueBaseline);
