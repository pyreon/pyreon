---
title: "Pyreon for Svelte developers: $state, $derived and $effect mapped to signals"
description: "Svelte 5 runes to Pyreon: $state to signal, $derived to computed, $effect to effect, stores, each blocks to For. Three Svelte habits that break, and one port."
date: 2026-12-24
slug: pyreon-for-svelte-developers
tags: [svelte, javascript, signals, webdev]
cover: /blog/covers/pyreon-for-svelte-developers.png
---

Svelte 5's runes and Pyreon's signals are the same idea under different syntax: `$state(0)` becomes `signal(0)`, `$derived(expr)` becomes `computed(() => expr)`, and `$effect(fn)` becomes `effect(fn)`, with cleanup returned the same way. The difference is where the compiler stops. Svelte's compiler turns plain-looking reads and assignments (`count`, `count++`) into signal operations for you. In Pyreon you write those operations (`count()`, `count.update((n) => n + 1)`) and the compiler's job is to bind each JSX expression to the DOM node that shows it. Both run the component's script once. This post is the translation table, three Svelte habits that break with their symptoms, and one `.svelte` component ported to Pyreon JSX.

How a run-once body updates single nodes, with the compiler output, is in [Your component runs once](https://pyreon.dev/blog/components-run-once). Svelte here means Svelte 5 with runes.

## What does each Svelte 5 feature become?

| Svelte 5 | Pyreon | The thing that bites |
| --- | --- | --- |
| `let count = $state(0)` | `const count = signal(0)` | Read `count()`, write `count.set(1)` / `count.update(fn)`. `count(1)` is a read. |
| `$state([...])` / `$state({...})`, deep proxy | `signal([...])` replaced on change, or `createStore({...})` | A signal does not see `push` or `obj.x = 1` (habit 2). |
| `$state.raw(v)` | `signal(v)` | Same replace-to-update semantics. |
| `$derived(expr)` / `$derived.by(fn)` | `computed(() => expr)` | Call it to read. |
| `$effect(fn)` | `effect(fn)` | Pyreon's runs immediately, during setup, before the DOM exists (habit 3). |
| `$effect` that needs the DOM | `onMount(fn)` | Return a cleanup from it. |
| `let { a, b = 1 } = $props()` | the `props` argument, `props.a`, `props.b ?? 1` | Destructuring freezes the value (habit 1). |
| `$bindable()` + `bind:value` on a component | a value prop plus an `onChange` callback | The parent owns the signal. |
| `bind:value` on an input | `value={s()} onInput={(e) => s.set(e.currentTarget.value)}` | Without `onInput`, typing never reaches the signal. |
| `bind:this={el}` | `ref={createRef()}` or `ref={(el) => …}` | Set at mount. |
| `{#if}` / `{:else}` | `<Show when={() => c()} fallback={…}>` | The accessor makes the condition reactive. |
| `{#each items as item (item.id)}` | `<For each={items()} by={(item) => item.id}>` | `by` is required. |
| `onclick={fn}` | `onClick={fn}` | camelCase handler props. |
| `class:active={on}` | `class={{ active: on() }}` | Object form. |
| snippets and `{@render children()}` | `props.children`, or a prop that takes a function | |
| `setContext` / `getContext` | `provide(Ctx, v)` / `useContext(Ctx)` | Values that change use `createReactiveContext`; consumers call the accessor. |
| `writable(0)` + `$count` | a `signal` exported from a module, or `@pyreon/store` | Module state is shared by every request on a server. |
| `.svelte.ts` shared state | signals in any `.ts` file | No special file extension needed. |

## Compile-time runes, runtime signals: what changes for you?

In Svelte the compiler knows `count` is state because you declared it with a rune, and it rewrites `count++` and `{count}` accordingly. That is why `let { title } = $props()` stays reactive: the compiler rewrites every later use.

In classic Pyreon a signal is an ordinary value you can pass to functions, return from hooks and export from modules. The compiler looks at each JSX expression and decides: does it call something or read `props.`? Then it is live and bound to its node. Otherwise it is written once. So the rule to internalise is about where you read, not how you declared.

If the rune style is what you want, Pyreon has an experimental dialect for it: put `'use plain'` at the top of a file, import `state` from `@pyreon/core/plain`, and write `let count = state(0)`, `count++`, and destructured props that stay live. It compiles to the same signals. The rest of this post uses the classic style, which is what the docs and libraries use.

## Which Svelte habits break, and what do you see?

### 1. Destructuring props

```tsx
// ✗ the $props() habit
function Card({ title }: { title: string }) {
  return <h2>{title}</h2>
}
```

**Symptom:** the first title renders; when the parent changes it, the heading never updates. No error. Read `props.title` at the place you use it. Defaults go inline: `{props.size ?? 'm'}`. A `const label = props.title` in the body is fine (the compiler inlines a `const` derived from props back into JSX); `let` is not. `@pyreon/lint` flags destructuring with `pyreon/no-props-destructure`.

### 2. Mutating an array or object held in a signal

```tsx
// ✗ works with $state([]), does nothing here
const laps = signal<number[]>([])
const lap = () => laps().push(Date.now())

// ✓ replace it
const lap = () => laps.update((list) => [...list, Date.now()])
```

**Symptom:** the button does nothing visible. A signal compares by identity; the array changed but the signal holds the same array, so no one is notified. Svelte's `$state` wraps arrays and objects in a deep proxy, which is why `push` works there. Pyreon's equivalent proxy is `createStore`, with one catch: read its properties inside `() =>` in JSX (`{() => cart.items.length}`), because a bare property chain with no call in it is written once.

### 3. Using `effect` for work that needs the DOM

A Svelte `$effect` runs after the component is mounted, so DOM work inside it finds the element. Pyreon's `effect` runs immediately when it is created, during setup, before the JSX you return has become DOM:

```tsx
import { createRef, onMount } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'

export function Search() {
  const input = createRef<HTMLInputElement>()

  // ✗ runs during setup: input.current is still null
  effect(() => {
    input.current?.focus()
  })

  // ✓ runs after mount
  onMount(() => {
    input.current?.focus()
  })

  return <input ref={input} type="search" />
}
```

**Symptom:** the field never gets focus, and a measurement returns `null` or zero. Use `effect` for reacting to state (timers, subscriptions, syncing a value) and `onMount` for anything that touches the elements. `onMount` may return a cleanup, as a `$effect` would.

## How do you port a Svelte component?

A stopwatch with props, state, a derived value, an effect with cleanup, `{#if}` and a keyed `{#each}`:

```svelte
<script lang="ts">
  let { label = 'Stopwatch' }: { label?: string } = $props()
  let running = $state(false)
  let elapsed = $state(0)
  let laps = $state<{ id: number; ms: number }[]>([])
  const seconds = $derived((elapsed / 1000).toFixed(1))

  $effect(() => {
    if (!running) return
    const id = setInterval(() => (elapsed += 100), 100)
    return () => clearInterval(id)
  })

  function lap() {
    laps.push({ id: laps.length + 1, ms: elapsed })
  }
  function reset() {
    running = false
    elapsed = 0
    laps = []
  }
</script>

<section>
  <h2>{label}</h2>
  <p class:running>{seconds} s</p>
  <button type="button" onclick={() => (running = !running)}>{running ? 'Stop' : 'Start'}</button>
  <button type="button" onclick={lap} disabled={!running}>Lap</button>
  <button type="button" onclick={reset}>Reset</button>
  {#if laps.length > 0}
    <ol>
      {#each laps as l (l.id)}
        <li>Lap {l.id}: {(l.ms / 1000).toFixed(1)} s</li>
      {/each}
    </ol>
  {/if}
</section>
```

```tsx
import { For, Show } from '@pyreon/core'
import { batch, computed, effect, signal } from '@pyreon/reactivity'

type Lap = { id: number; ms: number }

export function Stopwatch(props: { label?: string }) {
  const running = signal(false)
  const elapsed = signal(0)
  const laps = signal<Lap[]>([])
  const seconds = computed(() => (elapsed() / 1000).toFixed(1))

  effect(() => {
    if (!running()) return
    const id = setInterval(() => elapsed.update((ms) => ms + 100), 100)
    return () => clearInterval(id)
  })

  const lap = () => laps.update((list) => [...list, { id: list.length + 1, ms: elapsed() }])
  const reset = () =>
    batch(() => {
      running.set(false)
      elapsed.set(0)
      laps.set([])
    })

  return (
    <section>
      <h2>{props.label ?? 'Stopwatch'}</h2>
      <p class={{ running: running() }}>{seconds()} s</p>
      <button type="button" onClick={() => running.update((r) => !r)}>
        {running() ? 'Stop' : 'Start'}
      </button>
      <button type="button" onClick={lap} disabled={!running()}>
        Lap
      </button>
      <button type="button" onClick={reset}>
        Reset
      </button>
      <Show when={() => laps().length > 0}>
        <ol>
          <For each={laps()} by={(l) => l.id}>
            {(l) => (
              <li>
                Lap {l.id}: {(l.ms / 1000).toFixed(1)} s
              </li>
            )}
          </For>
        </ol>
      </Show>
    </section>
  )
}
```

Line by line:

1. **`$props()` with a default → `props`**, and the default moves to the read: `props.label ?? 'Stopwatch'`.
2. **Three `$state` runes → three signals.** Assignments became `.set()` and `.update()`.
3. **`$derived` → `computed`**, read as `seconds()`.
4. **`$effect` → `effect`, same body, same returned cleanup.** It only starts a timer and touches no element, so running during setup is right. It re-runs when `running` changes, clearing the old interval first. The interval callback is not tracked, so writing `elapsed` there does not re-trigger the effect, in either framework.
5. **`laps.push(…)` → `laps.update((list) => [...list, …])`** (habit 2).
6. **`reset` writes three signals inside `batch()`**, so anything that reads more than one of them updates once.
7. **`class:running` → `class={{ running: running() }}`; `onclick` → `onClick`.**
8. **`{#if}` → `<Show>`; `{#each … (l.id)}` → `<For by>`.**

## Checklist for a Svelte component

- [ ] Every rune became a signal or computed; reads are calls.
- [ ] Props are read as `props.x`, defaults with `??` at the read.
- [ ] Arrays and objects are replaced, not mutated, or live in `createStore` with `() =>` reads in JSX.
- [ ] Effects that touch elements became `onMount`.
- [ ] Every `bind:` became a value plus a handler or callback.
- [ ] Every `{#each}` has a `by` key.

Moving an app over gradually? [`@pyreon/svelte-compat`](https://pyreon.dev/docs/svelte-compat) runs Svelte-shaped APIs on Pyreon's runtime. The concept map is on [Coming from Svelte](https://pyreon.dev/docs/migrating-from-svelte), the rune-style dialect on [Plain Mode](https://pyreon.dev/docs/plain-mode), and every live-or-static case on [Reactivity rules](https://pyreon.dev/docs/reactivity-rules).

Try it: `npm create @pyreon/zero@latest`.
