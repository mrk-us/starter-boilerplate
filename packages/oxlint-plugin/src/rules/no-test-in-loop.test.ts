import { describe, expect } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const rule = createRuleHarness("repo/no-test-in-loop", {
  filename: "fixture.test.ts",
});

describe("repo/no-test-in-loop", () => {
  rule.valid(
    "allows it.each",
    `
      import { it } from "vitest";

      it.each([1, 2])("handles %s", (value) => {});
    `
  );

  rule.valid(
    "allows loops inside a test body",
    `
      import { it } from "vitest";

      it("checks every value", () => {
        for (const value of [1, 2]) {
          if (value < 0) throw new Error("negative");
        }
      });
    `
  );

  rule.valid(
    "ignores node:test files, which have no .each",
    `
      import { test } from "node:test";

      for (const value of [1, 2]) {
        test(\`handles \${value}\`, () => {});
      }
    `
  );

  rule.invalid(
    "reports it inside a for...of loop",
    `
      import { it } from "vitest";

      for (const value of [1, 2]) {
        it(\`handles \${value}\`, () => {});
      }
    `,
    (output) => {
      expect(output).toMatch(/Use it\.each\(cases\)/u);
    }
  );

  rule.invalid(
    "reports an it.each table declared inside a loop",
    `
      import { it } from "vitest";

      for (const mode of ["a", "b"]) {
        it.each([1, 2])(\`\${mode} %s\`, () => {});
      }
    `,
    (output) => {
      expect(output).toMatch(/Use it\.each\(cases\)/u);
      expect(output.match(/no-test-in-loop/gu)?.length).toBe(1);
    }
  );

  rule.invalid(
    "reports test inside a for...in loop",
    `
      import { test } from "vitest";

      for (const key in { a: 1 }) {
        test(key, () => {});
      }
    `
  );

  rule.invalid(
    "reports a describe inside a loop once, not the tests inside it",
    `
      import { describe, it } from "vitest";

      for (const bundle of ["a.js", "b.js"]) {
        describe(bundle, () => {
          it("first", () => {});
          it("second", () => {});
        });
      }
    `,
    (output) => {
      expect(output).toMatch(/Use describe\.each\(cases\)/u);
      expect(output.match(/no-test-in-loop/gu)?.length).toBe(1);
    }
  );
});

const productionRule = createRuleHarness("repo/no-test-in-loop");

productionRule.valid(
  "ignores non-test files",
  `
    const it = (_name: string) => {};
    for (const value of ["a"]) it(value);
  `
);
