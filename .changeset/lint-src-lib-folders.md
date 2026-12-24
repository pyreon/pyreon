---
'@pyreon/lint': minor
'@pyreon/cli': minor
'@pyreon/compiler': patch
'@pyreon/atlas': patch
'@pyreon/mcp': patch
'@pyreon/native-compiler': patch
'@pyreon/vite-plugin': patch
---

**Code in `src/lib/` is no longer skipped.** The tools treated every folder named `lib` as build output. Now a `lib` or `dist` folder is build output only beside a `src` folder or the `package.json` of a package. (#5368)

- `pyreon-lint` lints `src/lib/`. Files there are linted for the first time, so expect new findings. It still skips a `lib/` or `dist/` beside your `package.json`. When there is code in it that git does not ignore, the run now names the folder, in `--format json` under `skipped`. To lint it, pass it as well: `pyreon-lint . lib`.
- `pyreon-lint` and `pyreon doctor` may now report code in `src/lib/` that runs only on the server, like `pyreon/no-secret-in-shared-module` in a `src/lib/db.ts` that reads `process.env.DATABASE_URL`. Mark such a file: name it `db.server.ts`, or put it into a `server/` folder. The message says so too: it no longer claims that the file runs on the client when the linter does not know that. `no-eager-import` leaves server files alone.
- `.gitignore` and `.pyreonlintignore` patterns work as in git, including `!pattern`: `lib` followed by `!src/lib` lints `src/lib/`. The linter reads only the ignore files in the directory you run it from.
- `no-process-dev-gate` no longer reports `import.meta.env.DEV` in an application, only in a package that others import.
- A `package.json` that only sets `"type"`, like one in `src/`, no longer hides the dependencies of the package around it, and a `lib/` folder beside it is your own code.
- `pyreon check` and `pyreon plain` read `src/lib/`, and name the build folders with code that they skip. `pyreon check` without paths checks every changed file that git does not ignore, in any folder. It now finds them in a subfolder of a repository and before the first commit; it reported that there were none.
- `pyreon upgrade` migrates the code in `src/lib/`. It leaves build folders and the files git ignores as they are, and names the ones with code, so you can migrate your own code in them by hand. It no longer follows symbolic links. To migrate files an earlier upgrade missed, put the `@pyreon/*` version you upgraded from back in `package.json` and run `pyreon upgrade --write` again. Files that are already migrated stay as they are.
- `pyreon doctor`, `pyreon context` and the native audit read `src/lib/`, and the MCP server finds an API client generated there.
- Atlas finds a workspace package in a folder named `lib`, like `packages/lib`.

**`pyreon check` and `pyreon-lint` fail when a path you pass does not exist.** They passed before, so a CI job with a mistyped or removed path turns red: correct the path, or remove it from the command. The other paths are still checked. `pyreon plain` is a report and names the path without failing.
