---
'@pyreon/reactivity': patch
---

Getters, setters and frozen objects work in a store (`createStore`, `shallowReactive`, and an object in `state()` of Plain Mode):

- A getter follows what it reads. `cart.total` with `get total() { return this.items.length }` runs its effects again when an item is added, and a read outside an effect gives the value of now. The getters of a class are followed as well, those of its parent class too.
- A setter tells the readers of every field it writes, once for all of them.
- A frozen object can be part of a store, or the store itself: what is nested in it can be read and is followed. A write to the frozen object throws the `TypeError` that JavaScript throws.
- `reconcile` takes frozen answers, one after the other, and touches only the fields that changed. It leaves a property alone that has only a getter.
- `Object.freeze(store)` and `Object.defineProperty(store, …)` reach the readers.

A getter of a class instance that uses a private field (`#count`) runs on the instance and is not followed. A warning in development says so once, and what to do.

Upgrade: manual — a getter now runs with the store as `this`, so a part of the store that it returns is the store of that part, not the bare object. For instances of a class that is not yours and compares its parts by identity, use `markRaw(instance)`, as the guide says for such instances.
