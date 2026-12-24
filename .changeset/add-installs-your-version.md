---
'@pyreon/cli': patch
---

`pyreon add query` installs the version your other `@pyreon/*` packages are on. It used to install the newest one: in a project that is one release behind, npm stopped with `ERESOLVE`, and Bun put the new version beside the old ones, for some packages with a second copy of what they need.

- The version comes from the installed `@pyreon/core`, or from another installed `@pyreon/*` package when the core is not linked (pnpm). Before the first install the range in `package.json` counts. The output says which one it took, and `--json` has it as `version`.
- The dev dependencies a recipe lists, and the package `pyreon doctor` asks for in a multiplatform project, are named in the same version.
- `pyreon add query@0.60.1` installs the version you wrote, and now finds the setup recipe too.
- A project without a `@pyreon/*` package gets the newest, as before.
- Right after `pyreon upgrade --write`, when `package.json` is ahead of what is installed, `pyreon add` stops and names the step to run first.
