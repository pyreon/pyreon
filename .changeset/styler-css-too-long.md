---
'@pyreon/styler': patch
---

A part of a CSS text that is too long for the JavaScript engine is an error that names the reason. Safari and Bun give up on several 100,000 characters without a `;` or a closing quote, and the error was only `null is not an object`. A development build shows the text and what to check.
