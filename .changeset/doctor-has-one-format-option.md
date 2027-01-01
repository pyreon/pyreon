---
"@pyreon/cli": minor
"@pyreon/zero-cli": patch
---

`doctor()` of `@pyreon/cli` has one option for its output, `format: 'text' | 'json' | 'gha'`. `json`, which every caller had to pass, is gone: `json: true` without a `format` stops with a message that names `format`. The flags of `pyreon doctor` and `zero doctor` stay as they are, `--json` too.

Upgrade: manual — in a script that calls `doctor()`, write `format: 'json'` for `json: true`, and remove `json: false`.
