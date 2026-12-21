---
'@pyreon/vue-compat': patch
---

Document that a prop's default factory runs again when a parent re-render recreates the child: the new instance gets a new default object, and changes made to the previous one are gone.
