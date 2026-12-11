import { describe, expect } from "bun:test";

import { createRuleHarness } from "../test/rule-harness.ts";

const RULE_NAME = "repo/no-low-value-comments";
const rule = createRuleHarness(RULE_NAME);
const javascriptRule = createRuleHarness(RULE_NAME, {
  filename: "fixture.js",
});
const testFileRule = createRuleHarness(RULE_NAME, {
  filename: "fixture.test.ts",
});
const skipRule = createRuleHarness("repo/no-test-timeout-or-unreasoned-skip", {
  filename: "fixture.test.ts",
});

const QUARANTINED_SKIP = `
  import { it } from "vitest";

  // quarantine: #1234 flakes on Windows until the pty fix lands
  it.skip("pending", () => {});
`;
const QUARANTINED_SKIP_LATER_LINE = `
  import { it } from "vitest";

  // Flakes on Windows until the pty fix lands.
  // quarantine: #1235
  it.skip("pending", () => {});
`;
const QUARANTINED_SKIP_MID_LINE = `
  import { it } from "vitest";

  // Flaky on Windows; quarantine: #1236 until the pty fix lands.
  it.skip("pending", () => {});
`;
const QUARANTINED_SKIP_JSDOC = `
  import { it } from "vitest";

  /**
   * quarantine: #1237 flakes on Windows until the pty fix lands.
   */
  it.skip("pending", () => {});
`;

const expectMessage = (pattern: RegExp) => (output: string) => {
  expect(output).toMatch(pattern);
};

describe(RULE_NAME, () => {
  describe("directives", () => {
    rule.valid(
      "skips a long lint directive and the lines grouped with it",
      `
        // oxlint-disable no-console, node/no-process-env -- this script runs in plain Node and owns its timers.
        // It reads the lockfile before the server starts.
        // The server reads it again on every request.
        // A stale read only delays the next reload.
        // The watcher closes when the process exits.
        const value = 1;
      `
    );

    rule.valid(
      "skips lint and TypeScript directives whose text would otherwise be reported",
      `
        // oxlint-disable-next-line no-console -- reports to the terminal until #1234 adds a logger
        console.log("done");
        // @ts-expect-error the fixture passes a string until #1234 types it
        const count: number = "text";
        /* prettier-ignore -- the rows line up until #1234 */
        const matrix = [1,0,0,1];
      `
    );
  });

  describe("section dividers", () => {
    rule.valid(
      "allows a hyphen inside a sentence",
      `// Read-only - never written.`
    );

    rule.invalid(
      "reports a line of dashes",
      `
        // ----------
        const value = 1;
      `,
      expectMessage(/Drop the section divider/u)
    );

    rule.invalid(
      "reports a banner around a title",
      `
        /* ===== Helpers ===== */
        const value = 1;
      `
    );
  });

  describe("test step labels", () => {
    rule.valid(
      "allows a step that says what it sets up",
      `
        // Arrange a second write that fails.
        const value = 1;
      `
    );

    rule.valid("allows a label in a block comment", `/* Act */`);

    rule.invalid(
      "reports a bare step label",
      `
        // Arrange
        const value = 1;
      `,
      expectMessage(/Drop the test step label/u)
    );

    rule.invalid("reports a step label with a colon", `// then:`);
  });

  describe("task markers", () => {
    rule.valid(
      "allows a TODO with an issue number",
      `// TODO(#123): drop the shim.`
    );

    rule.valid(
      "allows a FIXME with an issue link",
      `// FIXME: https://github.com/owner/repo/issues/12 tracks the retry.`
    );

    rule.invalid(
      "reports a TODO without a link",
      `// TODO: drop the shim once the server ships.`,
      expectMessage(/Link the issue that tracks this/u)
    );

    rule.invalid(
      "reports a FIXME without a link",
      `/* FIXME handle retries */`
    );
  });

  describe("issue numbers", () => {
    rule.valid(
      "allows an issue in another repository",
      `// Works around vitejs/vite#12345 until the upstream fix ships.`
    );

    rule.valid(
      "allows a two-digit number",
      `// Step #12 of the import runs last.`
    );

    rule.valid(
      "allows a number inside a code span",
      "// The selector `#1234` targets the generated id."
    );

    rule.valid(
      "allows a regression marker",
      `// regression: #123 the first write used to drop the cursor.`
    );

    rule.valid(
      "allows a quarantine marker that continues on the next line",
      `
        // quarantine: #1234 flakes on Windows until the pty fix lands
        // and the terminal reports its size on start.
        const value = 1;
      `
    );

    testFileRule.valid(
      "allows the quarantine comment that no-test-timeout-or-unreasoned-skip asks for",
      QUARANTINED_SKIP
    );

    skipRule.valid(
      "no-test-timeout-or-unreasoned-skip accepts the same quarantine comment",
      QUARANTINED_SKIP
    );

    testFileRule.valid(
      "allows a quarantine marker on a later line of the comment",
      QUARANTINED_SKIP_LATER_LINE
    );

    skipRule.valid(
      "no-test-timeout-or-unreasoned-skip accepts a quarantine marker on a later line",
      QUARANTINED_SKIP_LATER_LINE
    );

    testFileRule.valid(
      "allows a quarantine marker in the middle of a line",
      QUARANTINED_SKIP_MID_LINE
    );

    skipRule.valid(
      "no-test-timeout-or-unreasoned-skip accepts a quarantine marker in the middle of a line",
      QUARANTINED_SKIP_MID_LINE
    );

    testFileRule.valid(
      "allows a quarantine marker in a JSDoc comment",
      QUARANTINED_SKIP_JSDOC
    );

    skipRule.valid(
      "no-test-timeout-or-unreasoned-skip accepts a quarantine marker in a JSDoc comment",
      QUARANTINED_SKIP_JSDOC
    );

    rule.invalid(
      "reports a bare issue number",
      `// Keeps the cursor after paste (#1234).`,
      expectMessage(/Drop the PR or issue number/u)
    );

    rule.invalid(
      "reports a bare issue number in a comment that also has a marker",
      `
        // quarantine: #1237 flakes on Windows until the pty fix lands
        // and the terminal reports its size, as #1238 explains.
        const value = 1;
      `,
      expectMessage(/Drop the PR or issue number/u)
    );
  });

  describe("JSDoc", () => {
    javascriptRule.valid(
      "allows JSDoc types in JavaScript",
      `
        /**
         * @param {string} id The record to load.
         */
        export const load = (id) => id;
      `
    );

    rule.valid(
      "allows a described tag in TypeScript",
      `
        /**
         * @param id The record to load.
         * @returns The record, or undefined when it was deleted.
         */
        export const load = (id: string) => id;
      `
    );

    rule.invalid(
      "reports a JSDoc type in TypeScript",
      `
        /**
         * @param {string} id The record to load.
         */
        export const load = (id: string) => id;
      `,
      expectMessage(/Drop the JSDoc type/u)
    );

    rule.invalid(
      "reports an empty param tag",
      `
        /**
         * Loads the record.
         * @param id
         */
        export const load = (id: string) => id;
      `,
      expectMessage(/Drop the JSDoc tag that has no description/u)
    );

    rule.invalid(
      "reports an empty returns tag",
      `
        /**
         * Loads the record.
         * @returns
         */
        export const load = (id: string) => id;
      `
    );

    rule.valid(
      "allows @public alone, even above a name that holds the word",
      `/** @public */\nexport const publicValue = 1;`
    );
  });

  describe("commented-out code", () => {
    rule.valid(
      "allows prose that names a call",
      `// Call flush() before close so pending writes land.`
    );

    rule.valid(
      "allows code in a block comment",
      `/* const legacy = load(); */`
    );

    rule.invalid(
      "reports commented-out statements",
      `
        // const legacy = load();
        // if (legacy) {
        // }
      `,
      expectMessage(/Delete commented-out code/u)
    );
  });

  describe("comments that repeat the next name", () => {
    rule.valid(
      "allows a comment that says why",
      `
        // Retries stop after the first auth failure.
        const maxRetries = 3;
      `
    );

    rule.valid(
      "allows a short comment above a statement that declares nothing",
      `
        // The user name
        load();
      `
    );

    rule.invalid(
      "reports a comment that repeats a const name",
      `
        // The user name
        const userName = "Ada";
      `,
      expectMessage(/it only repeats the name below it/u)
    );

    rule.invalid(
      "reports a JSDoc that repeats a function name",
      `
        /** Creates the sessions. */
        export function createSession() {}
      `
    );

    rule.valid(
      "allows a comment of more than six words that all appear in the name",
      `
        // Max retry count per user session window
        const maxRetryCountPerUserSessionWindow = 3;
      `
    );
  });

  describe("length", () => {
    rule.valid(
      "allows four lines",
      `
        // The server closes idle sockets after 30 seconds.
        // The client pings every 20 seconds to stay under that.
        // A missed ping reconnects once before it reports an error.
        // Reconnects reuse the session token.
        const pingMs = 20_000;
      `
    );

    rule.invalid(
      "reports five line comments",
      `
        // The server closes idle sockets after 30 seconds.
        // The client pings every 20 seconds to stay under that.
        // A missed ping reconnects once before it reports an error.
        // Reconnects reuse the session token.
        // The token expires after a day.
        const pingMs = 20_000;
      `,
      expectMessage(/Cut this to 4 lines or fewer/u)
    );

    rule.valid(
      "ignores blank comment lines in the count",
      `
        // The server closes idle sockets after 30 seconds.
        //
        // The client pings every 20 seconds to stay under that.
        //
        // Reconnects reuse the session token.
        const pingMs = 20_000;
      `
    );

    rule.invalid(
      "reports a five-line block comment",
      `
        /**
         * The server closes idle sockets after 30 seconds.
         * The client pings every 20 seconds to stay under that.
         * A missed ping reconnects once before it reports an error.
         * Reconnects reuse the session token.
         * The token expires after a day.
         */
        const pingMs = 20_000;
      `
    );

    rule.valid(
      "allows a license notice of any length",
      `
        // Ported from another project.
        //
        // MIT License
        //
        // Copyright (c) 2026 Example Inc.
        //
        // Permission is hereby granted, free of charge, to any person obtaining a copy
        // of this software and associated documentation files (the "Software"), to deal
        // in the Software without restriction.

        /*! A bundled library notice that runs
         * over many lines
         * and keeps its
         * original
         * wording. */
        const value = 1;
      `
    );

    rule.valid(
      "counts lines at different indents as separate comments",
      `
        // The server closes idle sockets after 30 seconds.
        // The client pings every 20 seconds to stay under that.
        // A missed ping reconnects once before it reports an error.
          // Reconnects reuse the session token.
          // The token expires after a day.
        const pingMs = 20_000;
      `
    );

    rule.valid(
      "counts block comments and the line comments beside them as separate comments",
      `
        /* The server closes idle sockets after 30 seconds. */
        // The client pings every 20 seconds to stay under that.
        // A missed ping reconnects once before it reports an error.
        // Reconnects reuse the session token.
        // The token expires after a day.
        /* Sessions end at midnight. */
        const pingMs = 20_000;
      `
    );

    rule.valid(
      "counts comments split by a blank line as separate comments",
      `
        // The server closes idle sockets after 30 seconds.
        // The client pings every 20 seconds to stay under that.
        // A missed ping reconnects once before it reports an error.

        // Reconnects reuse the session token.
        // The token expires after a day.
        const pingMs = 20_000;
      `
    );
  });
});
