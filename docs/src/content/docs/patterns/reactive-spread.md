---
title: 'Reactive prop forwarding via JSX spread'
summary: 'JSX spread on a component keeps props live. On an HTML element, put the spread last and the children in braces between the tags. For manual prop-merging helpers, copy descriptors not values.'
seeAlso: [signal-writes, controllable-state]
---

## The pattern

Use `splitProps` to take out the props your component needs, and pass the rest on with a spread:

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

On a component, `<Comp {...rest}>` always keeps the props live, wherever the spread stands.

## On an HTML element, the spread comes last

Whether a later change reaches an element depends on how the tag is written:

| Element | Attributes from the spread |
| --- | --- |
| `<button class="btn" {...rest}>Save</button>` | follow their signals |
| `<button {...rest} class="btn">Save</button>` | are read once |
| `<button {...rest}><Icon /></button>`, with a component written inside | are read once |
| `<input {...rest} />`, and every other self-closing tag | are read once |

The form in the first row covers most components that pass their props on. The spread is last, and the children stand in braces between the tags. They can be anything, components too:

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

For the other forms, write the attributes that change by name, after the spread:

```tsx
const TextInput = (props) => <input {...props} value={props.value} disabled={props.disabled} />
```

## Why

Pyreon's reactive-prop contract: `<Comp prop={signal()}>` compiles to a getter-shaped descriptor on the props object. Reading `props.prop` inside any tracking scope subscribes to the underlying signal.

esbuild's automatic JSX runtime compiles `<Comp {...source}>` to `jsx(Comp, { ...source })`. JS-level object spread fires every getter on `source` and stores resolved values — collapsing reactive props to static snapshots before `Comp` ever runs.

The Pyreon compiler intercepts this. For any **component** JSX with `{...source}`, it emits `<Comp {..._wrapSpread(source)}>`. `_wrapSpread` walks `source`'s own keys without firing getters and re-brands each getter-shaped value as an `_rp` thunk pointing back at the live source. JS spread copies the thunks (plain function values, no getters fire), then the framework's `makeReactiveProps` converts them back to getters on the consumer side — preserving the subscription end-to-end.

Fast path: when `source` has no getter descriptors, `_wrapSpread` returns the source object unchanged. Plain object literals (`{ foo: 1 }`) and any source built without `splitProps` / `mergeProps` / signal-bound props pay zero cost.

On an HTML element that compiles to a template, the runtime binds the spread (`_applyProps`) and reads each prop in its own effect. The other forms become a plain object spread, `jsx('input', { ...rest })`, and that reads every getter once.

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

The JSX-level spread on a component, `<Comp {...source}>`, is fine because the compiler wraps it. The JS-level spread `{ ...source }` inside a function body is NOT touched by the compiler — use `mergeProps` or copy descriptors manually.

## Related

- API: `mergeProps`, `splitProps`, `_rp` (compiler emits), `_wrapSpread` (compiler emits) — all in `@pyreon/core`
- Anti-pattern: "JSX spread on a component value-copies getter-shaped reactive props" (now handled by the compiler) and "Manual prop-pipeline wrappers value-copying getter-shaped reactive props" (the framework-internal cases)
- Reference fix: PR #584 — compiler-level fix in `@pyreon/compiler` JS + Rust backends, with framework-internal HOC fixes in `@pyreon/rocketstyle` / `@pyreon/styler` / `@pyreon/ui-core` / `@pyreon/elements`
