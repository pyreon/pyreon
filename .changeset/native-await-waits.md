---
'@pyreon/native-compiler': minor
'@pyreon/native-runtime-swift': minor
'@pyreon/native-runtime-kotlin': minor
'@pyreon/flow': patch
'@pyreon/form': patch
'@pyreon/hooks': patch
'@pyreon/http': patch
'@pyreon/machine': patch
'@pyreon/primitives': patch
'@pyreon/query': patch
'@pyreon/router': patch
'@pyreon/native-cli': patch
---

Async functions work on iOS and Android as on the web:

- `await` waits for your own async functions, a store's actions, a function in a prop and a stored promise. It gives the value, and an error reaches the `catch` around it. Before, the code after `await` ran at once, and iOS left the `catch` out.
- `.then`, `.catch`, `.finally`, `Promise.all`, `Promise.race`, `Promise.resolve`, `Promise.reject` and `new Promise(…)` work. `Promise<T>` is the new `PyreonPromise<T>` in Swift and Kotlin.
- A call that the platform answers later, such as `camera.capture()` or `biometrics.authenticate(…)`, is a promise also without its own `await`: you can return it, keep it in a `const`, hand it on, or only start it.
- What stands before the first `await` runs at the call on iOS too, so `submit(); draft.set('')` sends the draft.
- A condition can choose a promise: `await (known() ?? load())`, `return ready() ? ask() : false`, and `ready() && save()` as a statement, a press handler or a `.then` callback, also where `save` is not async. A `const` cannot hold a promise or `false`: the build names it, and `ready() ? ask() : undefined` is the form that works.
- `total += await price(id)` adds to what `total` was before the wait, as on the web.
- `finally { await … }`, and an `await` in a condition, a loop, a `switch` or a `catch`, build on iOS.
- An async `onSubmit`, `useInterval`, `setTimeout` or `onMount` callback that waits builds on both.
- A function that may give `undefined` and ends without a `return` builds: `function name(id: number): string | undefined { if (id === 1) return 'one' }`.
- A route guard that calls an async function is a compile error that says what to do. A native guard answers at once.
- The build names a `return load()` in a `try`: iOS and Android wait for the promise inside of the `try`, the web does not. `return await load()` is the same on all three.
- The build names an `await` that has nothing to wait for on iOS and Android, such as `await list.refetch()`: the call gives no promise there. A call that has finished when it returns, such as `await router.replace('/login')`, is right as it stands. It also names a `new Promise(…)` whose type is not stated and that does not tell it.

Upgrade: manual — a route guard that calls an `async` function stops a native build now, also where that function waits for nothing. Leave its `async` out: a native guard answers at once.
