---
'@pyreon/unistyle': minor
'@pyreon/rocketstyle': patch
'@pyreon/atlas': patch
---

Every CSS property has a theme key. About 200 are new, such as `scrollMarginTop`, `borderTopWidth`, `mask`, `strokeWidth`, `animationTimeline`, `anchorName`, `viewTransitionName` and `cornerShape`.

A key with a hyphen is a CSS name and is written as it is, so a theme can set a CSS variable or a vendor property:

```ts
.theme({ '--gap': '8px', padding: 'var(--gap)', '-webkit-line-clamp': 3 })
```

- A plain number becomes a length for `letterSpacing`, `wordSpacing`, `textIndent`, `flexBasis`, `columnWidth`, `perspective`, `outlineOffset`, `outlineWidth`, `scrollMargin`, `scrollPadding` and the other lengths. It was written without a unit, which no browser accepts. `gridColumnStart`, `fontSizeAdjust` and `fontStretch` keep a plain number.
- `userSelect` works in Safari versions that know only `-webkit-user-select`.
- `backgroundImage` puts quotes around an address with a space, a quote or a bracket: `/my photo (1).png`.
- A look in `.states()`, `.multiple()` or `.params()` in which no key is a CSS property is a type error that names the look.
- The types accept `var(--x)`, `clamp()`, `min()`, `max()`, `env()`, all units and all colour functions. `order`, `flexGrow` and `flexShrink` accept a variable too.

**Changed:** a specific property wins over its shorthand, whatever the order of the keys. `{ lineHeight: 2, font: '1rem serif' }` now has the line height of 2. Before, the later key won. Where a shorthand should reset a specific property, leave the specific property out, or set it to `undefined`.

A value that a component keeps in its theme for its own styles is written as CSS too if its name is one of the new keys, for example `offset`, `page`, `mask`, `fill`, `stroke`, `marker` or `zoom`. Use a name of your own, such as `markerColor`.

Upgrade: manual — where a theme sets a shorthand after one of its specific properties (`borderColor`, then `border`), remove the specific one. Rename a value of your own that has the name of a CSS property.
