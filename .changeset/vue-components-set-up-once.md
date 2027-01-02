---
"@pyreon/vue-compat": minor
"@pyreon/runtime-dom": minor
"@pyreon/reactivity": patch
"@pyreon/compiler": patch
---

A component of `@pyreon/vue-compat` is set up once, as in Vue, and an update changes the page instead of making it again.

```tsx
const Counter = defineComponent({
  props: { label: { type: String, required: true } },
  setup(props) {
    const count = ref(0)

    return () => <button onClick={() => count.value++}>{props.label}: {count.value}</button>
  },
})
```

- **The elements stay.** A field keeps the focus, the cursor and what is typed while the component around it renders, a list keeps its place, and the page of a server is taken over as it is.
- **A child keeps its state when its parent renders again**, as long as it has the same place and the same `key`.
- **A component follows everything its render function reads**, also a `ref`, a `reactive()` object or a `computed()` from outside of it. `{cart.value.length}` needs no function around it.
- **`props` is one object with the newest values.** `watch(() => props.id, load)` calls `load` when the parent gives another `id`.
- **`ref()` is deep.** `list.value.push(row)` and `form.value.name = 'Ann'` are changes, and an object has one proxy in the whole app.
- Hooks and watchers run in Vue's order: watchers before the render, `updated` once for all changes of a tick, `onBeforeMount` before the first render, `onBeforeUnmount` while the elements are still there.
- **One that fails alone.** A `setup()` or a first render that throws leaves the rest of the page, and a render that fails comes back with the next change.
- **`style` takes a list**, `style={[base, { color: color.value }]}`, as `class` does. Its entries are objects, CSS text or lists, and a later one wins. A list set nothing before, and a `class` or `style` object that changed in place was not seen.
- New: `app.unmount()`, and `once` for `watch()`.
- An element takes a list of handlers, `onClick={[save, close]}`, and `onClickOnce` and `onScrollPassive`. `emit('my-event')` calls `onMyEvent`, and a prop can be given as `my-prop`. `data-open={false}` says `false`, and a `<select>` whose value goes back to `null` shows no option.
- A component that asks for a render in every render is stopped after 100, and the message names it.

In React and Preact mode a ref and a layout effect now find their element in the document also when the component stands inside an element of a Pyreon component, and an error in a ref function goes to the error boundary around the element. `memo()` answers before its component runs, so a parent with many children that stay the same renders faster. An element whose class is `undefined` or `null` has no `class` attribute, as in React, Preact and Vue; it had an empty one.

The layer is compared with Vue 3.5 by pages that run in both. It is made for moving an app over step by step and does not save bytes: a page with one counter is about 30 KB (gzip) with it, 22 KB with Vue and 17 KB written in Pyreon.

Upgrade: manual — three things are as in Vue now, so code that was written for Vue has them already.

**`setup()` runs once.** What stands in it is read once: read a prop in the render function, and make a `computed()` of a value that follows a `ref`.

```tsx
// before
setup(props) {
  const { label } = props
  const text = `${count.value} items`

  return () => <p>{label}: {text}</p>
}
// after
setup(props) {
  const text = computed(() => `${count.value} items`)

  return () => <p>{props.label}: {text.value}</p>
}
```

A component that returns its elements without a render function runs again as a whole, as before.

**The elements and the children stay.** `onMounted()` runs once. Work for every change belongs into a `watch()` or `onUpdated()`, and another `key` starts a child over.

```tsx
// before: ran again with every render of the parent
onMounted(() => load(props.id))
return () => <Editor document={props.id} />
// after
watch(() => props.id, load, { immediate: true })
return () => <Editor key={props.id} document={props.id} />
```

**`ref()` follows what is inside its object.** Its value is a proxy. Take `shallowRef()` for an object of another library, or for a large list that you only replace, and compare objects with `toRaw()`.

```tsx
// before
const chart = ref(null)
const isSelected = selected.value === row
// after
const chart = shallowRef(null)
const isSelected = toRaw(selected.value) === toRaw(row)
```
