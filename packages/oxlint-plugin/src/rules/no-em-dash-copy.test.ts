import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-em-dash-copy";
const rule = createRuleHarness(RULE_NAME, {
  filename: "apps/app/src/components/example.tsx",
});

describe(RULE_NAME, () => {
  rule.valid(
    "allows em dashes in comments and regex literals",
    `
      // Parses titles like "Issue — Browser".
      const title = /^ [–—-] \\S/u;
    `
  );

  rule.valid(
    "allows hyphens and en dashes",
    `const label = "Refresh failed - retry 1–2";`
  );

  rule.invalid(
    "reports a string literal",
    `const label = "Refresh failed — retry";`
  );

  rule.invalid(
    "reports a template literal",
    `const label = \`\${name} — \${kind}\`;`
  );

  rule.invalid(
    "reports JSX text",
    `const node = <p>Run a prompt — on an interval</p>;`
  );
});
