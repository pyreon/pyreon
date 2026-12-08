---
title: "Pyreon for Vue developers: ref, computed, watch and templates mapped"
description: "Vue 3 to Pyreon: ref to signal, computed to computed, watch to watch, v-for to For, provide/inject to context. Three Vue habits that break, and one SFC ported."
date: 2026-12-16
slug: pyreon-for-vue-developers
tags: [vue, javascript, signals, webdev]
cover: /blog/covers/pyreon-for-vue-developers.png
---

Vue 3's Composition API and Pyreon's signals are close relatives: both track which reactive values a function read and re-run only what depends on them. Moving over, `ref(0)` becomes `signal(0)` (read `count()`, write `count.set(1)`, no `.value`), `computed` stays `computed` (you call it), `watchEffect` becomes `effect`, `watch` stays `watch` with a getter as its source, and the SFC template becomes JSX. Like `<script setup>`, a Pyreon component's body runs once; unlike Vue, there is no template re-render behind it, only bindings to individual DOM nodes. That difference is where Vue habits break. Below: the translation table, three habits and their symptoms, and one SFC ported to a Pyreon component.

The mechanics of "the body runs once, the compiler binds each node" are in [Your component runs once](https://pyreon.dev/blog/components-run-once). Vue here means Vue 3.5.

## What does each Vue API become?

Reactive primitives come from `@pyreon/reactivity`; components, control flow and context from `@pyreon/core`.

| Vue 3 | Pyreon | The thing that bites |
| --- | --- | --- |
| `ref(0)`, `count.value` | `signal(0)`, `count()` / `count.set(1)` | `count(1)` is a read that ignores the argument. Use `.set` or `.update`. |
| `reactive({…})` | `createStore({…})` | A bare `{state.x}` in JSX is rendered once. Write `{() => state.x}`. |
| `computed(() => …)` | `computed(() => …)` | Read it by calling: `doubled()`. |
| `watchEffect(fn)` | `effect(fn)` | Runs immediately, re-runs synchronously; return a function to clean up. |
| `watch(src, cb, { immediate })` | `watch(() => src(), cb, { immediate })` | The source is always a getter. Like Vue, lazy unless `immediate: true`. |
| `onMounted` / `onUnmounted` | `onMount` / `onUnmount` | `onMount` may return its own cleanup. |
| `provide(key, ref)` / `inject(key)` | `provide(Ctx, () => v())` / `useContext(Ctx)` | A value that changes goes through `createReactiveContext`; consumers call the accessor. |
| `defineProps` | the `props` argument | Read `props.x` where you use it. Never destructure. |
| `defineEmits`, `emit('save', v)` | a callback prop, `props.onSave(v)` | Callbacks are ordinary props. |
| `defineModel` / `v-model` on a component | a value prop plus an `onChange` callback | No two-way binding; the parent owns the signal. |
| `v-model` on an input | `value={s()} onInput={(e) => s.set(e.currentTarget.value)}` | Without `onInput` the signal never hears about typing. |
| `v-for="x in xs" :key="x.id"` | `<For each={xs()} by={(x) => x.id}>` | The key prop is `by`. |
| `v-if` / `v-else` | `<Show when={() => c()} fallback={…}>` | A reactive condition needs the accessor. |
| `v-show` | `hidden={!open()}` | The `hidden` attribute; CSS that sets `display` overrides it. |
| `:class="{ active: on }"` | `class={{ active: on() }}` | Same object form. |
| `@click` | `onClick` | Native DOM events, camelCase. |
| default and named slots | `props.children`, or a prop that takes a function | |
| `nextTick()` before reading the DOM | usually nothing | A bound node has changed by the time `.set()` returns (outside a `batch`). |

## Why does a template become JSX?

A Vue template is compiled into a render function that re-runs for its component when reactive state it read changes, then patches the DOM. Pyreon's compiler takes the JSX instead and turns each dynamic expression into a binding on one node. The directive list above is mechanical to translate. What does not translate mechanically is where values get read, and that is what the next section is about.

## Which Vue habits break, and what do you see?

### 1. Destructuring props

Since Vue 3.5, `const { title } = defineProps<{ title: string }>()` stays reactive, because Vue's compiler rewrites every use of `title` into `props.title`. Pyreon's compiler does not do this for destructuring:

```tsx
// ✗ the Vue 3.5 habit
function Card({ title }: { title: string }) {
  return <h2>{title}</h2>
}
```

**Symptom:** the first title renders; when the parent changes it, the heading never changes. No error. Write `props.title` at the place you use it. A `const label = props.title` in the body is fine: the compiler inlines a `const` derived from props back into JSX. `let` is not inlined. `@pyreon/lint` flags destructured props with `pyreon/no-props-destructure`.

### 2. Mutating an array in place

```tsx
// ✗ works with a Vue ref, does nothing here
const items = signal<string[]>([])
const add = () => items().push('new')
```

**Symptom:** you click Add and the list does not grow. A signal compares by identity (`Object.is`). The array was changed, but the signal still holds the same array, so it has nothing to report. Replace it:

```tsx
const add = () => items.update((list) => [...list, 'new'])
```

Owning a mutable object on purpose (a `Map`, a class instance)? Mutate it through `items.peek()`, then call `items.trigger()` to notify readers. The MCP `validate` tool does not flag the in-place `push`, so this one is on you in review.

### 3. Reading a store bare in JSX

`createStore` is the closest thing to `reactive()`: a deep proxy where `state.count++` and `state.items.push(x)` notify whoever read that property. The catch is in JSX:

```tsx
import { createStore } from '@pyreon/reactivity'

export function Cart() {
  const cart = createStore({ items: [] as string[], note: '' })
  return (
    <div>
      <p>{cart.items.length} items</p>          {/* ✗ rendered once */}
      <p>{() => cart.items.length} items</p>    {/* ✓ live */}
      <button type="button" onClick={() => cart.items.push('Tea')}>Add tea</button>
    </div>
  )
}
```

**Symptom:** the first line stays at "0 items" forever while the second counts up. The compiler decides what is live by looking at the expression: a signal call or a `props.` read is live; a property chain on any other object (`cart.items.length`) has no call in it, so it is written once. The explicit `() =>` makes it a tracked read. Pyreon's MCP `explain_reactivity` tool marks the first line "baked once into the DOM — never re-renders", and the same verdict shows as an inlay hint in editors running the Reactivity Lens.

## How do you port an SFC?

A tag editor using `defineModel`, `computed`, `watch`, `v-for`, `v-if` and `v-model`:

```vue
<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{ max: number }>()
const tags = defineModel<string[]>({ required: true })
const draft = ref('')
const full = computed(() => tags.value.length >= props.max)

function add() {
  const t = draft.value.trim()
  if (!t || full.value || tags.value.includes(t)) return
  tags.value = [...tags.value, t]
  draft.value = ''
}
function remove(t: string) {
  tags.value = tags.value.filter((x) => x !== t)
}
watch(full, (isFull) => {
  if (isFull) console.info('tag limit reached')
})
</script>

<template>
  <div class="tags">
    <ul>
      <li v-for="t in tags" :key="t">
        {{ t }}
        <button type="button" :aria-label="`Remove ${t}`" @click="remove(t)">×</button>
      </li>
    </ul>
    <input v-model="draft" :disabled="full" placeholder="Add a tag" @keydown.enter.prevent="add" />
    <p v-if="full">Limit of {{ max }} reached</p>
  </div>
</template>
```

```tsx
import { For, Show } from '@pyreon/core'
import { computed, signal, watch } from '@pyreon/reactivity'

export function TagEditor(props: {
  tags: string[]
  max: number
  onChange: (tags: string[]) => void
}) {
  const draft = signal('')
  const full = computed(() => props.tags.length >= props.max)

  const add = () => {
    const t = draft().trim()
    if (!t || full() || props.tags.includes(t)) return
    props.onChange([...props.tags, t])
    draft.set('')
  }
  const remove = (t: string) => props.onChange(props.tags.filter((x) => x !== t))

  watch(
    () => full(),
    (isFull) => {
      if (isFull) console.info('tag limit reached')
    },
  )

  return (
    <div class="tags">
      <ul>
        <For each={props.tags} by={(t) => t}>
          {(t) => (
            <li>
              {t}
              <button type="button" aria-label={`Remove ${t}`} onClick={() => remove(t)}>
                ×
              </button>
            </li>
          )}
        </For>
      </ul>
      <input
        value={draft()}
        disabled={full()}
        placeholder="Add a tag"
        onInput={(e) => draft.set(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add()
          }
        }}
      />
      <Show when={() => full()}>
        <p>Limit of {props.max} reached</p>
      </Show>
    </div>
  )
}

// The parent owns the state, where Vue's v-model would have bound it:
export function Profile() {
  const tags = signal<string[]>(['pyreon'])
  return <TagEditor tags={tags()} max={5} onChange={(next) => tags.set(next)} />
}
```

Line by line:

1. **`defineProps` + `defineModel` → one `props` object.** The model becomes a `tags` prop plus an `onChange` callback; the parent passes `tags={tags()}`, which the compiler turns into a live getter on `props`.
2. **`ref('')` → `signal('')`.** `.value` reads become `draft()`, writes become `draft.set('')`.
3. **`computed` stays.** `full.value` becomes `full()`. It tracks `props.tags` and `props.max` because it reads them.
4. **Assigning `tags.value` → calling `props.onChange`** with a new array, never a mutated one (habit 2).
5. **`watch(full, …)` → `watch(() => full(), …)`.** Same lazy default.
6. **`v-for` with `:key` → `<For by>`.** Tags are unique strings, so the tag is its own key.
7. **`v-model` on the input → `value` + `onInput`.** `@keydown.enter.prevent` → an `onKeyDown` handler that checks the key and calls `preventDefault()` itself; JSX has no event modifiers.
8. **`v-if` → `<Show when={() => full()}>`.**
9. **`{{ max }}` → `{props.max}`.** A `props.` read in JSX is live.

## Checklist for a Vue component

- [ ] No `.value` anywhere; reads are calls, writes are `.set()` / `.update()`.
- [ ] Props are read as `props.x`; nothing is destructured.
- [ ] Every array or object update replaces the value, or goes through `createStore` with reads wrapped in `() =>`.
- [ ] Every `v-model` became `value` + `onInput` (or a value prop + callback for components).
- [ ] `watch` sources are getters.
- [ ] Provided values that change use `createReactiveContext`.
- [ ] No `nextTick` left that only waited for the DOM to update.

Porting a large app gradually? [`@pyreon/vue-compat`](https://pyreon.dev/docs/vue-compat) gives you Vue-shaped APIs on Pyreon's runtime while you convert. The reference tables are on [Coming from Vue](https://pyreon.dev/docs/migrating-from-vue) and [Reactivity rules](https://pyreon.dev/docs/reactivity-rules).

Start a project and try the model: `npm create @pyreon/zero@latest`.
