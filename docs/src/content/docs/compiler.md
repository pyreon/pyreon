---
title: '@pyreon/compiler'
description: JSX reactive transform that wraps dynamic expressions in reactive getters for fine-grained DOM updates.
---

`@pyreon/compiler` provides the JSX transform that makes Pyreon's fine-grained reactivity work. It analyzes JSX expressions at build time and wraps dynamic values in `() =>` arrow functions so the runtime receives reactive getters instead of eagerly-evaluated snapshots. It also performs static VNode hoisting and template emission for optimal DOM creation performance.

<PackageBadge name="@pyreon/compiler" href="/docs/compiler" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/compiler
```

```bash [bun]
bun add @pyreon/compiler
```

```bash [pnpm]
pnpm add @pyreon/compiler
```

```bash [yarn]
yarn add @pyreon/compiler
```

:::

Most users do not need to install the compiler directly. It is used internally by `@pyreon/vite-plugin`. Install it directly only if you are building a custom build tool integration.

## Architecture Overview

The compiler performs three sequential optimization passes on your JSX source code:

1. **Template emission** -- Multi-element DOM trees are compiled to `_tpl()` calls that use `cloneNode(true)` for fast instantiation.
2. **Static VNode hoisting** -- Fully static DOM elements and fragments inside expression containers are lifted to module scope.
3. **Reactive wrapping** -- Dynamic expressions containing signal reads are wrapped in `() =>` arrow functions.

Each pass is applied during a single AST walk. The compiler has a **dual-backend architecture**: a Rust native binary (napi-rs, 3.7-8.9x faster) using `oxc_parser`/`oxc_ast` Rust crates directly, with an automatic JS fallback via `oxc-parser` when the native binary isn't available. Both backends emit positional, non-overlapping `{start, end, text}` edits against the original source, so the output stays close to the input.

### Source maps

The transform shifts line counts (a one-line JSX element can expand into a multi-line `_tpl(...)` factory, and imports and hoisted statics land on top), so a source map is required for stack traces and debugger breakpoints in Pyreon components to resolve to the right source line and column. **Both backends** return the same **V3 source map** (`hires: 'boundary'`: a segment at every word start and every other character, so any token an engine reports maps exactly): the JS backend applies its edits through [`magic-string`](https://github.com/Rich-Harris/magic-string), and the native (Rust) backend encodes the identical `mappings` from the same edits. The cross-backend equivalence and fuzz suites compare the maps as well as the code.

A Plain Mode module's pre-pass map is composed underneath, so the result always maps to the text you passed in. `transformDeferInline` returns a map too (it removes import lines). `@pyreon/vite-plugin` composes these with its own passes and hands Vite one map.

A no-op compile (nothing to transform) returns no map, since the emitted code is byte-identical to the input and needs no remapping.

## Pass 1: Reactive Wrapping

### Signal Auto-Call

Signals and computeds declared via `const x = signal(...)` or `const x = computed(...)` are **automatically called** in JSX — no `()` needed:

```tsx
const count = signal(0)
const doubled = computed(() => count() * 2)

// You write (plain JavaScript):
<div class={count > 0 ? 'active' : ''}>{doubled}</div>

// Compiler emits (fully reactive):
<div class={() => count() > 0 ? 'active' : ''}>{() => doubled()}</div>
```

This makes Pyreon the first signal framework where JSX looks like plain JavaScript. The feature is:

- **Scope-aware** — inner variables that shadow a signal name are NOT auto-called
- **Cross-module** — the Vite plugin pre-scans all files for `export const x = signal(...)` exports and resolves imports
- **Safe** — already-called signals (`count()`) are NOT double-called; `import type` is excluded
- **Method references are bound** — a signal's own method passed without a call (`ref={el.set}`, `onInput={value.set}`, `onClick={count.update}`, `cb={sig?.trigger}`, `[1].forEach(count.set)` inside a handler) compiles to `el.set.bind(el)`. Signal methods read `this`, so the bare reference would run without its signal. Covered: `set`, `update`, `peek`, `trigger`, `subscribe`, `direct`, `debug`, `dispose` on a known signal or computed. A method reached through props or an object (`ref={props.sig.set}`) is not known to be a signal's and stays as written; calling it detached fails in dev with `[Pyreon] signal.set() was called without its signal`
- **Function-deep** — inside a function nested in JSX (`onClick={() => count.set(count + 1)}`, `ref`, render props, `{() => count + 1}` children) a bare signal is read the same way on every element: a DOM element with or without children, a component, a spread-carrying element, and the SSR output. `count.set(…)`, the shorthand `{ count }`, assignment targets and shadowing parameters keep their meaning. JSX that a render prop builds is compiled like any other JSX: `render={() => <For each={items}>…</For>}` passes `<For>` a live prop (`_rp(() => items())`), exactly as at the top level. JSX built in an event handler or a `ref` is built when the handler runs: `row={selected()}` there is the value at that moment, and a bare signal (`<For each={items}>`) is passed as the signal itself. To pass the signal itself (`subscribe(count)`), build that function outside the JSX: `const bind = () => subscribe(count)` then `onClick={bind}`

Auto-call is a safety net, not the taught form. It reaches only `const x = signal()` / `computed()` names (and imports the Vite plugin registers), never an object field, store or hook result, `<For>` row item, parameter or destructured name; and TypeScript still types the bare name as the signal. Write `count()`: it compiles to the same binding (to the faster `_rpd` direct tier on a component prop), and `pyreon/consistent-signal-read` in the `readable` preset enforces it. [Plain Mode](/docs/plain-mode) is the paren-free dialect.

### How It Works

Dynamic expressions in JSX are wrapped in arrow functions so the Pyreon runtime can re-evaluate them when their dependencies change:

```tsx
// Input (explicit calls — also works)
<div class={active() ? "on" : "off"}>{count()}</div>

// Output
<div class={() => active() ? "on" : "off"}>{() => count()}</div>
```

The wrapping applies to both child expressions and prop values on DOM elements (lowercase tags).

### The `shouldWrap` Decision Tree

The compiler uses a precise set of rules (`isDynamic`/`shouldWrap` in `jsx.ts`) to determine whether an expression needs reactive wrapping. The decision tree is:

1. **Is it an arrow function or function expression?** -- Skip. The user explicitly wrapped it or it is a callback.
2. **Is it a static literal?** -- Skip. String literals, numeric literals, template literals without substitutions, `true`, `false`, `null`, and `undefined` have no reactive dependencies.
3. **Does it contain a call expression?** -- Wrap it, **unless** the call is on a small allowlist of "pure static" globals (`Math.floor`, `Number.parseInt`, `JSON.stringify`, `Array.isArray`, `parseInt`, `encodeURIComponent`, `Date.now`, …) with only literal arguments — those are treated as one-time computations, not reactive dependencies. `String(...)`/`Number(...)`/`Boolean(...)` coercion calls are transparent: whether the call is dynamic depends only on whether their *argument* is (`String(row.id)` stays static, `String(count())` is dynamic). Every other call expression, and any `TaggedTemplateExpression`, is treated as reactive.
4. **Is it a component-prop member access** (`props.x`, or a `const` derived from `props`/`splitProps` — see [Reactive Props Inlining](#reactive-props-inlining))? -- Wrap it. This is the case most people miss: `props.title` has **no call at all**, but it's still dynamic, because `props.title` is a live getter installed by `makeReactiveProps` — reading it once and caching the result would freeze it.
5. **Is it a bare reference to a signal/computed identifier that hasn't been called yet** (`count` instead of `count()`)? -- Wrap it **and auto-call it** (see [Signal Auto-Call](#signal-auto-call) above).
6. **Otherwise** -- Skip. Plain local identifiers, object/array literals, and member accesses on ordinary (non-props) variables are left as-is.

```tsx
// ---- WRAPPED ----
<div>{count()}</div>                    // → {() => count()}
<div>{a() ? "yes" : "no"}</div>        // → {() => a() ? "yes" : "no"}
<div>{show() && <span />}</div>        // → {() => show() && <span />}
<div>{count() + 1}</div>               // → {() => count() + 1}
<div>{`hello ${name()}`}</div>         // → {() => `hello ${name()}`}
<div>{obj.getValue()}</div>            // → {() => obj.getValue()}
<div>{items().map(x => x)}</div>       // → {() => items().map(x => x)}
<div>{store.getState().count}</div>    // → {() => store.getState().count}
<div>{css`color: red`}</div>           // → {() => css`color: red`} (tagged template)
<div>{count}</div>                     // → {() => count()} (bare signal, auto-called)

function C(props) {
  return <div>{props.title}</div>      // → props.title is dynamic even with NO call —
}                                       //   it's a live getter, wrapped as a reactive text bind

// ---- NOT WRAPPED (no reactive dependency) ----
<div>{"literal"}</div>                  // Static string literal
<div>{42}</div>                         // Static numeric literal
<div>{true}</div>                       // Static boolean
<div>{null}</div>                       // Static null
<div>{undefined}</div>                  // Static undefined
<div>{`hello`}</div>                    // Template literal without substitutions
<div>{title}</div>                      // Plain identifier — NOT a props member, NOT a signal
<div>{a ? b : c}</div>                  // Ternary without calls or props access
<div>{show && <span />}</div>          // Logical expression without calls or props access
<div>{{ color: "red" }}</div>           // Object literal without calls
<div>{[1, 2, 3]}</div>                 // Array literal without calls
<div>{obj.value}</div>                 // Member access on a plain (non-props) variable
<div>{a + b}</div>                     // Binary expression without calls
<div>{Math.floor(4.9)}</div>           // Pure-static call with literal args
<div>{() => count()}</div>             // Already an arrow function
<div>{function() { return x }}</div>   // Already a function expression
<div>{(x: number) => x + 1}</div>     // Arrow function with params
```

:::warning{title="A helper function call is conservatively treated as dynamic too"}
Rule 3 is broader than "signal reads" suggests: **any** call expression that isn't on the pure-static allowlist is wrapped, not just direct signal calls. `<div>{someHelper()}</div>` wraps reactively even if `someHelper` is an ordinary function with no signal reads inside it — the compiler can't see through an arbitrary function body, so it conservatively assumes the call might be dynamic. The one shape that actually goes static is capturing a value into a plain `const`/`let` *before* the JSX and referencing that binding instead — see [Reading a signal into a variable first](/docs/reactivity-rules#reading-a-signal-into-a-variable-first).
:::

### Component vs DOM Element Props

Both DOM elements (lowercase tags like `div`, `span`) and component elements (uppercase tags like `MyComp`) wrap dynamic props by the same `shouldWrap`/`isDynamic` test — a dynamic prop is **never left as a plain value on either kind of element**. What differs is the *shape* of the wrapping, because the two run through different reactivity plumbing:

- A **DOM element** prop is wrapped in a bare arrow — `class={() => cls()}` — and applied by `renderEffect`/the template bind function directly against the element.
- A **component** prop is wrapped in `_rp(() => expr)` (or the faster `_rpd(signal)` form when the value is a bare signal call with nothing else around it) — a marker the runtime's `makeReactiveProps` converts into a property **getter** on the props object the component receives. That's the mechanism behind "access `props.title`, don't destructure": the getter *is* the live binding.

```tsx
// DOM element: bare-arrow wrap
<div class={cls()}>            // → class={() => cls()}
<div title={getTitle()}>       // → title={() => getTitle()}
<div data-id={getId()}>        // → data-id={() => getId()}
<div aria-label={getLabel()}>  // → aria-label={() => getLabel()}

// Component element: _rp()/_rpd() getter-marker wrap — NOT left unchanged
<MyComponent value={count()} />  // → value={_rpd(count)}         (bare signal call — fast path)
<Button label={getText()} />     // → label={_rp(() => getText())} (general expression)

// Static / already-function-valued props are still left alone on both:
<MyComponent value="static" />           // unchanged — no reactive dependency
<Button onClick={() => doThing()} />     // unchanged — already a function (and `on*` is never wrapped, see below)
```

One rule decides which kind a tag is, for every form of tag:

| Tag | Kind |
| --- | --- |
| `<div>`, `<my-el>` — identifier starting with an ASCII lowercase letter | DOM element |
| `<MyComp>`, `<_Comp>`, `<$Comp>` — any other identifier | component |
| `<m.Chart>`, `<UI.Button>`, `<Ctx.Provider>`, `<motion.div>`, `<this.Item>` — member tag | component |
| `<svg:a>` — namespaced tag | DOM element |

It is the rule TypeScript, esbuild and oxc use to choose a string tag over a value. A member tag is a component even when it starts lowercase (`<motion.div>` names a value), so `<m.Chart data={props.data} />` compiles exactly like `const Chart = m.Chart; <Chart data={props.data} />`: `_pp`/`_rp`/`_rpd` props, `_wrapSpread` spreads and accessor children. An element inside it is built when the component mounts it.

Children in expression containers on components are still wrapped, since the runtime processes them as DOM content:

```tsx
<MyComponent>{count()}</MyComponent>
// → <MyComponent>{() => count()}</MyComponent>
```

An only child that can be a function goes through `_child`. Called without arguments, as the renderer does, it gives the child of now. A component that calls its child with arguments (`<Async>`, `<For>`, a render function) reaches the function itself:

```tsx
<Async of={props.user}>{props.children}</Async>
// → <Async of={_pp(props, "user")}>{_child(() => props.children)}</Async>
```

"Can be a function" goes by how it is written: a name, a member (`props.row`, `own.children`), a function, or a `? :`, `&&`, `||` or `??` with one of these as a result. A call is not one, because nearly every call in this place gives text.

### Special Props That Are Never Wrapped

Certain props are always excluded from wrapping regardless of their content:

| Prop                                      | Reason                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `key`                                     | Used for reconciliation identity, not a DOM attribute                       |
| `ref`                                     | A callback ref or ref object, not a reactive value                          |
| `onClick`, `onInput`, `onMouseEnter`, ... | Event handlers (any prop matching `/^on[A-Z]/`) are callbacks: nothing subscribes, a handler that can change is read when the event fires |

```tsx
// These are NEVER wrapped:
<div key={id} />                            // key is identity
<div ref={myRef} />                         // ref is a callback
<button onClick={handleClick} />            // event handler
<button onClick={() => doSomething()} />    // event handler (arrow)
<input onInput={handler} />                 // event handler
<input onFocus={handler} />                 // event handler
<input onChange={handler} />                // event handler
<div onMouseEnter={fn} />                   // event handler
```

### `await` and `yield` in JSX are values

An `await` (or `yield`) written directly in JSX is evaluated once, where the async component's body runs, and is never wrapped:

```tsx
async function Orders() {
  return (
    <section>
      <OrderList items={await loadOrders()} />
      <p>{await loadSummary()}</p>
    </section>
  )
}
```

An accessor cannot hold it: `_rp(() => await loadOrders())` is not valid JavaScript, because a plain arrow is not `async`. The awaited expression stays as written, and an element tree that holds one is built through `h()` instead of a compiled template, so the `await` runs in the component body.

What follows from "evaluated once":

- A signal read inside the awaited expression is read once, with it. `<p>{await format(count())}</p>` does not update when `count` changes. Await the data, then read signals in a normal reactive position: `const rows = await loadOrders()` and `<p>{rows.length} of {total()}</p>`.
- An `await` inside a nested function belongs to that function and changes nothing: `onClick={async () => { await save() }}` is an ordinary handler.
- The `<Defer>` inline form (a child moved into a lazily loaded render prop) skips a child that holds an `await` and warns with `defer-inline/suspending-child`. Await the value into a `const` before the JSX, or use `<Defer>`'s explicit `chunk` prop.

### Spread Attributes

A spread behaves like the same props written by name: live values update, and the last write of a name decides. That holds on an element and on a component, wherever the spread stands among the attributes, on mount, on hydration and in the server's HTML. What the compiler emits depends on what is spread.

**An object** (`{...props}`, `{...rest}`). `{...source}` in plain JavaScript copies VALUES, which would turn a getter-shaped reactive prop into a snapshot. The compiler wraps the source in `_wrapSpread()`, which hands the getters over as live values:

```tsx
// Input
<MyComponent {...props} class={props.cls} />
<input {...props} class={cls()} />

// Output
<MyComponent {..._wrapSpread(props)} class={_pp(props, "cls")} />
<input {..._wrapSpread(props, 1)} class={() => cls()} />
```

The `1` marks a DOM element, whose handlers, `ref` and `key` need their own treatment. An element that compiles to a template takes the object through `_applyProps` instead, see [Spread Props on Root Element](#spread-props-on-root-element).

**A call on a DOM element** (`{...getInputProps()}`). The object a call returns can change its names too, not only its values: a headless combobox returns `aria-activedescendant` only while an option is active. The compiler hands the element to `_liveSpread`, which calls again when a signal the call read changes, adds the names that appear (except `children`) and removes the ones that are gone:

```tsx
// Input
<input id="a" {...getInputProps()} onInput={save} />

// Output
_liveSpread(<input id="a" _spread1={() => (getInputProps())} onInput={save} />)
```

`children` in the object stay in place as long as they are the same ones, so `<label {...mergeProps(props, { title: title() })} />` keeps the input inside it, with its text and focus. What the call builds itself is new on every read: its own JSX (`children: <Icon />`) is built again, as `{getProps().children}` would be, and for its own `ref` function the old one receives `null` and the new one the element.

A custom element (`<x-el {...rest}>`) goes to `_customSpread`, which does the same. While the page is hydrated it sets the attributes once the element's content is in place, so what the element adds to itself when an attribute is set stays there.

An element that holds an `await`, in an attribute, a spread or its children, makes the call once, where it stands, so a hook in a spread before the `await` (`{...useField()}`) still has its component. The values behind the getters of the object stay live, its plain values and its set of names are fixed.

A call that reads no signal is made once and costs no binding. On a component, a call in a spread is evaluated once, with the component's props: the values behind its getters stay live, its set of names is fixed.

**A child of a component** that ends its attributes with a spread is made when it is mounted, in the browser. `<Show when={() => store.user}><p title={store.user.name} {...store.user.attrs}>…</p></Show>` reads the user when it is shown, in the order it is written, and again when it is shown again. When it has no template, the compiler hands the element over as a function:

```tsx
<Show when={() => store.user}>{_lateNode(() => <p title={store.user.name} {..._wrapSpread(store.user.attrs, 1)}>…</p>)}</Show>
```

It is made where the JSX stands instead when it is self-closing, as in `<Card><input {...field.props()} /></Card>`, or has a `key` or an attribute behind the spread. An element that holds a component can be made there too, when other content stands next to the component or next to the element. The server reads a spread and a `key` always where the JSX stands.

So for a value that is there only when the content is shown, write a function. It works in the browser and on the server:

```tsx
<Show when={() => store.user}>{() => <p title={store.user.name} {...store.user.attrs}>…</p>}</Show>
```

Call a hook in the setup of the component and spread its result: in `<Card><a {...useLink()}>…</a></Card>` it would run inside `Card`.

**Handlers.** A handler that is read from a prop or a signal, or chosen by one, is read when the event fires: `onClick={props.onSave}` becomes `(__ev) => ((props.onSave) || undefined)?.(__ev)`, and `onClick={on() ? save : undefined}` follows `on`. A component gets such a handler as a live prop. A handler that a call makes is evaluated once, when the element is created, so `onClick={debounce(save)}` keeps its one debounced function, also inside a condition: `on() ? debounce(save) : undefined` is one value, taken once. So is a handler that reads a variable with changing values, such as the counter of a loop (`props.actions[n]`): each row keeps its own. A handler from a spread follows its source: when the getter or the call returns another function, the next event runs that one.

### Object and Array Literal Props

Object and array literals are not wrapped unless they contain a function call:

```tsx
// NOT wrapped — static object literal
<div style={{ color: "red" }} />

// WRAPPED — object contains a signal read
<div style={{ color: theme() }} />
// → style={() => ({ color: theme() })}
```

## Pass 2: Static VNode Hoisting

### How It Works

Fully static DOM elements and fragments inside expression containers are hoisted to module scope. They are created once at module initialization, not per component instance:

```tsx
// Input
function App() {
  return <div>{<span>Hello</span>}</div>
}

// Output
const _$h0 = /*@__PURE__*/ <span>Hello</span>
function App() {
  return <div>{_$h0}</div>
}
```

Hoisted declarations include the `/*@__PURE__*/` annotation so bundlers can tree-shake them if unused.

### What Counts as "Static"

A JSX node is considered static if **all** of the following are true:

- All props are string literals, boolean shorthands, or expression containers with static literal values
- All children are text nodes, other static JSX elements, or expression containers with static values
- There are no spread attributes (`{...props}`)
- No element in it is a component, at any level. A component's name is bound where the element is written (a prop, a local, a `const` further down the file), so it can't move to module scope

```tsx
// ---- HOISTABLE (fully static) ----
<span>Hello</span>                    // Text-only child
<br />                                // Self-closing, no props
<span class="foo">text</span>        // String literal prop
<input disabled />                    // Boolean shorthand
<>text</>                             // Static fragment

// ---- NOT HOISTABLE (has dynamic parts) ----
<span class={cls()}>text</span>       // Dynamic prop
<span>{count()}</span>                // Dynamic child
<span {...props}>text</span>          // Spread attribute
<>{count()}</>                        // Dynamic fragment child
<Icon size="s" />                     // Component
<span><Icon /></span>                 // Component inside static DOM
```

### Multiple Hoists

When multiple static JSX expressions appear in the same file, each gets an independent hoisted variable:

```tsx
// Input
<div>{<span>A</span>}{<span>B</span>}</div>

// Output
const _$h0 = /*@__PURE__*/ <span>A</span>
const _$h1 = /*@__PURE__*/ <span>B</span>
<div>{_$h0}{_$h1}</div>
```

### Performance Implications

Hoisting eliminates per-render VNode allocations for static subtrees. In a component that renders thousands of list items each containing a static icon or label, this avoids creating thousands of identical VNode objects on every render cycle. The `/*@__PURE__*/` annotation ensures dead code elimination in production builds.

## Pass 3: Template Emission

### How It Works

JSX element trees made of DOM elements (no components, no spread attributes) — including a single element like `<div>{x()}</div>` — are compiled to `_tpl()` calls instead of nested `h()` calls. The HTML string is parsed once via `<template>.innerHTML`, then `cloneNode(true)` for each instance. For sole-dynamic-text children the template bakes a single space (`<span> </span>`) so the text node already exists in the clone — the bind function grabs it via `firstChild` and subscribes with `_bindText`:

```tsx
// Input
;<div class="box"><span>{text()}</span></div>

// Output
import { _tpl, _bindText } from '@pyreon/runtime-dom'

_tpl('<div class="box"><span> </span></div>', (__root) => {
  const __e0 = __root.firstElementChild
  const __t1 = __e0.firstChild
  const __d0 = _bindText(text, __t1)
  return () => {
    __d0()
  }
})
```

### Eligibility Rules

A JSX tree is eligible for template emission when:

| Condition                                      | Eligible? | Reason                                         |
| ---------------------------------------------- | --------- | ---------------------------------------------- |
| 1+ DOM elements, all lowercase tags            | Yes       | Pure DOM tree — single elements (`<div>{x()}</div>`) emit `_tpl()` too |
| Contains component (`<MyComp />`)              | No        | Components need runtime instantiation          |
| Has a spread attribute (`{...props}`) | Root only | The root of a template takes an object through `_applyProps()` when only plain constant attributes stand before it and nothing stands after it. Every other spread, a call included, builds the element through `h()`, with the same result |
| Has `key` prop                                 | No        | Keyed elements need reconciliation metadata    |
| Contains fragment child (`<>...</>`)           | Yes       | Fragments are transparently flattened into the parent's template — static or dynamic content inside makes no difference |
| Mixed element + expression children            | Yes       | `<!>` comment placeholder + `_textSlot`/`_mountSlot` keeps positions exact |
| Multiple expression children in same parent    | Yes       | Text-only runs fuse into ONE `_fuse(...)` binding; a run touching an element sibling gets one `<!>` placeholder per expression |
| A ternary/logical expression whose branches are nested JSX (`{cond() ? <span/> : null}`) | Yes       | The condition compiles to `_cond`, which keeps the branch on screen until the condition changes between true and false; the OUTER tree stays `_tpl()`-eligible — only the conditional's own subtree is unwrapped `h()`-style JSX |
| A BARE (unconditional, not wrapped in a ternary/logical/arrow) nested JSX expression child (`{<span>{x()}</span>}`) | No        | Too complex for template codegen — the entire outer tree falls back to `h()` |

### When an Element Is Built

An element that you keep is built where its JSX stands, so the code reads from top to bottom. That is an element in a `const`, a prop, an array, a condition or a row of `.map()`. Three kinds are built when they are mounted, once for each mount:

- **What stands directly in an element, a fragment or a component.** `<Card><p>{total()}</p></Card>` builds the `<p>` when `Card` shows its children, inside the contexts that `Card` provides.
- **An element with a `key`.**
- **An element that shows only what is known:** fixed text, an element, a component, and signals of the same file.

  ```tsx
  const count = signal(0)
  const badge = <b title="new">{count()}</b> // waits: it shows the same whenever it is built
  const total = <b>{format(count())}</b> // built here: `format` can read anything
  const names = <b>{list}</b> // built here: `list` can change below
  ```

  The signal has to be made in this file with `signal()`, imported by that name from `@pyreon/reactivity` (`import { signal } from '@pyreon/reactivity'`), and read by a bare call. One from another package that exports it, such as `@pyreon/store`, and one under another name (`signal as state`, `P.signal(0)`) make the element stand. Any other variable, property or call makes the element stand: a signal that is imported, a `computed()`, a prop, `{() => …}`. A handler, a `ref` with a name and the props of a component don't count, as long as nothing in them is live. Give a signal that holds a list a new list (`rows.set([])`): one that is emptied in place (`rows().splice(0)`) before the element is mounted is shown empty.

This is what the difference means for you:

- **A row that counts shows its own value.** `sum += item.price; return <li>{format(sum)}</li>` shows the sum up to this row, whatever changes `sum`.
- **An element that waits follows its signals after it was hidden and shown again,** and leaves nothing behind when it is never shown. One that was built where it stands follows them until it is hidden. Make it a function when it has to follow them longer:

  ```tsx
  const rows = () => items.map((item) => <li>{format(item)}</li>)

  <Show when={open} fallback={() => <p>{t('closed')}</p>}>{rows}</Show>
  ```
- **A context is read where the element is built.** Put an element that reads the context of a provider directly into it, or make it a function:

  ```tsx
  const title = <h1>{useTheme()().name}</h1> // reads the theme around this component
  const inner = () => <h1>{useTheme()().name}</h1> // reads "dark"

  return <ThemeProvider value={dark}>{inner}</ThemeProvider>
  ```
- **A `ref` on an element that waits is set at the mount,** and a component inside of it runs there.
- **On the server** an element is read at one of two moments. An element that holds a component, and the only child of a component, is read when it is rendered. Any other one is read where its JSX stands. So the server can show another value than the browser, until the page is hydrated:

  - `const el = <p>{n}<Icon /></p>; n = 6` shows `6` on the server and `5` in the browser. A row that counts and holds a component, or is the only child of one, shows the last value there. Work the value out first: `const at = n`.
  - A text that mixes a value with a signal, in an element with a `key` or a spread, is read when it is rendered: `<li key={k}>{n}. {x()}</li>` with a counter `n` has the last number in every row on the server. The same copy helps.
  - A text that a built-in method makes from a list or a string is read where the JSX stands, with a `key` too: `const el = <p key="a">{l.join('/')}</p>; l.push(3)` sends the list without the `3`, and the browser shows it with the `3`. Work the text out first: `const text = l.join('/')`.
  - One of several children of a component, and a child of a fragment, does not see the context that the component provides, and is read before a `<Show>` around it decides. What it throws does not reach an `<ErrorBoundary>` around it. Put the children into one element, or into one function: `<Show when={user}>{() => <><p>{user().name}</p><Icon /></>}</Show>`.
  - A `createUniqueId()` in the JSX of such a child is counted in another order. Make the id in the setup.
- **Plain values are read once, and the place of the JSX decides when.** A plain value is a variable or a property: `{n}`, `{user.name}`, also `{state.title}` of a store.

  | The element | Its plain values are read |
  | --- | --- |
  | in a `const`, an array, braces, a condition or a prop | where the JSX stands, on the server when it is rendered if it holds a component |
  | a row of `.map()` without a `key` | the same |
  | the only child of a component | when it is built |
  | one of several children of a component, or a child of a fragment | when it is built, on the server where the JSX stands |
  | an element with a `key` | when it is built |

  After `let n = 5; const el = <p>{n}</p>; n = 6` the page shows `5`. `<Show when={() => !state.loading}><p>{state.title}</p></Show>` shows the title that was loaded, and `fallback={<p>{state.title}</p>}` the one from before. To follow a value, write `{() => state.title}`.
- **A counter keeps the value of its row.** When only the function or the loop around the JSX changes a variable (`n++` in a `.map()` callback), or an object or array that the component made (`sum.q += item.q`), each row shows its own value in the browser, with a `key` too. Not when the value stands in an inner element next to a component, `<p><Kid /><b>{n}</b></p>`: that shows the last one. The compiler can't follow a counter that another function changes: a helper `next()`, a handler. Copy the value in the row then, `const at = n`, and read `{at}`.
- **Live expressions run when the element is built.** A signal, a prop or a call in `{…}` is read there first, and again when its signals change. So `{format(n)}` sees the `n` of the line in an element that you keep, and the `n` of the mount in the content of a component. A component and the rows of a `.map()` inside the element run there as well. In a text of several parts each part keeps its kind: in `const el = <p>{x()} of {n}</p>` the `x` is live and `n` is the one of the line. One expression that mixes both, `` {`${x()} of ${n}`} ``, is live as a whole. Write `const label = format(n)` and use `{label}` to keep the value of the line.
- **An element that waits and is mounted twice is two elements,** each with its own bindings.

### What Gets Baked Into HTML

Static parts of the template are baked directly into the HTML string, avoiding any runtime prop application:

```tsx
// Input
<input disabled />
<span>Static text</span>

// The HTML string contains all static attributes and text:
// "<div class=\"container\"><input disabled><span>Static text</span></div>"
```

The compiler handles JSX-to-HTML attribute mapping automatically:

| JSX Attribute | HTML Attribute |
| ------------- | -------------- |
| `className`   | `class`        |
| `htmlFor`     | `for`          |

```tsx
// Input
<div className="box">
  <label htmlFor="name">Name</label>
</div>

// HTML string: <div class="box"><label for="name">Name</label></div>
```

### Dynamic Bindings in Templates

Dynamic attributes and text content are handled by the bind function:

**Reactive attributes** subscribe directly via `_bindDirect()`, delegating the actual DOM write to the **same normalizer functions the `h()`/runtime path uses** (`_setClass`, `_setStyle`, `_setAttr`) so a compiled attribute and a component-rendered one apply a value identically — this is a deliberate, load-bearing design point: a divergence here was a real historical bug class (see [Reactivity Rules](/docs/reactivity-rules) and the [anti-patterns catalog](https://github.com/pyreon/pyreon/blob/main/.agents/rules/anti-patterns.md) for the "compiler template fast-path value emit diverging from runtime applyProp normalization" writeup):

```tsx
// Input
;<div class={cls()}>
  <span>{name()}</span>
</div>

// Output bind function:
;(__root) => {
  const __d0 = _bindDirect(cls, (v) => _setClass(__root, v))
  const __e0 = __root.firstElementChild
  const __t1 = __e0.firstChild
  const __d1 = _bindText(name, __t1)
  return () => {
    __d0()
    __d1()
  }
}
```

**One-time static expressions** (no calls, so not reactive) are set once via the runtime's `_setChild` helper, not `.textContent`:

```tsx
// Input
;<div>
  <span>{label}</span>
</div>

// Output bind function:
;(__root) => {
  const __e0 = __root.firstElementChild
  _setChild(__e0, label)
  return null
}
```

**Event handlers** use the runtime's delegation slots for delegated events (click, input, etc.), `addEventListener` otherwise:

```tsx
// Input
;<div>
  <button onClick={handler}>click</button>
</div>

// Output bind function:
;(__root) => {
  const __e0 = __root.firstElementChild
  __e0.__ev_click = handler
  return null
}
```

The event name is the full-lowercased prop name (`onMouseEnter` → `"mouseenter"`), with `onDoubleClick` remapped to `"dblclick"` via `REACT_EVENT_REMAP`.

**Ref props** support both object refs (`.current` assignment) and callback refs:

```tsx
// Input
;<div>
  <input ref={myRef} />
</div>

// Output bind function:
;(__root) => {
  const __e0 = __root.firstElementChild
  { const __r = myRef; if (typeof __r === 'function') __r(__e0); else if (__r) __r.current = __e0 }
  return null
}
```

### Reactive Text Nodes

For dynamic text content, the compiler binds a persistent `TextNode` and updates its `.data` property rather than setting `.textContent` on the parent. This avoids destroying and recreating the text node on every reactive update. There are three shapes, depending on the children of the element:

**Sole dynamic child, nothing else** (`<span>{name()}</span>`) — a SINGLE child that's an expression, no sibling text. The template bakes a single space so the text node already exists in the clone; the bind function grabs it via `firstChild` and calls `_bindText` directly on the signal for the O(1) fast path (no wrapping closure):

```tsx
// template HTML: "<span> </span>"
const __t0 = __e0.firstChild
const __d0 = _bindText(name, __t0)
```

**Text mixed with one or more expressions, no element siblings — TEXT FUSION** (`<span>Count: {count()}</span>`, or `<span>{a()}{b()}</span>`, or `<span>Count: {count()} items</span>`) — this is the common case, and it's handled entirely differently from the sole-child case above: the compiler **fuses** every literal text run and expression into ONE combined accessor call, `_fuse(...)` from `@pyreon/core`, bound via `bindPolymorphicText` on a SINGLE text node. There's no `<!>` placeholder and no `replaceChild` — the whole run collapses to the template's usual "bake a single space" shape:

```tsx
// Input: <span>Count: {count()} items</span>
// template HTML: "<span> </span>"  (same single-space bake as the sole-child case)
const __t0 = __root.firstChild
const __d0 = bindPolymorphicText(() => _fuse("Count: ", count(), " items"), __t0, __root)
```

`_fuse` joins the parts into a single string when every part is text-ish (`null`/`undefined`/`false` contribute nothing, everything else stringifies) — but the moment ANY part is a VNode/array/NativeItem/function, it returns the **parts array instead**, and `bindPolymorphicText` mounts that as a subtree. So `{sig()}` holding a VNode inside a fused run still mounts correctly; nothing gets coerced to `[object Object]`. Fusion is declined (falling back to the placeholder mechanism below) when a text run contains an HTML entity (`&nbsp;`, `&amp;`, …) — JSX decodes entities at parse time into the baked HTML string, but a fused run assigns `Text.data` directly, which never decodes anything, so the compiler bails rather than risk emitting the literal escaped text.

**All-static text runs fuse too.** When no part is reactive (`<li>Row {it.index}</li>` inside a `<For>` row, where the row parameter is static), the client template is an empty element and the run is set once with `_setChild`. That gives one text node, with no placeholder and no `replaceChild`. It is the same shape as a lone static `{x}` child, and on hydration it adopts the server's single text node in place:

```tsx
// Input (in a <For> row): <li class="row">Row {it.index}</li>
// template HTML: "<li class=\"row\"></li>"
_setChild(__root, _fuse("Row ", it.index))
```

**Text/expression mixed with an ELEMENT sibling** (`<div><span>1</span>{count()}</div>`) — fusion requires every child to be text or an expression; an element in the mix breaks that, so this falls back to the older placeholder mechanism: the template bakes a `<!>` comment at the expression's position, and the bind function resolves a real text node over it via the runtime's `_textSlot(parent, placeholder)` helper (which also knows how to adopt an already-hydrated server text node in place, rather than rebuilding it — see [Hydration](/docs/runtime-dom#hydration)):

```tsx
// template HTML: "<div><span>1</span><!></div>"
const __p0 = __root.firstChild.nextSibling  // the <!> placeholder
const __t0 = _textSlot(__root, __p0)
const __d0 = _bindText(count, __t0)
```

### Cleanup / Disposal

The bind function returns a cleanup function that disposes all reactive bindings. When no dynamic bindings exist, it returns `null`:

```tsx
// No dynamic parts → null cleanup
_tpl('<div><span>static</span></div>', () => null)

// Multiple dynamic parts → composed cleanup
_tpl('...', (__root) => {
  const __d0 = _bindDirect(cls, (v) => _setClass(__root, v))
  const __d1 = _bindText(name, __t0)
  return () => {
    __d0()
    __d1()
  }
})
```

### Element Access Paths

The bind function accesses child elements using `firstElementChild` / `nextElementSibling` chains from the root:

```tsx
// Input
<div>
  <span>{a()}</span>
  <em>{b()}</em>
</div>

// Paths:
// __root                                        → <div>
// __root.firstElementChild                      → <span>
// __root.firstElementChild.nextElementSibling   → <em>
```

For deeply nested structures, paths chain through each level:

```tsx
// Input
<table>
  <tbody>
    <tr>
      <td>{text()}</td>
    </tr>
  </tbody>
</table>

// Paths chain: __root.firstElementChild.firstElementChild.firstElementChild → <td>
```

### Void Elements

HTML void elements (`br`, `img`, `input`, `hr`, etc.) are emitted without closing tags in the HTML string:

```tsx
// Input
<div>
  <br />
  <span>text</span>
</div>

// HTML string: "<div><br><span>text</span></div>"
// Note: <br> not </br>
```

The full list of recognized void elements: `area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track`, `wbr`.

### Auto-Imported Runtime Helpers

When template emission is used, the compiler automatically prepends import statements for whichever helpers the emitted bind functions actually call — never more than that. There isn't one fixed set: a template with only a dynamic class emits `_bindDirect` + `_setClass`; one with a text-fusion run also emits `_fuse` from `@pyreon/core`; one with a bare `props.x` text child emits `_bindProp`. A representative (non-exhaustive) import for a template mixing several of these shapes:

```ts
import { _fuse } from '@pyreon/core'
import { _tpl, _bindText, _bindDirect, _bindProp, bindPolymorphicText, _setClass, _setChild } from '@pyreon/runtime-dom'
```

These imports are only added when at least one `_tpl()` call is emitted, and each helper only when used. The `usesTemplates` flag on the transform result indicates whether any template was emitted at all.

### Performance Benefits

Template emission provides significant performance improvements:

- **`cloneNode(true)` is 5-10x faster** than sequential `createElement` + `setAttribute` calls
- **Zero VNode, props-object, or children-array allocations** per instance
- **Static attributes are baked into the HTML string** -- no runtime prop application needed
- **Direct subscriptions, not effects** -- `_bindText`/`_bindDirect`/`_bindProp` subscribe straight to a signal's O(1) direct-dispatch tier when the source allows it, skipping the `renderEffect` machinery entirely; only genuinely polymorphic/derived expressions fall back to the general `bindPolymorphicText` path
- **Text fusion collapses multi-part text into ONE binding** -- `<span>Count: {count()} items</span>` is one `_fuse(...)` call and one text-node subscription, not a static-bake-plus-placeholder pair (see [Reactive Text Nodes](#reactive-text-nodes))
- **Persistent `TextNode` reuse** avoids destroy/recreate overhead on text updates

### Real-World Template: Benchmark Row

Here is a realistic `<For>`-row-callback example (the shape `js-framework-benchmark`-style row components take) showing several template features working together — a dynamic class, a one-time-static prop read, and a reactive method-call text binding:

```tsx
// Input — row is a <For> render-callback param, NOT a component's props
// (the compiler deliberately does not treat a <For> callback param as
// reactive props — see Reactivity Rules)
;<tr class={cls()}>
  <td class="id">{String(row.id)}</td>
  <td>{row.label()}</td>
</tr>

// Output
_tpl('<tr><td class="id"></td><td> </td></tr>', (__root) => {
  const __e0 = __root.firstElementChild
  const __e1 = __e0.nextElementSibling
  const __t2 = __e1.firstChild
  const __d0 = _bindDirect(cls, (v) => _setClass(__root, v))
  _setChild(__e0, String(row.id)) // row.id is a per-item value with no calls — set once
  const __d1 = _bindText(row.label, __t2, undefined, row) // method call — bound with `row` as receiver
  return () => {
    __d0()
    __d1()
  }
})
```

Static class `"id"` is baked into the HTML. Dynamic class `cls()` binds via `_bindDirect` + `_setClass`. `row.label()` is a member-call, so `_bindText` takes a 4th `receiver` argument (`row`) instead of eagerly building a wrapping closure — the receiver-binding closure is only constructed lazily, on the binding's slow path, never per fire.

:::note{title="This is a <For> callback — inside an ordinary component, row.id would be reactive"}
If `row` were instead a destructured/direct reference to a *component's* `props` parameter (`function Row(row) { ... }`), `row.id` would be a **component-prop member access** — dynamic per rule 4 of the `shouldWrap` decision tree above — and `String(row.id)` would compile to a reactive `bindPolymorphicText(() => String(row.id), ...)` binding instead of a one-time `_setChild`. The `<For>` render-callback param is the one deliberate exception: it's the framework's per-row VALUE, not reactive props, so a plain per-item read stays a one-time set.
:::

## Compiler Warnings

The compiler emits warnings for common mistakes. Warnings are returned in the `warnings` array on the transform result.

### `missing-key-on-for`

Emitted when a `<For>` component is used without a `by` prop. `by` is required: such a `<For>` throws a `` [Pyreon] <For> requires a `by` prop `` error when it mounts.

```tsx
// Triggers warning:
<For each={() => items()}>{(item) => <li>{item.name}</li>}</For>

// Fix:
<For each={() => items()} by={(item) => item.id}>
  {(item) => <li>{item.name}</li>}
</For>
```

`by` is required. There is no index-based fallback: the runtime calls the key function on every item, so a `<For>` without `by` throws a `TypeError` (`getKey is not a function` on the client, `by is not a function` during SSR) as soon as the list has an item.

### Warning Types

```ts
interface CompilerWarning {
  message: string
  line: number // 1-based line number
  column: number // 0-based column number
  code:
    | 'signal-call-in-jsx'
    | 'missing-key-on-for'
    | 'signal-in-static-prop'
    | 'circular-prop-derived'
    | 'duplicate-jsx-attr'
    | 'plain-mode'
    | 'variable-read-once'
    | 'variable-read-late'
}
```

Currently-emitted codes:

| Code                   | When it fires                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `missing-key-on-for`    | A `<For>` with no `by` prop (see above).                                                                  |
| `circular-prop-derived` | A prop-derived `const` chain that references itself (`const a = b + props.x; const b = a + 1`). The cyclic identifier keeps its captured value instead of being reactively inlined — restructure the chain or read `props.*` directly. |
| `duplicate-jsx-attr`    | The same JSX attribute name written twice on one element (`<div id="a" id="b" />`). The later one wins (matches JS object-literal semantics), the earlier one is flagged as ignored. |
| `plain-mode`            | Emitted by the [Plain Mode](/docs/plain-mode) pre-pass for a declined/unconvertible shape — prefixed with `[plain]` in the message. |
| `variable-read-once`    | A `let` or `var` of a component is read as a plain value in its JSX and assigned again later: in a function that runs later, or further down. Or an object, an array, a `Map` or a `Set` that the component makes is changed there: `errors.push('x')` with `{errors.length}`. A component runs once, so the page never shows the later value. Make it a signal or a store. A direct child of a component and an element with a `key` are not reported: they read the value when they are built. |
| `variable-read-late`    | A live expression (one with a call, like `{format(n)}`) reads a variable, an object, an array, a `Map` or a `Set` of the component that changes before the expression runs: in a later round of a loop or `.map()`, or below the JSX. The page shows the last value. Reported where the element is built at its mount (a `key`, the content of a component), and in braces that become a function. An element that is built where it stands is right. Work the value out in a `const` above the JSX and show that. |

`signal-call-in-jsx` and `signal-in-static-prop` are declared in the type but are not currently emitted by either backend — reserved for future diagnostics. Don't build tooling that assumes they fire today.

## API Reference

### `transformJSX(code, filename?, options?)`

The main API. Transforms JSX source code, applying reactive wrapping, static hoisting, and template emission.

```ts
import { transformJSX } from '@pyreon/compiler'

const result = transformJSX(code, 'MyComponent.tsx')

console.log(result.code) // Transformed source code
console.log(result.usesTemplates) // true if _tpl() was emitted
console.log(result.warnings) // Array of compiler warnings
```

**Parameters:**

- **`code`** (`string`) -- The JSX source code to transform.
- **`filename`** (`string`, optional) -- The filename for parser context. Defaults to `"input.tsx"`. All files are parsed as TSX regardless of extension.
- **`options`** (`TransformOptions`, optional) -- see below.

**Returns:** `TransformResult`

### `TransformOptions`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `ssr` | `boolean` | `false` | Compile for server rendering: skip `_tpl()` and emit `h()` calls for `@pyreon/runtime-server`. |
| `ssrTemplate` | `boolean` | `false` | With `ssr: true`, lower eligible static-skeleton subtrees to `_ssr(...)` string builds (byte-identical HTML to the `h()` walk). Off at this API; `@pyreon/vite-plugin` turns it on for SSR transforms. |
| `templatizeComponentChildren` | `boolean` | `false` | Client emit only: bake an element's static skeleton into the template and append trailing component children (`_mountChild`) instead of bailing the element to `h()`. Off at this API; on by default in `@pyreon/vite-plugin`. |
| `knownSignals` | `string[]` | — | Names of signals imported from other modules, so `{count}` in JSX is auto-called. The vite-plugin fills this from its cross-module registry. |
| `plain` | `boolean` | `false` | Run the [Plain Mode](/docs/plain-mode) pre-pass without a `'use plain'` directive (`'use classic'` still opts out). |
| `reactivityLens` | `boolean` | `false` | Collect `TransformResult.reactivityLens` spans. The emitted code is identical either way. |
| `collapseRocketstyle` | object | — | Rocketstyle collapse inputs, supplied by the vite-plugin when `collapse: true`. Its `modeContext` (`{ name, source }`, required) names the context a collapsed component reads the color mode from. Not for direct use. |

```ts
const result = transformJSX(code, 'App.tsx', { ssr: true, ssrTemplate: true })
```

### `TransformResult`

```ts
interface TransformResult {
  /** Transformed source code (JSX preserved, only expression containers modified) */
  code: string
  /** Whether the output uses _tpl/_bind template helpers (needs auto-import) */
  usesTemplates?: boolean
  /** Compiler warnings for common mistakes */
  warnings: CompilerWarning[]
  /** V3 source map (both backends, identical) — only when the code changed */
  map?: GeneratedSourceMap
  /** Reactivity-lens spans — only when `options.reactivityLens` is true */
  reactivityLens?: ReactivitySpan[]
}
```

### `CompilerWarning`

```ts
interface CompilerWarning {
  /** Warning message */
  message: string
  /** Source file line number (1-based) */
  line: number
  /** Source file column number (0-based) */
  column: number
  /** Warning code for filtering */
  code:
    | 'signal-call-in-jsx'
    | 'missing-key-on-for'
    | 'signal-in-static-prop'
    | 'circular-prop-derived'
    | 'duplicate-jsx-attr'
    | 'plain-mode'
    | 'variable-read-once'
    | 'variable-read-late'
}
```

See [Warning Types](#warning-types) above for what each currently-emitted code means.

## Complete Transform Rules Reference

| Pattern                                     | Transform                            | Reason                               |
| ------------------------------------------- | ------------------------------------ | ------------------------------------ |
| `<div>{expr()}</div>`             | `{() => expr()}`           | Dynamic child with signal read       |
| `<div class={expr()}>`                      | `class={() => expr()}`     | Dynamic prop with signal read        |
| `<div>{a() ? b : c}</div>`        | `{() => a() ? b : c}`      | Ternary containing a call            |
| `<div>{show() && x}</div>`        | `{() => show() && x}`      | Logical expression containing a call |
| `<div>{count() + 1}</div>`        | `{() => count() + 1}`      | Binary expression containing a call  |
| ``<div>{`hi ${name()}`}</div>``   | ``{() => `hi ${name()}`}`` | Template literal containing a call   |
| `<div>{obj.get()}</div>`          | `{() => obj.get()}`        | Method call                          |
| ``<div>{css`...`}</div>``         | ``{() => css`...`}``                 | Tagged template expression           |
| `<button onClick={fn}>`                     | Unchanged                            | Event handler                        |
| `<div key={id}>`                            | Unchanged                            | Key prop                             |
| `<div ref={r}>`                             | Unchanged                            | Ref prop                             |
| `<div>{() => expr()}</div>`       | Unchanged                            | Already wrapped                      |
| `<div>{"literal"}</div>`          | Unchanged                            | Static string                        |
| `<div>{42}</div>`                 | Unchanged                            | Static number                        |
| `<div>{true}</div>`               | Unchanged                            | Static boolean                       |
| `<div>{null}</div>`               | Unchanged                            | Static null                          |
| `<div>{undefined}</div>`          | Unchanged                            | Static undefined                     |
| `<div>{identifier}</div>`         | Unchanged                            | Plain identifier (no call)           |
| `<div>{{ x: 1 }}</div>` | Unchanged                            | Object literal (no call)             |
| `<div>{[1, 2]}</div>`             | Unchanged                            | Array literal (no call)              |
| `<div>{a + b}</div>`              | Unchanged                            | Binary expression (no call)          |
| `<div>{a ? b : c}</div>`          | Unchanged                            | Ternary (no call)                    |
| `<Comp>{props.children}</Comp>` | `{_child(() => props.children)}` | The only child, and it can be a function: it keeps the arguments it is called with |
| `<Comp prop={expr()}>`                      | `prop={_rp(() => expr())}`           | Component prop — wrapped with a getter marker, NOT the same bare-arrow form DOM props get |
| `<Comp prop={sig()}>` (bare signal call)   | `prop={_rpd(sig)}`                   | Component prop, bare-signal fast path |
| `<div>{<span>text</span>}</div>`  | Hoisted to module scope              | Static JSX child                     |
| `<div><span>{t()}</span></div>`   | `_tpl(...)` call                     | Template-eligible tree (2+ elements) |
| `<div {...props} />` | `{..._wrapSpread(props, 1)}` | Element spread wrapped so live props stay live; a template root takes `_applyProps(el, props)` |
| `<input {...getProps()} />` | `_liveSpread(<input … />)` | A call on an element: read again when a signal it read changes |
| `<Comp {...props}>`               | `{..._wrapSpread(props)}`            | Component spread wrapped so getter-shaped reactive props survive the JS object spread |

## Integration with Vite Plugin

The compiler is used automatically by `@pyreon/vite-plugin`. For custom integrations, call `transformJSX` in your build tool's transform hook:

```ts
import { transformJSX } from '@pyreon/compiler'

function myBuildPlugin() {
  return {
    name: 'my-pyreon-transform',
    transform(code: string, id: string) {
      if (id.endsWith('.tsx') || id.endsWith('.jsx') || id.endsWith('.pyreon')) {
        const result = transformJSX(code, id)

        // Log any warnings
        for (const warning of result.warnings) {
          console.warn(`[pyreon] ${id}:${warning.line}:${warning.column} ${warning.message}`)
        }

        return { code: result.code, map: null }
      }
    },
  }
}
```

### Webpack Loader Example

```ts
import { transformJSX } from '@pyreon/compiler'

export default function pyreonLoader(source: string) {
  const result = transformJSX(source, this.resourcePath)

  for (const warning of result.warnings) {
    this.emitWarning(new Error(warning.message))
  }

  return result.code
}
```

### Rollup Plugin Example

```ts
import { transformJSX } from '@pyreon/compiler'

export default function pyreonPlugin() {
  return {
    name: 'pyreon-compiler',
    transform(code: string, id: string) {
      if (!/\.[jt]sx$/.test(id)) return null

      const result = transformJSX(code, id)

      if (result.warnings.length > 0) {
        for (const w of result.warnings) {
          this.warn({ message: w.message, id, pos: { line: w.line, column: w.column } })
        }
      }

      return { code: result.code, map: null }
    },
  }
}
```

## Reactive Props Inlining

The compiler auto-detects when `const` variables are derived from `props.*` or `splitProps` results and inlines them at JSX use sites, making them automatically reactive.

### The Problem

In Pyreon, components run once. A plain variable assignment from props captures the value at setup time — it does not track future changes:

```tsx
// Before this feature — x was static:
function Greeting(props) {
  const x = props.name ?? 'World'
  return <div>{x}</div>  // never updated when props.name changed
}
```

### The Solution

The compiler now traces `const` declarations back to their props origin and inlines the original expression at each JSX use site:

```tsx
// Input
function Greeting(props) {
  const x = props.name ?? 'World'
  return <div>{x}</div>
}

// Compiler output (template mode):
_tpl('<div> </div>', (__root) => {
  const __t0 = __root.firstChild
  const __d0 = bindPolymorphicText(() => (props.name ?? 'World'), __t0, __root)
  return __d0
})
```

The variable `x` is replaced with its original expression `(props.name ?? 'World')` inside a reactive text binding, so it re-evaluates whenever `props.name` changes.

### Transitive Resolution

The compiler resolves chains of `const` assignments transitively:

```tsx
function Profile(props) {
  const name = props.name
  const greeting = name + '!'
  const upper = greeting.toUpperCase()
  return <div>{upper}</div>
}

// Compiler inlines upper into a reactive text binding as:
// bindPolymorphicText(() => (((props.name) + '!').toUpperCase()), textNode, root)
// → fully reactive to props.name changes
```

### Rules

| Condition | Inlined? | Reason |
| --- | --- | --- |
| `const x = props.y` | Yes | Direct props member access |
| `const x = props.y ?? 'default'` | Yes | Expression containing props access |
| `const [own, rest] = splitProps(props, ['y'])` then `const x = own.y` | Yes | splitProps results are tracked |
| `const a = props.x; const b = a + 1` | Yes | Transitive resolution |
| `let x = props.y` | No | `let` is mutable — unsafe to inline |
| `var x = props.y` | No | `var` is mutable — unsafe to inline |
| `const m = createModel(props.y)`, `const s = useThing(props.y)` | No | A stateful call: re-running it per use would create a new instance each time |
| `const count = props.shared ?? signal(0)` | No | The same, ANYWHERE in the initializer (see below) |
| `const d = new Date(props.ts)`, `new Intl.NumberFormat(props.locale)` | Yes | Value constructors (`Date`, `URL`, `RegExp`, `Intl.*`) |
| `const c = props.cache ?? new Map()` | No | Any other `new` creates a new object per evaluation |
| `const label = cx(props.a)` | Yes | An unrecognised call is assumed to compute a value |
| `const el = <img alt={props.alt} />`, `const el = props.f ? <b /> : <i />`, `const row = () => <li>{props.x}</li>` | No | JSX anywhere in the initializer: the element's own bindings are already live (see below) |
| `console.log(x)` where `x` is prop-derived | No | Non-JSX usage stays static (captured value) |

### Initializers that create state are never inlined

Inlining re-evaluates the initializer at every use. That is only the same as reading the `const` when evaluating it twice is not observable. So a `const` whose initializer contains, anywhere — either side of `??`/`||`/`&&`, a ternary branch, a call argument, an object, array or template literal, or a callback the expression calls (`Array.from({ length: props.n }, () => signal(0))`) — any of the following keeps the value it captured at setup:

- a stateful call: `signal`, `computed`, `effect`, `batch`, `defineStore`, or any `useX(…)` / `createX(…)` (also as a member, `api.useX(…)`)
- a `new` other than `Date`, `URL`, `RegExp` or `Intl.*`, or a class expression
- a write (`=`, `+=`, `++`, `delete`), an `await` or a `yield`

The common case is a component that can share state with its parent or own it:

```tsx
function Counter(props: { shared?: Signal<number> }) {
  const count = props.shared ?? signal(0) // evaluated once: ONE signal
  return <button onClick={() => count.update((n) => n + 1)}>{count()}</button>
}
```

`props.shared` is read once, at setup. That is what this pattern wants (the parent decides at mount); if the parent may later pass a different signal, read `props.shared` where you use it instead.

### Initializers that hold JSX are never inlined

A `const` whose initializer contains JSX anywhere (an element, a fragment, a ternary or `&&` branch, a `.map` callback, an array or object entry, a function body) is referenced, not inlined, on every path. The JSX inside it compiles once, with its own live bindings: `const el = <img alt={props.alt} />` emits `alt={() => props.alt}`, so `{el}` follows the prop. An inlined copy was the original source, so its JSX was never lowered. It read `props.alt` once, and it built a new element, with new component state, on every read.

The one thing a `const` cannot do is choose a different element later. `const el = props.f ? <b /> : <i />` picks its branch at setup. When the choice must follow the prop, put it where it is used, `{() => (props.f ? <b /> : <i />)}` or `<Show when={() => props.f}>`, or make the `const` a function and call it: `const el = () => (props.f ? <b /> : <i />)` with `{el()}`.

### A function stays one function

A `const` that holds a function reads the props when it is called, so it is live as it is: `const save = () => props.onSave(props.id)` is emitted once, and `onClick={save}` passes that same function everywhere. A function that uses another `const` from the props is inlined, because that is what makes the other `const` live: with `const id = props.id`, `const save = () => store(id)` is put in as `() => store((props.id))`.

### Every use site, the same rule

An inlinable `const` is inlined wherever JSX uses it: text, attributes, component props and children, and inside handlers, `ref` callbacks, render props and function children on any element (template element, component, childless or spread-carrying element), so a handler reads the current prop, not the value at setup.

A use where inlining would change what a name means keeps the `const`: if the initializer mentions a name that a binding between the declaration and the use re-binds (`const lbl = props.label + tag` used inside `items.map((tag) => …)`), the inlined text would read that binding, so the `const`'s captured value is used there instead.

### Work that rows share is done once

When a `const` calls something and a function in JSX reads it (a `.map()` callback, a render prop, a helper that returns an element), all reads in JSX share one value. It is evaluated once when the component is created, and once per change of what it reads:

```tsx
function Ranking(props: { items: Item[] }) {
  const ranked = rank(props.items) // once per change of `items`, however many rows
  const best = Math.max(...ranked.map((item) => item.score))

  return <ol>{ranked.map((item) => <li>{item.score / best}</li>)}</ol>
}
```

The compiler writes `const __const0 = _propConst(() => (rank(props.items))), ranked = __const0()` and puts `__const0()` in where JSX reads `ranked`. A member, a condition, a template string, `props.accessor()` or a signal costs nothing to read again and stays inlined, and so does a `const` that only plain places or handlers read.

It needs a component that the compiler knows: by its capitalized name, as the default export, by `defineComponent`, or by a call around it. In an `async` component, write such a `const` before the first `await`: behind it, it is evaluated at each read.

### Non-JSX Usage

The inlining only applies to JSX. Using a prop-derived variable in regular JavaScript code (e.g., `console.log(x)`, passing to a function) still uses the captured value. This is correct — those contexts are not reactive scopes:

```tsx
function MyComponent(props) {
  const label = props.label ?? 'default'

  console.log(label)          // ✓ Correct — logs the setup-time value
  return <div>{label}</div>   // ✓ Reactive — compiler inlines props.label ?? 'default'
}
```

## Per-Text-Node Independent Bindings

Each reactive text node in a template gets its own independent binding. Previously, multiple text bindings could share a single `_bind()`, meaning a change in one signal would re-evaluate all bindings in the group. Now each text node tracks only its own dependencies:

```tsx
// Input
<div>
  <span>{firstName()}</span>
  <span>{lastName()}</span>
</div>

// Output — each text node has its own binding:
_tpl('<div><span> </span><span> </span></div>', (__root) => {
  const __e0 = __root.firstElementChild
  const __t1 = __e0.firstChild
  const __d0 = _bindText(firstName, __t1)
  const __e2 = __root.firstElementChild.nextElementSibling
  const __t3 = __e2.firstChild
  const __d1 = _bindText(lastName, __t3)
  return _dispose2(__d0, __d1)
})
```

Several disposers are combined by a runtime helper (`_dispose2`, `_dispose3`, `_dispose4`, `_disposeN`) rather than an arrow written inside the bind function: an arrow created there would chain to the component function's closure context and keep the component's props and captured locals alive for as long as the template is mounted.

Changing `firstName` only re-executes `__d0`, not `__d1`. This is fine-grained reactivity at the individual text node level.

## Auto-promoted Fast Paths

For canonical reactive patterns the compiler emits an **effect-free** subscription instead of the default `_bind(() => …)` wrap. Same observed behaviour, ~5 → ~2 allocations per binding, no `renderEffect` machinery setup. Three shapes are auto-promoted today; all share the same conservative bail catalog (uncertain ⇒ no promotion).

### `selector(k) ? a : b` ternary in className/attr bindings (PR #898)

```tsx
const isSelected = createSelector(selectedId)
;<For each={rows} by={(r) => r.id}>
  {(row) => <tr class={() => isSelected(row.id) ? 'selected' : ''}>...</tr>}
</For>

// Compiles to (effect-free per-key fast path):
const __d0 = isSelected.subscribe(row.id, (m) => {
  _setClass(__root, m ? 'selected' : '')
})

// Instead of the default _bind(() => …) shape:
const __d0 = _bind(() => {
  _setClass(__root, isSelected(row.id) ? 'selected' : '')
})
```

The runtime API (`createSelector.subscribe`) ships with `@pyreon/reactivity` 0.25+. The promoted updater receives a boolean and applies the ternary inline; only the deselected and newly-selected rows re-run on selection change, never the entire `<For>` list.

### `selector(k) ? a : b` ternary as a text-child (PR #899)

```tsx
<For each={rows} by={(r) => r.id}>
  {(row) => <td>{() => isSelected(row.id) ? '✓' : ''}</td>}
</For>

// Compiles to:
const __d0 = isSelected.subscribe(row.id, (m) => {
  __t0.data = (m ? '✓' : '')
})
```

Companion to the className path — same detector, different emission target. Common in row checkmark / badge columns of selection-bound tables.

### `signalRef().method(...args)` formatter in text-child bindings (PR #899)

```tsx
const count = signal(0)
const name = signal('hello')
;<span>{count().toFixed(2)}</span>
;<h2>{name().toUpperCase()}</h2>
;<code>{n().toString(16)}</code>

// Compile to (subscribes directly to the signal, applies formatter in updater):
const __d0 = _bindDirect(count, (v) => { __t0.data = v.toFixed(2) })
const __d1 = _bindDirect(name, (v) => { __t1.data = v.toUpperCase() })
const __d2 = _bindDirect(n, (v) => { __t2.data = v.toString(16) })
```

Detects `signalRef().method(...staticArgs)` where the method is in a curated safelist of pure Number / String / Boolean prototype methods (`toFixed`, `toExponential`, `toPrecision`, `toString`, `valueOf`, `toUpperCase`, `toLowerCase`, `toLocaleUpperCase`, `toLocaleLowerCase`, `trim`, `trimStart`, `trimEnd`, `slice`, `substring`, `substr`, `charAt`, `charCodeAt`, `codePointAt`, `padStart`, `padEnd`, `repeat`, `normalize`, `concat`, `startsWith`, `endsWith`, `includes`, `indexOf`, `lastIndexOf`, `at`). The safelist is intentionally narrow — methods that mutate (`Array.sort`) or depend on call-time state are excluded.

### Bail catalog (same shape for all three)

Auto-promotion falls back to `_bind(...)` when:
- The receiver isn't a known signal or `createSelector()` result (tracked at module scope via `signalVars` / `selectorVars` — same scope-awareness as signal auto-call)
- The selector call has 0 or 2+ arguments (not the standard shape) / the method receiver has args
- The key, branch, or method args contain a reactive read
- The expression isn't a ternary (selector path) or method call (formatter path)
- The method callee is computed (`sig()["toFixed"](2)`)
- The expression chains methods (`sig().a().b()`)

### Dual-backend parity

Both the JS path and the Rust native binary implement all three detectors byte-for-byte. Cross-backend equivalence tests lock the parity so the two backends can't drift.

## Pure Static Call Detection

The compiler recognizes ~37 standard-library functions as "pure static" — a call to one of these, with only literal arguments, is treated as a one-time computation, not a reactive dependency:

```tsx
// NOT wrapped — Math.round with a literal arg is pure-static:
<div>{Math.round(3.7)}</div>

// STILL wrapped — the ARGUMENT is dynamic, so the call is treated as
// dynamic too (pure-static requires EVERY argument to be a literal):
<div>{Math.round(price())}</div>

// STILL wrapped — user function may contain signals:
<div>{formatPrice(price())}</div>
```

This is deliberately a small, curated allowlist, not a general purity inference — the compiler has no way to know whether an arbitrary function is side-effect-free, so it only special-cases global functions it can name explicitly:

- **Math**: `max`, `min`, `abs`, `floor`, `ceil`, `round`, `pow`, `sqrt`, `random`, `trunc`, `sign`
- **Number**: `Number.parseInt`, `Number.parseFloat`, `Number.isNaN`, `Number.isFinite`
- **Global**: `parseInt`, `parseFloat`, `isNaN`, `isFinite`
- **String**: `String.fromCharCode`, `String.fromCodePoint`
- **Object**: `Object.keys`, `Object.values`, `Object.entries`, `Object.assign`, `Object.freeze`, `Object.create`
- **Array**: `Array.from`, `Array.isArray`, `Array.of`
- **JSON**: `JSON.stringify`, `JSON.parse`
- **URI encoding**: `encodeURIComponent`, `decodeURIComponent`, `encodeURI`, `decodeURI`
- **Date**: `Date.now`

A SEPARATE, narrower rule handles the three coercion globals — `String(...)`, `Number(...)`, `Boolean(...)` with exactly one non-spread argument. These aren't checked against the allowlist above; instead the call is **transparent**, and dynamism is decided entirely by the argument: `String(row.id)` stays static (the argument has no reactive dependency), `String(count())` is dynamic (the argument does), `String(props.x)` is dynamic (props access is always dynamic — see the `shouldWrap` decision tree above). This is why `String(row.id)` inside a `<For>` render-callback body can safely be a one-time set, while a naive "String() is always pure" rule would have missed the reactive case.

## Spread Props on Root Element

When the root element of a template spreads an object, and no attribute stands after the spread, the compiler keeps the template and applies the object with `_applyProps()`:

```tsx
// Input
<div {...props}>
  <span>{text()}</span>
</div>

// Output — template cloning + _applyProps for the spread
_tpl("<div><span> </span></div>", (__root) => {
  const __e0 = __root.firstElementChild
  const __t1 = __e0.firstChild
  const __d0 = _applyProps(__root, props, 1) // returns a disposer, like any other binding
  const __d2 = _bindText(text, __t1)
  const __d1 = __d0.r() // the spread's ref, after the children
  return _dispose3(__d0, __d1, __d2)
})
```

An element with an attribute after the spread, a live attribute before it, a call as its argument, or a spread below the root is built through `h()`. The attributes update the same way on both paths; the template only saves work at the mount.

## Known Limitations

### Nested JSX in Expression Containers

Expressions inside nested JSX within a child expression container are not individually wrapped. They are still reactive because the outer wrapper re-evaluates the whole subtree, just at a coarser granularity:

```tsx
// The inner name() is NOT individually wrapped — but the outer () =>
// re-evaluates the entire subtree when show() changes.
<div>{() => show() && <span>{name()}</span>}</div>
```

Fine-grained nested wrapping is planned for a future pass.

### Fragment Children — no longer a limitation

**This used to bail out of template emission and no longer does.** A fragment is a transparent grouping construct (it has no DOM identity of its own), so the compiler flattens a fragment child directly into its parent — static or dynamic content inside it, either way — and still emits `_tpl()`:

```tsx
// Both of these emit _tpl() — the fragment is transparently flattened:
<div><>text</></div>
<div><span>a</span><>{count()}</></div>
```

A fragment still bails template emission the same way anything else does: if it contains a **component** child (`<div><><Comp/></></div>`), the whole tree falls back to `h()` — that's the component rule (below), not a fragment-specific limitation.

### Mixed Element and Expression Children — also no longer a limitation

A parent element with both element children and expression children **is** eligible for template emission — the compiler bakes a `<!>` comment placeholder at the expression's position and resolves a real text/element node over it at bind time via `_textSlot`/`_mountSlot` (see [Reactive Text Nodes](#reactive-text-nodes) above), so `childNodes` indexing stays exact:

```tsx
// Template-eligible — <!> placeholder keeps sibling positions exact:
<div><span />{text()}</div>

// Also template-eligible (expression-only children per parent):
<div><span>{text()}</span></div>
```

## Implementation Details

The compiler uses a **dual-backend architecture**:

- **Rust native binary** (`native/src/lib.rs`): the primary path, 3.7-8.9x faster. Uses `oxc_parser`/`oxc_ast` Rust crates for zero-copy AST traversal. Compiled to a platform-specific `.node` binary via napi-rs.
- **JS fallback** (`src/jsx.ts`): uses `oxc-parser` (Rust NAPI binding) for parsing + a JS reactive pass. Activated automatically when the native binary isn't available (CI, WASM environments, unsupported platforms).

Both backends collect positional string replacements, then apply them in a single left-to-right O(n) pass. Prop-derived variable resolution is fully AST-based: `free_names` (`freeNames` in the JS fallback) walks the expression and finds the variables it uses, never scanning source text. A string, a comment, a property, a key, a label or a name that an inner scope declares is never taken for the variable.

The implementation is a single recursive walk that visits every node in the source file. Template emission is checked first to avoid double-processing elements that get compiled to `_tpl()` calls. When a template-eligible subtree is found, the entire subtree is replaced with a single `_tpl()` call and the walker does not recurse into it.

Performance (Pyreon reactive pass only):

| File size | JS fallback | Rust native | Speedup |
| --- | --- | --- | --- |
| Small (9 lines) | 112K ops/sec | 410K ops/sec | 3.7x |
| Medium (24 lines) | 12.6K ops/sec | 103K ops/sec | 8.2x |
| Large (500+ lines) | 309 ops/sec | 1,544 ops/sec | 5.0x |

### Native binary loader + per-platform packages

`transformJSX()` resolves the native binary in two steps via `loadNativeBinding()`:

1. **In-tree**: a same-OS-and-arch `.node` binary in `packages/core/compiler/native/` (workspace-internal builds, monorepo dev).
2. **Per-platform npm package**: `@pyreon/compiler-<platform>-<arch>[-<libc>]` declared as an `optionalDependency`. npm / bun installs only the matching one for the consumer's platform — package manifest expresses this via the `os` / `cpu` fields per platform package.

Currently published platform packages:

| Platform   | Arch    | libc   | Package                                |
| ---------- | ------- | ------ | -------------------------------------- |
| `darwin`   | `arm64` | —      | `@pyreon/compiler-darwin-arm64`        |
| `darwin`   | `x64`   | —      | `@pyreon/compiler-darwin-x64`          |
| `linux`    | `x64`   | `gnu`  | `@pyreon/compiler-linux-x64-gnu`       |
| `linux`    | `x64`   | `musl` | `@pyreon/compiler-linux-x64-musl`      |
| `linux`    | `arm64` | `gnu`  | `@pyreon/compiler-linux-arm64-gnu`     |
| `linux`    | `arm64` | `musl` | `@pyreon/compiler-linux-arm64-musl`    |
| `win32`    | `x64`   | —      | `@pyreon/compiler-win32-x64-msvc`      |

`detectLibc()` distinguishes glibc vs musl on Linux at load time (necessary because the wrong libc would silently fail to load, not throw). If neither path resolves (CI without the platform package, WASM, or a platform we don't ship for), the call falls through to the JS path silently — `transformJSX()` always returns a result.

To diagnose the resolved path in dev: set `DEBUG=pyreon:compiler` and the loader logs which path it took (in-tree, per-platform package, or JS fallback) on first call.

## Exports Summary

| Export                | Type     | Description                                               |
| --------------------- | -------- | --------------------------------------------------------- |
| `transformJSX`        | Function | Transform JSX source code (auto-selects native or JS)     |
| `transformJSX_JS`     | Function | JS-only path — bypasses the native binary                 |
| `TransformResult`     | Type     | Interface for the transform output                        |
| `CompilerWarning`     | Type     | Interface for compiler warning objects                    |
| `TransformOptions`    | Type     | Options for `transformJSX` (see above)                    |
| `transformPlain` / `detectPlain` / `migrateToPlain` | Function | [Plain Mode](/docs/plain-mode) pre-pass, detection, and the classic→plain codemod |
| `transformDeferInline` | Function | The `<Defer>` inline-children pre-pass                    |
| `deriveIslandName` / `fnv1a6` / `islandRelPath` | Function | Island auto-name derivation (shared with the vite-plugin and the project scanner) |
| `filePathToUrlPath` / `apiFilePathToPattern` / `isApiRoute` / `stripRouteExtension` / `ROUTE_EXTENSIONS` / `SPECIAL_ROUTE_FILES` | Function / Const | The `@pyreon/zero` file-system route convention |
| `scanCollapsibleSites` / `rocketstyleCollapseKey` | Function | Rocketstyle collapse site detection (used by the vite-plugin) |

The main entry never imports the TypeScript compiler API. The TypeScript-backed tools live on subpaths:

| Subpath | Contents |
| --- | --- |
| `@pyreon/compiler/analyze` | `detectPyreonPatterns`, `migratePyreonCode`, `analyzeReactivity`, `formatReactivityLens`, the React-pattern detectors/migrators |
| `@pyreon/compiler/audits` | `generateContext` (project scanner), `auditTestEnvironment`, `auditIslands`, `auditSsg` and their formatters |
| `@pyreon/compiler/validate` | `analyzeValidate`, `emitValidator`, `emitSchemaSource`, `isEmittable` (the `@pyreon/validate` emitter) |
| `@pyreon/compiler/diagnose` | `diagnoseError`, `ERROR_PATTERNS` — TypeScript-free, safe for browser bundles |
| `@pyreon/compiler/plain` | The Plain Mode pre-pass alone |
| `@pyreon/compiler/fs-route-convention` | The fs-route helpers alone |
| `@pyreon/compiler/jsx-auto-imports` | `JSX_AUTO_IMPORTS`: the elements a `.tsx` file uses without an import |
| `@pyreon/compiler/build-output` | `isBuildOutput`: which folders the Pyreon tools skip as build output |
