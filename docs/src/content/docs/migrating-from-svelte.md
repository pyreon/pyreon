---
title: Coming from Svelte
description: How $state, $derived and $effect map to Pyreon, how markup becomes JSX, and what replaces stores and SvelteKit.
---

Runes and Pyreon signals are the same idea: values that know who reads them, and a compiler that connects them to the page. Two things look different: you call a value to read it and use `.set` to write it, and a component is a function that returns JSX instead of a `.svelte` file.

## A component, before and after

```svelte
<!-- Svelte 5 -->
<script>
  let count = $state(0)
  const doubled = $derived(count * 2)
</script>

<button onclick={() => count++}>{count} / {doubled}</button>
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

If you would rather keep writing `count++`, look at [Plain Mode](/docs/plain-mode). It is an experimental way to write the same signals without calls. Every other page uses `signal`.

## Reactivity

`signal`, `computed`, `effect` and `createStore` come from `@pyreon/reactivity`, the rest from `@pyreon/core`.

| Svelte 5 | Pyreon | |
| --- | --- | --- |
| `$state(0)` | `signal(0)` | Read it with `count()`. Write it with `count.set(1)` or `count.update((n) => n + 1)`. |
| `$state({ … })` | `createStore({ … })` | Change it in place: `user.name = 'Grace'`. |
| `$derived(count * 2)` | `computed(() => count() * 2)` | Read it with a call. |
| `$effect(fn)` | `effect(fn)` | It may return a cleanup. Unlike `$effect`, it also runs during server rendering, so put browser work into `onMount`. |
| `$props()` | the `props` of the function | Read `props.title` where you use it. Taking props apart reads them once. |
| `$bindable()` | a value and a function in the props | `value={name()} onChange={(value) => name.set(value)}` |
| `writable(0)` | `signal(0)` in a module | Or a store from [`@pyreon/store`](/docs/store). |
| `onMount`, `onDestroy` | `onMount`, `onUnmount` | `onMount` may return its cleanup. |
| `setContext`, `getContext` | `provide`, `useContext` | With a context made by `createContext`. |
| `tick()` | not needed | The page is up to date after a write. |

:::note{title="A field of a store in JSX"}
JSX follows what is called: `{count()}`. A field of a store is not a call, so write a function: `{() => user.name}`.
:::

## Markup

```svelte
<!-- Svelte -->
<button class:active={open} onclick={toggle}>{label}</button>
{#if open}<p>Hello</p>{/if}
{#each rows as row (row.id)}<li>{row.label}</li>{/each}
<input bind:value={name} />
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

| Svelte | Pyreon |
| --- | --- |
| `{label}` | `{label()}` |
| `onclick={save}` | `onClick={save}` |
| `{#if}`, `{:else}` | `<Show when={open()} fallback={<Closed />}>`, or `{open() ? <A /> : <B />}` |
| `{#each rows as row (row.id)}` | `<For each={rows()} by={(row) => row.id}>` |
| `{#await promise}` | [`createResource`](/docs/reactivity#createresource) or [`@pyreon/query`](/docs/query) |
| `bind:value` | `value={name()}` and `onInput` |
| `bind:this={field}` | `ref={field}`, with `const field = createRef()` |
| `{@render children()}` | `{props.children}` |
| `<svelte:boundary>` | `<ErrorBoundary fallback={…}>` |
| `transition:fade` | `<Transition>` from `@pyreon/runtime-dom`, or [`@pyreon/kinetic`](/docs/kinetic) |
| `<style>` | CSS Modules, or [`@pyreon/styler`](/docs/styler) |

## Libraries

| You use | Here |
| --- | --- |
| SvelteKit | [`@pyreon/zero`](/docs/zero): pages from files, server rendering, static pages, API routes, server actions |
| `$app/navigation`, `$app/state` | [`@pyreon/router`](/docs/router): `useNavigate`, `useParams`, `useRoute` |
| `load` in `+page.server.ts` | A `.server.ts` file next to the page, with `serverLoader`: [Zero](/docs/zero) |
| Superforms, Felte | [`@pyreon/form`](/docs/form) |
| TanStack Query | [`@pyreon/query`](/docs/query) |
| Paraglide, svelte-i18n | [`@pyreon/i18n`](/docs/i18n) |
| Testing Library | `@pyreon/testing`, see [Testing](/docs/guides/testing) |

## Moving code over

[`@pyreon/svelte-compat`](/docs/svelte-compat) has the functions that Svelte code imports: `writable`, `readable`, `derived`, `onMount`, `setContext` and others. With it, store files can move without changes. It does not read `.svelte` files or runes: components have to become functions with JSX, and stores stay outside of them.

## Next

- [Quick start](/docs/getting-started): a first app
- [Reactivity rules](/docs/reactivity-rules): what follows a signal
- [Svelte compat](/docs/svelte-compat): what is supported
