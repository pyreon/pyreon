---
"@pyreon/cli": patch
---

`pyreon upgrade` lists a change that you make in one place once. The codemod `one-name-per-concept` printed a line for each place an object with an old name goes to, so one helper function could fill the list with hundreds of lines. It now prints the line of the member to rename, with the number of places and the first three of them:

```text
src/http.ts:2: `timeout` of `via()` is `timeoutMs` where it goes: rename it here, and what else reads it. Seen in 187 places: src/venues.ts:12, src/venues.ts:31, src/week.ts:8 … (one-name-per-concept)
```

The same holds for a type of your own that a renamed result goes into.

Upgrade: none
