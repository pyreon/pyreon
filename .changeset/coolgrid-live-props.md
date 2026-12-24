---
'@pyreon/coolgrid': patch
---

A live prop on `Container`, `Row` or `Col` stays live. A `class`, `id` or `aria-label` that reads a signal kept its first value.

The `as` of a `Container`, `Row` or `Col` sets its tag. It was ignored. For a `Row` or a `Col` it comes before the `rowComponent` or `colComponent` of the parent; `component` still comes first.
