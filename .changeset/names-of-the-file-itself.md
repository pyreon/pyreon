---
"@pyreon/lint": patch
---

`pyreon/no-window-in-ssr` no longer reports a name that the file declares itself.

```ts
export function label(config: { window?: string }) {
  const { window } = config // was reported here
  return window // and here
}
```

It knew parameters, imports and `const location = …`. Now it also knows names from object and array patterns (renamed, with a default, nested, `...rest`), of a `for…of` loop and of a `catch`, and functions, classes and enums, also in a function that stands above the declaration. A default that reads a global, `const { width = window.innerWidth } = props`, is still reported.

Upgrade: none
