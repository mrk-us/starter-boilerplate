import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-to-throw-message";
const rule = createRuleHarness(RULE_NAME, { filename: "fixture.test.ts" });

describe(RULE_NAME, () => {
  rule.valid(
    "allows an error class, a code match or no argument",
    `
      import { expect } from "vitest";
      class NotFound extends Error {}
      expect(() => find()).toThrow(NotFound);
      expect(() => find()).toThrowError(NotFound);
      expect(() => find()).toThrow();
      await expect(load()).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    `
  );

  rule.invalid(
    "reports a message string",
    `expect(() => find()).toThrow("not found");`
  );

  rule.invalid(
    "reports a regex on a rejected promise",
    `await expect(load()).rejects.toThrowError(/not found/u);`
  );

  rule.invalid(
    "reports a template literal",
    `expect(() => find()).toThrow(\`\${name} not found\`);`
  );
});
