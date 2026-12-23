---
'@pyreon/cli': patch
---

`pyreon upgrade` codemods are safer on real code:

- They no longer delete comments. `internal-exports-subpath` dropped every comment inside an import list it split; each comment now moves with the name it is written next to.
- `zero-remove-vite-option` no longer comments out the options that follow `vite` on the same line.
- `router-server-loader-functions` no longer adds its import above a shebang, a `@ts-check` header or a directive, or in the middle of a line.
- A file with CRLF line endings keeps them on the lines a codemod adds.
- What a codemod leaves to you is listed under "by hand", with file, line and what to do (`byHand` in `--json`). A file is left as it is and listed there when the rewrite would delete a comment, would not parse, or would split an import below a line directive such as `@ts-expect-error`, or when the codemod fails on it. When the reason is one import, the others of that file that have to move are listed too. The other files are still migrated, and `pyreon upgrade` then exits with code 2.
- Code that no codemod read is named: build folders such as `lib/`, and files that git tracks but ignores (`skipped` in `--json`). Your own `src/lib/` is read now.
