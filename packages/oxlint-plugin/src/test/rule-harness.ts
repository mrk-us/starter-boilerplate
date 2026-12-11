import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";

const pluginPath = fileURLToPath(new URL("../index.ts", import.meta.url));
const oxlintBin = path.join(
  path.dirname(fileURLToPath(import.meta.resolve("oxlint/package.json"))),
  "bin",
  "oxlint"
);

interface LintResult {
  exitCode: number;
  output: string;
}

interface RuleHarnessOptions {
  /** The fixture's path in its temporary directory, which rules scoped to test files read. */
  filename?: string;
  /** Options passed to the rule after its severity. */
  ruleOptions?: unknown[];
}

/**
 * Lints each fixture with only `ruleName` enabled, in a temporary directory
 * outside the repository so its configs don't apply.
 */
export const createRuleHarness = (
  ruleName: string,
  { filename = "fixture.ts", ruleOptions = [] }: RuleHarnessOptions = {}
) => {
  const [pluginName, shortRuleName] = ruleName.split("/");
  const diagnosticPattern = new RegExp(
    `${pluginName}\\(${shortRuleName}\\)`,
    "u"
  );

  const lint = async (source: string): Promise<LintResult> => {
    const fixtureDir = await mkdtemp(path.join(tmpdir(), "repo-oxlint-"));
    try {
      const configPath = path.join(fixtureDir, ".oxlintrc.json");
      const sourcePath = path.join(fixtureDir, filename);
      await writeFile(
        configPath,
        JSON.stringify({
          jsPlugins: [pluginPath],
          rules: { [ruleName]: ["error", ...ruleOptions] },
        })
      );
      await mkdir(path.dirname(sourcePath), { recursive: true });
      await writeFile(sourcePath, source);
      const child = spawn(oxlintBin, ["--config", configPath, sourcePath], {
        cwd: fixtureDir,
      });
      const [stdout, stderr] = await Promise.all([
        text(child.stdout),
        text(child.stderr),
        once(child, "close"),
      ]);
      // A null exit code means a signal ended oxlint, which counts as a failure.
      const exitCode = child.exitCode ?? 1;
      return { exitCode, output: `${stdout}${stderr}` };
    } finally {
      await rm(fixtureDir, { force: true, recursive: true });
    }
  };

  return {
    invalid: (
      name: string,
      source: string,
      assertion?: (output: string) => void
    ) => {
      test(name, async () => {
        const { exitCode, output } = await lint(source);
        expect(exitCode).not.toBe(0);
        expect(output).toMatch(diagnosticPattern);
        assertion?.(output);
      });
    },
    valid: (name: string, source: string) => {
      test(name, async () => {
        const { exitCode, output } = await lint(source);
        expect(output).not.toMatch(diagnosticPattern);
        expect(exitCode).toBe(0);
      });
    },
  };
};
