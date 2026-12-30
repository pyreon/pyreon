---
"@pyreon/zero-content": patch
---

The body of an RSS item (`seo.rss` with `content: 'full'`) has the same text as the page. It was read with other Markdown rules:

- `10:30` and `test:e2e` lost what comes after the colon.
- Two numbers with a tilde, as in `~86% … (~+28%)`, struck out the text between them.
- `::: tip` with a space, `import` lines and `{/* comments */}` were shown as text.
- The title of a callout in braces, `:::tip{title="…"}`, was lost.
- The braces of a formula were lost. A formula and a diagram are a code block with their source now.
- HTML tags were dropped, so the cells of a `<table>` or the items of a `<ul>` ran together. A tag stays, with attributes such as `href`, `src`, `alt` and `title`.
- A link or an image has an address of the site, or one with `http(s)`, `mailto` or `tel`. Any other address is left out.

On a page:

- A link and an image by name work: `[text][id]` or `![alt][id]` with `[id]: /url` below. They left a note about an unhandled node in the text.
- A block with a name that is not known, such as `:::success`, shows its title and what is inside it instead of such a note, and the build names it once.
- `:::caution` and `:::important`, which other tools have, are callouts: they look like `:::warning` and `:::info`.
