---
"@pyreon/zero-content": patch
"@pyreon/create-zero": patch
---

A table in Markdown stands in a `<div class="table-scroll">`. Give that box `overflow-x: auto`, and a wide table scrolls in it instead of widening the page, while the `<table>` keeps its columns and its role for screen readers. The blog template has the rule.

Upgrade: manual — if your stylesheet gives `table` itself `display: block` and `overflow-x: auto`, move the two to that box.
