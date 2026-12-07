---
'@pyreon/compiler': minor
'@pyreon/runtime-dom': minor
'@pyreon/core': minor
---

A conditional branch is now kept while its condition's truthiness is unchanged, for a compiled `{T ? A : B}`, `{T && A}` or `{() => (T ? A : B)}` child whose branches are provably pure to evaluate (lowered to `_cond`), and `<Show>` / `<Switch>`. Before, every re-run of the condition tore the branch down and built it again even when the verdict stayed the same: `{n() > 5 ? <input /> : <span />}` recreated the input (and lost its typed value) when `n` went from 6 to 7, and `<Show>` did the same for every child that was not a compiled template (a self-closing `<input />`, a component, an `h()` child, several children behind a text fallback).

The compiler lowers such a child to the new `_cond` helper (both backends) only when evaluating each branch provably makes no reactive read; any other shape keeps the previous `_mountSlot` emit. Still rebuilt on every re-run of anything the expression reads: a conditional the compiler cannot prove pure (a branch whose `on*` / `ref` / `key` value, or a component prop written as JSX, reads a signal at render; a spread), `||` and `??` arms, nested ternaries, branches that are a call or an identifier, conditionals inside SVG/MathML content, and accessors written by hand with `h()`: the compiled `{() => (T ? A : B)}` keeps its branch, while the same accessor passed through `h()` (`h('div', null, () => c() ? h(A) : h(B))`) is a plain reactive child and rebuilds on every re-run. Hydration adopts the server nodes of the current branch and keeps them the same way. SSR output is unchanged.

`<Show>` and `<Switch>` now compute their verdict (truthiness of `when`, the picked `<Match>`) as a `computed`, so a re-run that keeps the verdict notifies nothing and the renderer keeps the mounted branch; the renderer's own rules are unchanged, so `signal.trigger()` after an in-place mutation re-mounts exactly as before. Their `when` must therefore be reactive to be re-evaluated: a plain variable read in `when` is evaluated once.

A branch that threw while it was built is retried when the condition flips, not on a change that keeps the same truthiness.

Who this can affect: a component in a branch that read a prop ONCE in its body (destructured it, or copied it into a local) used to be re-created on every change of the condition and so picked up the new value; it is now kept, and keeps the value it read at setup. Migration: read the prop reactively (`props.x` inside JSX, an effect or a computed) instead of copying it at setup.
