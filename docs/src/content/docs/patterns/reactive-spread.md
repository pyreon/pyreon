---
title: 'Reactive prop forwarding via JSX spread'
summary: 'JSX spread on a component or an HTML element keeps props live. The last write of a name decides. For manual prop-merging helpers, copy descriptors not values.'
seeAlso: [signal-writes, controllable-state]
---

## The pattern

Use `splitProps` to take out the props your component needs, and pass the rest on with a spread. This is web only; on iOS and Android, read and pass each prop by name:

```tsx
import { splitProps } from '@pyreon/core'

const Card = (props) => {
  const [own, rest] = splitProps(props, ['title'])
  return (
    <article {...rest}>
      <h2>{own.title}</h2>
    </article>
  )
}

// Usage — `class` is reactive, survives the spread end-to-end.
const App = () => {
  const flagged = signal(false)
  return <Card title="hi" class={flagged() ? 'urgent' : ''} />
}
```

On a component and on an HTML element, a spread always keeps the props live, wherever it stands and whatever the children are.

## The last write of a name decides

Where you put the spread says who wins when both sides have the same prop:

| Element | `class` when `rest` has one too |
| --- | --- |
| `<button class="btn" {...rest}>Save</button>` | the one from `rest` |
| `<button {...rest} class="btn">Save</button>` | `btn` |

A component that passes its props on gives its own values first, and the spread last:

```tsx
const Button = (props) => {
  const [own, rest] = splitProps(props, ['kind', 'children'])

  return (
    <button type="button" class={`btn btn-${own.kind}`} {...rest}>
      {own.children}
    </button>
  )
}
```

## Why

Pyreon's reactive-prop contract: `<Comp prop={signal()}>` compiles to a getter-shaped descriptor on the props object. Reading `props.prop` inside any tracking scope subscribes to the underlying signal.

esbuild's automatic JSX runtime compiles `<Comp {...source}>` to `jsx(Comp, { ...source })`. JS-level object spread fires every getter on `source` and stores resolved values — collapsing reactive props to static snapshots before `Comp` ever runs.

The Pyreon compiler intercepts this. For `{...source}` on a component it emits `<Comp {..._wrapSpread(source)}>`. `_wrapSpread` walks `source`'s own keys without firing getters and re-brands each getter-shaped value as an `_rp` thunk pointing back at the live source. JS spread copies the thunks (plain function values, no getters fire), then the framework's `makeReactiveProps` converts them back to getters on the consumer side — preserving the subscription end-to-end.

Fast path: when `source` has no getter descriptors, `_wrapSpread` returns the source object unchanged. Plain object literals (`{ foo: 1 }`) and any source built without `splitProps` / `mergeProps` / signal-bound props pay zero cost.

An element follows the same rule. `<input {...rest} />` compiles to `<input {..._wrapSpread(rest, 1)} />`, and the root of a compiled template takes the object through `_applyProps`, which reads the getters itself. Both keep every live prop live.

## Spreading the result of a call

Headless hooks return their attributes from a function, and names can appear and disappear:

```tsx
const getInputProps = () => ({
  value: query(),
  ...(active() ? { 'aria-activedescendant': active() } : {}),
})

const Search = () => <input {...getInputProps()} onInput={(e) => query.set(e.currentTarget.value)} />
```

On an **element** the call is read again when a signal it read changes. A name that appears is written (except `children`: return them from the start), a name that is gone is removed, and an attribute written after the spread still wins. A handler from the call follows it too; a handler written by name is evaluated once.

Only attributes whose value changed are written again: typed text stays when the call returns the same `value` with a new `aria-invalid`. If the call corrects what the user types, pass a function, `value: () => digits(text())`: it is written each time `text` changes, as by name, also when the corrected value is the one before. With `value: digits(text())` the field would keep showing the letter that was typed.

A function or a getter whose name first appears with a later change is written with every change of the call. Return such a name from the start; `undefined` is enough. An object is compared by its content for `class`, `style` and `dangerouslySetInnerHTML`; any other object is written every time.

On a **component** the call is evaluated once, with the component's props. Return an object whose live values are getters, or pass those props by name.

## Manual prop-merging helpers

If you write a helper function that copies props (not via JSX spread), copy **descriptors**, not values:

```ts
// SAFE — descriptors carry the getter through; reactivity survives
export function mergeMyProps<T extends Record<string, unknown>>(...sources: T[]): T {
  const result = {} as T
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      const desc = Object.getOwnPropertyDescriptor(source, key)
      if (desc) Object.defineProperty(result, key, { ...desc, configurable: true })
    }
  }
  return result
}
```

Or just use the canonical helpers from `@pyreon/core`:

```ts
import { mergeProps, splitProps } from '@pyreon/core'

const merged = mergeProps(defaults, props)       // descriptors preserved
const [own, rest] = splitProps(props, ['title']) // descriptors preserved on both halves
```

## Anti-pattern

```ts
// BROKEN — plain value-read + value-write fires getters at HOC setup time,
// collapsing reactive props to static values before downstream JSX accessors
// can subscribe.
function copyProps(source) {
  const result = {}
  for (const key in source) {
    result[key] = source[key]  // reads source[key] — fires getter
  }
  return result
}
```

```ts
// BROKEN — same shape via Object.assign / spread in plain JS
const copy = Object.assign({}, source)  // fires getters
const copy = { ...source }              // fires getters (this is a JS-level spread, NOT JSX)
```

The JSX-level spread (`<Comp {...source}>`, `<div {...source}>`) is fine because the compiler wraps it. The JS-level spread `{ ...source }` inside a function body is NOT touched by the compiler — use `mergeProps` or copy descriptors manually.

## Related

- API: `mergeProps`, `splitProps`, `_rp` (compiler emits), `_wrapSpread` (compiler emits) — all in `@pyreon/core`; `_liveSpread` (compiler emits, for a call on an element) in `@pyreon/runtime-dom`
- Anti-pattern: "JSX spread on a component value-copies getter-shaped reactive props" (now handled by the compiler) and "Manual prop-pipeline wrappers value-copying getter-shaped reactive props" (the framework-internal cases)
- Reference fix: PR #584 — compiler-level fix in `@pyreon/compiler` JS + Rust backends, with framework-internal HOC fixes in `@pyreon/rocketstyle` / `@pyreon/styler` / `@pyreon/ui-core` / `@pyreon/elements`
