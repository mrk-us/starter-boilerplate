import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-unsafe-dictionary-type";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid(
    "allows concrete dictionary value types and type-parameter constraints",
    `
      export type Headers = Record<string, string>;
      export type PickValues<T extends Record<string, unknown>> = keyof T;
    `
  );

  rule.invalid(
    "reports Record<string, unknown>",
    `export const bag: Record<string, unknown> = {};`
  );
});
