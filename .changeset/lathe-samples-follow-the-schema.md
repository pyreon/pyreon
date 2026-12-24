---
'@pyreon/lathe': patch
---

Mock fixtures, `@example` values and preview data follow the schema to its end. Fields nested deeper than six levels were `null`, which the generated client rejected. Now only a model inside itself ends a sample, with a value its schema accepts: the optional field is left out, the list is empty, or the value is `null` or the next member of the union. A model that requires itself, so that nothing satisfies it, is the new note `no-finite-value`. Lists with `uniqueItems` hold no repeats, a spec example is checked at every depth, and against its `format` and `additionalProperties` too, and a fixture that would pass 2000 values gets shorter inner lists.

`lathe diff` compares inline types at every depth. It stopped after six levels, so a change below was not reported.

Upgrade: manual — where a spec has inline types nested deeper than six levels, the first `lathe diff` against a surface of an older version reports their fields as changed. They count as breaking, so run `lathe generate` and commit the new surface before a job with `--fail-on-breaking`.
