---
title: Coming from Vue
description: How ref, reactive, computed and watch map to Pyreon, how templates become JSX, and what replaces Pinia, Vue Router and Nuxt.
---

The Composition API and Pyreon work on the same idea: values that know who reads them. `setup()` runs once in Vue, and a component runs once in Pyreon. Two things look different: you call a value instead of writing `.value`, and a component is a function that returns JSX instead of a file with a template.

## A component, before and after

```html
<!-- Vue -->
<script setup lang="ts">
import { computed, ref } from 'vue'

const count = ref(0)
const doubled = computed(() => count.value * 2)
</script>

<template>
  <button @click="count++">{{ count }} / {{ doubled }}</button>
</template>
```

```tsx
// Pyreon
import { computed, signal } from '@pyreon/reactivity'

export function Counter() {
  const count = signal(0)
  const doubled = computed(() => count() * 2)

  return (
    <button onClick={() => count.update((n) => n + 1)}>
      {count()} / {doubled()}
    </button>
  )
}
```

To try it in a new app:

```bash
npm create @pyreon/zero@latest my-app
```

## Reactivity

These come from `@pyreon/reactivity`, except `onMount`, `onUnmount`, `provide` and the context functions, which come from `@pyreon/core`.

| Vue | Pyreon | |
| --- | --- | --- |
| `ref(0)` | `signal(0)` | Read it with `count()`. Write it with `count.set(1)` or `count.update((n) => n + 1)`. |
| `reactive({ … })` | `createStore({ … })` | Change it in place: `user.name = 'Grace'`. |
| `computed(fn)` | `computed(fn)` | Read it with a call. |
| `watchEffect(fn)` | `effect(fn)` | |
| `watch(source, fn)` | `watch(source, fn)` | The function gets the new and the old value. |
| `onMounted`, `onUnmounted` | `onMount`, `onUnmount` | `onMount` may return its cleanup. |
| `provide(key, value)` | `provide(Theme, value)` | `Theme` is made with `createContext`. |
| `inject(key)` | `useContext(Theme)` | For a value that changes, use `createReactiveContext`: `useContext` then returns a function. |
| `nextTick()` | not needed | The page is up to date after a write. |
| `defineProps`, `defineEmits` | the `props` of the function | An event is a function in the props: `props.onSave?.(value)`. |

:::note{title="A field of a store in JSX"}
JSX follows what is called: `{count()}`. A field of a store is not a call, so write a function: `{() => user.name}`.
:::

Do not take props apart: `function Card({ title })` reads the title once. Write `props.title` where you use it.

## Templates

```html
<!-- Vue -->
<button :class="{ active: open }" @click="toggle">{{ label }}</button>
<p v-if="open">Hello</p>
<li v-for="row in rows" :key="row.id">{{ row.label }}</li>
<input v-model="name" />
```

```tsx
// Pyreon
import { For, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function Example() {
  const open = signal(false)
  const name = signal('')
  const rows = signal([{ id: 1, label: 'One' }])

  return (
    <div>
      <button class={{ active: open() }} onClick={() => open.set(!open())}>
        {open() ? 'Close' : 'Open'}
      </button>
      <Show when={open()}>
        <p>Hello</p>
      </Show>
      <ul>
        <For each={rows()} by={(row) => row.id}>
          {(row) => <li>{row.label}</li>}
        </For>
      </ul>
      <input value={name()} onInput={(event) => name.set(event.currentTarget.value)} />
    </div>
  )
}
```

| Vue | Pyreon |
| --- | --- |
| `{{ label }}` | `{label()}` |
| `:title="text"` | `title={text()}` |
| `@click="save"` | `onClick={save}` |
| `v-if`, `v-else` | `<Show when={open()} fallback={<Closed />}>`, or `{open() ? <A /> : <B />}` |
| `v-for` with `:key` | `<For each={rows()} by={(row) => row.id}>` |
| `v-model` | `value={name()}` and `onInput` |
| `<slot />` | `{props.children}` |
| `<slot name="footer" />` | A prop with JSX: `{props.footer}` |
| `<Teleport>` | `<Portal>` |
| `<Transition>` | `<Transition>` from `@pyreon/runtime-dom` |
| `<style scoped>` | CSS Modules, or [`@pyreon/styler`](/docs/styler) |

## Libraries

| You use | Here |
| --- | --- |
| Nuxt | [`@pyreon/zero`](/docs/zero): pages from files, server rendering, static pages, API routes |
| Vue Router | [`@pyreon/router`](/docs/router): included in Zero |
| Pinia | [`@pyreon/store`](/docs/store) |
| VueUse | [`@pyreon/hooks`](/docs/hooks) |
| VeeValidate, FormKit | [`@pyreon/form`](/docs/form) |
| TanStack Query | [`@pyreon/query`](/docs/query) |
| vue-i18n | [`@pyreon/i18n`](/docs/i18n) |
| Vue Test Utils, Testing Library | `@pyreon/testing`, see [Testing](/docs/guides/testing) |

## Moving code over

[`@pyreon/vue-compat`](/docs/vue-compat) lets code that imports `ref`, `computed`, `watch` or `onMounted` from `vue` run on Pyreon, so an app can move step by step: composables and components first, and what is new is written in Pyreon. It does not read `.vue` files: the templates have to become JSX, with the table above. While you use it, the layer adds to the size of the app; its page has the numbers.

## Next

- [Quick start](/docs/getting-started): a first app
- [Reactivity rules](/docs/reactivity-rules): what follows a signal
- [Vue compat](/docs/vue-compat): what is supported
