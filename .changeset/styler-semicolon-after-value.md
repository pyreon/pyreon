---
'@pyreon/styler': patch
---

The `;` after a custom property with braces stays, so the next declaration is no longer lost: `--x: {a:b}; color: red;` keeps `color` (#5431). The same holds for every value in braces directly behind its colon, such as `initial-value: {a:b};` in `@property`. A `;` in a string, in a `url()` or after an escaped brace also stays. The redundant `;` after a rule (`a{…};b{…}`) is still removed.
