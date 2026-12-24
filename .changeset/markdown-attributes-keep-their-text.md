---
'@pyreon/zero-content': patch
---

`:::mermaid` and `:::math` blocks in Markdown pass on the text as you wrote it. A diagram with more than one line reached Mermaid with `\n` as two characters and was not drawn, a LaTeX command such as `\frac{a}{b}` reached KaTeX with two backslashes, and a page with a quote in such a block, for example `A["Label"]`, did not compile. The same holds for the label of a `:::details` block and for attributes of components in MDX that contain a quote, a backslash or an entity such as `&lt;`. Pages without these compile to the same code as before.

A paragraph that starts in lower case stays below the block that ends before it. The closing `:::` and that paragraph were read as the start of a new block, so "where a is x." below a formula was gone, and after a `:::tip` the rest of the page stood inside the callout. A formula or a diagram is also cut out of the page at the right place when a fence has a space (`::: math`), when a block earlier on the page has one, and when the fence has more than three colons.
