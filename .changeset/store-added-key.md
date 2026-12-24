---
'@pyreon/reactivity': patch
---

A store follows a property that it does not have yet: `effect(() => state.user?.name)` runs when `state.user` is added, and `state.items[0]` when the first entry comes. Before, it never ran again. And after `state.items.length = 0` the entries are gone: `state.items[0]` still returned the old one, and who had read it was not told.

It also needs less memory: a property gets its signal with the first read, not with a write that nobody follows, and the signals of deleted keys go once nobody follows them.
