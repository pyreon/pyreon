---
'@pyreon/cli': patch
---

`pyreon upgrade` prints the step that installs the new versions for the package manager of your project. With npm that is `npm update`: the `npm install` it named before stops with `ERESOLVE`, because the `@pyreon/*` packages in the lockfile ask for each other in the old version. `npm update` also raises your other packages within their ranges, and the output says so.
