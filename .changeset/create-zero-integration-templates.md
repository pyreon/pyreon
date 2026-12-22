---
'@pyreon/create-zero': patch
'@pyreon/create-multiplatform': patch
---

New projects get updated Supabase and email integrations. **Upgrading the packages does not change a project you already have**: its files are yours. If you created it with `--integrations supabase` or `email`, follow the steps below.

**What is new**

- **Supabase**: a client belongs to one visitor. `src/lib/supabase.ts` exports `supabaseFor(request)`, which builds a client that queries as the visitor who sent the request, and `supabaseAuth()`, which builds one for a single auth call. `src/lib/db.ts` documents the row-level security its tables need, with starting policies.
- **Signing out** always ends the visitor's session at Supabase. It no longer needs `SUPABASE_SERVICE_ROLE_KEY`.
- **Dashboard**: the pages load their rows on the server, in `.server.ts` loaders, and the `/app` layout's `middleware` checks the session before every page and its data.
- **Email**: the welcome route exists only in development; a production build answers 404. Links in emails use the new `APP_URL` setting.
- `.gitignore` covers `.env`; `.env.example` stays tracked.
- `--help`, usage errors and the comments in generated files show the scoped commands: `bun create @pyreon/zero` and `bun create @pyreon/multiplatform`.

**Update an existing project**

Create a fresh project next to yours, with the template and integrations you used, and copy files from it. In a monorepo project the paths are under `apps/web/`.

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
4. For a page of your own that reads from `lib/db.ts`, move the call into a `.server.ts` loader next to the page and read it with `useLoaderData()`, as `users.tsx` does.
5. Enable row-level security on your tables. The comment in `src/lib/db.ts` has the statements. Its `invoices` policy needs an owner for each row:

   ```sql
   alter table public.invoices
     add column owner_id uuid default auth.uid() references auth.users (id);
   -- set owner_id on the rows you already have, then:
   alter table public.invoices alter column owner_id set not null;
   ```

   With the starting policies, visitors see their own profile and their own invoices. Write wider policies for anyone who should see more.

With the email integration:

1. Copy `src/lib/email.ts` and `src/routes/api/email/welcome.ts`.
2. Set `APP_URL` in production to the public address of the app.
3. If your production app called `/api/email/welcome`, call `sendEmail()` from your server code instead.

In every project, add `.env` to `.gitignore`. If `.env` is already in git, run `git rm --cached .env` and replace the keys it holds.
