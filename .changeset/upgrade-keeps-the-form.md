---
"@pyreon/cli": patch
---

`pyreon upgrade` keeps the form of each version: a pin stays a pin (`0.59.1` becomes `0.60.0`), and `^` and `~` stay. It wrote `^` for all of them. `--exact` pins every one, as before.

With npm, the step after the upgrade now says that `npm install` can stop with `ERESOLVE` where `npm update` works.

Upgrade: none
