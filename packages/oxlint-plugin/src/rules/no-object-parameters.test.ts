import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-object-parameters";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid(
    "allows named object parameters",
    `export const open = (options: { readonly path: string }) => options.path;`
  );

  rule.invalid(
    "reports bare object parameters",
    `export const inspect = (value: object) => value;`
  );
});
