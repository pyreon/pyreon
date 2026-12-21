---
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
---

A child slot kept across a parent re-render is reused only by the same component with the same key. Slots are matched by position, so `cond() ? <B /> : <A />` put B where A had been and handed B A's state (in solid-compat its signals, in svelte-compat its hook slots, so B's `onMount` never ran). A different component or key now starts fresh, and the instance it replaces unmounts and runs its cleanup once. A new function with the same source (a component defined inside the parent's body, or a HOC applied during render) still keeps its slot, so its state survives as before; two same-source components from one factory at one position share the slot, as before.

solid-compat: a component's `onCleanup` ran only on the first parent re-render and never again, not even when the child was finally removed. It now runs on every parent re-render (as svelte-compat's `onDestroy` does, see #5256) and once more on final removal. In both packages the hook slot now keeps the CURRENT render's callback (solid `onCleanup`, svelte `onDestroy`), so each rebuild's cleanup releases what that render created; it used to keep the first render's callback, which ran for resources it did not create while later callbacks never ran.

The five compat READMEs and docs pages gain a "Known limitation" section: a parent re-render mounts its children again (vue-, react- and preact-compat reset the child's state; solid- and svelte-compat keep it by position but rebuild the child's DOM and run its cleanup), with what works today.
