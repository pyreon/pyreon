---
'@pyreon/cli': patch
---

`pyreon add` finds the right version in two more projects:

- In a pnpm workspace it takes the version of the packages your app declares itself. It took the one of a `@pyreon/core` in the root before.
- After a `git pull` that changed the lockfile, it stops and asks for the install first. It added the package in the version that was still in `node_modules`. With npm it says:

  > the lockfile has @pyreon/core 0.60.2, and 0.60.1 is installed: there is no one version to add to.
  > run `npm install` first, then this command again

  With Bun, pnpm and Yarn it names their install. `pyreon add query@0.60.1`, with the version written out, goes on as before.

It also reads the `package.json` of your app when you run it in a folder below, such as `src/`.
