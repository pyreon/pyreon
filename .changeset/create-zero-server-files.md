---
'@pyreon/create-zero': patch
---

**The `email` and `supabase` integrations mark their server files.** A new project gets `src/lib/email.server.ts` and `src/lib/supabase.server.ts`, so that `pyreon-lint` and `pyreon doctor` know that they run only on the server. They reported `pyreon/no-secret-in-shared-module` for `src/lib/email.ts` and `src/lib/supabase.ts`.

In an existing project, rename the two files the same way and change their imports: `./supabase` in `src/lib/auth.ts` and `src/lib/db.ts`, and `../../../lib/email` in `src/routes/api/email/welcome.ts`.
