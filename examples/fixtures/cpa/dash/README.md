# cpa-pw-dash

A [Pyreon Zero](https://pyreon.dev/docs/zero) SaaS dashboard starter — marketing landing → auth-gated `/app/*` routes → invoice PDF/email export via `@pyreon/document-primitives`.

## Getting started

```bash
bun install
bun run dev # → http://localhost:3000
```

## What's in this project

### Public marketing surface

- **`src/routes/_layout.tsx`** — marketing chrome (`MarketingHeader`)
- **`src/routes/index.tsx`** — landing page
- **`src/routes/login.tsx`** + **`src/routes/signup.tsx`** — auth pages

### Auth-gated dashboard

- **`src/routes/app/_layout.tsx`** — sidebar shell (overview + users + invoices + settings)
- **`src/routes/app/dashboard.tsx`** — overview dashboard
- **`src/routes/app/users.tsx`** — user list
- **`src/routes/app/invoices/`** — invoice list
- **`src/routes/app/invoices/[id].tsx`** — invoice detail with **PDF + email export** via `@pyreon/document-primitives` (the same component tree renders in browser AND exports to many formats — Pyreon's headline angle)
- **`src/routes/app/settings/`** — workspace, account and billing settings

### Data + auth layer

- **`src/lib/auth.ts`** — auth surface, server-only (in-memory stub OR Supabase if you selected the integration)
- **`src/lib/session-cookie.ts`** — the session cookie: set by the server, `HttpOnly; SameSite=Lax`, `Secure` off localhost
- **`src/routes/api/{signin,signup,session,signout}.ts`** — the endpoints the pages call; page JavaScript never sees a session id
- **`src/routes/app/_layout.tsx`** — the gate for `/app/*`: its `middleware` checks the session on the server before every page and its data, its `loader` decides what the UI shows
- **`src/routes/app/**/*.server.ts`** — server loaders: they read the rows for the page next to them and never ship to the browser
- **`src/lib/db.ts`** — data layer, server-only (in-memory stub OR Supabase); every function takes the visitor's request
- **`src/lib/models.ts`** — the row types and helpers the pages import

The in-memory stub needs no account anywhere, so you can sign in right away. It hashes passwords (PBKDF2, Web Crypto) and uses 256-bit random session ids, but it is a starting point, not an auth system: no persistence, rate limiting or password reset. The **demo account** (`src/lib/demo-account.ts`) exists only under `bun run dev`; a production build has no seeded user.

**Before you deploy**, replace the stub: users and sessions live in the memory of one server process, so a restart signs everybody out and forgets their accounts.

If you scaffolded with `--integrations supabase`, the `auth.ts` + `db.ts` stubs are replaced with real Supabase wiring + `src/lib/supabase.server.ts`, and there is no demo account. Until its keys are set, nobody can sign in, and the sign-in page says what to set. A Supabase client belongs to one visitor, so there is no shared one: `supabaseFor(request)` builds a client that queries as the visitor who sent the request, and `supabaseAuth()` builds one for a single auth call. The tables need **row-level security**: `src/lib/db.ts` has the schema and starting policies.

If you scaffolded with `--integrations email`, you also get `src/lib/email.server.ts` (Resend), `src/emails/welcome.tsx` (a document-primitives email template), and `src/routes/api/email/welcome.ts`, which sends yourself the welcome email under `bun run dev` and answers 404 in a production build. Links in emails use `APP_URL`.

## Scripts

| Script    | What it does                                                                      |
| --------- | --------------------------------------------------------------------------------- |
| `dev`     | Dev server with hot reload (top-level signals in compiled files keep their value) |
| `build`   | Build for production (client + server bundles)                                    |
| `preview` | Serve the production build locally                                                |
| `doctor`  | Audit the project (lint + types + perf budgets)                                   |
| `lint`    | Run oxlint and `@pyreon/lint` with the `readable` preset                          |
| `format`  | Format with oxfmt (`oxfmt.config.ts`)                                             |
| `fix`     | Format, then apply every lint autofix (blank lines, imports)                      |

Run each with `bun run <script>`.

## Env variables

If you scaffolded an integration, see **`.env.example`** for the required keys (`SUPABASE_URL` / `SUPABASE_ANON_KEY` / `RESEND_API_KEY` / `EMAIL_FROM` / `APP_URL`). Copy to `.env.local`:

```bash
cp .env.example .env.local
# then fill in the real values
```

Only `bun run dev` loads this file (through `vite.config.ts`); restart it after a change. `build` does not load it, and `preview` needs the variables in your shell. For a deployed app, set them on your host.

## Deploying

This project was scaffolded with a deployment adapter — see the platform-specific artefacts (`vercel.json` / `wrangler.toml` / `netlify.toml` / `Dockerfile`) at the project root.

The dashboard template requires a server runtime (auth + db are server-mediated) — `static` adapter is intentionally excluded.

## Learn more

- **Docs** — https://pyreon.dev/docs
- **Zero meta-framework** — https://pyreon.dev/docs/zero
- **`@pyreon/document-primitives`** — https://pyreon.dev/docs/document-primitives (one component tree, many output formats)
- **Authentication patterns** — https://pyreon.dev/docs/router#navigation-guards
- **All Pyreon packages** — https://pyreon.dev/docs/package-catalog

Found a bug or have a question? https://github.com/pyreon/pyreon/issues
