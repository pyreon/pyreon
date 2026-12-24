---
"@pyreon/native-compiler": patch
"@pyreon/hooks": patch
"@pyreon/query": patch
"@pyreon/form": patch
"@pyreon/dnd": patch
---

An early `return` in a callback ends that callback and nothing else on iOS and Android, as it does on web. A value it returns (`if (!ok) return error.set('…')`) is allowed when nobody reads it, and kept when somebody does: a component gets the result of its own callback prop unless the prop's type says `void`. This holds for press handlers, `onMount`, `effect`, `forEach`, `setTimeout`, `setInterval`, `useInterval`, `useTimeout`, `useDebouncedCallback`, `useThrottledCallback`, `useHotkey`, `useKeyboard`, `onSubmit`, `onReorder`, the callbacks of `useDroppable`, `onEvent` of a stream and the callbacks of a mutation. A `useUpdateEffect` callback may leave with a bare `return`.

A cleanup that `onMount` or `effect` returns works however it is written: a closure, a function by its name, a prop (`props.stop!`), an element of a list, one of two values, a value behind a condition (`ready() && stop`), the call of a function that gives one (`onMount(() => subscribe(…))`), an action of a store or a model, a computed, a call inside `untrack`, a subscription (`flow.onConnect(…)`). It runs only when the callback returned it. When the compiler cannot see whether a returned call gives a cleanup, it says so.

A parameter that is changed (`x = x + 1`) is named: a native parameter is a constant, so the build failed without a word from the compiler.

An interval on iOS goes on with its next tick after an early `return`.
