---
title: "Migrating from Vue, Solid or Svelte: what a compat layer carries over and what you rewrite"
description: "A compat layer can port the code you import, never the code a compiler owns. What moves from Vue, Solid and Svelte unchanged, what you rewrite, and five traps."
date: 2026-12-31
slug: migrate-vue-solid-svelte-code-to-signals
tags: [vue, svelte, solidjs, migration]
cover: /blog/covers/migrate-vue-solid-svelte-code-to-signals.png
---

A compatibility layer can carry over everything your code imports at runtime: Vue's Composition API (`ref`, `computed`, `watch`, lifecycle hooks), Solid's primitives (`createSignal`, `createMemo`, `createStore`), and Svelte's stores and lifecycle functions. It cannot carry over anything the source framework's compiler handles: Vue templates and `.vue` files, `.svelte` files, Svelte runes, `$:` and `$store`. So a migration has three phases: point the imports at the compat layer, rewrite templates and compiled syntax as JSX, then move components to native signals one at a time while the app keeps running.

That line between runtime and compiler applies to any migration tool, not only Pyreon's. This guide shows where it falls for each framework, the setup, and five behaviour differences that will bite you, with their symptoms.

## What carries over and what you rewrite

| From | Carries over by changing the import | You rewrite |
| --- | --- | --- |
| Vue 3 | `ref`, `reactive`, `computed`, `watch`, `watchEffect`, lifecycle hooks, `provide`/`inject`, `defineComponent` with `setup()` | `<template>` and `.vue` files (to JSX), the Options API, directives (`v-model`, `v-if`, `v-for`), `app.use()` plugins |
| Solid | `createSignal`, `createEffect`, `createMemo`, `createStore`, `createResource`, `Show`/`For`/`Switch`, `mergeProps`/`splitProps` | Solid's SSR entry points, `createMutable`, `onError` |
| Svelte | `writable`, `readable`, `derived`, `get`, `onMount`, `onDestroy`, `tick`, `setContext`/`getContext`, `createEventDispatcher` | `.svelte` files, `$state`/`$derived`/`$effect`, `$:`, `$store`, `{#if}`/`{#each}` blocks |

The right-hand column is the real size of the migration. Count your `.vue` or `.svelte` files and your template lines before you estimate anything: the left column moves in an afternoon, the right column is the project.

Solid is the closest fit, because Solid components are already JSX and Solid's reactivity is already signals. Svelte is the furthest, because most of what makes Svelte code look like Svelte lives in its compiler.

## Can I run Vue, Solid and Svelte components in one app?

Not through the compat setting. It names one source framework per app:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon({ compat: 'vue' })], // or 'solid' or 'svelte'
})
```

With it, `import … from 'vue'` resolves to `@pyreon/vue-compat` (with `'svelte'`, both `svelte` and `svelte/store` resolve), and JSX goes through that layer's runtime. Pick the framework most of your code is written in. You can also import from `@pyreon/vue-compat`, `@pyreon/solid-compat` or `@pyreon/svelte-compat` by name, as the examples below do. To scaffold a new app in compat mode: `npm create @pyreon/zero@latest -- --compat vue` (the scaffold offers `vue` and `solid`; for Svelte, set the plugin option yourself).

All three layers are labelled Experimental in the docs and reach near-full public-API parity, not complete parity. Read the differences table on each layer's page before porting a large app.

## A Vue component after the import change

Composition API code keeps its shape. The template becomes a render function that returns JSX:

```tsx
import { computed, defineComponent, onMounted, ref, watch } from '@pyreon/vue-compat'

export const Counter = defineComponent<{ step?: number }>({
  name: 'Counter',
  setup(props) {
    const count = ref(0)
    const doubled = computed(() => count.value * 2)
    const step = () => props.step ?? 1 // prop defaults are not applied: default here

    watch(count, (next, prev) => console.log(`count: ${prev} -> ${next}`))
    onMounted(() => console.log('Counter mounted'))

    return () => (
      <div>
        <p>
          {count.value} (doubled: {doubled.value})
        </p>
        <button onClick={() => (count.value += step())}>+{step()}</button>
      </div>
    )
  },
})
```

Note `props.step ?? 1`. That is the first trap.

## Five traps and their symptoms

### 1. Vue prop defaults are not applied

`defineComponent` accepts a `props` option, but it is documentation only: nothing validates it and no `default` is filled in.

**Symptom:** a button labelled `+` with nothing after it, and a count that turns into `NaN` on the first click. **Fix:** apply defaults where the prop is read, as above.

### 2. Vue's `<Transition>` needs an explicit `show`

Vue's `<Transition>` watches `v-if` or `v-show` on its child. There are no directives here, so the compat `Transition` takes a `show: () => boolean` accessor.

**Symptom:** the child is always visible and no enter or leave animation ever runs. **Fix:** pass `show`. JavaScript-hook transitions and `mode` are not supported; CSS-class transitions are.

### 3. Compat components re-render; native ones do not

The compat layers keep each framework's own update model by re-running the component when its state changes. In Solid-compat, a setter re-runs the whole component body, where real Solid would update one DOM node. Output and lifecycle stay correct, but any code you left in the body runs again.

**Symptom:** a `console.log` in a Solid component body prints on every click, and work you expected once (building a big lookup table, opening a connection) repeats. **Fix:** move one-time work into `onMount`. Solid's `useTransition` is a stub here: `isPending()` is always `false`, so a pending spinner tied to it never shows.

### 4. Svelte `onDestroy` also runs when a parent re-renders

A Svelte-compat component re-renders by tearing its subtree down and building it again. When a parent re-renders, the child's `onDestroy` callbacks and `onMount` cleanups run even though the child stays on the page:

```tsx
import { onDestroy, onMount, writable } from '@pyreon/svelte-compat'

export const unread = writable(0)

export function Inbox() {
  let count = 0
  unread.subscribe((v) => (count = v)) // the $unread equivalent: re-renders on change

  onMount(() => {
    const id = setInterval(() => unread.update((n) => n + 1), 30_000)
    return () => clearInterval(id)
  })
  onDestroy(() => console.log('Inbox torn down'))

  return (
    <button type="button" onClick={() => unread.set(0)}>
      {count} unread
    </button>
  )
}
```

**Symptom:** "Inbox torn down" appears in the console while the inbox is still on screen, every time its parent updates; a WebSocket closed in `onDestroy` reconnects over and over. **Fix:** own long-lived resources above the component that re-renders, or move that component to native signals first.

### 5. Native components in a compat app

This causes the quietest bug of the five. A Pyreon component that calls `provide()`, `onMount()` or `effect()` must run in Pyreon's own setup frame, and the compat runtime wraps every component unless it is marked:

```tsx
import { createContext, nativeCompat, provide, useContext } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'

// A value fixed for the provider's lifetime, so a plain context is enough.
const ApiBaseCtx = createContext('/api')

export function ApiProvider(props: { base: string; children?: VNodeChild }) {
  provide(ApiBaseCtx, props.base)
  return () => props.children
}
nativeCompat(ApiProvider)

export const useApiBase = () => useContext(ApiBaseCtx)
```

**Symptom without the mark:** every consumer reads the default (`'/api'`), whatever the provider was given. Pyreon's own providers, `RouterView` and the other framework components ship marked.

One more rule for native code in a compat app: its JSX goes to the compat runtime, not Pyreon's compiler. A signal passed as a child, `{label}`, stays live; a called one, `{label()}`, is read once and never updates.

## The migration order that keeps the app running

1. Turn on the compat setting and change no code. Build and click through the app.
2. Rewrite templates and compiled syntax as JSX, one file per change, starting with leaf components.
3. Replace prop defaults, `v-model`, transitions and Solid transitions, using the traps above as the checklist.
4. Move components to native signals, starting with the ones that re-render most or own long-lived resources. Mark any that call `provide`, `onMount` or `effect` with `nativeCompat`.
5. When nothing imports the old framework any more, remove the compat setting. JSX then goes through the Pyreon compiler, where the called form `{label()}` is the convention.

The full lists of differences are on the [Vue compat](https://pyreon.dev/docs/vue-compat), [Solid compat](https://pyreon.dev/docs/solid-compat) and [Svelte compat](https://pyreon.dev/docs/svelte-compat) pages, with step-by-step guides for [Vue](https://pyreon.dev/docs/migrating-from-vue), [Solid](https://pyreon.dev/docs/migrating-from-solid) and [Svelte](https://pyreon.dev/docs/migrating-from-svelte), and the marker rules on [the native marker page](https://pyreon.dev/docs/native-compat). For where state should live once you are on native signals, see [Signals, stores or context](https://pyreon.dev/blog/signals-stores-or-context).
