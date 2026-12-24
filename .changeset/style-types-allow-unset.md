---
'@pyreon/core': patch
---

The types of `style` take what a condition gives, and custom properties.

- A property, the whole `style` and a function that gives it can be `null`, `undefined` or `false`: `style={{ background: active() ? 'red' : null }}`, `style={open() && { color: 'red' }}`. `true` stays an error.
- `style={{ '--progress': '40%' }}` is typed on every element. A misspelled name such as `colour` is still an error.
