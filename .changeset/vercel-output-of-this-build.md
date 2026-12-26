---
'@pyreon/zero': patch
---

`.vercel/output/static` and `.vercel/output/functions` hold what the last build wrote, and nothing else: `vercelAdapter()` removes both before it writes them. A page or a function that is no longer part of the app is not deployed by `vercel deploy --prebuilt`. The rest of `.vercel/output` stays.

Upgrade: manual — a script that puts its own files into one of these two folders has to run after the build. Files that belong to every build go into `public/`.
