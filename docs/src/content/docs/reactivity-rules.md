---
title: 'Reactivity Rules'
description: What is reactive and what is static in Pyreon — the one page you need to understand.
---

Pyreon components run **once**. Unlike React (which re-renders the entire function), Pyreon executes your component function a single time during setup. Reactivity happens at the individual expression level through signals and the compiler.

This page explains exactly what's reactive and what's static.

## The Core Rule

**Signal reads inside reactive scopes re-evaluate when the signal changes. Signal reads outside reactive scopes evaluate once and become static.**

A "reactive scope" is:
- An `effect()` callback
- A `computed()` callback
- A `() =>` wrapper in JSX (compiler-generated or manual)
- A `renderEffect()` callback (internal)

## How to read a signal

**To read a signal, call it.** It is the same in JSX, in a `computed`, in an effect and in an event handler:

```tsx
<p>{count()}</p>
<Chart value={total()} />
<Show when={isOpen()}>…</Show>
<For each={todos()} by={(todo) => todo.id}>…</For>
```

The compiler keeps each of these up to date.

Two cases need a function, `() => …`:

- **A plain property that changes**, such as a field of a `createStore` object or of the argument of a render function. Reading it is not a call, so write `{() => state.count}` or `trigger={(t) => <button>{() => (t.active ? 'Close' : 'Open')}</button>}`. Props are the exception: `{props.title}` stays up to date.
- **Code that Pyreon's compiler does not process**, such as a hand-written `h('p', null, () => count())`.

In all other places the function is optional. `{() => count()}` works as well as `{count()}`, and you will see both in examples. A prop of your own component with a type such as `value: number` accepts only the called form.

## DOM Text Children — Reactive

Signal calls in JSX text positions are automatically wrapped by the compiler:

```tsx
const name = signal('World')

function Hello() {
  return <div>Hello {name()}</div>
  // Compiler output: <div>Hello {() => name()}</div>
  // ✓ Updates when name changes
}
```

Each text expression gets its own independent binding. In a list:

```tsx
<For each={items} by={r => r.id}>
  {r => <li>{r.name()} - {r.email()}</li>}
</For>
// ✓ r.name() changing does NOT re-evaluate r.email()
// Each text node has its own _bind
```

## DOM Attributes — Reactive

Signal calls in DOM attributes are wrapped by the compiler:

```tsx
<div class={active() ? 'on' : 'off'} />
// Compiler wraps: class={() => active() ? 'on' : 'off'}
// ✓ Updates when active changes
```

Static attributes are baked into the HTML template at compile time:

```tsx
<div class="static" id="header" />
// No wrapping needed — baked into _tpl("<div class=\"static\" id=\"header\"></div>")
```

## Component Props — Reactive (via compiler)

The compiler wraps signal reads in component props with `_rp()`:

```tsx
<MyComponent title={name()} count={total()} />
// Compiler output:
// <MyComponent title={_rp(() => name())} count={_rp(() => total())} />
// ✓ title updates when name changes
// ✓ count updates when total changes
```

**Important**: access props via `props.title` inside the component — don't destructure:

```tsx
// ✗ BAD — destructuring captures the value once (static)
function Bad({ title }) {
  return <div>{title}</div>  // never updates
}

// ✓ GOOD — props.title is a getter (reactive)
function Good(props) {
  return <div>{props.title}</div>  // updates when title changes
}
```

## Spreads — Reactive

A spread behaves like the same props written by name, on an element and on a component. Live values update, and the last write of a name decides:

```tsx
<input {...props} />                        // ✓ every live prop updates
<a href="/" {...props} rel="noopener" />    // ✓ props may replace href, never rel
<input {...getInputProps()} onInput={save} />
// ✓ the call is read again when a signal it read changes; names may come and go
```

A handler follows where it comes from. `onClick={props.onSave}` and `onClick={on() ? save : undefined}` are read when the event fires, so the next event runs the function of that moment, and `undefined` does nothing. A handler from a spread works the same way.

A handler that a call makes is made once, when the element is created: `onClick={debounce(save)}` keeps its one debounced function.

`children` that a call hands on stay in place when its other values change. JSX or a `ref` function written inside the call is new on every read: the JSX is built again, and the `ref` is called again.

A call spread on a **component** is evaluated once, with the component's props. The values behind its getters stay live; the set of names is fixed.

The rule covers JSX. A spread in plain JavaScript (`const copy = { ...props }`) copies the current values; use `mergeProps` or `splitProps` there.

## Context — Reactive vs Static

Pyreon has two context types:

```tsx
// Static context — value captured once
const ThemeCtx = createContext<Theme>(defaultTheme)
const theme = useContext(ThemeCtx) // Theme object, static reference

// Reactive context — returns accessor
const ModeCtx = createReactiveContext<'light' | 'dark'>('light')
const getMode = useContext(ModeCtx) // () => 'light' | 'dark'
getMode() // call it to read — reactive in effects/JSX
```

Rule: if the value can change, use `createReactiveContext`. If it's set once (like a theme config object), use `createContext`.

## Effects — Reactive

Effects automatically track all signal reads inside them:

```tsx
const count = signal(0)
const doubled = computed(() => count() * 2) // ✓ re-computes when count changes

effect(() => {
  console.log(count())  // ✓ re-runs when count changes
  console.log(doubled()) // ✓ also tracked
})
```

## Prop-Derived `const` Variables — Reactive (compiler-inlined)

The compiler detects `const` variables derived from `props.*` or `splitProps` results and **inlines them back** at JSX use sites, making them reactive automatically:

```tsx
function MyComponent(props) {
  const name = props.name ?? 'Anonymous'
  const label = name + '!'  // transitive — derived from props-derived const

  return <div>{label}</div>
  // Compiler inlines to: bindPolymorphicText(() => ((props.name ?? 'Anonymous') + '!'), textNode, root)
  // ✓ Updates when props.name changes
}
```

**Rules:**

- Only `const` declarations are inlined (`let`/`var` are mutable, unsafe to inline)
- Transitive resolution: `const a = props.x; const b = a + 1` inlines `b` as `((props.x) + 1)`
- Works with `splitProps` and `mergeProps` results: `const [own] = splitProps(props, ['x']); const v = own.x`
- However the prop is read: `props.x`, `props['data-id']`, `props[key]`, `props?.x`, `(props as CardProps).x`, or `const p = props` and `p.x`
- Also inside a function that reads the `const`: `{items.filter((item) => item.tag === tag).length}`
- A `const` that holds a function (`const save = () => props.onSave(props.id)`) reads the props when it is called; it stays one function and is not copied to where it is used
- A `const` is evaluated at every place that reads it, in a `.map()` callback once per row. Put costly work into a `computed`: `const ranked = computed(() => rank(props.items))`, then read `ranked()`
- Non-JSX usage stays static: `console.log(name)` uses the captured value (correct behavior)

## What Is NOT Reactive

### An awaited expression is a value, evaluated once

In an async component, an expression holding `await` (or `yield` in a generator) runs once, when the component body reaches it. The compiler never wraps it, wherever it sits: a component prop, a DOM attribute, a child, `<Show when>`, a class or style object.

```tsx
const Profile = async (props) => (
  <section title={await loadTitle(props.id)}>   {/* the awaited value, read once */}
    <List items={await loadItems()} />           {/* items is a plain value */}
    <span>{count()}</span>                       {/* still reactive */}
    <List items={sort() ? await loadItems() : []} /> {/* sort() is read ONCE here */}
  </section>
)
```

Signal reads inside an awaited expression are read once with it. To keep them live, await into a `const` first and use that in a reactive expression: `const items = await loadItems()`, then `items={sort() ? items : []}`. An `await` inside a nested function (`onClick={async () => { await save() }}`) belongs to that function and changes nothing.

### `let`/`var` variables and signal reads at setup time

```tsx
function MyComponent(props) {
  let name = props.name    // ✗ let — mutable, not inlined
  const value = count()    // ✗ signal read captured once — static

  return <div>{name}</div> // never updates
}
```

### Destructured props

```tsx
function MyComponent({ name, count }) {
  // ✗ name and count are captured values, not getters
  return <div>{name} - {count}</div> // never updates
}
```

Use `splitProps` if you need to separate props:

```tsx
function MyComponent(props) {
  const [local, rest] = splitProps(props, ['name'])
  // ✓ local.name is still a getter — reactive
  return <div {...rest}>{local.name}</div>
}
```

### Conditional logic outside reactive scopes

```tsx
function MyComponent(props) {
  // ✗ This runs once — the condition is evaluated at setup time
  if (props.variant === 'dark') {
    // This block either runs or doesn't, once
  }

  // ✓ Use Show for reactive conditions
  return (
    <Show when={() => props.variant === 'dark'}>
      <DarkContent />
    </Show>
  )
}
```

## Reads Behind a Condition

An effect or a JSX expression follows the signals that it read in its last run. A read behind a condition is therefore followed as soon as the condition lets it run:

```tsx
<p>{field.touched() ? field.error() : ''}</p>
// Before the field is touched, only `touched` is followed.
// Once it is touched, `error` is followed too, and an error that arrives later is shown.
```

You do not have to read every signal first. Two places do not follow anything: code after an `await`, and a callback that runs later, such as an event handler or a `setTimeout`.

## Where Hooks May Be Called — The Setup-Frame Rule

React forbids conditional hooks because it dispatches by call index: the Nth
`useState` in a render must be the same Nth on the next render, so an `if` that
skips one shifts every hook after it.

**Pyreon has no index.** Components run ONCE, so a hook is an ordinary function
call subject to ordinary control flow. The rule is not "hooks at the top level";
it is:

> A hook must run in the **setup frame** — the component's synchronous body —
> because that is where the owner is active.

Conditionals and loops are inside that frame. An event handler, a `setTimeout`,
or an `await` continuation is not.

```tsx
const PanelCtx = createContext('')

function Panel(props: { mode: 'a' | 'b'; count: number }) {
  // ✓ conditional hooks — legal
  if (props.mode === 'a') {
    const draft = signal('')
    onMount(() => console.log('mounted a', draft()))
    provide(PanelCtx, 'from-a')    // ✓ conditional provide — legal
  } else {
    provide(PanelCtx, 'from-b')
  }

  // ✓ hooks in a loop — legal
  const cells = []
  for (let i = 0; i < props.count; i++) cells.push(signal(i))

  return <div>{cells.length}</div>
}
```

What is NOT legal is calling a hook after the frame has unwound:

```tsx
function Bad() {
  // ✗ runs on click, long after setup — there is no owner to attach to
  const onClick = () => onMount(() => {})

  // ✗ runs after an await — the frame is gone
  onMount(async () => {
    await load()
    provide(Ctx, 'too late')
  })
}
```

**Why this matters beyond novelty:** it means data-driven UI does not need a
configuration DSL. You can call a hook once per field of a schema you only
discover at runtime — `fields.map((f) => form.register(f.name))` — which a
call-index framework cannot express, and which is why schema-driven form
libraries elsewhere route everything through a config object instead.

## Quick Reference

| Expression | Reactive? | Why |
|-----------|-----------|-----|
| `<div>{count()}</div>` | ✓ | Compiler wraps text children |
| `<div class={active() ? 'a' : 'b'} />` | ✓ | Compiler wraps attributes with calls |
| `<Comp title={name()} />` | ✓ | Compiler wraps with `_rp()` |
| `<div {...props} />`, `<Comp {...props} />` | ✓ | Compiler hands the getters over as live values |
| `<div {...getProps()} />` | ✓ | Compiler reads the call again when its signals change |
| `<Comp {...getProps()} />` | ✗ | Read once; getters in the result stay live |
| `onClick={on() ? save : stop}` | ✓ | Compiler reads the choice when the event fires |
| `onClick={debounce(save)}` | ✗ | A call makes the handler once, with the element |
| `const copy = { ...props }` | ✗ | A plain JavaScript spread copies values |
| `props.title` in JSX | ✓ | Getter property (from `_rp`) |
| `props['data-id']` in JSX | ✓ | The same getter, whatever way the key is written |
| `const x = props.title` in JSX | ✓ | Compiler inlines `props.title` at use site |
| `let x = props.title` | ✗ | `let` not inlined (mutable) |
| `const { title } = props` | ✗ | Destructured = static |
| `effect(() => count())` | ✓ | Effect tracks signals |
| `computed(() => a() + b())` | ✓ | Computed tracks signals |
| `const x = count()` at setup | ✗ | Evaluated once, stored |
| `<Show when={x()}>` | ✓ | Compiler keeps the condition live |
| `<For each={items()} by={...}>` | ✓ | Keyed list, a row is built once per key |
| `{items().map(...)}` | ✓ | Builds every row again, so use `<For>` |
| `{state.count}` from `createStore` | ✗ | A plain property: write `{() => state.count}` |
| `if (x) { const s = signal(0) }` | n/a | Legal — components run once (see Setup-Frame Rule) |

## Common Mistakes

### Using `.map()` for a list that changes

```tsx
// Works, but every change builds all rows again. Focus and typed text are lost.
<ul>{items().map((item) => <li>{item.name}</li>)}</ul>

// Keeps the rows that are still in the list.
<ul>
  <For each={items()} by={(item) => item.id}>
    {(item) => <li>{item.name}</li>}
  </For>
</ul>
```

A row is built once for each key. [Keyed list rendering](/docs/patterns/keyed-lists#when-an-item-changes) shows how to update a row whose item changes.

### Reading a signal into a variable first

```tsx
function Progress() {
  const current = count() // read once, before the JSX

  return <ProgressBar value={current} max={100} /> // stays at the first value
}

function LiveProgress() {
  return <ProgressBar value={count()} max={100} /> // follows count
}
```

For a value that you use in several places, write `const current = computed(() => count())` and read it with `current()`. A `const` that comes from props needs no `computed`: `const current = props.value` stays live in JSX.

### Expecting `<Show>` to keep its content

`<Show>` and `<Match>` build their content again when a signal in `when` changes, even if the condition is still true. For most content you do not notice. For a form it matters, because the typed text is lost:

```tsx
// Each change of `items` builds the form again.
const Order = () => (
  <Show when={items().length > 0}>
    <OrderForm />
  </Show>
)

// `hasItems` changes only when the list becomes empty or stops being empty.
const hasItems = computed(() => items().length > 0)

const LiveOrder = () => (
  <Show when={hasItems()} fallback={<EmptyCart />}>
    <OrderForm />
  </Show>
)
```

If the content reads a value that can be missing, read it with `?.`, in the JSX and in every `computed`:

```tsx
const user = signal<User | null>(null)
const name = computed(() => user()?.name)

const Greeting = () => (
  <Show when={user() !== null} fallback={<SignIn />}>
    <h1>{name()}</h1>
  </Show>
)
```

When `user` becomes `null`, `name` is worked out before `<Show>` takes the content away. Without the `?.` it fails at that moment.
