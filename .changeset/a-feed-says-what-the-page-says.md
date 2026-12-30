---
"@pyreon/zero-content": patch
---

The body of an RSS item (`seo.rss` with `content: 'full'`) has the same text as the page. It was read with other Markdown rules:

- `10:30` and `test:e2e` lost what comes after the colon.
- Two numbers with a tilde, as in `~86% … (~+28%)`, struck out the text between them.
- `::: tip` with a space, `import` lines and `{/* comments */}` were shown as text.
- The braces of a formula were lost. A formula and a diagram are a code block with their source now.

On a page, a link and an image by name work: `[text][id]` or `![alt][id]` with `[id]: /url` below. They left a note about an unhandled node in the text.
