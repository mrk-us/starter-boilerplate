import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-unknown-returns";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid(
    "allows concrete returns and generic constraints",
    `
      export const load = async (): Promise<string> => "ok";
      export type RequestOf<M extends (...args: never) => Promise<unknown>> = ReturnType<M>;
      export type IsFn<T> = T extends (...args: never[]) => unknown ? true : false;
    `
  );

  rule.invalid(
    "reports an explicit unknown return type",
    `export const read = (): unknown => null;`
  );

  rule.invalid(
    "reports a Promise<unknown> return type",
    `export const readAsync = async (): Promise<unknown> => null;`
  );
});
