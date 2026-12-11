import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-unknown-type-aliases";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid("allows domain type aliases", `export type UserId = string;`);

  rule.invalid(
    "reports a type alias concealing unknown",
    `export type Payload = unknown;`
  );
});
