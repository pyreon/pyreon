---
"@pyreon/zero": patch
---

An app that sets `base` only in its Vite config keeps its page in the browser. `base` in `vite.config.ts`, `vite build --base /app/` and `build({ base })` give the browser the same base as `zero({ base })` does: the page stays after the start, a `<Link>` leads below the base, and a reload shows the same page.

Upgrade: none
