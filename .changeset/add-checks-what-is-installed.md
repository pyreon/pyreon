---
'@pyreon/cli': patch
---

`pyreon add` and `pyreon upgrade` compare versions by the rules of semver, and `pyreon add` checks the whole project before it picks a version.

- `1.0.0-rc.10` comes after `1.0.0-rc.9`, so `pyreon upgrade` takes the last candidate as its target. A prerelease such as `0.61.0-next-20261124` is read whole.
- `pyreon add` stops when any `@pyreon/*` range in `package.json` does not take the installed version, whichever of the two is newer, and names the step to run first. For a project whose `overrides` or `resolutions` hold another version, it also prints the command with that version. When two ranges exclude each other, it names `pyreon upgrade --write`. `workspace:`, `catalog:` and tags such as `latest` do not stop it.
- When there is a lockfile and a package is not installed, it asks for the install first, with the command of your package manager.
- A name that no npm package can have, or a version with characters that no version has, is refused. The printed command, also in `--json`, has quotes around everything a shell would read in another way.
- `packageManager` in `package.json` decides on the package manager, before the lockfile beside it. The nearest folder that has one of the two counts.
- When the install fails, the message says that a package newer than your version comes with `pyreon upgrade`.
