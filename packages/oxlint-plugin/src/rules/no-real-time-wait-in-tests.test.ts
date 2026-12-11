import { describe, expect } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-real-time-wait-in-tests";
const rule = createRuleHarness(RULE_NAME, { filename: "fixture.test.ts" });

const expectTwoReports = (output: string) => {
  expect(output.match(/Real-clock wait in a test/gu)?.length).toBe(2);
};

describe(RULE_NAME, () => {
  rule.valid(
    "ignores timers inside strings and child-process script templates",
    `
      it("runs a script", () => {
        run("setTimeout(() => process.exit(0), 50)");
        run(\`await new Promise((resolve) => setTimeout(resolve, 10));\`);
      });
    `
  );

  rule.valid(
    "ignores bare setTimeout callbacks outside promise executors",
    `
      it("schedules work", () => {
        const handle = setTimeout(() => {}, 1000);
        clearTimeout(handle);
      });
    `
  );

  rule.invalid(
    "reports a promise-wrapped setTimeout",
    `
      it.each([1])("waits %s", async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    `
  );

  rule.invalid(
    "reports timers hidden in module-level helpers",
    `
      import { setTimeout as delay } from "node:timers/promises";

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const pause = () => delay(10);
    `,
    expectTwoReports
  );

  rule.invalid(
    "reports awaited timers/promises sleeps",
    `
      import * as NodeTimers from "node:timers/promises";
      import { setTimeout as sleep } from "node:timers/promises";

      it("waits", async () => {
        await NodeTimers.setTimeout(10);
        await sleep(10);
      });
    `,
    expectTwoReports
  );

  rule.invalid(
    "reports Bun's sleep",
    `
      import { sleep } from "bun";

      it("waits", async () => {
        await Bun.sleep(10);
        await sleep(10);
      });
    `,
    expectTwoReports
  );

  createRuleHarness(RULE_NAME).valid(
    "ignores non-test files",
    `export const wait = () => new Promise((resolve) => setTimeout(resolve, 10));`
  );
});
