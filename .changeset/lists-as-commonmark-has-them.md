---
"@pyreon/zero-content": patch
"@pyreon/create-zero": patch
---

Lists in Markdown have the markup of CommonMark. In a list without blank lines the text of an item stands directly in its `<li>`; only a list with blank lines has a `<p>` in its items. If your stylesheet sets the space between items through `li > p`, set it on `li` too.

A checklist (`- [x]`) has GitHub's class names, `contains-task-list` on the list and `task-list-item` on the item, and the text of an item is the `<label>` of its checkbox. The blog template shows the box where the bullet would be.

A callout or `:::details` inside another one keeps its text, and so do formatted words in a `[label]`. The excerpt of a page is its first paragraph outside a callout; a page with no other paragraph takes the first one in a callout.
