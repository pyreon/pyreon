---
'@pyreon/solid-compat': minor
---

- `createMemo(fn, value, { equals })` compares as you say, or with `false` never. The option was ignored.
- `startTransition()`, and the function of `useTransition()`, return a promise for the end of the requests they caused. An error in the function rejects it.
- `equalFn` and `getListener` are there, and the types `SignalOptions`, `MemoOptions`, `EffectOptions` and `Transition`. `name` is accepted as an option and changes nothing.
- Types: `createSignal<T>()` needs no start value, and the function of `onMount()` may return anything, such as `onMount(() => setOpen(true))`.
