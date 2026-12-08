---
'@pyreon/compiler': minor
'@pyreon/runtime-dom': minor
'@pyreon/core': patch
---

A compiled conditional child is now kept while its condition's truthiness is unchanged: `{T ? A : B}`, `{T && A}` and `{() => (T ? A : B)}`, when the compiler can prove each branch pure to evaluate (lowered to the new `_cond` helper, both backends). Before, every re-run of the condition tore the branch down and built it again even when the verdict stayed the same: `{n() > 5 ? <input /> : <span />}` recreated the input (and lost its typed value) when `n` went from 6 to 7.

Any other shape keeps the previous `_mountSlot` emit and still rebuilds on every re-run of anything the expression reads: a conditional the compiler cannot prove pure (a branch whose `on*` / `ref` / `key` value, or a component prop written as JSX, reads a signal at render; a spread), `||` and `??` arms, nested ternaries, branches that are a call or an identifier, conditionals inside SVG/MathML content, and accessors written by hand with `h()` (`h('div', null, () => c() ? h(A) : h(B))` rebuilds, while the same arrow written in compiled JSX keeps its branch). Hydration adopts the server nodes of the current branch and keeps them the same way. SSR output is unchanged.

`<Show>` / `<Switch>` are unchanged: on a same-truthiness re-run `<Show>` keeps one or several compiled-template children and rebuilds a component child, an `h()` child (a self-closing `<input />`) and several children that include one; `<Switch>` rebuilds its picked branch, a templated one included. (The `@pyreon/core` change is documentation only: the `<Show>` reference no longer says a ternary is less efficient.)

A `_cond` branch that threw while it was built is retried when the condition flips, not on a change that keeps the same truthiness.

Who this can affect: a component in a lowered branch that read a prop ONCE in its body (destructured it, or copied it into a local) used to be re-created on every change of the condition and so picked up the new value; it is now kept, and keeps the value it read at setup. Migration: read the prop reactively (`props.x` inside JSX, an effect or a computed) instead of copying it at setup.
