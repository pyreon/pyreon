---
'@pyreon/styler': patch
---

An interpolated value stays in the CSS rule of its component, on the server and on the client. This holds for `styled()`, `css`, `useCSS`, `keyframes` and `sheet.insert`: the sheet writes their CSS as a text that ends where its rule ends.

- A declaration that would end the rule is not used: a `}` that closes nothing (`red}`), a quote without its pair (`it's`), a `\` at the very end of the CSS. The sheet writes `!!` in that place, browsers skip the declaration and read on, so the other declarations stay.
- A bracket that is still open at the end (`rgb(1, 2, 3`) holds what follows it, as in a browser, and is closed at the end of the component's CSS. An unquoted `url(` without its `)` takes what follows it too, and is not used. A `\` in front of a `;` makes that `;` part of the value, so the next declaration goes with it, as in a browser.
- Two spellings that browsers read in different ways are not used either: an unquoted `url()` with a space in the middle (`url(a \)b.png)`; quote it, or escape the space), and a function whose name is `url` only after decoding escapes or in some browsers (`\75rl(…)`), when quotes, brackets, escapes or `*` are in its parentheses.

A development build warns and shows the text before and after. The check runs once per distinct CSS text; a text the sheet already knows costs nothing extra. CSS that is well formed is written as before.

`createGlobalStyle` has no rule of its own around the text, so a value in it is still CSS for the whole page. New is that global CSS with a missing `}` ends before the rules after it, and that the server and the client keep the same rules of it.

Nested at-rules are found where a browser finds them: an at-rule that ends with `;` (`@media print;`) no longer absorbs the block after it, and braces in escapes, parentheses and `url()` with an escaped `)` do not end a block. Named `@layer` blocks nested more than nine levels deep stay nested instead of overflowing the stack.

For a value the app does not control, use the `style` prop or a CSS variable.
