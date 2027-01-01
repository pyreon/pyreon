---
"@pyreon/create-zero": minor
---

The import strategy of a new app has one flag, `--packages meta|individual`. Its second name `--package-strategy` is refused with a message that says so.

Upgrade: manual — write `--packages` where a script calls `create` with `--package-strategy`.
