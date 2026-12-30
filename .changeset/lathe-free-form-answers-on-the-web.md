---
'@pyreon/lathe': patch
---

With `target: 'multiplatform'`, a web app accepts free-form JSON in an answer (no schema, a bare `type: object`, `additionalProperties: true`). Before, the generated `.native.tsx` module allowed only a string there, so `<ListOrdersData>` never showed such an answer, and a direct call of the endpoint failed. The same is repaired for a field that is always `null`.

Upgrade: run `lathe generate` again.
