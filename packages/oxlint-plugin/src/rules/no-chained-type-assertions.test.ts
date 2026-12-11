import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-chained-type-assertions";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid(
    "allows single assertions and const assertions",
    `
      const a = { ok: true } as const;
      const b = (a as const) as const;
      const c = value as string;
    `
  );

  rule.invalid(
    "reports double as assertions",
    `const bad = value as unknown as string;`
  );

  rule.invalid(
    "reports parenthesized chained assertions",
    `const bad = (value as unknown) as string;`
  );
});
