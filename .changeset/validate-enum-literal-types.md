---
'@pyreon/validate': patch
---

`s.enum(['open', 'paid'])` infers `'open' | 'paid'` for a list written inline. It inferred `string`; `as const` is no longer needed.
