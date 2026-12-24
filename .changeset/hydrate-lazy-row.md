---
'@pyreon/runtime-dom': patch
---

A list whose rows are `lazy()` components can be sorted after hydration. When the chunk came after the page was hydrated, the next change of the order did not end and the page stood still, or a row ended up behind the list. A list that cannot move a row because other code has removed nodes of it stops with an error now.

A list whose update threw, because it could not move a row or because the function of a row threw, shows the right rows after its next change. Rows that this update had added stayed on the page, and rows that it had removed did not come back.

An async component that hydrates while a `<Suspense>` around it shows its fallback works afterwards. Its signals did not reach the page.
