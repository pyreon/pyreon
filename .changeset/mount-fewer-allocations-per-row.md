---
'@pyreon/runtime-dom': patch
---

Mounting a reactive child and a `<For>` row allocates fewer objects. A reactive boundary (`<Show>`, `{() => …}`) no longer creates its own sentinel symbol and no-op cleanup, and skips the cleanup call while nothing is mounted. An accessor child no longer declares a placeholder-removal closure. A `<For>` row (client-mounted or hydration-adopted) runs its row frame inline instead of through a callback closure and a `{ result, scope }` object. No behaviour change.
