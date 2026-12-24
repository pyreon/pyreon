---
'@pyreon/cli': patch
---

`@pyreon/cli` installs and runs in a project on TypeScript 7. It no longer has a `typescript` peer dependency, which made npm refuse the install, and the `pyreon upgrade` codemods and `pyreon doctor` parse with the copy `@pyreon/compiler` already installs.
