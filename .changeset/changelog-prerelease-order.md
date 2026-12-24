---
'@pyreon/mcp': patch
---

`get_changelog` with `since` puts prereleases in their numeric order: since `1.0.0-rc.9` now includes the notes of `1.0.0-rc.10`. They were compared as text, where `rc.10` comes before `rc.9`.

`since` also takes `v1.0.0-rc.9`. A range, a tag or other text that is no version is answered with what is expected; it returned the notes of every version before.
