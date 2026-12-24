---
'@pyreon/zero': minor
---

**The secret of `revalidateHandler` is in `PYREON_REVALIDATE_SECRET`** (it was `VERCEL_REVALIDATE_TOKEN`). The handler works on every host with a server, so its variable is not named after one. `vercelAdapter().revalidate(path)` reads the same variable.

The former name is not read as a secret. When it is the only one set, the handler answers 500 as without a secret, and the server log says which name to set. The handler also logs a missing secret now, once.

Upgrade: manual — rename the environment variable VERCEL_REVALIDATE_TOKEN to PYREON_REVALIDATE_SECRET where you deploy; an app that sets `secretEnvVar` keeps its own name.
