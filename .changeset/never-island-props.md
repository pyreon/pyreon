---
'@pyreon/core': patch
'@pyreon/server': patch
---

An island with `hydrate: 'never'`, and any island inside it, writes no props to the page.

Pages kept in an ISR store or a CDN stay as they are until they are rendered again: purge cached HTML after the upgrade.
