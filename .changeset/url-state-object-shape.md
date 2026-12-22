---
'@pyreon/url-state': patch
---

`useUrlState` with an object default checks the value in the URL against the shape of the default, as it already did for array elements and numbers.

Every key of the default must be there, with the same JSON type, at any depth; otherwise the whole value falls back to the default, with a development warning that names the key. A key that the default does not have is kept. `null`, `[]` and `{}` in the default accept anything of their kind.

If a field is optional, leave it out of the default. If it can be `null`, use `null` as its default. For any other rule, pass your own `deserialize`.
