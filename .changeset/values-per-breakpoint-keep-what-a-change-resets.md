---
'@pyreon/unistyle': minor
'@pyreon/elements': patch
'@pyreon/coolgrid': patch
---

A declaration that stays the same is written again at a breakpoint where a change resets it:

```ts
.theme({ background: ['red', 'blue'], backgroundSize: 'cover' })
// from the second breakpoint on: background: blue; background-size: cover;
```

The same goes for `font` and `lineHeight`, `borderTop` and `borderColor`, `inset` and `top`, `margin-inline` and `margin-left`, for blocks such as `&:hover` and `&:focus`, and for a value that comes back at a larger breakpoint.

- A function inside the CSS of a component with values per breakpoint is called with the props of the element, also in `extendCss` and in the `css` prop of `Element`, `Row` and `Col`: `` css`color: ${(p) => p.theme.colors.primary};` ``.
- Two components that are given the same theme object each write their own CSS.
- `value()` writes the unit it is asked for: `value(32, 16, 'em')` is `2em`, `value(50, 16, '%')` is `50%`. It wrote `rem`.
- `createMediaQueries()` works without `rootSize`.
- A comment with a `;` or a brace in it does not split a declaration.

**Changed:** `extendCss()` with a callback returns the result of the `css` tag, not a string. Inside a template nothing changes; for text, use `String(result)`.

Upgrade: manual — where your own code reads the result of `extendCss()` as a string, wrap it in `String()`.
