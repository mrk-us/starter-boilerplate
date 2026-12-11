import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-process-env-passthrough";
const rule = createRuleHarness(RULE_NAME);

describe(RULE_NAME, () => {
  rule.valid(
    "allows an env built from named variables",
    `
      import { spawn } from "node:child_process";
      spawn("git", ["status"], {
        env: { HOME: process.env.HOME, PATH: process.env.PATH },
        extendEnv: false,
      });
    `
  );

  rule.invalid(
    "reports the whole process.env",
    `spawn("git", ["status"], { env: process.env });`
  );

  rule.invalid(
    "reports process.env spread into env",
    `spawn("git", ["status"], { env: { ...process.env, CI: "1" } });`
  );

  rule.invalid(
    "reports extendEnv",
    `ChildProcess.make("git", ["status"], { env: { CI: "1" }, extendEnv: true });`
  );
});
