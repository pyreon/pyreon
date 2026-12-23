---
'@pyreon/cli': patch
---

`pyreon doctor`: the `doc-claims` check also reports `npm create` / `init` commands, `bun x`, `npm exec` and versioned names (`npx name@latest`) that leave out the `@pyreon` scope, and it reads the example docs and the site's JSON.
