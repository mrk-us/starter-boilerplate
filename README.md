# Starter monorepo with WorkOS and Stripe

A Bun and Turborepo starter for a Next.js product with WorkOS authentication, Convex, Stripe billing, Cloudflare Email Service, shared Base UI components, and an Electron desktop shell.

## Requirements

- Bun 1.4.4
- Node.js 26.0.0 or newer

The repository includes an `.nvmrc` pinned to Node 26.0.0.

A local Convex deployment runs Node actions with the `node` command on your PATH. The current local backend accepts Node.js 22 or 24, not 26. If a deploy reports `Node.js v22 or 24 is not installed`, put Node.js 24 first on your PATH before you run `bun run dev`. `nvm use 24` does this. Installing Node.js 24 is not enough.

## Workspace

- `apps/app`: authenticated Next.js product app on port 3001
- `apps/web`: public Next.js site on port 3000
- `apps/desktop`: Electron shell for `apps/app`
- `packages/backend`: Convex functions, WorkOS integration, Stripe billing, R2 storage, and Cloudflare Email Service delivery
- `packages/email`: React Email templates and local preview server
- `packages/ui`: shared shadcn components built on Base UI, Tailwind CSS, and Typeset
- `packages/config`: shared runtime configuration
- `packages/shared`: shared TypeScript helpers
- `packages/typescript-config`: shared TypeScript settings

## Setup

Install the workspace dependencies:

```sh
bun install --frozen-lockfile
```

Copy the app environment example and fill in the WorkOS and Convex values:

```sh
cp apps/app/.env.local.example apps/app/.env.local
```

Use `packages/backend/.env.example` as the list of backend values. Set secret values in the Convex deployment environment. The WorkOS webhook endpoint is:

```text
https://<your-convex-site>.convex.site/workos/webhook
```

The app sends the verification and password reset emails from that webhook. In the WorkOS Dashboard, go to Emails > Configuration, select Manage, and turn off the default email verification and password reset emails. If they stay on, users get two emails for each event.

The backend sends its transactional emails through [convex-cloudflare-email](https://www.convex.dev/components/convex-cloudflare-email). [Enable Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/) for the sender's domain in Cloudflare, then set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_EMAIL_API_TOKEN`, and `EMAIL_FROM` on the Convex deployment. Use a token scoped to that account with Email Sending Edit permission. `EMAIL_FROM` defaults to `no-reply@unremarkable.design`. To log late bounces and complaints, subscribe the sending domain's events to a Cloudflare pull queue and set `CLOUDFLARE_EMAIL_QUEUE_ID` and `CLOUDFLARE_QUEUES_API_TOKEN`.

Sign-in, sign-up, and password reset limit each visitor by address. The app server signs the address and Convex checks the signature, so both must use the same `WORKOS_API_KEY`, and you must deploy them together. The app reads the last `X-Forwarded-For` entry, so your host must set that entry to the visitor's address. With a CDN in front of your host, the last entry is the CDN's address. Visitors then share one limit, and real users can be blocked.

Configure the Stripe webhook endpoint with API version `2026-07-29.dahlia` at:

```text
https://<your-convex-site>.convex.site/stripe/webhooks
```

## Commands

```sh
bun run dev             # Run the web apps and package development tasks
bun run dev:desktop     # Run apps/app and Electron together
bun run build           # Build the full workspace
bun run build:desktop   # Build and package the desktop app
bun run typecheck       # Typecheck every workspace package
bun run check           # Check with Ultracite, Oxlint, and Oxfmt
bun run fix             # Apply Ultracite, Oxlint, and Oxfmt fixes
bun run doctor          # Check the linting setup
```

Run the email preview from its package:

```sh
cd packages/email
bun run dev
```

For a production Electron build, set `DESKTOP_APP_URL` to the deployed URL for `apps/app` before running `bun run build:desktop`.
