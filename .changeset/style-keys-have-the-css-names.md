---
"@pyreon/unistyle": minor
"@pyreon/rocketstyle": minor
"@pyreon/cli": minor
"@pyreon/lint": patch
"@pyreon/loom": patch
---

The sides of a border and the corners of a radius have one name each, the one of CSS. 0.62 takes both names for most of them:

| Before | Now |
| --- | --- |
| `borderWidthTop`, `borderStyleTop`, `borderColorTop` (and the other sides) | `borderTopWidth`, `borderTopStyle`, `borderTopColor` |
| `borderWidthX`, `borderWidthY` (and style, colour) | `borderXWidth`, `borderYWidth` |
| `borderRadiusTopLeft` (and the other corners) | `borderTopLeftRadius` |
| `borderRadiusTop` (and the other sides) | `borderTopRadius` |

The old names draw nothing. They are a type error that names the right key, also in the base look of a component, where a key of your own is still fine, and in development the console says the same.

**A side wins over the whole in any order,** as `paddingTop` does with `padding`:

```ts
.theme({ borderTopWidth: 0, borderWidth: 1 })
// 0.62: a line on all four sides, because `borderWidth` comes later
// now:  no line on top, in both orders
```

**Every key writes its own declaration** where it stands. Of a whole and its sides one value was made, for `padding`, `margin`, `inset`, `borderWidth`, `borderRadius` and the others. So these work now, and the browser no longer drops the whole declaration:

```ts
.theme({ padding: '4px 8px', paddingTop: 2 })
.theme({ borderColor: 'red', borderBottomColor: 'inherit' })
.theme({ borderRadius: 32, borderTopLeftRadius: '30% 35%' })
```

**Changed:** between a physical side and a logical one the later key wins, as for all other keys. `{ paddingTop: 1, paddingInlineStart: 5, paddingLeft: 8 }` has 8 on the left. It had 5, because `paddingLeft` was written with `paddingTop`.

`cpseStyled` gives a component another class when its rules change, for a side that comes and goes or another CSS variable: `styles={() => ({ padding: 8, paddingTop: open() ? 16 : undefined })}`.

In `cpseStyled` a side stays on top of a whole that changes at the next breakpoint: `{ padding: [8, 16], paddingTop: 2 }` has 2 on top at every width.

About 55 more CSS properties have a key, among them `pageBreakBefore`, `strokeColor`, `hangingPunctuation`, `maskBorder`, `columnWrap` and `caretShape`.

**Changed:** a value that a component keeps in its theme for its own styles is written as CSS too if its name is one of the new keys. These are: `animationTrigger`, `borderShape`, `borderBlockStartRadius`, `borderBlockEndRadius`, `borderInlineStartRadius`, `borderInlineEndRadius`, `caretAnimation`, `caretShape`, `colorRendering`, `columnHeight`, `columnWrap`, `flexLineCount`, `fontSynthesisPosition`, `frameSizing`, `hangingPunctuation`, `interactivity`, `interestDelay` with `Start` and `End`, `linkParameters`, `maskBorder` with `Outset`, `Repeat`, `Slice`, `Source` and `Width`, `pageBreakBefore`, `pageBreakAfter`, `pageBreakInside`, `readingFlow`, `readingOrder`, `scrollAxisLock`, `scrollInitialTarget`, `scrollMarkerGroup`, `scrollTargetGroup`, `speakAs`, `strokeColor`, `textFit`, `textSpacingTrim`, `timelineTrigger` with `Name`, `Source` and the ranges, `triggerScope`, `viewTransitionScope`, `windowDrag`, and the names for more than one side: `borderXWidth` and `borderYWidth`, the same for style and colour, `borderTopRadius`, `borderBottomRadius`, `borderLeftRadius` and `borderRightRadius`. Use a name of your own, such as `markerStrokeColor`.

`WebkitLineClamp`, `MozAppearance`, `lineClamp`, `boxOrient` and `fontSmooth` never drew anything. They are a type error now. In development the console names a key that draws nothing and says what to write, here `'-webkit-line-clamp'`.

Upgrade: codemod unistyle-css-names — it renames the keys in the styles of your components and lists what may be something else, a style with both names, and a side written before the whole. Rename a value of your own that has one of the new names by hand.
