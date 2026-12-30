---
"@pyreon/styler": patch
"@pyreon/rocketstyle": patch
---

TypeScript accepts what `keyframes` returns in `css`, in `styled` and in the `css` of Rocketstyle's `.styles()`: ``css`animation: ${pulse} 1s` ``. It worked at run time already. The `css` of `.styles()` also accepts a `css` result of `@pyreon/styler`.

The development build warns when a `@keyframes`, `@font-face` or another at-rule that counts only at the top level of a stylesheet stands inside the CSS of a component. Browsers ignore it there without a message.
