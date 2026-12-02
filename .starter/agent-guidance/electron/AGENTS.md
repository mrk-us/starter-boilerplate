# Electron workspace

Read the repository-level `AGENTS.md` before changing this workspace.

- Keep privileged operations in the main process and expose the smallest safe preload API.
- Keep context isolation enabled. Do not expose Node.js primitives directly to renderer code.
- Product UI lives in `apps/app`. This workspace hosts it and adds the main-process services it calls through the preload API.
- Run this workspace's `typecheck` and relevant tests after changes.
