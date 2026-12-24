---
'@pyreon/vue-compat': minor
---

**Breaking:** `shallowReactive()` is shallow, as in Vue; before, it was the same as `reactive()`. See [the upgrade guide](https://pyreon.dev/docs/upgrading-to-v1#upgrading-from-0591-to-060).

The proxies of `reactive()` and `readonly()` behave like those of Vue 3.5.48, compared with it in random programs of reads and writes:

- An object has one proxy in a component: `state.selected === row` works, and `list.includes(row)` with the object and with its proxy.
- `markRaw()` counts at every depth. A `Date`, a DOM element, a frozen object and a VNode are handed out as they are.
- `Map` and `Set` are followed per key, `in`, `Object.keys()` and `hasOwnProperty()` are followed, and `readonly()` works on them.
- `isShallow()` is exported.
- `watch()` takes a number of levels as `deep`, and does not call back when a getter gives the same object again. A watcher of a ref is called after `triggerRef()`, also when the ref holds a list.
- An element that a function ref stores in a reactive list, record or `Map` no longer renders the component without end.

`ref()` keeps its value as it is, as before: a change inside an object is not tracked. Replace the object, call `triggerRef()`, or use `reactive()`. Writing back the object that a ref holds already renders nothing any more.
