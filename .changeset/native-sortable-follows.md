---
"@pyreon/dnd": patch
---

On iOS and Android, `axis` and `disabled` of `useSortable` can be a prop, a signal or any other expression, and the list follows them, as on the web. `messages` gets a warning by name, like `label`: screen readers use the accessibility label of the row there.

Upgrade: none
