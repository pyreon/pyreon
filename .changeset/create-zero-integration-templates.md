---
'@pyreon/create-zero': patch
'@pyreon/create-multiplatform': patch
---

New projects get updated Supabase and email integrations. **Upgrading the packages does not change a project you already have**: its files are yours. If you created it with `--integrations supabase` or `email`, follow the steps below.

**What is new**

- **Supabase**: a client belongs to one visitor. `src/lib/supabase.ts` exports `supabaseFor(request)`, which builds a client that queries as the visitor who sent the request, and `supabaseAuth()`, which builds one for a single auth call. `src/lib/db.ts` documents the row-level security its tables need, with starting policies.
- **Signing out** ends the visitor's session at Supabase. It no longer needs `SUPABASE_SERVICE_ROLE_KEY`.
- **Dashboard**: the pages load their rows on the server, in `.server.ts` loaders, and the `/app` layout's `middleware` checks the session before every page and its data.
- **Email**: the welcome route exists only in development; a production build answers 404. Links in emails use the new `APP_URL` setting.
- **Development**: with an integration, `vite.config.ts` gives server code the values in `.env.local`.
- `.gitignore` covers every `.env` file and `.dev.vars`; `.env.example` stays tracked.
- `--help`, usage errors and the comments in generated files show the scoped commands: `bun create @pyreon/zero` and `bun create @pyreon/multiplatform`.

**Update an existing project**

**Upgrade the `@pyreon/*` packages of your app to this release first.** Then create a fresh project next to yours, with the template and integrations you used, and copy files from it. In a monorepo project the paths are under `apps/web/`.

```bash
npm create @pyreon/zero@latest reference -- --template dashboard --integrations supabase,email --yes
```

With the Supabase integration:

1. Copy `src/lib/supabase.ts` and `src/lib/visitor-token.ts`. The shared `supabase` export is gone.
2. Change your own server code that imported it. `request` is the request being answered: `ctx.request` in a loader or an API route.

   | Before | After |
   | --- | --- |
   | `supabase.from('invoices')` | `supabaseFor(request).from('invoices')` |
   | `supabase.auth.signInWithPassword(…)` | `supabaseAuth().signInWithPassword(…)` |

3. On the `dashboard` template, also copy the files below. If you edited one, carry your edits over.
   - `src/lib/auth.ts`, `src/lib/db.ts`, `src/lib/models.ts`
   - `src/routes/app/_layout.tsx`
   - `src/routes/app/dashboard.tsx`, `users.tsx`, `invoices/index.tsx`, `invoices/[id].tsx`, and the `.server.ts` file next to each
   - If you created the project before 0.54.0: `src/lib/session-cookie.ts`, `credentials.ts` and `post-credentials.ts`, `src/routes/api/*.ts`, `src/routes/login.tsx` and `signup.tsx`
4. For a page of your own that reads from `lib/db.ts`, move the call into a `.server.ts` loader next to the page and read it with `useLoaderData()`, as `users.tsx` does.
5. Set up row-level security on `users` and `invoices`, in this order.

   First, give each invoice an owner. `on delete cascade` removes a visitor's invoices together with their account. Without it, an account that has invoices cannot be deleted.

   ```sql
   alter table public.invoices
     add column owner_id uuid default auth.uid()
       references auth.users (id) on delete cascade;
   -- set owner_id on the rows you already have, then:
   alter table public.invoices alter column owner_id set not null;
   ```

   Next, list the policies you already have, and drop the ones on these two tables that allow more than you want. Postgres allows a row if any one policy allows it, so a new policy does not narrow an old one.

   ```sql
   select tablename, policyname, roles, cmd, qual, with_check
   from pg_policies where schemaname = 'public';
   ```

   `qual` is the rule for reading and changing rows, `with_check` the rule for new values.

   Then run the statements from the comment in `src/lib/db.ts`, from the first `alter table … enable row level security` to the end. Skip the `create table` statements above them, because your tables exist.

   Visitors now see their own profile and their own invoices. `users.id` must be the visitor's id in `auth.users`. Write wider policies for anyone who should see more. Server code that uses the service role key must set `owner_id` itself when it inserts an invoice.

With the email integration:

1. Copy `src/lib/email.ts` and `src/routes/api/email/welcome.ts`.
2. Set `APP_URL` in production to the public address of the app.
3. If your production app called `/api/email/welcome`, call `sendEmail()` from your server code instead.

With either integration, copy the `loadEnv` import and the block below the imports from `vite.config.ts`. The dev server then gives server code the values in `.env.local`. Only the dev server loads that file.

In every project, add these lines to `.gitignore`. If a file with keys is already in git, run `git rm --cached` on it and replace the keys it holds.

```text
.env*
!.env.example
.dev.vars
```
