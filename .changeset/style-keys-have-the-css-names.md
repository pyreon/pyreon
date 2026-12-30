---
"@pyreon/unistyle": minor
"@pyreon/rocketstyle": minor
"@pyreon/cli": minor
"@pyreon/lint": patch
"@pyreon/loom": patch
---

The sides of a border and the corners of a radius have one name each, the one of CSS:

| Before | Now |
| --- | --- |
| `borderWidthTop`, `borderStyleTop`, `borderColorTop` (and the other sides) | `borderTopWidth`, `borderTopStyle`, `borderTopColor` |
| `borderWidthX`, `borderWidthY` (and style, colour) | `borderXWidth`, `borderYWidth` |
| `borderRadiusTopLeft` (and the other corners) | `borderTopLeftRadius` |
| `borderRadiusTop` (and the other sides) | `borderTopRadius` |

The old names draw nothing. They are a type error, also in the base look of a component, where a key of your own is still fine, and in development the console says which key to write.

**A side wins over the whole in any order,** as `paddingTop` does with `padding`:

```ts
.theme({ borderTopWidth: 0, borderWidth: 1 })
// 0.62: a line on all four sides, because `borderWidth` comes later
// now:  no line on top, in both orders
```

In development the console also names a key that is a CSS property under a name nobody draws, such as `WebkitLineClamp`, and says what to write.

Upgrade: codemod unistyle-css-names — it renames the keys in the styles of your components and lists what may be something else, a style with both names, and a side written before the whole.
