import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-widen-then-assert";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid(
    "allows asserting genuinely unknown boundary input",
    `
      const parse = (raw: unknown) => raw as { id: string };
    `
  );

  rule.invalid(
    "reports widening a known value to unknown and asserting it back",
    `
      const run = () => {
        const widened: unknown = { id: "1" };
        return widened as { id: string };
      };
    `
  );
});
