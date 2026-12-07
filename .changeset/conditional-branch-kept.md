---
'@pyreon/compiler': minor
'@pyreon/runtime-dom': minor
'@pyreon/core': minor
---

A conditional branch (a compiled `{T ? A : B}` / `{T && A}` child, and `<Show>`) is now kept while its condition's truthiness is unchanged. Before, every re-run of the condition tore the branch down and built it again even when the verdict stayed the same: `{n() > 5 ? <input /> : <span />}` recreated the input (and lost its typed value) when `n` went from 6 to 7, and `<Show>` did the same for every child that was not a compiled template (a self-closing `<input />`, a component, an `h()` child).

The compiler lowers such a child to the new `_cond` helper (both backends) when evaluating each branch provably makes no eager reactive read; any other shape keeps the previous `_mountSlot` emit. Hydration adopts the server nodes of the current branch and keeps them the same way. SSR output is unchanged.

The runtime rule behind `<Show>`: a reactive child (`() => …`) whose re-run returns the value that is already mounted keeps the mount, whatever kind of value it is (an array still re-mounts when its elements changed, so `signal.trigger()` after an in-place mutation works as before). Before, only a compiled template was kept.

Who this can affect: a component in a branch that read a prop ONCE in its body (destructured it, or copied it into a local) used to be re-created on every change of the condition and so picked up the new value; it is now kept, and keeps the value it read at setup. Migration: read the prop reactively (`props.x` inside JSX, an effect or a computed) instead of copying it at setup. Likewise, a reactive child that hands back the SAME VNode object no longer re-mounts it (for example `signal.trigger()` on a signal holding a VNode); produce a new value to re-render.
