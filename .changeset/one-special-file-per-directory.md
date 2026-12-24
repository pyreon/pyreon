---
'@pyreon/zero': minor
---

A directory has one `_layout`, `_error`, `_loading` and `_404` file, whatever the extension (`_not-found` is another name for `_404`). A second one, such as `_layout.ts` beside `_layout.tsx`, stops the build and shows as an error in `zero dev`. The message names both files.

The reason: which of the two files was used depended on the order in which the file system lists them, so it could differ between two machines.

Upgrade: manual — 0.59.1 used one of them and named it in a warning, and the error names it too. Keep that one, move the other's `middleware` into it, and delete the other.
