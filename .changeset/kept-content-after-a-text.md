---
"@pyreon/runtime-dom": patch
---

An element with content that you keep in a variable stays on the page when the expression that shows it runs again, also where a text stood before it:

```tsx
const field = <label>Note <input name="note" /></label>

return <p>{count() > 0 ? field : 'Nothing yet'}</p>
```

Before, the field was put into the page anew with every further change of `count`, and lost its focus.

Upgrade: none
