---
'@pyreon/vue-compat': patch
---

`defineAsyncComponent({ suspensible: false })` in several places of a page that hydrates: a load that fails is one request, and every place shows its error. The second place loaded again, and from the third on a place stayed empty (#5475).

Upgrade: none
