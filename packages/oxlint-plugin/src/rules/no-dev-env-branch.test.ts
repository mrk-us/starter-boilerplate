import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-dev-env-branch";
const rule = createRuleHarness(RULE_NAME, { filename: "src/service.ts" });

describe(RULE_NAME, () => {
  rule.valid(
    "allows development-only configuration selection",
    `
      export const logLevel = () => {
        if (process.env.NODE_ENV === "development") {
          return "debug";
        }
        return "info";
      };
    `
  );

  rule.invalid(
    "reports returning fake data in development",
    `
      export const loadUser = async () => {
        if (process.env.NODE_ENV === "development") {
          return { id: "dev-user" };
        }
        return await fetch("/api/user");
      };
    `
  );
});
