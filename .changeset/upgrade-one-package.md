---
'@pyreon/cli': patch
---

`pyreon upgrade` works on one package at a time, and says what it left out:

- In the root of a workspace it no longer changes the code of the packages below without raising their versions. It names those packages, prints the command to run in each (`notRaised` and `noVersion` in `--json`), and exits with code 1 until they are raised.
- A range is read as npm reads it: `^0.59` and `0.59.x` start at 0.59.0, and for `latest` and `*` the installed version counts.
- "already on" is printed only when a version was compared. With only `catalog:` or `workspace:` ranges, or without a `@pyreon/*` dependency, it says what it found and exits with code 1.
- The sources are written before the versions, also with `--json`. When a file cannot be written, the places left to you are still listed, and the next run does the rest.
- The printed command keeps `--to` and `--exact`.
- A file that does not parse, for example with a merge conflict in it, stays as it is and is listed under "by hand". One side of the conflict used to be migrated.
- The report ends with what it covers: the type checker and the upgrade guide show the rest.
