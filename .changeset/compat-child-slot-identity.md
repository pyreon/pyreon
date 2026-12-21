---
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
---

A child slot kept across a parent re-render is reused only by the same component with the same key. Slots are matched by position, so `cond() ? <B /> : <A />` put B where A had been and handed B A's state (in solid-compat its signals, in svelte-compat its hook slots, so B's `onMount` never ran). A different component or key now starts fresh, and the instance it replaces unmounts and runs its cleanup once. A new function with the same source (a component defined inside the parent's body, or a HOC applied during render) still keeps its slot, so its state survives as before; two same-source components from one factory at one position share the slot, as before.

A parent re-render that keeps a child no longer runs the child's cleanups. The rebuild tore the child's DOM down and ran its `onCleanup` (solid) or `onDestroy` and `onMount` cleanup (svelte), its effect disposers and store unsubscribes, although the child lived on: an effect or store subscription in a kept child went dead after the first parent re-render, and a cleanup that wrote the parent's state re-rendered the parent, which ran it again, an endless loop. Cleanups now run once, when the child is removed; a removed child shown again starts fresh, with its own `onMount`. Each render registers its component cleanups again; a cleanup replaces the previous render's cleanup with the same source, so the latest closure runs, and one registered in a branch that no longer runs is kept and runs on removal. (solid-compat's `onCleanup` used to run once, on the first parent re-render, and never on removal.)

The five compat READMEs and docs pages gain a "Known limitation" section: a parent re-render mounts its children again (vue-, react- and preact-compat reset the child's state; solid- and svelte-compat keep it by position but rebuild the child's DOM), with what works today.

`jsx()` in both packages gains an overload for a component with typed props, matching `h()`: the component's declared props, required fields included, are accepted and checked. The `Props`-only signature rejected every component with a required prop (`Show`'s `when`, `ErrorBoundary`'s `fallback`) in a direct `jsx()` call.
