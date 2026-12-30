---
"@pyreon/zero-content": patch
---

The search of the dev server finds the pages again after Vite restarted, for example because `vite.config.ts` was edited: until now its index was empty until the server was started by hand. When an edit of a page is undone, the index has the earlier text again.
