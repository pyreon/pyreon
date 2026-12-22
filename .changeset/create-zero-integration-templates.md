---
'@pyreon/create-zero': patch
'@pyreon/create-multiplatform': patch
---

New projects get updated Supabase and email integrations:

- **Supabase**: a client belongs to one visitor. `src/lib/supabase.ts` exports `supabaseFor(request)`, which builds a client that queries as the visitor who sent the request, and `supabaseAuth()`, which builds one for a single auth call. Signing out ends the session at Supabase too. `src/lib/db.ts` documents the row-level security its tables need, with starting policies.
- **Dashboard**: the pages load their rows on the server, in `.server.ts` loaders that pass the visitor's request to `src/lib/db.ts`, and the `/app` layout's `middleware` checks the session before every page and its data. Row types and `invoiceTotal` live in `src/lib/models.ts`.
- **Email**: the welcome route exists only in development. Links in emails use the new `APP_URL` setting.
- `.gitignore` covers `.env`; `.env.example` stays tracked.

`--help`, usage errors and the comments in generated files show the scoped commands: `bun create @pyreon/zero` and `bun create @pyreon/multiplatform`.

Existing projects are not changed. To adopt this, scaffold a project with the same options and copy the files over.
