---
'@pyreon/zero-content': patch
---

A soft line break next to a link, emphasis, inline code, an image or an inline component renders as one space, as CommonMark gives it (`it.⏎[Read more]` was `it.Read more`, `**bold**⏎word` was `boldword`). A line ending inside inline code is a space too, heading text in the `headings` export has its soft breaks as spaces, and a hard break separates words in `excerpt`. Hard breaks, code blocks and block boundaries are unchanged.
