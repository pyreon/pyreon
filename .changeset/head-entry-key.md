---
'@pyreon/head': minor
---

`useHead` entries that were keyed by their position (`script`, `style`, `noscript`, and a `meta` or `link` without a natural key) accept `key?: string`. The key replaces the derived one, is scoped to its tag kind, and is never written out as an attribute, so two components can each register an inline script (`script: [{ key: 'consent', children: '…' }]`) and both are kept, in string SSR, stream SSR and on the client. In stream mode a late boundary's keyed script is added without replacing or re-running the shell's. Before, a `key` failed to typecheck and, passed anyway, was written out as a `key="…"` attribute. `NoscriptTag` is exported.

On the client, a `noscript` entry no longer throws during the head sync (it took every tag after it down with it), and re-syncing a `meta`, `link` or external `script` no longer writes the text `undefined` into it.
