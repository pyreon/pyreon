---
'@pyreon/styler': patch
---

An interpolated value stays in the CSS rule of its component. The sheet writes every component's CSS (`styled()`, `css`, `useCSS`, `keyframes`, `sheet.insert`) as one closed rule: a `}` that closes nothing is dropped with its declaration, and a brace, bracket or quote that is still open at the end is closed there. The other declarations stay, and a development build warns. The check runs once per distinct CSS text; a text the sheet already knows costs nothing extra.

Nested at-rules are found where a browser finds them: an at-rule that ends with `;` (`@media print;`) no longer absorbs the block after it, and braces in escapes, parentheses and `url()` with an escaped `)` do not end a block.

For a value the app does not control, use the `style` prop or a CSS variable.
