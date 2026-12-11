import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-polling-loop-in-tests";
const rule = createRuleHarness(RULE_NAME, { filename: "fixture.test.ts" });

describe(RULE_NAME, () => {
  rule.valid(
    "allows a fixed-count flush followed by unrelated error handling",
    `
      it("flushes", async () => {
        for (let i = 0; i < 3; i++) await Promise.resolve();
        if (!ready()) throw new Error("not ready");
      });
    `
  );

  rule.valid(
    "allows a fixed-count while flush",
    `
      const flush = async () => {
        let i = 0;
        while (i < 3) {
          await Promise.resolve();
          i++;
        }
      };
    `
  );

  rule.valid(
    "allows a fixed-count do-while flush against a named bound",
    `
      const flush = async (turns: number) => {
        let i = 0;
        do {
          await Promise.resolve();
          i += 1;
        } while (i < turns);
      };
    `
  );

  rule.valid(
    "allows a loop that awaits the next event",
    `
      const until = async (events: EventQueue) => {
        while (true) {
          const event = await events.take();
          if (event > 2) return event;
        }
      };
    `
  );

  rule.valid(
    "ignores waits inside nested callbacks",
    `
      const run = (items: readonly number[], done: () => boolean) => {
        for (let i = 0; i < items.length; i++) {
          if (done()) return;
          start(async () => {
            await Promise.resolve();
          });
        }
      };
    `
  );

  rule.invalid(
    "reports a budgeted poll that throws after the loop",
    `
      const awaitUntil = async (predicate: () => boolean) => {
        for (let attempt = 0; attempt < 5000; attempt++) {
          if (predicate()) return;
          await Promise.resolve();
        }
        throw new Error("Timed out");
      };
    `
  );

  rule.invalid(
    "reports a while loop bounded by a length predicate",
    `
      const wait = async (events: number[]) => {
        while (events.length < 1) await Promise.resolve();
      };
    `
  );

  rule.invalid(
    "reports a comparison against an identifier the loop never advances",
    `
      const wait = async (state: { count: number }) => {
        let seen = state.count;
        while (seen < 3) {
          await Promise.resolve();
          seen = state.count;
        }
      };
    `
  );

  rule.invalid(
    "reports a microtask poll keyed on the loop condition",
    `
      const settle = async (until: () => boolean) => {
        for (let attempt = 0; attempt < 30 && !until(); attempt++) {
          await Promise.resolve();
        }
      };
    `
  );

  rule.invalid(
    "reports an awaited setTimeout poll",
    `
      const waitFor = async (done: () => boolean) => {
        do {
          await new Promise((resolve) => setTimeout(resolve, 10));
        } while (!done());
      };
    `
  );

  rule.invalid(
    "reports an awaited Promise.resolve poll that breaks",
    `
      const waitFor = async (done: () => boolean) => {
        while (true) {
          if (done()) break;
          await Promise.resolve();
        }
      };
    `
  );

  createRuleHarness(RULE_NAME).valid(
    "ignores non-test files",
    `
      const waitFor = async (done: () => boolean) => {
        while (!done()) await Promise.resolve();
      };
    `
  );
});
