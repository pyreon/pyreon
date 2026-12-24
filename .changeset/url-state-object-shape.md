---
'@pyreon/url-state': minor
---

`useUrlState` with an object default checks the object in the URL against the shape of the default, and says in development when a value you set would not survive a reload.

**What changes for an app with existing links.** A link whose object lacks a key of the default, or has another type for it, now gives the whole default. Before, the object came through as it was:

```ts
const range = useUrlState('range', { min: 0, max: 100 })
// ?range={"min":5}             before: { min: 5 }             now: { min: 0, max: 100 }
// ?range={"min":"5","max":50}  before: { min: '5', max: 50 }  now: { min: 0, max: 100 }
```

If links with only some of the keys must keep working:

- **An optional field:** leave it out of the default. A key that the default does not have is kept.
- **A field that can be `null`:** use `null` as its default. It accepts any value.
- **Any other rule,** such as filling in what is missing: pass your own `deserialize`, for example `(raw) => ({ min: 0, max: 100, ...JSON.parse(raw) })`.

The check goes through the whole object: every key of the default with the same JSON type, at any depth, and array elements like the default's first. `[]` and `{}` in the default accept anything of their kind. In development a warning names the key.

**`set()` warns in development** when a reload would not show the value again, for example `set({ b: 1 })` with the default `{ a: '' }`, or `NaN` for a number. The value is still set and written, as before. Production has no such check.
