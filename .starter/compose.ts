import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { Glob, spawn } from "bun";

export type Framework = "next" | "tanstack";

export interface Selection {
  app: boolean;
  auth: boolean;
  database: boolean;
  electron: boolean;
  framework: Framework | null;
  marketing: boolean;
  payments: boolean;
}

export interface ResolvedSelection extends Selection {
  id: string;
  units: string[];
}

export interface MaterializeOptions {
  destination?: string;
  initializeGit?: boolean;
  oxfmtBin?: string;
  oxfmtConfig?: string;
  selection: Selection;
}

export interface MaterializedProject {
  destination: string;
  selection: ResolvedSelection;
  workspaces: string[];
}

interface UnitDefinition {
  conflicts?: string[];
  output?: boolean;
  requires?: string[];
  requiresAny?: string[];
}

interface OwnershipRule {
  framework?: Framework;
  include: string[];
  unit: string;
}

interface VariantCase {
  source: string | null;
  when: Partial<Selection>;
}

interface VariantDefinition {
  cases: VariantCase[];
  default?: string | null;
  path: string;
}

interface Manifest {
  environment: {
    app: {
      auth: Record<Framework, string[]>;
      convex: Record<Framework, string[]>;
    };
    backend: {
      auth: string[];
      convex: string[];
      stripe: string[];
    };
  };
  ownership: OwnershipRule[];
  packageDependencies: Record<string, Record<string, string>>;
  preset: string;
  provisioning: {
    appUrl: string;
    stripe: {
      apiVersion: string;
      currency: string;
      events: string[];
      prices: {
        interval: "month" | "year";
        lookupKey: string;
        unitAmount: number;
      }[];
      webhookPath: string;
    };
    workos: {
      events: string[];
      webhookPath: string;
    };
  };
  rootScripts: Record<string, string[]>;
  schemaVersion: number;
  units: Record<string, UnitDefinition>;
  validation: {
    allSelections: number;
  };
  variants: VariantDefinition[];
}

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: { node?: string };
  name?: string;
  packageManager?: string;
  scripts?: Record<string, string>;
  workspaces?: string[];
  [key: string]: unknown;
}

interface TurboConfig {
  tasks?: Record<string, unknown>;
  [key: string]: unknown;
}

const REPOSITORY_ROOT = nodePath.resolve(import.meta.dir, "..");
const MANIFEST_PATH = nodePath.join(import.meta.dir, "manifest.json");
const TANSTACK_SOURCE_PREFIX = ".starter/units/app-tanstack/";
const APP_OUTPUT_PREFIX = "apps/app/";
const PACKAGE_SECTIONS = ["dependencies", "devDependencies"] as const;
// Both blocks are copied verbatim from the starter's AGENTS.md, which is where
// `convex ai-files` and `ultracite init` write them.
const CONVEX_BLOCK_PATTERN =
  /<!-- convex-ai-start -->[\s\S]*?<!-- convex-ai-end -->/u;
const ULTRACITE_BLOCK_PATTERN = /^# Ultracite Code Standards$[\s\S]*/mu;

const manifest = JSON.parse(await readFile(MANIFEST_PATH, "utf-8")) as Manifest;

const commandOutput = async (
  command: string[],
  cwd: string
): Promise<string> => {
  const subprocess = spawn(command, {
    cwd,
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    subprocess.exited,
    new Response(subprocess.stdout).text(),
    new Response(subprocess.stderr).text(),
  ]);

  if (exitCode !== 0) {
    const message = stderr.trim() || stdout.trim() || "unknown error";
    throw new Error(`${command.join(" ")} failed: ${message}`);
  }

  return stdout;
};

const pathExists = async (path: string): Promise<boolean> => {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
};

const prepareDestination = async (destination: string): Promise<void> => {
  if (await pathExists(destination)) {
    const entries = await readdir(destination);
    if (entries.length > 0) {
      throw new Error(`Destination is not empty: ${destination}`);
    }
    return;
  }

  await mkdir(destination, { recursive: true });
};

const copyPath = async (source: string, destination: string): Promise<void> => {
  const sourceStats = await lstat(source);
  await mkdir(nodePath.dirname(destination), { recursive: true });

  if (sourceStats.isSymbolicLink()) {
    await symlink(await readlink(source), destination);
    return;
  }

  await copyFile(source, destination);
  await chmod(destination, sourceStats.mode);
};

const writeText = async (path: string, contents: string): Promise<void> => {
  await mkdir(nodePath.dirname(path), { recursive: true });
  await writeFile(path, contents, "utf-8");
};

const readJson = async <Value>(path: string): Promise<Value> =>
  JSON.parse(await readFile(path, "utf-8")) as Value;

const writeJson = async (path: string, value: unknown): Promise<void> => {
  await writeText(path, `${JSON.stringify(value, null, 2)}\n`);
};

const capabilityName = (selection: Selection): string => {
  if (selection.payments) {
    return "stripe";
  }
  if (selection.auth) {
    return "auth";
  }
  if (selection.database) {
    return "convex";
  }
  return "plain";
};

export const selectionId = (selection: Selection): string => {
  if (!selection.app) {
    return "marketing-only";
  }

  const parts = [selection.framework, capabilityName(selection)];
  if (selection.marketing) {
    parts.push("marketing");
  }
  if (selection.electron) {
    parts.push("electron");
  }
  return parts.join("-");
};

const validateSelection = (selection: Selection): void => {
  if (!(selection.app || selection.marketing)) {
    throw new Error("Select at least one app.");
  }
  if (selection.app !== (selection.framework !== null)) {
    throw new Error("Framework is required exactly when app is selected.");
  }
  if (!selection.app && (selection.auth || selection.database)) {
    throw new Error("Auth and database require app.");
  }
  if (selection.auth && !selection.database) {
    throw new Error("WorkOS requires Convex.");
  }
  if (selection.payments && !selection.auth) {
    throw new Error("Stripe requires WorkOS authentication.");
  }
  if (selection.payments && !selection.database) {
    throw new Error("Stripe requires Convex.");
  }
  if (selection.electron && !selection.app) {
    throw new Error("Electron requires app.");
  }
};

const validateUnitGraph = (selectedUnits: Set<string>): void => {
  for (const unit of selectedUnits) {
    const definition = manifest.units[unit];
    if (!definition) {
      throw new Error(`Unknown unit: ${unit}`);
    }

    for (const requiredUnit of definition.requires ?? []) {
      if (!selectedUnits.has(requiredUnit)) {
        throw new Error(`${unit} requires ${requiredUnit}.`);
      }
    }

    if (
      definition.requiresAny &&
      !definition.requiresAny.some((requiredUnit) =>
        selectedUnits.has(requiredUnit)
      )
    ) {
      throw new Error(
        `${unit} requires one of ${definition.requiresAny.join(", ")}.`
      );
    }

    for (const conflictingUnit of definition.conflicts ?? []) {
      if (selectedUnits.has(conflictingUnit)) {
        throw new Error(`${unit} conflicts with ${conflictingUnit}.`);
      }
    }
  }
};

export const resolveSelection = (input: Selection): ResolvedSelection => {
  const selection = { ...input };
  validateSelection(selection);

  const selectedUnits = new Set<string>(["base"]);
  if (selection.marketing) {
    selectedUnits.add("marketing");
  }
  if (selection.app && selection.framework) {
    selectedUnits.add(`app-${selection.framework}`);
  }
  if (selection.database) {
    selectedUnits.add("convex");
  }
  if (selection.auth && selection.framework) {
    selectedUnits.add("auth");
    selectedUnits.add(`auth-${selection.framework}`);
  }
  if (selection.payments) {
    selectedUnits.add("stripe");
  }
  if (selection.electron) {
    selectedUnits.add("electron");
  }

  validateUnitGraph(selectedUnits);

  return {
    ...selection,
    id: selectionId(selection),
    units: [...selectedUnits],
  };
};

export const allValidSelections = (): ResolvedSelection[] => {
  const selections: Selection[] = [
    {
      app: false,
      auth: false,
      database: false,
      electron: false,
      framework: null,
      marketing: true,
      payments: false,
    },
  ];
  const capabilityStates = [
    { auth: false, database: false, payments: false },
    { auth: false, database: true, payments: false },
    { auth: true, database: true, payments: false },
    { auth: true, database: true, payments: true },
  ];

  for (const framework of ["next", "tanstack"] as const) {
    for (const capabilities of capabilityStates) {
      for (const marketing of [false, true]) {
        for (const electron of [false, true]) {
          selections.push({
            app: true,
            electron,
            framework,
            marketing,
            ...capabilities,
          });
        }
      }
    }
  }

  const resolved = selections.map(resolveSelection);
  if (resolved.length !== manifest.validation.allSelections) {
    throw new Error(
      `Manifest expects ${manifest.validation.allSelections} selections, resolved ${resolved.length}.`
    );
  }
  return resolved;
};

const matchesGlob = (path: string, pattern: string): boolean =>
  new Glob(pattern).match(path);

export const ownerForPath = (path: string, framework: Framework): string => {
  for (const rule of manifest.ownership) {
    if (rule.framework && rule.framework !== framework) {
      continue;
    }
    if (rule.include.some((pattern) => matchesGlob(path, pattern))) {
      return rule.unit;
    }
  }

  throw new Error(`No manifest owner for ${path}.`);
};

export const sourceInventory = async (): Promise<string[]> => {
  const output = await commandOutput(
    ["git", "ls-files", "--cached", "-z"],
    REPOSITORY_ROOT
  );
  const paths = output.split("\0").filter(Boolean);
  const existingPaths = await Promise.all(
    paths.map(async (path) =>
      (await pathExists(nodePath.join(REPOSITORY_ROOT, path))) ? path : null
    )
  );
  return existingPaths.filter((path): path is string => path !== null);
};

const variantMatches = (
  variantCase: VariantCase,
  selection: ResolvedSelection
): boolean => {
  for (const [key, expectedValue] of Object.entries(variantCase.when)) {
    const selectionKey = key as keyof Selection;
    if (selection[selectionKey] !== expectedValue) {
      return false;
    }
  }
  return true;
};

const selectedVariantSource = (
  definition: VariantDefinition,
  selection: ResolvedSelection
): string | null | undefined => {
  const matchingCase = definition.cases.find((variantCase) =>
    variantMatches(variantCase, selection)
  );
  return matchingCase ? matchingCase.source : definition.default;
};

const dynamicPath = (path: string): boolean =>
  path === "AGENTS.md" ||
  path === "CLAUDE.md" ||
  path === "README.md" ||
  path === "bun.lock" ||
  path === "package.json" ||
  path === "turbo.json" ||
  path.endsWith("/package.json") ||
  path === "apps/app/.env.local.example" ||
  path === "packages/backend/.env.example";

const outputPathForSource = (sourcePath: string): string => {
  if (sourcePath.startsWith(TANSTACK_SOURCE_PREFIX)) {
    return `${APP_OUTPUT_PREFIX}${sourcePath.slice(TANSTACK_SOURCE_PREFIX.length)}`;
  }
  return sourcePath;
};

const selectedWorkspaces = (selection: ResolvedSelection): string[] => {
  const workspaces: string[] = [];
  if (selection.app) {
    workspaces.push("apps/app");
  }
  if (selection.electron) {
    workspaces.push("apps/desktop");
  }
  if (selection.marketing) {
    workspaces.push("apps/web");
  }
  if (selection.database) {
    workspaces.push("packages/backend");
  }
  workspaces.push(
    "packages/config",
    ...(selection.auth ? ["packages/email"] : []),
    "packages/shared",
    "packages/typescript-config",
    "packages/ui"
  );
  return workspaces;
};

const dependencyMapKey = (
  workspace: string,
  selection: ResolvedSelection
): string => {
  if (workspace === "apps/app") {
    return `apps/app@${selection.framework}`;
  }
  return workspace;
};

const filterPackageDependencies = (
  packageJson: PackageJson,
  mapKey: string,
  selectedUnits: Set<string>
): PackageJson => {
  const dependencyMap = manifest.packageDependencies[mapKey];
  if (!dependencyMap) {
    throw new Error(`Missing dependency map for ${mapKey}.`);
  }

  const filteredPackage = { ...packageJson };
  for (const section of PACKAGE_SECTIONS) {
    const dependencies = packageJson[section];
    if (!dependencies) {
      continue;
    }

    const filteredDependencies: Record<string, string> = {};
    for (const [name, version] of Object.entries(dependencies)) {
      const owner = dependencyMap[name];
      if (!owner) {
        throw new Error(`Unknown ${section} entry ${name} in ${mapKey}.`);
      }
      if (selectedUnits.has(owner)) {
        filteredDependencies[name] = version;
      }
    }

    if (Object.keys(filteredDependencies).length > 0) {
      filteredPackage[section] = filteredDependencies;
    } else {
      Reflect.deleteProperty(filteredPackage, section);
    }
  }

  return filteredPackage;
};

const sourcePackagePath = (
  workspace: string,
  selection: ResolvedSelection
): string => {
  if (workspace === "apps/app" && selection.framework === "tanstack") {
    return nodePath.join(
      REPOSITORY_ROOT,
      TANSTACK_SOURCE_PREFIX,
      "package.json"
    );
  }
  return nodePath.join(REPOSITORY_ROOT, workspace, "package.json");
};

const writePackageManifests = async (
  destination: string,
  selection: ResolvedSelection,
  workspaces: string[]
): Promise<void> => {
  const selectedUnits = new Set(selection.units);
  const rootPackage = filterPackageDependencies(
    await readJson<PackageJson>(nodePath.join(REPOSITORY_ROOT, "package.json")),
    "root",
    selectedUnits
  );
  const allowedScripts = new Set(manifest.rootScripts.base);
  if (selection.electron) {
    for (const script of manifest.rootScripts.electron) {
      allowedScripts.add(script);
    }
  }
  rootPackage.scripts = Object.fromEntries(
    Object.entries(rootPackage.scripts ?? {}).filter(([name]) =>
      allowedScripts.has(name)
    )
  );
  rootPackage.workspaces = workspaces;
  await writeJson(nodePath.join(destination, "package.json"), rootPackage);

  await Promise.all(
    workspaces.map(async (workspace) => {
      const sourcePath = sourcePackagePath(workspace, selection);
      const packageJson = filterPackageDependencies(
        await readJson<PackageJson>(sourcePath),
        dependencyMapKey(workspace, selection),
        selectedUnits
      );
      await writeJson(
        nodePath.join(destination, workspace, "package.json"),
        packageJson
      );
    })
  );
};

const envContents = (sections: [string, string[]][]): string => {
  const blocks = sections
    .filter(([, values]) => values.length > 0)
    .map(([label, values]) => `# ${label}\n${values.join("\n")}`);
  return `${blocks.join("\n\n")}\n`;
};

const writeEnvironmentExamples = async (
  destination: string,
  selection: ResolvedSelection
): Promise<void> => {
  if (selection.app && selection.framework && selection.database) {
    const appSections: [string, string[]][] = [
      ["Convex", manifest.environment.app.convex[selection.framework]],
    ];
    if (selection.auth) {
      appSections.push([
        "WorkOS AuthKit",
        manifest.environment.app.auth[selection.framework],
      ]);
    }
    await writeText(
      nodePath.join(destination, "apps/app/.env.local.example"),
      envContents(appSections)
    );
  }

  if (selection.database) {
    const backendSections: [string, string[]][] = [
      ["Convex", manifest.environment.backend.convex],
    ];
    if (selection.auth) {
      backendSections.push([
        "Auth and email",
        manifest.environment.backend.auth,
      ]);
    }
    if (selection.payments) {
      backendSections.push(["Stripe", manifest.environment.backend.stripe]);
    }
    await writeText(
      nodePath.join(destination, "packages/backend/.env.example"),
      envContents(backendSections)
    );
  }
};

// create-app replaces this title with the project name in README.md and AGENTS.md.
const PROJECT_TITLE = "Starter monorepo";

const joinList = (items: string[], conjunction: "and" | "or"): string =>
  items.length > 1
    ? `${items.slice(0, -1).join(", ")} ${conjunction} ${items.at(-1)}`
    : (items[0] ?? "");

const workspaceDescription = (selection: ResolvedSelection): string => {
  const lines: string[] = [];
  if (selection.app) {
    lines.push(
      `- \`apps/app\` - ${selection.framework === "next" ? "Next.js" : "TanStack Start"} product app (port 3001).`
    );
  }
  if (selection.electron) {
    lines.push(
      "- `apps/desktop` - Electron app that hosts `apps/app` and runs the main-process services it calls through the preload API."
    );
  }
  if (selection.marketing) {
    lines.push("- `apps/web` - Next.js marketing site (port 3000).");
  }
  if (selection.database) {
    const backend = [
      "Convex functions and schema",
      ...(selection.auth ? ["WorkOS AuthKit", "Cloudflare Email Service"] : []),
      ...(selection.payments ? ["Stripe billing"] : []),
    ];
    lines.push(`- \`packages/backend\` - ${joinList(backend, "and")}.`);
  }
  if (selection.auth) {
    lines.push(
      "- `packages/email` - React Email templates (preview on port 3002)."
    );
  }
  lines.push(
    "- `packages/shared` - Utilities, error types and the desktop bridge contract shared across workspaces.",
    "- `packages/ui` - Shared Base UI and Tailwind design-system primitives.",
    "- `packages/config` and `packages/typescript-config` - Shared configuration."
  );
  return lines.join("\n");
};

const requiredMatch = (
  source: string,
  pattern: RegExp,
  label: string
): string => {
  const match = pattern.exec(source);
  if (!match) {
    throw new Error(`The starter's AGENTS.md has no ${label}.`);
  }
  return match[0].trimEnd();
};

const projectConstraints = (
  selection: ResolvedSelection,
  minimumNodeMajor: number
): string[] => {
  const generatedFiles = [
    ...(selection.database ? ["`packages/backend/convex/_generated/**`"] : []),
    ...(selection.framework === "tanstack"
      ? ["`apps/app/src/routeTree.gen.ts`"]
      : []),
  ];
  const constraints: string[] = [];
  if (generatedFiles.length > 0) {
    constraints.push(
      `Generated files are not edited by hand: ${joinList(generatedFiles, "and")}.`
    );
  }
  if (selection.framework === "tanstack") {
    constraints.push(
      "TanStack packages ship their own agent skills. From `apps/app`, find one for the task with `bunx --no-install intent list` and read it with `bunx --no-install intent load <package>#<skill>`."
    );
  }
  if (selection.database) {
    constraints.push(
      "Convex module paths allow only letters, digits, `_` and `.`, so files under `packages/backend/convex` use single lowercase words rather than kebab-case. Convex rejects deploys otherwise."
    );
  }
  // Only the auth backend has Node actions ("use node").
  if (selection.auth && minimumNodeMajor > 24) {
    constraints.push(
      `A local Convex deployment runs Node actions with the \`node\` on \`PATH\`, which must be Node.js 22 or 24 even though the repo targets Node.js ${minimumNodeMajor} (\`nvm use 24\` before \`bun run dev\`).`
    );
  }
  if (selection.auth) {
    constraints.push(
      "The app server signs visitor addresses with `WORKOS_API_KEY` and Convex verifies them, so both must use the same key."
    );
  }
  return constraints;
};

const rootAgentInstructions = async (
  selection: ResolvedSelection
): Promise<string> => {
  const starterInstructions = await readFile(
    nodePath.join(REPOSITORY_ROOT, "AGENTS.md"),
    "utf-8"
  );
  const rootPackage = await readJson<PackageJson>(
    nodePath.join(REPOSITORY_ROOT, "package.json")
  );
  const bunVersion = rootPackage.packageManager?.replace(/^bun@/u, "");
  const minimumNodeMajor = Number(
    /\d+/u.exec(rootPackage.engines?.node ?? "")?.[0]
  );
  if (!(bunVersion && minimumNodeMajor)) {
    throw new Error(
      "The starter's package.json needs packageManager and engines.node."
    );
  }

  const commands = [
    "- `bun run check` - Oxlint and Oxfmt through Ultracite. The Husky pre-commit hook runs `ultracite fix` on staged files and blocks the commit on errors it cannot fix, then lists the comment lines the commit adds. Other hooks reject non-Bun lockfiles, commit subjects without a conventional type such as `fix(billing): ...`, AI attribution lines, and pushed branches not named `<type>/<kebab-case-description>`.",
    "- `bun run fix` - Apply lint fixes and formatting.",
    "- `bun run lint:baseline` - Rewrite `lint/outtrue-baseline.json`, the Outtrue findings that lint still allows per file. Run it after fixing one, since a file under its count also fails.",
    "- `bun run typecheck` - Typecheck every workspace through Turborepo.",
    selection.electron
      ? "- `bun run dev` or `bun run dev:desktop` - Start the web or desktop development environment."
      : "- `bun run dev` - Start the development environment.",
  ];
  const constraints = projectConstraints(selection, minimumNodeMajor);
  const sections = [
    `# ${PROJECT_TITLE}\n\nBun ${bunVersion} Turborepo.`,
    `## Workspaces\n\n${workspaceDescription(selection)}\n\nReuse \`packages/ui\` primitives in the apps and leave their internal styles alone unless asked.`,
    `## Commands\n\n${commands.join("\n")}`,
    ...(constraints.length > 0
      ? [
          `## Project constraints\n\n${constraints.map((line) => `- ${line}`).join("\n")}`,
        ]
      : []),
    ...(selection.database
      ? [
          requiredMatch(
            starterInstructions,
            CONVEX_BLOCK_PATTERN,
            "Convex block"
          ),
        ]
      : []),
    requiredMatch(
      starterInstructions,
      ULTRACITE_BLOCK_PATTERN,
      "Ultracite block"
    ),
  ];
  return `${sections.join("\n\n")}\n`;
};

const writeAgentInstructions = async (
  destination: string,
  selection: ResolvedSelection
): Promise<void> => {
  await writeText(
    nodePath.join(destination, "AGENTS.md"),
    await rootAgentInstructions(selection)
  );
  await symlink("AGENTS.md", nodePath.join(destination, "CLAUDE.md"));
};

const writeTurboConfig = async (
  destination: string,
  selection: ResolvedSelection
): Promise<void> => {
  const config = await readJson<TurboConfig>(
    nodePath.join(REPOSITORY_ROOT, "turbo.json")
  );
  config.tasks = Object.fromEntries(
    Object.entries(config.tasks ?? {}).filter(([name]) => {
      if (name === "dev:app" && !selection.app) {
        return false;
      }
      if (
        (name === "build:desktop" || name === "dev:electron") &&
        !selection.electron
      ) {
        return false;
      }
      return true;
    })
  );
  await writeJson(nodePath.join(destination, "turbo.json"), config);
};

const LOCAL_NODE_NOTE =
  "\nA local Convex deployment runs Node actions with the `node` command on your PATH. The current local backend accepts Node.js 22 or 24, not 26. If a deploy reports `Node.js v22 or 24 is not installed`, put Node.js 24 first on your PATH before you run `bun run dev`. `nvm use 24` does this. Installing Node.js 24 is not enough.\n";

const writeReadme = async (
  destination: string,
  selection: ResolvedSelection
): Promise<void> => {
  const capabilities = [
    selection.marketing ? "a Next.js marketing site" : null,
    selection.app
      ? `a ${selection.framework === "next" ? "Next.js" : "TanStack Start"} product app`
      : null,
    selection.database ? "Convex" : null,
    selection.auth ? "WorkOS AuthKit and Cloudflare Email Service" : null,
    selection.payments ? "Stripe billing" : null,
    selection.electron ? "Electron" : null,
  ].filter((value): value is string => value !== null);
  const commands = [
    "bun run dev",
    "bun run build",
    "bun run typecheck",
    "bun run check",
    ...(selection.electron
      ? ["bun run dev:desktop", "bun run build:desktop"]
      : []),
  ];
  const environment = selection.database
    ? `\n## Environment\n\nThe create-app provider flow writes the ignored local environment files. If provider setup was skipped, use these files as the contract:\n\n${[
        selection.app ? "- `apps/app/.env.local.example`" : null,
        "- `packages/backend/.env.example`",
      ]
        .filter(Boolean)
        .join(
          "\n"
        )}\n\nResume an interrupted setup with \`bunx @mrk-us/create-app --resume .\`.\n${selection.auth ? LOCAL_NODE_NOTE : ""}`
    : "";

  const workosEmails = selection.auth
    ? "\n## WorkOS emails\n\nThe app sends the verification and password reset emails from the WorkOS webhook. In the WorkOS Dashboard, go to Emails > Configuration, select Manage, and turn off the default email verification and password reset emails. If they stay on, users get two emails for each event.\n\n## Cloudflare Email Service\n\nThe backend sends its transactional emails through [convex-cloudflare-email](https://www.convex.dev/components/convex-cloudflare-email) from `EMAIL_FROM`, which defaults to `no-reply@unremarkable.design`. [Enable Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/) for that address's domain in Cloudflare. The Convex deployment also needs `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_API_TOKEN`, a token scoped to that account with Email Sending Edit permission.\n\nTo look up email sent to a user, run `bunx convex run emails/cloudflare:byRecipient '{\"email\":\"user@example.com\"}'` from `packages/backend`. To log late bounces and complaints, subscribe the sending domain's events to a Cloudflare pull queue and set `CLOUDFLARE_EMAIL_QUEUE_ID` and `CLOUDFLARE_QUEUES_API_TOKEN`.\n\n## Auth rate limits\n\nSign-in, sign-up, and password reset limit each visitor by address. The app server signs the address and Convex checks the signature, so both must use the same `WORKOS_API_KEY`, and you must deploy them together. The app reads the last `X-Forwarded-For` entry, so your host must set that entry to the visitor's address. With a CDN in front of your host, the last entry is the CDN's address. Visitors then share one limit, and real users can be blocked.\n"
    : "";

  const contents = `# ${PROJECT_TITLE}\n\nA Bun and Turborepo starter with ${capabilities.join(", ")}.\n\n## Requirements\n\n- Bun 1.4.4\n- Node.js 26.0.0 or newer\n\n## Workspaces\n\n${workspaceDescription(selection)}\n\n## Setup\n\n\`\`\`sh\nbun install\n\`\`\`\n${environment}${workosEmails}\n## Commands\n\n\`\`\`sh\n${commands.join("\n")}\n\`\`\`\n`;
  await writeText(nodePath.join(destination, "README.md"), contents);
};

const writePreset = async (
  destination: string,
  selection: ResolvedSelection
): Promise<void> => {
  const provisioning = selection.database
    ? {
        appUrl: manifest.provisioning.appUrl,
        ...(selection.auth ? { workos: manifest.provisioning.workos } : {}),
        ...(selection.payments ? { stripe: manifest.provisioning.stripe } : {}),
      }
    : undefined;
  await writeJson(nodePath.join(destination, ".starter/preset.json"), {
    manifestSchemaVersion: manifest.schemaVersion,
    preset: manifest.preset,
    ...(provisioning ? { provisioning } : {}),
    selection: {
      app: selection.app,
      auth: selection.auth,
      database: selection.database,
      electron: selection.electron,
      framework: selection.framework,
      marketing: selection.marketing,
      payments: selection.payments,
    },
    units: selection.units,
  });
};

const formatGeneratedJson = async (
  destination: string,
  workspaces: string[],
  oxfmtBin: string,
  oxfmtConfig: string
): Promise<void> => {
  const files = [
    ".starter/preset.json",
    "package.json",
    "turbo.json",
    ...workspaces.map((workspace) => `${workspace}/package.json`),
  ];
  await commandOutput(
    [oxfmtBin, "--write", "--config", oxfmtConfig, ...files],
    destination
  );
};

interface CopyCandidate {
  destination: string;
  source: string;
}

const sourceCopyCandidate = (
  sourcePath: string,
  destination: string,
  selection: ResolvedSelection,
  selectedUnits: Set<string>,
  variantByPath: Map<string, VariantDefinition>
): CopyCandidate | null => {
  const isTanStackSource = sourcePath.startsWith(TANSTACK_SOURCE_PREFIX);
  if (selection.framework === "tanstack") {
    if (sourcePath.startsWith(APP_OUTPUT_PREFIX)) {
      return null;
    }
    if (sourcePath.startsWith(".starter/") && !isTanStackSource) {
      return null;
    }
  } else if (sourcePath.startsWith(".starter/")) {
    return null;
  }

  const outputPath = outputPathForSource(sourcePath);
  if (dynamicPath(outputPath)) {
    return null;
  }

  const owner = ownerForPath(outputPath, selection.framework ?? "next");
  if (!selectedUnits.has(owner)) {
    return null;
  }

  const variant = variantByPath.get(outputPath);
  if (variant && selectedVariantSource(variant, selection) !== undefined) {
    return null;
  }

  return {
    destination: nodePath.join(destination, outputPath),
    source: nodePath.join(REPOSITORY_ROOT, sourcePath),
  };
};

const variantCopyCandidate = (
  variant: VariantDefinition,
  destination: string,
  selection: ResolvedSelection,
  selectedUnits: Set<string>
): CopyCandidate | null => {
  const owner = ownerForPath(variant.path, selection.framework ?? "next");
  if (!selectedUnits.has(owner)) {
    return null;
  }
  const source = selectedVariantSource(variant, selection);
  if (!source) {
    return null;
  }
  return {
    destination: nodePath.join(destination, variant.path),
    source: nodePath.join(REPOSITORY_ROOT, source),
  };
};

const copySelectedSources = async (
  destination: string,
  selection: ResolvedSelection,
  inventory: string[]
): Promise<void> => {
  const selectedUnits = new Set(selection.units);
  const variantByPath = new Map(
    manifest.variants.map((definition) => [definition.path, definition])
  );
  const sourceCopies = inventory
    .map((sourcePath) =>
      sourceCopyCandidate(
        sourcePath,
        destination,
        selection,
        selectedUnits,
        variantByPath
      )
    )
    .filter((candidate): candidate is CopyCandidate => candidate !== null);
  const variantCopies = manifest.variants
    .map((variant) =>
      variantCopyCandidate(variant, destination, selection, selectedUnits)
    )
    .filter((candidate): candidate is CopyCandidate => candidate !== null);

  await Promise.all(
    [...sourceCopies, ...variantCopies].map((candidate) =>
      copyPath(candidate.source, candidate.destination)
    )
  );
};

export const materialize = async (
  options: MaterializeOptions
): Promise<MaterializedProject> => {
  const selection = resolveSelection(options.selection);
  const destination = options.destination
    ? nodePath.resolve(options.destination)
    : await mkdtemp(nodePath.join(tmpdir(), "starter-fixture-"));
  await prepareDestination(destination);
  const inventory = await sourceInventory();
  await copySelectedSources(destination, selection, inventory);
  const workspaces = selectedWorkspaces(selection);
  await writePackageManifests(destination, selection, workspaces);
  await writeEnvironmentExamples(destination, selection);
  await writeAgentInstructions(destination, selection);
  await writeTurboConfig(destination, selection);
  await writeReadme(destination, selection);
  await writePreset(destination, selection);
  await formatGeneratedJson(
    destination,
    workspaces,
    options.oxfmtBin ??
      nodePath.join(REPOSITORY_ROOT, "node_modules/.bin/oxfmt"),
    options.oxfmtConfig ?? nodePath.join(REPOSITORY_ROOT, "oxfmt.config.mts")
  );

  if (options.initializeGit !== false) {
    await commandOutput(["git", "init", "--quiet"], destination);
  }

  return { destination, selection, workspaces };
};

const parseCli = (): {
  all: boolean;
  destination?: string;
  id?: string;
  oxfmtBin?: string;
  oxfmtConfig?: string;
} => {
  const args = process.argv.slice(2);
  const parsed: {
    all: boolean;
    destination?: string;
    id?: string;
    oxfmtBin?: string;
    oxfmtConfig?: string;
  } = {
    all: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const value = args[index + 1];
    switch (argument) {
      case "--all": {
        parsed.all = true;
        break;
      }
      // create-app 0.1.8 and older pass Biome paths. This template formats with
      // Oxfmt, so those releases cannot generate from it.
      case "--biome-bin":
      case "--biome-config": {
        throw new Error(
          "This starter formats with Oxfmt and needs a newer create-app. Run bunx @mrk-us/create-app@latest."
        );
      }
      case "--oxfmt-bin": {
        if (!value) {
          throw new Error("--oxfmt-bin requires a path.");
        }
        parsed.oxfmtBin = value;
        index += 1;
        break;
      }
      case "--oxfmt-config": {
        if (!value) {
          throw new Error("--oxfmt-config requires a path.");
        }
        parsed.oxfmtConfig = value;
        index += 1;
        break;
      }
      case "--id": {
        parsed.id = value;
        index += 1;
        break;
      }
      case "--list": {
        for (const selection of allValidSelections()) {
          console.log(selection.id);
        }
        process.exit(0);
        break;
      }
      case "--out": {
        parsed.destination = value;
        index += 1;
        break;
      }
      default: {
        throw new Error(`Unknown argument: ${argument}`);
      }
    }
  }
  return parsed;
};

const runCli = async (): Promise<void> => {
  const cli = parseCli();
  const selections = allValidSelections();
  if (cli.all) {
    const allDestination = cli.destination;
    if (!allDestination) {
      throw new Error("--all requires --out.");
    }
    await mkdir(allDestination, { recursive: true });
    const projects = await Promise.all(
      selections.map((candidateSelection) =>
        materialize({
          ...(cli.oxfmtBin ? { oxfmtBin: cli.oxfmtBin } : {}),
          ...(cli.oxfmtConfig ? { oxfmtConfig: cli.oxfmtConfig } : {}),
          destination: nodePath.join(allDestination, candidateSelection.id),
          selection: candidateSelection,
        })
      )
    );
    for (const project of projects) {
      console.log(`${project.selection.id}\t${project.destination}`);
    }
    return;
  }

  if (!cli.id) {
    throw new Error("Pass --id, --all, or --list.");
  }
  const selection = selections.find((candidate) => candidate.id === cli.id);
  if (!selection) {
    throw new Error(`Unknown selection: ${cli.id}`);
  }
  const project = await materialize({
    ...(cli.oxfmtBin ? { oxfmtBin: cli.oxfmtBin } : {}),
    ...(cli.oxfmtConfig ? { oxfmtConfig: cli.oxfmtConfig } : {}),
    destination: cli.destination,
    selection,
  });
  console.log(project.destination);
};

if (import.meta.main) {
  await runCli();
}
