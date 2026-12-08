---
'@pyreon/compiler': minor
'@pyreon/runtime-dom': minor
'@pyreon/core': patch
'@pyreon/lint': patch
---

A compiled conditional child is now kept while its condition's truthiness is unchanged: `{T ? A : B}`, `{T && A}` and `{() => (T ? A : B)}`, when the compiler can prove that building each branch reads nothing reactive (lowered to the new `_cond` helper, both backends). Before, every re-run of the condition tore the branch down and built it again even when the verdict stayed the same: `{n() > 5 ? <input /> : <span />}` recreated the input (and lost its typed value) when `n` went from 6 to 7.

The proof is conservative. A value the compiler defers (a reactive prop, a `() =>` child or attribute, a template binding) is fine. A value evaluated while the branch is built (an attribute or child the compiler leaves bare, `key` / `ref` / `on*`, a static component prop) may only be a literal, a template literal or an operator over those, a local / parameter / import used as a value, a function, array or object literal of such parts, or JSX that passes the same rule. Any member access (`store.label`, `row.id`, a getter), call, `new`, `await`, tagged template, optional chain, spread, `in` / `instanceof`, or a member tag (`<ui.Panel/>`) in such a position keeps the previous `_mountSlot` emit, because the compiler cannot see whether it reads a signal through a store proxy or a getter.

**What lowers:** a branch lowers when everything evaluated while it is built is a literal, a plain identifier (a local, a parameter, an import), a function / array / object literal of those, or JSX that passes the same test. Signal calls in props and children (`label={row.label()}`, `{count()}`) are wrapped by the compiler and are fine. **What does not:** an eager member read such as `id={row.id}` or `title={store.label}`, a call or `new` in `key` / `ref` / `on*`, or a member tag such as `<ui.Panel/>` keeps today's `_mountSlot` behaviour (the branch is rebuilt on every re-run).

Any other shape also keeps the previous `_mountSlot` emit and still rebuilds on every re-run of anything the expression reads: `||` and `??` arms, nested ternaries, branches that are a call or an identifier, an `async` arrow child, conditionals inside SVG/MathML content, and accessors written by hand with `h()` (`h('div', null, () => c() ? h(A) : h(B))` rebuilds, while the same arrow written in compiled JSX keeps its branch). Hydration adopts the server nodes of the current branch and keeps them the same way. SSR output is unchanged.

The boundary subscribes to the test before any binding of the branch it builds, on a client mount and after hydration, so a flip tears the branch down before its own bindings see the new value: `{user() ? <b>{user().name}</b> : <i>none</i>}` no longer throws reading `null.name` when `user` goes to `null`. (Main's `_mountSlot` threw on this shape on a client mount.)

`<Show>` / `<Switch>` are unchanged: on a same-truthiness re-run `<Show>` keeps one or several compiled-template children and rebuilds a component child, an `h()` child (a self-closing `<input />`) and several children that include one; `<Switch>` rebuilds its picked branch, a templated one included. (The `@pyreon/core` change is documentation only: the `<Show>` reference no longer says a ternary is less efficient. The `@pyreon/lint` change is the description of the opt-in `no-ternary-conditional` / `no-and-conditional` rules, which said a ternary and `<Show>` lower to the same accessor.)

A branch that throws while it is BUILT (its template's bindings throw) is retried on every re-run of the condition, as before. A throw while the built branch is MOUNTED (a component's setup) is reported by the mount, and the branch is retried when the condition flips, not on a change that keeps the same truthiness.

Who this can affect: a component in a lowered branch that read a prop ONCE in its body (destructured it, or copied it into a local) used to be re-created on every change of the condition and so picked up the new value; it is now kept, and keeps the value it read at setup. Migration: read the prop reactively (`props.x` inside JSX, an effect or a computed) instead of copying it at setup.
