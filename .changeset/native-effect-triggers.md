---
"@pyreon/native-compiler": minor
---

On iOS and Android an `effect()` runs again when something changes that it reads while it runs itself, the same rule as on the web.

Some effects run where they did not before: when the value is read inside a function the effect calls (`effect(() => save())`), an action of a store, a method of a model, a function of another file, or a method call on a prop (`props.items.map(…)`).

Some effects run less often: a value that is only read later, in `setTimeout`, `setInterval`, `queueMicrotask`, `.then(…)`, an event listener, after an `await` or in a function that is only defined there, does not start the effect again.

An effect that writes what it reads settles before the view is drawn again. One that never settles is stopped after 64 rounds, as on the web, and the message names the component, the file and the line. An effect that uses the answer of a function it got as a prop (`props.get()`) gives a warning, because the compiler can't see what that function reads.

`batch(() => count.set(0))` with a single write builds on Android.

Upgrade: manual — if an effect relied on running again after a change it only reads later, read that value in the effect itself: `const now = count(); setTimeout(() => send(now), 100)`.
