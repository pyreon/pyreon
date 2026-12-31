---
title: '@pyreon/vue-compat'
description: Vue 3 Composition API that runs on Pyreon's fine-grained reactive engine.
---

`@pyreon/vue-compat` provides a Vue 3 Composition API-compatible layer -- `ref`, `computed`, `reactive`, `watch`, lifecycle hooks, `defineComponent`, and more -- all running on Pyreon's signal-based reactive engine. If you know the Vue 3 Composition API, you can write Pyreon components with familiar patterns.

<PackageBadge name="@pyreon/vue-compat" href="/docs/vue-compat" />

:::note
The compat layer is at **near-full public-API parity** with Vue, not complete parity, and it is [Experimental](/docs/stability-and-direction#two-tiers-stable-and-experimental), so it can change in a minor release. Check the differences and unsupported APIs on this page before migrating a large app.
:::

## Installation

:::code-group

```bash [npm]
npm install @pyreon/vue-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
npm install -D vite @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/vue-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
bun add -d vite @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/vue-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
pnpm add -D vite @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/vue-compat @pyreon/core @pyreon/reactivity @pyreon/runtime-dom
yarn add -D vite @pyreon/vite-plugin
```

:::

## Quick Start

**1. Turn the layer on** in the Vite config:

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [pyreon({ compat: 'vue' })] })
```

The option points every import from `vue` to this package, and it lets the layer handle the JSX of your app.

**2. Keep your code.** The imports stay as they are:

```tsx title="src/main.tsx"
import { computed, createApp, defineComponent, onMounted, ref, watch } from 'vue'

const Counter = defineComponent({
  name: 'Counter',
  setup() {
    const count = ref(0)
    const doubled = computed(() => count.value * 2)

    watch(count, (value, previous) => {
      console.log(`count: ${previous} -> ${value}`)
    })

    onMounted(() => console.log('Counter is on the page'))

    return () => (
      <button class="counter" onClick={() => count.value++}>
        {count.value} times two is {doubled.value}
      </button>
    )
  },
})

createApp(Counter).mount('#app')
```

Components are functions with JSX: the layer does not read `.vue` files. You can also import from `@pyreon/vue-compat` directly, which is the same code. The examples below do that.

**With TypeScript**, set `"jsxImportSource": "@pyreon/vue-compat"` in `tsconfig.json`, and add a `src/compat.d.ts` that gives the imports of `vue` the types of this package, see [Compat layers](/docs/typescript#compat-layers). A new project made with `--compat vue` has both.

Pyreon's own hooks work in these components too: see [Pyreon's own hooks in a component](#pyreons-own-hooks-in-a-component).

## Key Differences from Vue 3

| Behavior                   | Vue 3                                    | @pyreon/vue-compat                                            |
| -------------------------- | ---------------------------------------- | ------------------------------------------------------------- |
| Reactive engine            | Vue's Proxy-based reactivity             | Pyreon's signal-based reactivity                              |
| `deep` option in `watch()` | Controls deep observation                | **Supported** -- `deep: true`, or a number of levels, tracks what is inside a `reactive()` value the source returns; `watch(reactiveObj, cb)` is deep, as in Vue. What is inside a plain object in a `ref()` is not tracked |
| `computed` setter          | Supported via getter/setter object       | **Supported** -- `computed({ get, set })` is writable; the getter-only form is readonly (throws on write, like Vue) |
| `ref`                      | Deep: a change inside an object is tracked | Keeps its value as it is: replace the object, call `triggerRef()`, or use `reactive()` |
| `reactive`                 | Deep, one proxy per object               | Deep, one proxy per object in each component                  |
| `readonly`                 | A write is ignored, with a warning in development | A write throws an error, on nested objects too |
| `defineComponent`          | Supports Options API and Composition API | **Composition API only** (setup function)                     |
| Templates                  | `<template>` with compilation            | Not supported -- use JSX or `h()` render functions            |
| Components                 | Run setup once, re-render via template   | Run `setup()` again on **every** render. Refs, computeds, watchers and lifecycle hooks keep what the first run made; any other statement in it runs again |
| Plugins / directives       | `app.use()`, `v-model`, `v-if`, etc.     | `app.use(plugin)` calls `plugin.install(app)`; the app has only `mount`, `use` and `provide`, so a plugin that needs `app.component`, `app.directive` or `app.config` fails. Directives are not supported |
| A render that throws, no boundary | Production shows nothing in its place, development keeps the old content | Keeps the old content and reports the error |
| Lifecycle timing           | `beforeMount` vs `mounted` distinction   | No distinction -- both map to `onMount`                       |

## What to change

**Shared state is read in a function.** A `ref` or `reactive` object from outside the component keeps its first value when you read it directly in the JSX, and so does a `computed` over it ([#5450](https://github.com/pyreon/pyreon/issues/5450)). Write the read as a function:

```tsx
const cart = ref<string[]>([])

const CartButton = defineComponent({
  setup() {
    return () => <button onClick={() => (cart.value = [...cart.value, 'Tea'])}>{() => cart.value.length} items</button>
  },
})
```

State that the component creates itself, or gets with `inject`, needs no change.

## Known limitation: a parent re-render mounts its children again

When a component re-renders, the compat layer mounts its child components again instead of updating them in place. In `@pyreon/vue-compat` the child is a new instance: its `ref` / `reactive` state created in `setup()` starts over and its DOM is rebuilt. A prop's default factory (`default: () => ({ … })`) runs again for the new instance, so the child gets a new default object, and changes made to the previous one are gone; within one instance the factory runs once, across the component's own re-renders. Vue keeps the child and updates it.

The component's own elements are made again too, so a template ref gets the new element on each update. Read it in `onMounted`, `onUpdated`, a handler or a watcher. Store the element in a `ref`, a number in a `ref`, and write only when it changes (a `ref` ignores a number it already holds):

```tsx
const height = ref(0)

return () => (
  <p ref={(el) => { if (el) height.value = el.offsetHeight }}>{height.value}</p>
)
```

An element that stores itself asks for a render only when a render has read that place, and only when the element appears or goes: `box.value ? 'on the page' : 'not yet'` is right after a second render, and so is the length of a list that function refs fill. A component still renders without end when one of these happens on every update:

- a watcher copies the element into a second `ref`;
- a watcher or `onUpdated` stores a new object, such as `el.getBoundingClientRect()`.

A template ref shown only by a function that Pyreon calls later (a `<TransitionGroup>` row, a function fallback of core's `<Suspense>`) or by a `computed` of `@pyreon/reactivity` can keep showing the old element. Tracked in [#5249](https://github.com/pyreon/pyreon/issues/5249).

A field is made again too, so it loses the focus while somebody types. That happens when each letter asks for a render: with a string in a ref (`name.value = …`), and with a `reactive()` object of the component. A write **inside** the object of a ref asks for none, so keep a form there:

```tsx
const form = ref({ name: '', email: '' })

return () => (
  <form onSubmit={(e) => { e.preventDefault(); save(form.value) }}>
    <input value={form.value.name} onInput={(e) => { form.value.name = e.currentTarget.value }} />
  </form>
)
```

`save()` gets every letter. Text beside the field that shows the value does not follow: `triggerRef(form)` updates it, and takes the focus as well.

Three kinds of template ref that Vue has are missing: a `ref` on a component stays `null`, a string ref (`ref="box"`, with or without `useTemplateRef`) does nothing, and one `ref` on every element of a list holds only the last element. Use a function `ref` for a list.

What works today:

- Keep state that must survive in a store, or in a `ref`, `reactive` or signal created outside the component. Read it in a function, `{() => count.value}`: a component does not render again when such state changes, so `{count.value}` keeps the old value (Vue follows it). Or lift the state into the parent and pass it down.
- Drive the update through signals so the parent does not re-render: read a `@pyreon/reactivity` signal in a function child, `{() => count()}`, and only that part of the DOM updates.

Real reconciliation, which updates children in place, is planned.

## Pyreon's own hooks in a component

The hooks of Pyreon work in a component of this layer. When the state of the component changes, its body runs again and calls them all again.

**What a `use…` of Pyreon makes lasts as long as the component calls it.** A form keeps what was typed, a query asks once, a table keeps its sorting, a debounced callback keeps its last call, and a connection stays open.

- **The options are those of the last run**, so `onSubmit` sees the state on the screen.
- **What a hook starts with counts once**: the `initialValues`, `schema`, `validateOn` and `debounceMs` of a form, the `features` of a table, the 1 in `useCounter(1)`.
- **A bare `signal()` in the body starts over with each run**, like a `let`. So does what a `create…` function of Pyreon makes. Keep state in `ref()` or `reactive()`.
- Two calls of the same hook are told apart by their order: do not call one of them in an `if`.

This holds since 0.62. Up to 0.61 only the hooks of `@pyreon/hooks`, `useSubscription()` and `useSSE()` lasted: a form started over with each run.

Read what such a hook gives in a function: `{() => size().width}`. The body runs again for the component's own state only, so `{size().width}` keeps the first value.

**`onMount()` and `effect()` of `@pyreon/core` and `@pyreon/reactivity` belong to one run of the body.** What the last run set up ends, and the new run sets it up anew. To load data once, use `useQuery()` or `onMounted()` of this layer.

A component marked with [`nativeCompat()`](/docs/native-compat) runs its body once, as in Pyreon, until a component around it renders again. It cannot use the hooks of this layer.

## API Reference

### Refs

#### `ref`

```ts
function ref<T>(value: T): Ref<T>

interface Ref<T> {
  value: T
}
```

Creates a reactive ref backed by a Pyreon signal. Access the value via `.value` -- reads are tracked, writes trigger updates.

```tsx
const count = ref(0)
count.value // read (tracked)
count.value = 5 // write (triggers updates)
count.value++ // also works
```

Refs can hold any type, including objects, arrays, and `null`:

```tsx
const user = ref<{ name: string; age: number } | null>(null)

// Update the entire object
user.value = { name: 'Alice', age: 30 }

// Replace it later
user.value = { name: 'Bob', age: 25 }

// Or null it out
user.value = null
```

Refs holding objects do **not** deeply track mutations on the inner object. If you mutate an inner property, the ref itself does not notify subscribers:

```tsx
const list = ref([1, 2, 3])

// This mutation is NOT detected:
list.value.push(4)

// You must replace the value to trigger subscribers:
list.value = [...list.value, 4]

// Or use triggerRef() to force a notification:
list.value.push(4)
triggerRef(list)
```

Writing the same array back does not update either, as in Vue: after `list.value.sort()`, `list.value = list.value` changes nothing. Use `triggerRef(list)` or a new array.

For deep reactivity, use `reactive()` instead of `ref()`.

#### `shallowRef`

```ts
function shallowRef<T>(value: T): Ref<T>
```

The same as `ref()`, which keeps its value as it is too. Only `isShallow()` tells them apart. In Vue `ref()` is deep, so leave `shallowRef()` where ported code has it:

```tsx
const rows = shallowRef(tenThousandRows)
rows.value = nextRows // tracked
rows.value.push(row) // not tracked, triggerRef(rows) tells about it
```

#### `triggerRef`

```ts
function triggerRef<T>(r: Ref<T>): void
```

Force-triggers a ref's subscribers even if the value has not changed. Useful after mutating an object held by a ref.

```tsx
const list = ref([1, 2, 3])
list.value.push(4) // mutation -- ref doesn't detect this
triggerRef(list) // manually trigger subscribers
```

Internally, `triggerRef` works by briefly setting the underlying signal to a different value and then restoring it, which forces all subscribers to re-evaluate.

```tsx
// Common pattern: mutable array with triggerRef
const items = ref<string[]>([])

function addItem(item: string) {
  items.value.push(item)
  triggerRef(items)
}

function removeItem(index: number) {
  items.value.splice(index, 1)
  triggerRef(items)
}
```

#### `isRef`

```ts
function isRef(val: unknown): val is Ref
```

Returns `true` if the value is a ref (created by `ref()` or `computed()`). Uses an internal symbol to detect refs, so plain objects with a `.value` property are not detected.

```tsx
import { ref, computed, isRef } from '@pyreon/vue-compat'

isRef(ref(0)) // true
isRef(computed(() => 42)) // true
isRef(0) // false
isRef({ value: 0 }) // false -- plain object, not a ref
isRef(null) // false
```

#### `unref`

```ts
function unref<T>(r: T | Ref<T>): T
```

Unwraps a ref: returns `.value` if it is a ref, otherwise returns the value as-is. Useful in utility functions that accept both refs and plain values.

```tsx
function formatName(name: string | Ref<string>) {
  return `Hello, ${unref(name)}!`
}

// Works with both:
formatName('Alice') // "Hello, Alice!"
formatName(ref('Bob')) // "Hello, Bob!"
```

A more complete example with generic utilities:

```tsx
// Generic utility that accepts both refs and plain values
function clampValue(value: number | Ref<number>, min: number, max: number): number {
  const raw = unref(value)
  return Math.max(min, Math.min(max, raw))
}

const count = ref(150)
clampValue(count, 0, 100) // 100
clampValue(42, 0, 100) // 42
```

### Computed

#### `computed`

```ts
function computed<T>(fn: () => T): ComputedRef<T>

interface ComputedRef<T> extends Ref<T> {
  readonly value: T
}
```

Creates a readonly computed ref backed by Pyreon's `computed()`. The `.value` property is tracked on read and throws on write.

```tsx
const count = ref(2)
const doubled = computed(() => count.value * 2)

doubled.value // 4
// @ts-expect-error TypeScript sees it too
doubled.value = 10 // throws: Cannot set value of a computed ref
```

Computed values are lazy and cached -- the getter function only re-runs when a dependency changes:

```tsx
const firstName = ref('Alice')
const lastName = ref('Smith')

const fullName = computed(() => {
  console.log('computing fullName') // only logs when firstName or lastName changes
  return `${firstName.value} ${lastName.value}`
})

fullName.value // logs "computing fullName", returns "Alice Smith"
fullName.value // no log -- returns cached "Alice Smith"
firstName.value = 'Bob'
fullName.value // logs "computing fullName", returns "Bob Smith"
```

Computed refs can depend on other computed refs:

```tsx
const price = ref(100)
const quantity = ref(3)
const subtotal = computed(() => price.value * quantity.value)
const tax = computed(() => subtotal.value * 0.08)
const total = computed(() => subtotal.value + tax.value)

total.value // 324 (300 + 24)
```

**Writable computed is supported** via the getter/setter object form, exactly like Vue 3. The getter-only form is readonly and throws on write.

```tsx
const _internal = ref(0)
const count = computed({
  get: () => _internal.value * 2,
  set: (value) => {
    _internal.value = value / 2
  },
})

count.value // getter
count.value = 10 // setter → _internal.value becomes 5

// Getter-only form is readonly:
const doubled = computed(() => _internal.value * 2)
// doubled.value = 1 // throws: computed refs are readonly
```

### Reactive Objects

#### `reactive`

```ts
function reactive<T extends object>(obj: T): T
```

Creates a deeply reactive proxy of an object, an array, a `Map` or a `Set`. A property has a signal from the moment an effect, a `computed` or a watcher reads it, so a change runs only what reads that property, and a list that only a render reads costs one proxy per row.

As in Vue:

- A ref stored in a property reads as its value and is written through on assignment (`reactive({ count })` → `state.count` is a number; `state.count = 5` sets `count.value`). Array elements keep their refs.
- An object has one proxy in a component: `reactive(raw)` returns the same one every time, and `reactive(proxy)` returns `proxy`. So `state.selected === row` works for a row of the same component, and `list.includes(row)` with the object or any proxy of it. In Vue there is one for the whole app; here compare rows of two components with `toRaw()`.
- What is stored is the object, not the proxy: `state.user = reactive(user)` puts `user` into the source object.
- `Map` and `Set` (top level or nested) are reactive per key: `map.get('a')` runs again on `map.set('a', …)`, not on `map.set('b', …)`.
- A `Date`, a DOM element, a frozen object, a VNode and what `markRaw()` marked are handed out as they are, at any depth.

A component renders again after a write that goes through state it made itself, at any depth. A write that goes through a store, or through the state of another component, asks this one for no render, also when it holds the same object. Read such state in a function, `{() => state.count}` (see [the known limitation](#known-limitation-a-parent-re-render-mounts-its-children-again)).

```tsx
const state = reactive({ count: 0, user: { name: 'Alice' } })

state.count++ // triggers effects that read state.count
state.user.name = 'Bob' // triggers effects that read state.user.name
```

Deep tracking with nested objects:

```tsx
const store = reactive({
  todos: [
    { id: 1, text: 'Learn Pyreon', done: false },
    { id: 2, text: 'Build an app', done: false },
  ],
  filter: 'all' as 'all' | 'active' | 'done',
})

// Only effects reading store.filter re-run:
store.filter = 'active'

// Only effects reading the specific todo re-run:
store.todos[0].done = true
```

Using `reactive` with type annotations:

```tsx
interface AppState {
  user: { name: string; email: string } | null
  theme: 'light' | 'dark'
  notifications: Array<{ id: number; message: string }>
}

const state = reactive<AppState>({
  user: null,
  theme: 'light',
  notifications: [],
})

// Type-safe mutations
state.user = { name: 'Alice', email: 'alice@example.com' }
state.theme = 'dark'
state.notifications.push({ id: 1, message: 'Welcome!' })
```

#### `shallowReactive`

```ts
function shallowReactive<T extends object>(obj: T): T
```

Follows only the properties of the object itself. What is in them stays as it is: a nested object is not reactive, and a ref is not unwrapped.

```tsx
const state = shallowReactive({ count: 0, nested: { value: 1 } })
state.count++ // tracked
state.nested.value = 2 // not tracked
state.nested = { value: 3 } // tracked
```

#### `readonly`

```ts
function readonly<T extends object>(obj: T): Readonly<T>
```

Returns a proxy that throws when someone sets or deletes a property, on nested objects and arrays too. Useful for state that others may read but not change. Reads of a `reactive()` source are tracked.

```tsx
const config = readonly({ apiUrl: '/api', debug: false })
config.apiUrl // '/api' -- reads work normally
// @ts-expect-error TypeScript sees it too
config.apiUrl = '/v2' // throws: Cannot set property "apiUrl" on a readonly object
```

Nested readonly objects:

```tsx
const settings = readonly({
  database: {
    host: 'localhost',
    port: 5432,
  },
  features: {
    darkMode: true,
    notifications: false,
  },
})

settings.database.host // 'localhost' -- nested reads work
settings.database.port = 1 // throws as well
```

For a view that protects only the first level, use `shallowReadonly`. There, `settings.database.port = 1` works.

**Difference from Vue:** a write throws an error. Vue prints a warning in development and ignores the write.

#### Combining `reactive` and `readonly`

A common pattern for shared state: expose a readonly view to consumers while keeping a mutable internal reference.

```tsx
// store.ts
const _state = reactive({
  count: 0,
  user: null as { name: string } | null,
})

// Public readonly view
export const state = readonly(_state)

// Public mutation functions
export function increment() {
  _state.count++
}

export function setUser(name: string) {
  _state.user = { name }
}
```

```tsx
// Consumer.tsx
import { state, increment } from './store'

function Counter() {
  return (
    <div>
      {/* a function, because the state was created outside the component */}
      <p>Count: {() => state.count}</p>
      <button onClick={increment}>+1</button>
      {/* state.count = 99 would throw */}
    </div>
  )
}
```

#### `toRaw`

```ts
function toRaw<T extends object>(proxy: T): T
```

Returns the original plain object behind a `reactive()` or `readonly()` proxy. Useful when you need to pass the unwrapped object to an external library or for serialization.

```tsx
const raw = { count: 0 }
const state = reactive(raw)
toRaw(state) === raw // true

// Useful for serialization
const plain = toRaw(state)
JSON.stringify(plain) // safe -- no Proxy

// Works with readonly too
const config = readonly({ debug: false })
const rawConfig = toRaw(config) // { debug: false }
```

### Ref Conversion

#### `toRef`

```ts
function toRef<T extends object, K extends keyof T>(obj: T, key: K): Ref<T[K]>
```

Creates a ref linked to a property of a reactive object. Reading/writing the ref's `.value` reads/writes the original property. This is useful for passing individual reactive properties to composable functions that expect refs.

```tsx
const state = reactive({ name: 'Alice', age: 30 })
const nameRef = toRef(state, 'name')

nameRef.value // 'Alice'
nameRef.value = 'Bob' // state.name is now 'Bob'
state.name = 'Charlie'
nameRef.value // 'Charlie'
```

Passing reactive properties to composables:

```tsx
function useFormattedName(name: Ref<string>) {
  return computed(() => name.value.toUpperCase())
}

const state = reactive({ firstName: 'alice', lastName: 'smith' })
const formatted = useFormattedName(toRef(state, 'firstName'))
formatted.value // 'ALICE'
```

#### `toRefs`

```ts
function toRefs<T extends object>(obj: T): { [K in keyof T]: Ref<T[K]> }
```

Converts all properties of a reactive object into individual refs. Each ref is linked to the original property. Commonly used for destructuring reactive objects without losing reactivity.

```tsx
const state = reactive({ x: 1, y: 2 })
const { x, y } = toRefs(state)

x.value // 1
x.value = 10
state.x // 10
```

Destructuring a composable return value:

```tsx
function useMousePosition() {
  const state = reactive({ x: 0, y: 0 })

  const handler = (e: MouseEvent) => {
    state.x = e.clientX
    state.y = e.clientY
  }

  onMounted(() => window.addEventListener('mousemove', handler))
  onUnmounted(() => window.removeEventListener('mousemove', handler))

  // Return refs so consumers can destructure
  return toRefs(state)
}

// In a component:
const { x, y } = useMousePosition()
// x and y are Ref<number> -- reactivity preserved
```

Without `toRefs`, destructuring a reactive object produces plain (non-reactive) values:

```tsx
const state = reactive({ count: 0 })

// BAD: loses reactivity
const { count } = state
// `count` is just 0, not reactive

// GOOD: preserves reactivity
const { count } = toRefs(state)
// `count` is Ref<number>, tracks changes
```

### Watchers

#### `watch`

```ts
function watch<T>(
  source: Ref<T> | (() => T),
  cb: (newValue: T, oldValue: T | undefined) => void,
  options?: WatchOptions,
): () => void

interface WatchOptions {
  immediate?: boolean // Fire cb immediately with current value
  deep?: boolean | number // Track what is inside the value the source returns, at every depth or so many levels
  flush?: 'pre' | 'post' | 'sync' // 'pre' (default) batches one tick's changes into one call; 'sync' fires per change
}
```

Watches a reactive source and calls `cb` when it changes. Returns a stop function.

**Watching a ref:**

```tsx
const count = ref(0)

const stop = watch(count, (newVal, oldVal) => {
  console.log(`Changed from ${oldVal} to ${newVal}`)
})

count.value = 1 // logs: "Changed from 0 to 1"
count.value = 2 // logs: "Changed from 1 to 2"

stop() // no more callbacks
count.value = 3 // no log
```

**Watching a getter:**

```tsx
const state = reactive({ user: { name: 'Alice' } })

watch(
  () => state.user.name,
  (newName, oldName) => {
    console.log(`Name changed: ${oldName} -> ${newName}`)
  },
)

state.user.name = 'Bob' // logs: "Name changed: Alice -> Bob"
```

**Immediate mode:**

When `immediate: true`, the callback fires synchronously with the current value before any changes occur. The `oldValue` is `undefined` on the first call.

**Flush timing.** As in Vue, the callback runs after the current tick, once, however many times the source changed: `c.value = 1; c.value = 2; c.value = 3` calls it once with `(3, 0)`, and a value that ends where it started calls nothing. Pass `flush: 'sync'` to be called on every change. A write the callback makes to its own source does not call it again. With every `flush`, only the source is tracked: a value the callback reads does not call it again.

```tsx
const count = ref(5)

watch(
  count,
  (val, oldVal) => {
    console.log(`val=${val}, oldVal=${oldVal}`)
  },
  { immediate: true },
)
// Immediately logs: "val=5, oldVal=undefined"

count.value = 10
// Logs: "val=10, oldVal=5"
```

**Watching computed values:**

```tsx
const items = ref([1, 2, 3])
const total = computed(() => items.value.reduce((a, b) => a + b, 0))

watch(total, (newTotal) => {
  console.log(`Total is now: ${newTotal}`)
})

items.value = [1, 2, 3, 4] // logs: "Total is now: 10"
```

**Watching a `reactive()` object and the `deep` option:**

As in Vue, passing a `reactive()` object as the source watches it deeply: the callback fires on any nested mutation and receives the same proxy as the new and old value. `deep: true` does the same for whatever a ref or getter returns. A getter that reads one nested field needs neither:

```tsx
const state = reactive({ nested: { count: 0 }, tags: ['a'] })

watch(state, () => console.log('something changed')) // deep
watch(() => state.nested, (n) => console.log(n.count), { deep: true })
watch(() => state.nested.count, (n) => console.log(n)) // precise, no deep needed

state.nested.count = 5 // all three fire
state.tags.push('b') // only the first fires
```

`watch(list, cb)` on a ref calls back when `list.value` is replaced and after `triggerRef(list)`. `deep` follows `reactive()` data only: a `ref()` holding a plain object does not track its inner properties (see `ref` above). A number is a depth: `deep: 1` tracks the properties of the value, not what is in them.

**Stopping a watcher:**

```tsx
const count = ref(0)
const stop = watch(count, (val) => console.log(val))

count.value = 1 // logs 1
stop() // dispose the watcher
count.value = 2 // nothing -- watcher is disposed
```

#### `watchEffect`

```ts
function watchEffect(
  fn: (onCleanup: (fn: () => void) => void) => void,
  options?: { flush?: 'pre' | 'post' | 'sync' },
): () => void
```

Runs `fn` immediately and re-runs it whenever its tracked dependencies change. Returns a stop function. Unlike `watch`, it does not provide old/new values and does not require specifying the source explicitly. `flush` decides what a server render does. In a browser the effect runs at once on every change.

```tsx
const count = ref(0)

const stop = watchEffect(() => {
  document.title = `Count: ${count.value}`
})
// Immediately sets document.title to "Count: 0"

count.value = 5
// document.title is now "Count: 5"

stop()
count.value = 10
// document.title stays "Count: 5" -- effect is stopped
```

**Multiple dependencies:**

`watchEffect` automatically tracks all reactive sources read during execution:

```tsx
const firstName = ref('Alice')
const lastName = ref('Smith')

watchEffect(() => {
  console.log(`Name: ${firstName.value} ${lastName.value}`)
})
// Logs: "Name: Alice Smith"

firstName.value = 'Bob'
// Logs: "Name: Bob Smith"

lastName.value = 'Jones'
// Logs: "Name: Bob Jones"
```

**Side effects with cleanup:**

```tsx
const searchQuery = ref('')

watchEffect((onCleanup) => {
  const query = searchQuery.value
  if (!query) return

  const controller = new AbortController()
  fetch(`/api/search?q=${query}`, { signal: controller.signal })
    .then((r) => r.json())
    .then((data) => console.log(data))

  onCleanup(() => controller.abort())
})
```

**On a server** a watcher made in `setup` follows Vue's rule:

- `watchEffect` and `watch` with `immediate` run once and are stopped at once, with their cleanup.
- With `flush: 'sync'` (also `watchSyncEffect`) a watcher follows every change until the render ends. Inside your own `runWithRequestContext` it follows until that request ends.
- Any other never runs: `watch` without `immediate`, `watchPostEffect`, `watchEffect` with `flush: 'post'`.

**`watch` vs `watchEffect`:**

| Feature          | `watch`                                   | `watchEffect`                |
| ---------------- | ----------------------------------------- | ---------------------------- |
| Source           | Explicit ref or getter                    | Implicit -- tracks all reads |
| Runs immediately | Only with `{ immediate: true }` | Always                       |
| Old/new values   | Yes                                       | No                           |
| Use case         | React to specific changes                 | Sync side effects with state |

### Lifecycle Hooks

All lifecycle hooks must be called during component setup (inside `defineComponent`'s `setup` function). None of them runs on a server, as in Vue.

#### `onMounted`

```ts
function onMounted(fn: () => void): void
```

Runs `fn` after the component mounts. Maps to Pyreon's `onMount`.

```tsx
const Timer = defineComponent({
  setup() {
    const elapsed = ref(0)
    let interval: ReturnType<typeof setInterval>

    onMounted(() => {
      console.log('Timer mounted')
      interval = setInterval(() => elapsed.value++, 1000)
    })

    onUnmounted(() => {
      clearInterval(interval)
    })

    return () => <p>Elapsed: {elapsed.value}s</p>
  },
})
```

#### `onUnmounted`

```ts
function onUnmounted(fn: () => void): void
```

Runs `fn` when the component unmounts. Maps to Pyreon's `onUnmount`. Use it to clean up timers, event listeners, subscriptions, and other resources.

```tsx
const WindowSize = defineComponent({
  setup() {
    const width = ref(window.innerWidth)
    const height = ref(window.innerHeight)

    const handler = () => {
      width.value = window.innerWidth
      height.value = window.innerHeight
    }

    onMounted(() => window.addEventListener('resize', handler))
    onUnmounted(() => window.removeEventListener('resize', handler))

    return () => (
      <p>
        Window: {width.value} x {height.value}
      </p>
    )
  },
})
```

#### `onUpdated`

```ts
function onUpdated(fn: () => void): void
```

Runs `fn` after the component has updated: once for all changes of one moment, and not after the first render. Call it in `setup()`.

```tsx
const AutoScroll = defineComponent({
  setup() {
    const messages = ref<string[]>([])

    onUpdated(() => {
      // Scroll to bottom after new messages render
      const container = document.getElementById('messages')
      if (container) {
        container.scrollTop = container.scrollHeight
      }
    })

    return () => (
      <div id="messages">
        {messages.value.map((msg) => (
          <p>{msg}</p>
        ))}
      </div>
    )
  },
})
```

#### `onBeforeUpdate`

```ts
function onBeforeUpdate(fn: () => void): void
```

Runs before the component renders again, never before the first render. The page still shows the old content, so it is the place to read a scroll position. A value it writes is in the render that follows and does not cause another one.

#### `onBeforeMount`

```ts
function onBeforeMount(fn: () => void): void
```

Maps to `onMount`. Pyreon does not have a separate pre-mount phase, so `onBeforeMount` and `onMounted` behave identically.

#### `onBeforeUnmount`

```ts
function onBeforeUnmount(fn: () => void): void
```

Maps to `onUnmount`. Pyreon does not have a separate pre-unmount phase, so `onBeforeUnmount` and `onUnmounted` behave identically.

#### `onServerPrefetch`

```ts
function onServerPrefetch(fn: () => unknown): void
```

A server render waits for `fn` before it renders the component, with `renderToString` and with a stream. A browser never calls it, so load there what the server did not send:

```tsx
const Profile = defineComponent({
  setup() {
    const users = useUserStore()

    onServerPrefetch(() => users.load())

    onMounted(() => {
      if (!users.current) users.load()
    })

    return () => <h1>{users.current?.name}</h1>
  },
})
```

- As in Vue, the data does not travel to the browser by itself. Send what the page needs, or the browser starts with the empty state and draws the component again.
- The callbacks of one component run together. Those of two components beside each other run one after the other (in Vue together), so put requests that belong to one page into one component.
- A callback that fails is logged and goes to `registerErrorHandler`; the component renders without its data. A `redirect()` or `notFound()` in it answers the request.
- A component that returns its elements directly instead of a render function runs a second time when its data is there.

#### `onErrorCaptured`

```ts
function onErrorCaptured<TError = Error>(
  hook: (error: TError, instance: null, info: string) => boolean | void,
): void
```

Called for an error in a component **below** this one: in its setup, render function, lifecycle hooks (also after an `await`), watchers, event handlers, `onServerPrefetch`, and in an async component that does not load. The nearest component is asked first. Return `false` to stop the error; otherwise it goes on to the next component above, and to an `<ErrorBoundary>`.

```tsx
const Panel = defineComponent({
  setup(props: { children?: VNodeChild }) {
    const failed = ref('')

    onErrorCaptured((error, _instance, info) => {
      failed.value = `${error.message} (${info})`

      return false
    })

    return () => (failed.value ? <p role="alert">{failed.value}</p> : props.children)
  },
})
```

A component whose error was stopped shows nothing until its next render succeeds. What differs from Vue:

- `instance` is always `null`; `info` has the texts of Vue's development build (`'render function'`, `'mounted hook'`, `'watcher callback'`, …) in production too.
- An error nobody stops is logged, and the rest of the page stays. Vue's `mount()` throws it.
- An error inside a `computed` is logged there and reads as `undefined`, so the hook does not get it.
- An async component with an `errorComponent` shows that one and does not call the hook.

#### Lifecycle Hook Summary

| Vue 3 Hook        | Pyreon Mapping | Notes                                    |
| ----------------- | -------------- | ---------------------------------------- |
| `onBeforeMount`   | `onMount`      | No separate pre-mount phase              |
| `onMounted`       | `onMount`      | Identical to `onBeforeMount` in Pyreon   |
| `onBeforeUnmount` | `onUnmount`    | No separate pre-unmount phase            |
| `onUnmounted`     | `onUnmount`    | Identical to `onBeforeUnmount` in Pyreon |
| `onUpdated`       | After the render | Once for all changes of one moment       |
| `onBeforeUpdate`  | Before the next render | The page still shows the old content |
| `onServerPrefetch` | Server render waits for it | Never called in a browser           |
| `onErrorCaptured` | Asked for errors below   | Before an `<ErrorBoundary>` further out  |
| `onRenderTracked` / `onRenderTriggered` | Exported, no-op | Dev-only hooks with no Pyreon equivalent |
| `onActivated`     | Not available  | `<KeepAlive>` works (see below) but does not emit activation hooks |
| `onDeactivated`   | Not available  | `<KeepAlive>` works (see below) but does not emit deactivation hooks |

### Async

#### `nextTick`

```ts
function nextTick(): Promise<void>
function nextTick<R>(fn: () => R | Promise<R>): Promise<R>
```

Returns a Promise that resolves after all pending reactive updates have flushed. With a callback, it runs the callback then and resolves with what it returned. Useful when you need to read the DOM after a reactive state change.

```tsx
count.value = 42
await nextTick()
// DOM is updated, safe to measure
const height = document.getElementById('content')?.offsetHeight
```

A practical example:

```tsx
const AutoFocus = defineComponent({
  setup() {
    const showInput = ref(false)

    async function reveal() {
      showInput.value = true
      await nextTick()
      // The input is now in the DOM
      document.getElementById('my-input')?.focus()
    }

    return () => (
      <div>
        {showInput.value && <input id="my-input" />}
        <button onClick={reveal}>Show Input</button>
      </div>
    )
  },
})
```

### Dependency Injection

Pyreon's `provide`/`inject` system lets ancestor components share values with any descendant, avoiding prop drilling.

#### `provide`

```ts
function provide<T>(key: string | symbol, value: T): void
```

Provides a value to all descendant components. Call during component setup.

```tsx
const ThemeKey = Symbol('theme')

const App = defineComponent({
  setup() {
    provide(ThemeKey, { color: 'blue', fontSize: 14 })
    return () => <Child />
  },
})
```

#### `inject`

```ts
function inject<T>(key: string | symbol, defaultValue?: T): T | undefined
```

Injects a value provided by an ancestor component. Returns `defaultValue` if no provider is found.

```tsx
const Child = defineComponent({
  setup() {
    const theme = inject(ThemeKey, { color: 'gray', fontSize: 14 })
    return () => <div style={{ color: theme?.color }}>Themed</div>
  },
})
```

#### Typed Injection Keys

Use `InjectionKey` patterns to get type safety:

```tsx
// keys.ts
export interface Theme {
  color: string
  fontSize: number
  fontFamily: string
}

export const ThemeKey: unique symbol = Symbol('theme')
export const LocaleKey: unique symbol = Symbol('locale')
```

```tsx
// Provider.tsx
import { ThemeKey, LocaleKey } from './keys'

const App = defineComponent({
  setup() {
    provide<Theme>(ThemeKey, {
      color: 'blue',
      fontSize: 14,
      fontFamily: 'sans-serif',
    })

    provide(LocaleKey, 'en-US')

    return () => <Layout />
  },
})
```

```tsx
// Consumer.tsx
import { ThemeKey, LocaleKey, type Theme } from './keys'

const ThemedButton = defineComponent({
  setup() {
    const theme = inject<Theme>(ThemeKey)
    const locale = inject<string>(LocaleKey, 'en-US')

    return () => (
      <button
        style={{
          color: theme?.color,
          fontSize: `${theme?.fontSize}px`,
          fontFamily: theme?.fontFamily,
        }}
      >
        {locale}
      </button>
    )
  },
})
```

#### Providing Reactive Values

You can provide refs or reactive objects so descendants receive live updates:

```tsx
const App = defineComponent({
  setup() {
    const count = ref(0)
    provide('counter', count) // provide the ref itself

    return () => (
      <div>
        <button onClick={() => count.value++}>+1</button>
        <Display />
      </div>
    )
  },
})

const Display = defineComponent({
  setup() {
    const count = inject<Ref<number>>('counter', ref(0))
    return () => <p>Count: {count.value}</p> // reactive!
  },
})
```

### Components

#### `defineComponent`

```ts
function defineComponent<P extends object>(
  options: ComponentOptions<P> | ((props: P) => VNodeChild),
): ComponentFn<P>

interface ComponentOptions<P> {
  setup: (props: P, ctx: SetupContext) => (() => VNodeChild) | VNodeChild
  name?: string
  props?: PropsOption // names, or a declaration per name: `setup` gets their types
}

type SetupContext = {
  emit: (event: string, ...args: unknown[]) => void
  slots: Record<string, (() => VNodeChild) | undefined>
  attrs: Record<string, unknown>
}
```

Defines a component. Accepts either an options object with a `setup` function, or a plain function component.

**The `props` option** works as in Vue. It takes an array of names (`props: ['title']`) or an object whose values are a type (`String`, `Number`, `Boolean`, `Array`, `Object`, `Function`, `Symbol`, `BigInt`, a class, an array of these, or `null` for any) or a declaration `{ type, required, default, validator }`. Declared names are left out of `ctx.attrs`. A `default` applies when the prop is absent or `undefined`. A function default is a factory: it is called once per component instance with the raw props, unless `type` is `Function`, and the component's re-renders get the same object back. A `Boolean` prop is `false` when absent (and it has no default), and `true` when passed `''` or its own hyphenated name (`disabled="disabled"`, `ariaHidden="aria-hidden"`), unless `String` comes before `Boolean` in its type list. A `Boolean` prop passed `undefined` explicitly takes its default, or stays `undefined` without one, as in Vue. One known gap: a parent re-render rebuilds its child components, so a child's default factory runs again then, just as the child's `ref`s start over (#5249). A prop with a default stays reactive: when the parent later passes a value, `props.x` returns it. In development, a missing `required` prop, a value of the wrong `type` and a `validator` that returns `false` each log a `[Pyreon]` warning. The checks run when the component is set up, not on later updates. Without `props`, `ctx.attrs` holds every passed prop.

**Types.** `setup` gets the types of its props from the `props` option, as in Vue. `PropType` says more than the constructor can:

```tsx
import { defineComponent, h, type PropType } from 'vue'

const Tags = defineComponent({
  props: {
    label: { type: String, required: true }, // string
    tags: { type: Array as PropType<string[]>, default: () => [] }, // string[]
    size: [String, Number], // string | number | undefined
    open: Boolean, // boolean
  },
  setup(props) {
    return () => h('p', null, props.label, props.tags.join(', '))
  },
})
```

`ExtractPropTypes` and `ExtractPublicPropTypes` give the same types for a declaration of its own. You can also name the types yourself, with `defineComponent<UserCardProps>(…)` or on the parameter of `setup`. Then TypeScript also checks what a parent passes. With types from the `props` option it does not yet: in development a wrong value logs a warning.

**Difference from Vue:** undeclared props stay in `ctx.attrs`. Vue also puts them on the component's root element, so `<Button class="big" onClick={save} />` styles the button and handles its click even when `Button` declares neither. Here the root element does not get them: spread them yourself.

```tsx
interface ButtonProps {
  label: string
  class?: string
  onClick?: () => void
}

const Button = defineComponent<ButtonProps>({
  props: ['label'],
  setup(props, { attrs }) {
    return () => (
      <button {...attrs} class={`btn ${attrs.class ?? ''}`}>
        {props.label}
      </button>
    )
  },
})
```

**Options object with named component:**

```tsx
const MyComp = defineComponent({
  name: 'MyComp',
  setup(props) {
    const count = ref(0)
    return () => <div>{count.value}</div>
  },
})
```

**Function shorthand:**

```tsx
const MyComp = defineComponent((props) => {
  const count = ref(0)
  return <div>{count.value}</div>
})
```

**With typed props:**

```tsx
type UserCardProps = {
  name: string
  email: string
  avatar?: string
}

const UserCard = defineComponent<UserCardProps>({
  name: 'UserCard',
  setup(props) {
    const initials = computed(() =>
      props.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase(),
    )

    return () => (
      <div class="user-card">
        {props.avatar ? (
          <img src={props.avatar} alt={props.name} />
        ) : (
          <div class="avatar-placeholder">{initials.value}</div>
        )}
        <h3>{props.name}</h3>
        <p>{props.email}</p>
      </div>
    )
  },
})
```

**Setup returning a render function vs returning a VNode:**

The setup function can return either a render function (called on every re-render) or a VNode directly:

```tsx
// Returning a render function (recommended for reactive components)
const Dynamic = defineComponent({
  setup() {
    const count = ref(0)
    // This function is called on every render
    return () => <p>{count.value}</p>
  },
})

// Returning a VNode directly (for static content)
const Static = defineComponent({
  setup() {
    return <p>I never change</p>
  },
})
```

**Difference from Vue:** Only Composition API is supported. No Options API (`data`, `methods`, `computed` options). No `<template>` support -- the setup function must return a render function or VNode.

### Built-in Components

These map Vue 3's built-in components onto the equivalent Pyreon primitives. Because Pyreon has no `<template>`, `v-if`, or `v-show`, the visibility/keying inputs Vue infers from the template are passed as explicit props.

#### `KeepAlive`

```ts
function KeepAlive(props: {
active?: () => boolean
include?: string | RegExp | (string | RegExp)[]
exclude?: string | RegExp | (string | RegExp)[]
max?: number
children?: VNodeChild
}): VNodeChild
```

Keeps a child subtree alive (mounted, state preserved) instead of destroying and recreating it. Wraps `@pyreon/runtime-dom`'s `KeepAlive` -- a single always-mounted slot toggled by an `active` accessor.

```tsx
import { KeepAlive, ref } from '@pyreon/vue-compat'

const App = defineComponent({
setup() {
  const showA = ref(true)
  return () => (
    <div>
      <button onClick={() => (showA.value = !showA.value)}>Toggle</button>
      <KeepAlive active={() => showA.value}>
        <ExpensiveTab />
      </KeepAlive>
    </div>
  )
},
})
```

When `active` is omitted, the children are always mounted and visible -- nothing is destroyed, which is a faithful default for `KeepAlive`'s core guarantee.

**Difference from Vue:** Vue toggles activation via the dynamic child (`<component :is>`). Here you pass an `active: () => boolean` accessor instead, since Pyreon has no template directives. The `include`, `exclude`, and `max` props are accepted so existing Vue code typechecks, but they are **ignored** -- Pyreon's `KeepAlive` is a single always-mounted slot, not a per-component LRU cache to filter or bound. The `onActivated` / `onDeactivated` lifecycle hooks are not available (see the Lifecycle Hook Summary).

#### `Transition`

```ts
function Transition(props: {
name?: string
show?: () => boolean
appear?: boolean
enterFromClass?: string
enterActiveClass?: string
enterToClass?: string
leaveFromClass?: string
leaveActiveClass?: string
leaveToClass?: string
mode?: 'in-out' | 'out-in' | 'default'
css?: boolean
onBeforeEnter?: (el: HTMLElement) => void
onAfterEnter?: (el: HTMLElement) => void
onBeforeLeave?: (el: HTMLElement) => void
onAfterLeave?: (el: HTMLElement) => void
children?: VNodeChild
}): VNodeChild
```

Adds CSS enter/leave animation classes to a single child, controlled by a reactive `show` accessor. Wraps `@pyreon/runtime-dom`'s `Transition`. Vue's class-name props (`enter-from-class`, `enter-active-class`, …) are mapped onto Pyreon's (`enterFrom`, `enterActive`, …), and the `@before-enter` / `@after-enter` style hooks are mapped onto Pyreon's `onBeforeEnter` / `onAfterEnter`.

```tsx
import { Transition, ref } from '@pyreon/vue-compat'

const App = defineComponent({
setup() {
  const visible = ref(false)
  return () => (
    <div>
      <button onClick={() => (visible.value = !visible.value)}>Toggle</button>
      <Transition name="fade" show={() => visible.value}>
        <div class="modal">Hello</div>
      </Transition>
    </div>
  )
},
})

// CSS:
//   .fade-enter-from, .fade-leave-to       { opacity: 0; }
//   .fade-enter-active, .fade-leave-active { transition: opacity 300ms; }
```

The Vue `name` convention (`name="fade"` → `fade-enter-from` …) is preserved 1:1 -- Pyreon uses the identical class-name scheme.

**Difference from Vue:** Vue's `<Transition>` infers visibility from a `v-if` / `v-show` on its child. Pyreon has no template directives, so you **must** pass an explicit `show: () => boolean` accessor -- without it the child is shown unconditionally and no enter/leave is ever triggered. Pyreon's `Transition` is **CSS-class based only**: `mode` (`"out-in"` / `"in-out"`), `css: false`, and JS-only hook-driven transitions are **not supported** -- those props are accepted for typechecking but ignored.

#### `TransitionGroup`

```ts
function TransitionGroup<T = unknown>(props: {
tag?: string
name?: string
appear?: boolean
enterFromClass?: string
enterActiveClass?: string
enterToClass?: string
leaveFromClass?: string
leaveActiveClass?: string
leaveToClass?: string
moveClass?: string
items: () => T[]
by: (item: T, index: number) => string | number
render: (item: T, index: number) => VNode
onBeforeEnter?: (el: HTMLElement) => void
onAfterEnter?: (el: HTMLElement) => void
onBeforeLeave?: (el: HTMLElement) => void
onAfterLeave?: (el: HTMLElement) => void
}): VNodeChild
```

Animates a keyed reactive list with CSS enter/leave plus FLIP move animations. Wraps `@pyreon/runtime-dom`'s `TransitionGroup`. Class-name props are mapped onto Pyreon's, same as `Transition`, plus `moveClass` → Pyreon's `moveClass`.

```tsx
import { TransitionGroup, ref } from '@pyreon/vue-compat'

const App = defineComponent({
setup() {
  const items = ref([{ id: 1 }, { id: 2 }])
  return () => (
    <TransitionGroup
      tag="ul"
      name="list"
      items={() => items.value}
      by={(it) => it.id}
      render={(it) => <li class="item">{it.id}</li>}
    />
  )
},
})
```

**Difference from Vue:** Vue's `<TransitionGroup>` renders its children via slots and reads keys from each child VNode's `key`. Pyreon's API is explicit -- pass `items` (a reactive accessor), `by` (a stable key extractor), and `render` (returns one DOM-element VNode per item). The animation behavior (enter/leave/FLIP-move) is identical. `mode` and `css: false` are **not supported** -- CSS-class transitions only.

#### `Suspense`

```ts
function Suspense(props: {
fallback?: VNodeChild
timeout?: number
children?: VNodeChild
}): VNodeChild
```

Shows `fallback` content while an async (lazy) child is loading. Re-exports `@pyreon/core`'s `Suspense`. Vue 3's `<Suspense>` uses named `#default` / `#fallback` slots; this maps the `fallback` slot to Pyreon Suspense's `fallback` prop and the default slot to `children`.

```tsx
import { Suspense, defineAsyncComponent } from '@pyreon/vue-compat'

const AsyncPage = defineAsyncComponent(() => import('./Page'))

const App = defineComponent({
setup() {
  return () => (
    <Suspense fallback={<div>Loading…</div>}>
      <AsyncPage />
    </Suspense>
  )
},
})
```

**Difference from Vue:** Vue resolves `<Suspense>` against any `async setup()` in the subtree and supports `@resolve` / `@pending` / `@fallback` events plus the `timeout` prop. Pyreon's `Suspense` resolves against components carrying a `__loading` accessor (the output of `defineAsyncComponent`), **not** an arbitrary `async setup()`. The events and `timeout` prop are accepted for typechecking but **ignored**.

On the server, `renderToString` and `renderToStream` wait for a `defineAsyncComponent` whose chunk has not loaded yet, so the HTML carries the real content (not the fallback) and hydration adopts it. The loader runs outside of the request, because the chunk is loaded once for all requests. As in Vue, hydration waits for the loader: if the browser's chunk has not landed when `hydrateRoot` reaches the component, the server nodes stay in place and are hydrated when it does — for a `suspensible: false` component too.

#### `defineAsyncComponent` options

The options form is implemented with Vue 3 semantics:

```tsx
const AsyncChart = defineAsyncComponent({
  loader: () => import('./Chart'),       // a module with `default`, or the component itself
  loadingComponent: Spinner,             // shown once `delay` has elapsed
  errorComponent: LoadFailed,            // receives `{ error }`
  delay: 200,                            // default 200ms, as in Vue
  timeout: 5000,                         // a still-pending load becomes an error
  suspensible: true,                     // default: a parent <Suspense> takes over
  onError(error, retry, fail, attempts) {
    if (attempts <= 3) retry()
    else fail()
  },
})
```

- **`suspensible`** (default `true`): as the direct child of a `<Suspense>`, the boundary's `fallback` shows and the loading/error/delay/timeout options are ignored, as in Vue. `suspensible: false` renders the component's own `loadingComponent` even there. As in Vue, a suspensible component *nested* anywhere below a `<Suspense>` (not only its direct child) makes the nearest boundary show its fallback; the boundary's content stays mounted off-screen meanwhile. A `suspensible: false` component never suspends a boundary.
- **Errors**: a rejected load goes to `onError` first (which may `retry()`), then renders `errorComponent`, or — without one — goes to the `onErrorCaptured` hooks above and the nearest `<ErrorBoundary>`. A load that lands after its `timeout` still replaces the error with the component, as in Vue. A failed load is retried by the **next** mount, as in Vue — including the next `<Suspense>` render or server request that asks for it — while an instance already showing the error keeps showing it. (Every `<Suspense>` that was holding the component when it failed shows the error, without a retry, so a permanently failing loader cannot loop.)
- **SSR**: the server always waits for the load and renders the component (or `errorComponent`) — for a `suspensible: false` component too, because Vue's server renderer also awaits every async component. `delay` and `timeout` are client-only and never scheduled on the server.
- **Timers** (`delay`, `timeout`) are per mounted instance and are cleared when the load settles or the component unmounts.

### Component Instance & Slots

These shim Vue 3's internal component-instance APIs that composable libraries (vee-validate, vue-i18n, pinia plugins, …) commonly read.

#### `getCurrentInstance`

```ts
function getCurrentInstance(): ComponentInternalInstance | null

interface ComponentInternalInstance {
uid: number
proxy: Record<string, unknown>
slots: Record<string, (() => VNodeChild) | undefined>
attrs: Record<string, unknown>
isMounted: boolean
}
```

Returns a handle to the current component instance, or `null` if called outside a component setup. Many Vue composable libraries read this internal API for `uid`, `proxy`, `slots`, and `attrs`; this shim returns a minimal stable object with those fields so such libraries do not crash.

```tsx
import { getCurrentInstance } from '@pyreon/vue-compat'

function useUid() {
const inst = getCurrentInstance()
return inst ? inst.uid : -1
}
```

The same `uid` is stable across re-renders of the same instance (hook-indexed), matching Vue's per-instance-id guarantee.

**Difference from Vue:** A minimal `{ uid, proxy, slots, attrs, emit, isMounted }` is provided. `instance.emit(event, ...args)` **is** supported — it invokes the matching `on{Event}` prop handler (same behavior as `defineComponent`'s setup-context `emit`), so libraries that call `instance.emit(...)` work. `instance.attrs` is the Vue fallthrough split (declared props excluded) when the component used `defineComponent({ props })`; otherwise it is the full props object. `proxy` is an **empty object** — Pyreon components are plain functions with no `this`-bound Options instance, so code reading reactive state off `instance.proxy.$data` / `.$props` will not work (use `props` directly). `appContext`, `parent`, `vnode`, `expose`, and render internals are **not** provided — libraries that walk the parent chain are not supported via this handle.

#### `useSlots`

```ts
function useSlots(): Record<string, (() => VNodeChild) | undefined>
```

Returns the current component's slots -- a map of slot-name → render function.

```tsx
import { useSlots } from '@pyreon/vue-compat'

const Wrapper = defineComponent({
setup() {
  const slots = useSlots()
  return () => <div class="box">{slots.default?.()}</div>
},
})
```

**Difference from Vue:** Vue supports arbitrary named and scoped slots resolved from the parent template. Pyreon passes a single `children` payload, so **only `slots.default`** is populated (derived from `children`). Named/scoped slots are not modeled. Returns an empty object (no `default`) when there are no children or when called outside a component.

#### `useAttrs`

```ts
function useAttrs(): Record<string, unknown>
```

Returns the current component's attributes.

```tsx
import { useAttrs } from '@pyreon/vue-compat'

const Passthrough = defineComponent({
setup() {
  const attrs = useAttrs()
  return () => <input {...attrs} />
},
})
```

**Difference from Vue:** When the component is defined via `defineComponent({ props })`, `useAttrs()` returns the Vue **fallthrough split** — every consumer-supplied attribute that is **not** a declared prop (and not the internal `children` payload). For a plain-function component that declared no props, the split is unknowable, so the **full props object** is returned (honest fallback — read the specific keys you need in that case). Returns an empty object when called outside a component. Nothing puts the attributes on the root element for you: see [`defineComponent`](#definecomponent).

### Rendering

#### `h` / `Fragment`

```ts
function h(type: string | ComponentFn, props: Props | null, ...children: VNodeChild[]): VNode
```

Builds a VNode for manual render functions (variadic children, Pyreon-style). A component passed to `h()` gets the same compat wrapper as a JSX-written one, so it re-renders when its reactive state changes. `Fragment` is exported alongside.

```tsx
import { Fragment, h } from '@pyreon/vue-compat'

// <div class="card"><p>Hello</p></div>
h('div', { class: 'card' }, h('p', null, 'Hello'))

// <UserCard name="Alice" />
h(UserCard, { name: 'Alice' })

// <><p>First</p><p>Second</p></>
h(Fragment, null, h('p', null, 'First'), h('p', null, 'Second'))

// A list
h('ul', null, ...['Apple', 'Cherry'].map((name) => h('li', { key: name }, name)))
```

JSX does the same and is easier to read. Use `h()` where the element is only known at run time.

#### `createApp`

```ts
function createApp(component: ComponentFn, props?: Props): App

interface App {
  mount(el: string | Element): () => void
  use(plugin: { install: (app: App) => void }): App
  provide<T>(key: string | symbol, value: T): App
}
```

Creates an application instance. Call `.mount()` with a CSS selector or DOM element to render. Returns an unmount function.

```tsx
const app = createApp(App)
const unmount = app.mount('#app')

// Later -- tear down the app
unmount()
```

**With props:**

```tsx
const app = createApp(App, { initialCount: 10 })
app.mount('#app')
```

**With a DOM element:**

```tsx
const container = document.getElementById('app')!
const app = createApp(App)
app.mount(container)
```

**Error handling:**

```tsx
try {
  createApp(App).mount('#nonexistent')
} catch (e) {
  // "Cannot find mount target: #nonexistent"
}
```

**Difference from Vue:** `app.use(plugin)` calls `plugin.install(app)` and returns the app, and `app.provide(key, value)` provides to the whole tree (read it with `inject(key)`). There is no `app.directive()`, `app.component()` or `app.config`, so a Vue ecosystem plugin that registers components or directives, or sets global config, does not work. Use direct imports for those instead of plugins.

### Batching

#### `batch`

```ts
function batch<T>(fn: () => T): T
```

Re-export from `@pyreon/reactivity`. Groups multiple reactive writes into a single flush, preventing intermediate re-renders.

```tsx
import { batch, ref, watchEffect } from '@pyreon/vue-compat'

const firstName = ref('Alice')
const lastName = ref('Smith')

watchEffect(() => {
  console.log(`${firstName.value} ${lastName.value}`)
})
// Logs: "Alice Smith"

// Without batch: would log twice (once per change)
// With batch: logs only once with the final state
batch(() => {
  firstName.value = 'Bob'
  lastName.value = 'Jones'
})
// Logs: "Bob Jones" (single flush)
```

`batch` is especially useful when updating multiple reactive sources that together represent a single logical state change:

```tsx
const state = reactive({ x: 0, y: 0 })

function moveTo(x: number, y: number) {
  batch(() => {
    state.x = x
    state.y = y
  })
}
```

## Composable Patterns

Composables are reusable functions that encapsulate reactive state and logic. They follow the same patterns as Vue 3 composables.

### useCounter

```tsx
import { ref, computed } from '@pyreon/vue-compat'

function useCounter(initial = 0) {
  const count = ref(initial)
  const doubled = computed(() => count.value * 2)

  function increment() {
    count.value++
  }
  function decrement() {
    count.value--
  }
  function reset() {
    count.value = initial
  }

  return { count, doubled, increment, decrement, reset }
}

// Usage:
const Counter = defineComponent({
  setup() {
    const { count, doubled, increment, decrement, reset } = useCounter(10)

    return () => (
      <div>
        <p>
          Count: {count.value} (doubled: {doubled.value})
        </p>
        <button onClick={decrement}>-</button>
        <button onClick={increment}>+</button>
        <button onClick={reset}>Reset</button>
      </div>
    )
  },
})
```

### useLocalStorage

```tsx
import { ref, watch } from '@pyreon/vue-compat'

function useLocalStorage<T>(key: string, defaultValue: T): Ref<T> {
  // Read initial value from localStorage
  const stored = localStorage.getItem(key)
  const data = ref<T>(stored ? JSON.parse(stored) : defaultValue)

  // Persist changes to localStorage
  watch(data, (newValue) => {
    localStorage.setItem(key, JSON.stringify(newValue))
  })

  return data as Ref<T>
}

// Usage:
const settings = useLocalStorage('app-settings', {
  theme: 'light',
  fontSize: 14,
})

settings.value = { theme: 'dark', fontSize: 16 }
// Automatically saved to localStorage
```

### useFetch

```tsx
import { ref, watch, onUnmounted } from '@pyreon/vue-compat'

interface UseFetchReturn<T> {
  data: Ref<T | null>
  error: Ref<Error | null>
  loading: Ref<boolean>
  refetch: () => void
}

function useFetch<T>(url: Ref<string> | string): UseFetchReturn<T> {
  const data = ref<T | null>(null) as Ref<T | null>
  const error = ref<Error | null>(null)
  const loading = ref(false)
  let controller: AbortController | null = null

  async function doFetch() {
    controller?.abort()
    controller = new AbortController()

    loading.value = true
    error.value = null

    try {
      const response = await fetch(unref(url), { signal: controller.signal })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      data.value = await response.json()
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      error.value = e instanceof Error ? e : new Error(String(e))
    } finally {
      loading.value = false
    }
  }

  // If url is a ref, re-fetch when it changes
  if (isRef(url)) {
    watch(url, () => doFetch(), { immediate: true })
  } else {
    doFetch()
  }

  onUnmounted(() => controller?.abort())

  return { data, error, loading, refetch: doFetch }
}

// Usage:
const UserList = defineComponent({
  setup() {
    const { data: users, loading, error, refetch } = useFetch<User[]>('/api/users')

    return () => (
      <div>
        {loading.value && <p>Loading...</p>}
        {error.value && <p>Error: {error.value.message}</p>}
        {users.value && (
          <ul>
            {users.value.map((u) => (
              <li>{u.name}</li>
            ))}
          </ul>
        )}
        <button onClick={refetch}>Refresh</button>
      </div>
    )
  },
})
```

### useToggle

```tsx
import { ref } from '@pyreon/vue-compat'

function useToggle(initial = false) {
  const value = ref(initial)
  function toggle() {
    value.value = !value.value
  }
  function setTrue() {
    value.value = true
  }
  function setFalse() {
    value.value = false
  }
  return { value, toggle, setTrue, setFalse }
}

// Usage:
const { value: isOpen, toggle: toggleMenu } = useToggle()
```

### useDebounce

```tsx
import { ref, watch, onUnmounted } from '@pyreon/vue-compat'

function useDebounce<T>(source: Ref<T>, delay: number): Ref<T> {
  const debounced = ref(source.value) as Ref<T>
  let timeout: ReturnType<typeof setTimeout>

  watch(source, (newVal) => {
    clearTimeout(timeout)
    timeout = setTimeout(() => {
      debounced.value = newVal
    }, delay)
  })

  onUnmounted(() => clearTimeout(timeout))

  return debounced
}

// Usage:
const SearchInput = defineComponent({
  setup() {
    const query = ref('')
    const debouncedQuery = useDebounce(query, 300)

    watch(debouncedQuery, (q) => {
      console.log('Searching for:', q)
    })

    return () => (
      <input
        value={query.value}
        onInput={(e: Event) => {
          query.value = (e.target as HTMLInputElement).value
        }}
      />
    )
  },
})
```

### useEventListener

```tsx
import { onMounted, onUnmounted } from '@pyreon/vue-compat'

function useEventListener<K extends keyof WindowEventMap>(
  target: EventTarget,
  event: K,
  handler: (e: WindowEventMap[K]) => void,
) {
  onMounted(() => target.addEventListener(event, handler as EventListener))
  onUnmounted(() => target.removeEventListener(event, handler as EventListener))
}

// Usage:
const KeyTracker = defineComponent({
  setup() {
    const lastKey = ref('')

    useEventListener(window, 'keydown', (e) => {
      lastKey.value = e.key
    })

    return () => <p>Last key: {lastKey.value}</p>
  },
})
```

## Migration from Vue 3 to Pyreon

### Step-by-Step Migration

**1. Turn the layer on** with `pyreon({ compat: 'vue' })`, as in the [Quick Start](#quick-start). Imports from `vue` can stay:

```tsx
// Before
import { ref, computed, watch, onMounted } from 'vue'

// After: the same, or directly from the package
import { ref, computed, watch, onMounted } from '@pyreon/vue-compat'
```

**2. Convert templates to render functions:**

```tsx
// Vue 3 with <template>
// <template>
//   <div v-if="show">
//     <p v-for="item in items">{{ item }}</p>
//   </div>
// </template>
// <script setup>
// const show = ref(true)
// const items = ref(['a', 'b', 'c'])
// </script>

// Pyreon equivalent
const MyComp = defineComponent({
  setup() {
    const show = ref(true)
    const items = ref(['a', 'b', 'c'])

    return () =>
      show.value && (
        <div>
          {items.value.map((item) => (
            <p>{item}</p>
          ))}
        </div>
      )
  },
})
```

**3. Replace Vue directives with JSX patterns:**

| Vue directive | JSX |
| --- | --- |
| `v-if="cond"` | `{cond && <Comp />}` |
| `v-else` | `{cond ? <A /> : <B />}` |
| `v-show="cond"` | `style={{ display: cond ? '' : 'none' }}` |
| `v-for="item in items"` | `{items.map((item) => <Comp key={item.id} />)}` |
| `v-model="name"` | `value={name.value} onInput={(e) => (name.value = e.currentTarget.value)}` |
| `v-on:click="fn"` | `onClick={fn}` |
| `v-bind:class="cls"` | `class={cls}` |

**4. Replace Options API with Composition API:**

```tsx
// Vue 3 Options API
// export default {
//   data() { return { count: 0 } },
//   computed: { doubled() { return this.count * 2 } },
//   methods: { increment() { this.count++ } },
// }

// Pyreon Composition API
const Counter = defineComponent({
  setup() {
    const count = ref(0)
    const doubled = computed(() => count.value * 2)
    function increment() {
      count.value++
    }

    return () => (
      <div>
        <p>
          {count.value} x 2 = {doubled.value}
        </p>
        <button onClick={increment}>+1</button>
      </div>
    )
  },
})
```

**5. Writable computed ports as-is:**

```tsx
// Vue 3 writable computed — works unchanged in vue-compat
const first = ref('Alice')
const last = ref('Smith')
const fullName = computed({
  get: () => `${first.value} ${last.value}`,
  set: (v) => {
    const [f, l] = v.split(' ')
    first.value = f
    last.value = l ?? ''
  },
})

fullName.value = 'Bob Jones' // → first='Bob', last='Jones'
```

**6. Replace `app.use()` plugins with direct imports:**

```tsx
// Vue 3 with plugins
// const app = createApp(App)
// app.use(router)
// app.use(store)
// app.mount('#app')

// Pyreon with direct composition
import { createApp } from '@pyreon/vue-compat'
import { RouterProvider } from '@pyreon/router'

const App = defineComponent({
  setup() {
    return () => (
      <RouterProvider router={router}>
        <Layout />
      </RouterProvider>
    )
  },
})

createApp(App).mount('#app')
```

### Migration Checklist

1. Turn the layer on with `pyreon({ compat: 'vue' })` in `vite.config.ts`. Imports from `vue` can stay.
2. Replace `<template>` blocks with render functions returned from `setup()`.
3. `watch` with `deep: true` works for `reactive()` data. A `ref()` that holds a plain object is shallow: use `reactive()`, or set a new object.
4. Replace Options API components (`data`, `methods`, `computed`) with Composition API `setup()`.
5. Writable computed (`computed({ get, set })`) ports as-is -- no change needed.
6. Replace `app.use()` plugin registrations with direct imports.
7. Replace Vue directives (`v-model`, `v-if`, `v-for`) with Pyreon control flow components (`Show`, `For`) or JSX expressions.
8. The `.value` access pattern for `ref` and `computed` works exactly the same -- no changes needed.

## Complete Exports

| Export            | Type     | Description                                          |
| ----------------- | -------- | ---------------------------------------------------- |
| `ref`             | Function | Create a reactive ref                                |
| `shallowRef`      | Function | Create a shallow ref (identical to `ref`)            |
| `triggerRef`      | Function | Force-trigger ref subscribers                        |
| `isRef`           | Function | Check if a value is a ref                            |
| `unref`           | Function | Unwrap a ref or return as-is                         |
| `toValue`         | Function | Unwrap a ref or call a getter, or return as-is       |
| `customRef`       | Function | A ref with your own `get` and `set`                  |
| `computed`        | Function | Create a readonly computed ref                       |
| `reactive`        | Function | Create a deeply reactive proxy                       |
| `shallowReactive` | Function | Create a proxy that follows the first level only     |
| `readonly`        | Function | Create a readonly proxy, nested objects included     |
| `shallowReadonly` | Function | Create a readonly proxy for the first level only     |
| `isReactive`, `isReadonly`, `isProxy`, `isShallow` | Function | Ask what kind of proxy a value is |
| `markRaw`         | Function | Keep an object out of `reactive()`, at every level   |
| `toRaw`           | Function | Get the raw object behind a proxy                    |
| `toRef`           | Function | Create a ref linked to a reactive property           |
| `toRefs`          | Function | Convert all properties to refs                       |
| `watch`           | Function | Watch a source and run a callback on change          |
| `watchEffect`     | Function | Run a function reactively                            |
| `watchPostEffect`, `watchSyncEffect` | Function | `watchEffect` with `flush: 'post'` or `flush: 'sync'` |
| `onMounted`       | Function | Lifecycle: after mount                               |
| `onUnmounted`     | Function | Lifecycle: on unmount                                |
| `onUpdated`       | Function | Lifecycle: after update                              |
| `onBeforeUpdate`  | Function | Lifecycle: before an update, with the old content    |
| `onBeforeMount`   | Function | Lifecycle: before mount (same as `onMounted`)        |
| `onBeforeUnmount` | Function | Lifecycle: before unmount (same as `onUnmounted`)    |
| `onServerPrefetch` | Function | Lifecycle: a server render waits for it             |
| `onErrorCaptured` | Function | Lifecycle: an error in a component below             |
| `nextTick`        | Function | Wait for reactive flush                              |
| `effectScope`, `getCurrentScope`, `onScopeDispose` | Function | Collect effects and stop them together |
| `provide`         | Function | Provide a value to descendants                       |
| `inject`          | Function | Inject a value from ancestors                        |
| `hasInjectionContext` | Function | Whether `inject` can be called here              |
| `defineComponent` | Function | Define a component                                   |
| `KeepAlive`         | Function | Keep a child subtree alive (wraps runtime-dom KeepAlive) |
| `Transition`        | Function | CSS enter/leave transition for a single child        |
| `TransitionGroup`   | Function | CSS enter/leave + FLIP move for a keyed list         |
| `Teleport`          | Function | Render children in another place of the page        |
| `defineAsyncComponent` | Function | Load a component on first use                    |
| `Suspense`          | Function | Show fallback while an async child loads             |
| `getCurrentInstance` | Function | Minimal current-component-instance handle            |
| `useSlots`          | Function | Current component's slots (`default` only)           |
| `useAttrs`          | Function | Fallthrough attrs (declared props excluded under `defineComponent({ props })`) |
| `h`               | Function | Create virtual DOM nodes                             |
| `Fragment`        | Symbol   | Fragment for multiple root elements                  |
| `createApp`       | Function | Create an application instance                       |
| `batch`           | Function | Batch multiple reactive writes                       |
| `version`         | String   | `3.5.0-pyreon`                                       |
| `Ref`             | Type     | Ref interface                                        |
| `ComputedRef`     | Type     | Computed ref interface                               |
| `WatchOptions`    | Type     | Watch options interface                              |
| `ComponentInternalInstance` | Type | Minimal component-instance handle interface       |
