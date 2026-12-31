---
"@pyreon/lint": patch
---

`pyreon/no-window-in-ssr` knows which names a file declares itself, and where each of them counts.

```ts
export function label(config: { window?: string }) {
  const { window } = config // was reported here
  return window // and here
}
```

It knew parameters, imports and `const location = …`. Now it knows every declaration: names from object and array patterns, of a loop, a `catch` or a `switch`, functions, classes, enums and namespaces, also in a function that stands above the declaration.

A name counts only in the block that declares it, as in the language. So the rule can report a line that it missed before:

- `location.href` after `for (const location of list) { … }`: the loop no longer hides the browser's `location` in the rest of the file.
- `window.data` in a file with `declare const window: …`: this line only tells TypeScript about the global, and the read still fails on the server. Guard it, or move it into `onMount`.

Upgrade: none
