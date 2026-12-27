---
"@pyreon/cli": minor
---

`pyreon upgrade` works in a workspace with a version catalog. With `"@pyreon/core": "catalog:"` in the packages, one run in the root raises the versions in the catalog and migrates the code of every package:

```bash
npx @pyreon/cli@latest upgrade --to 0.62.0          # dry run
npx @pyreon/cli@latest upgrade --to 0.62.0 --write
```

- It reads the catalogs of Bun (root `package.json`) and pnpm (`pnpm-workspace.yaml`), also named ones (`catalog:next`). In the YAML file only the versions change; comments and quotes stay.
- Packages with versions of their own are raised in the same run. Each package is migrated from the version it is on, and the report says which one that is.
- In the folder of one package, the command prints the one to run in the root.

With `--json`, each entry of `changes` now also has the `file` it is in.

A workspace without a catalog works as before: the command raises one package, and names the others.

Upgrade: none
