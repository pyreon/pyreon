---
'@pyreon/create-zero': minor
---

**A new `dashboard` project works without any account.** `--template dashboard --yes` creates the version with in-memory users and data, and you can sign in with the demo account right away. Supabase and Resend are no longer default answers. To get them, choose them: `--integrations supabase,email`, or the question about integrations.

With an integration whose keys are not set yet:

- **Supabase**: nobody can sign in, and the sign-in page says which keys go into which file. A deployed app tells visitors only that signing in is not available, and writes the details to the server's log.
- **Email**: `sendEmail()` returns an `error` that names the missing key.
- The next steps after `create` include the one that fills in the keys.

Existing projects keep their files.
