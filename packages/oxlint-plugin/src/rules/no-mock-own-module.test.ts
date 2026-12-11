import { describe } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-mock-own-module";
const rule = createRuleHarness(RULE_NAME, { filename: "fixture.test.ts" });

describe(RULE_NAME, () => {
  rule.valid(
    "allows mocking outside systems and packages",
    `
      import { vi } from "vitest";
      vi.mock("electron", () => ({}));
      vi.mock(import("node:fs"), { spy: true });
      vi.doMock(import("@tanstack/react-router"), () => ({}));
      vi.mock("y-indexeddb");
    `
  );

  rule.invalid(
    "reports a relative path",
    `vi.mock("./export-node", () => ({}));`
  );

  rule.invalid(
    "reports a parent path inside import()",
    `vi.doMock(import("../document/files"), () => ({}));`
  );

  rule.invalid(
    "reports the app alias",
    `vi.mock(import("@/features/auth/hooks"), () => ({}));`
  );

  rule.invalid(
    "reports Bun's mock.module",
    `mock.module("./stripe", () => ({}));`
  );

  rule.invalid(
    "reports a workspace package",
    `vi.mock("@repo/shared/canvas/bridge");`
  );
});
