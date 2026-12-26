---
'@pyreon/solid-compat': patch
---

`setStore` takes values of its own store, as often as you like:

```tsx
setState('items', [...state.items, item])
setState('items', state.items.map((it) => (it.id === id ? { ...it, done: true } : it)))
setState('selected', state.items[0])
```

A list made like this ended in a `RangeError`, or in a loop without an end, when it was read or changed again. The same steps on `solid-js` 1.9.21 now leave the same state.

What you may also notice:

- `<For>` over a store makes only the row of a changed item again. It made all of them again after every change.
- Getters in a store are followed, a `Date`, a `Map` or a class instance stays what it is, and a key may have a dot in it.
- Paths take ranges, `{ from, to, by }`, and lists of keys.
- `setStore('key', undefined)` takes the key away, as in Solid.
- `Object.getOwnPropertyDescriptor(state, 'key')` gives a getter, as in Solid.
- An object that left the store keeps its keys and values for the code that holds it, as in Solid.

One difference to Solid stays: an object that changed is a new one, so `state.items.indexOf(row)` finds only a row that has not changed. The docs say [what that means for your code](https://pyreon.dev/docs/solid-compat#a-changed-object-is-a-new-one).

Upgrade: manual — search for `in state` and `Object.keys(state)` where you set a key to `undefined`: the key is gone now. Everything else stays as it is.
