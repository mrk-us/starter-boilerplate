# TanStack Start workspace

Read the repository-level `AGENTS.md` before changing this workspace.

- Keep routes under `src/routes` and feature code under `src/features`.
- Use server functions for server-only work and keep secrets out of client bundles.
- Treat `src/routeTree.gen.ts` as generated output. Change route source files instead.
- Run the TanStack Intent commands from this workspace. Bun installs `@tanstack/intent` and the TanStack packages here, not at the repository root.
- Run this workspace's `typecheck` and relevant tests after changes.
