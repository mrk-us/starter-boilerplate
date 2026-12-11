import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-test-code-in-prod";
const prodRule = createRuleHarness(RULE_NAME, { filename: "src/service.ts" });
const testRule = createRuleHarness(RULE_NAME, {
  filename: "src/service.test.ts",
});

describe(RULE_NAME, () => {
  prodRule.valid(
    "allows normal production imports and exports",
    `
      import { helper } from "./helper";
      export const run = () => helper();
    `
  );

  testRule.valid(
    "allows test files to import testkits and export fakes",
    `
      import { FakeBridge } from "./test/fake-desktop";
      export class FakeClient {}
      export const bridge = new FakeBridge();
    `
  );

  prodRule.invalid(
    "reports importing a testkit module from production source",
    `import { FakePersistence } from "./fake-persistence.testkit";`
  );

  prodRule.invalid(
    "reports exporting a test double from production source",
    `export class FakeSpawner {}`
  );
});
