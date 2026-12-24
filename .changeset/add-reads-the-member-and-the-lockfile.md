---
'@pyreon/cli': patch
---

`pyreon add` finds the right version in two more projects:

- In a pnpm workspace it takes the version of the packages your app declares itself. It took the one of a `@pyreon/core` in the root before.
- After a `git pull` that changed the lockfile, it asks for the install first. It added the package in the version that was still in `node_modules`.

It also reads the `package.json` of your app when you run it in a folder below, such as `src/`.
