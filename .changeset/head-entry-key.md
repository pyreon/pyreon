---
'@pyreon/head': minor
---

`useHead` entries that were keyed by their position (`script`, `style`, `noscript`, and a `meta` or `link` without a natural key) accept `key?: string`. The key replaces the derived one, is scoped to its tag kind, and is never written out as an attribute, so two components can each register an inline script (`script: [{ key: 'consent', children: '…' }]`) and both are kept, in string SSR, stream SSR and on the client. In stream mode a late boundary's keyed script is added without replacing or re-running the shell's. Before, a `key` failed to typecheck and, passed anyway, was written out as a `key="…"` attribute. `NoscriptTag` is exported.

Derived keys now name their tag kind (`meta:description`, `script:<src>`), so `meta: [{ name: 'title' }]` no longer replaces the page `<title>` and a meta named `base` no longer replaces `<base>`, on the server (string and stream) and the client. The `data-pyreon-head` marker of a meta or an external script changes with it; on a page an older version served (an ISR cache, say), the client removes those tags on its first sync and writes them again under the new key, so no duplicate is left. Several JSON-LD blocks from different components: keyed `script` entries with `type: 'application/ld+json'` (`jsonLd` stays one block per page).

On the client, a `noscript` entry no longer throws during the head sync (it took every tag after it down with it), and re-syncing a `meta`, `link` or external `script` no longer writes the text `undefined` into it.
