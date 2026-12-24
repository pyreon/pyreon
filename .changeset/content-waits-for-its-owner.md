---
'@pyreon/reactivity': minor
'@pyreon/runtime-dom': minor
---

Content no longer runs before the condition around it. `<Show when={signedIn}><p>{user().name}</p></Show>` with a computed `signedIn` threw "Cannot read properties of null" when `user` was set to `null`, because the text ran before the condition had been evaluated again. Now a binding or an effect inside a `<Show>`, `<Match>`, `{a() ? … : …}`, list row or outer effect waits while that boundary still has to run: the boundary goes first and removes the content or keeps it. That includes `{price().toFixed(2)}`, and async and `lazy()` components. JSX that is made elsewhere (`const view = <p>…</p>`, an element passed as a prop) waits too when it shows only signals of its file. Otherwise write it as a function: `const view = () => <p>{user().name}</p>`.

Not included: a `subscribe()` listener, and an effect in an `effectScope()` of its own. Content waits once per update: if effects write the source of its condition again after that, it can run one time before the condition does.

What you may notice:

- An effect inside content that is being removed does not run one last time. Put work that belongs to the end into `onCleanup()`. Bindings of that content get no last update either, so a test that sets a minimum for `takeReactiveCoverage().percent` can see a lower number.
- One failing reader no longer stops an update. Every reader runs. Before, the first error ended the update and the readers after it kept the old value.
- If the code inside a `batch()` throws and a reader of what it wrote throws as well, you get both errors now: the caller of `batch()` gets its own, the error handler gets the other. Before, the second replaced the first.
- The error of a binding that the same update removed is not reported any more, and neither is the error of a `computed()` that only removed content was reading. An error of an `effect()` always is.
- The error of a `computed()` reaches the error handler at the end of the update instead of in the middle of it.
- `{view()}` recovers when its first JSX value fails to mount. The next value is mounted. The place stayed blank for good.
- A long chain of effects and computeds in one update runs to its end. It was cut off after 32 rounds, and what came after that kept its old value. Effects that trigger each other for ever still end with a warning.
- An updater registered with `.direct()` that is disposed while it is queued does not run any more.
- New content that captures a value once in its setup (`const text = message()`) can now get the old one when an effect writes `message` in the same update. This happens when the condition is a `computed()`, the content it replaces reads the changed signal too, and the effect was created after that content. Read the value in the JSX, `{message()}`, or make `message` a `computed()`.
- An effect can now find the new rows of a list where it found the old ones before. This happens when one update writes the list and a signal that its rows read: a `batch()`, or an event handler in JSX (`onClick`), which is one too. Read what you need from the old rows, a focus or a scroll position, before the write.
- An effect whose own cleanup disposes it does not run its body once more.
