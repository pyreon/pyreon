---
"@pyreon/native-compiler": minor
"@pyreon/native-runtime-swift": minor
"@pyreon/native-runtime-kotlin": minor
---

A variable of a component that one of its functions changes is one value for as long as the component is on the screen, on iOS and Android as on the web:

```tsx
const seen = new Map<string, number>()
let runs = 0
return <Button onPress={() => { seen.set('a', 1); runs++ }}>Count</Button>
```

- A `Map`, a `Set`, a list or an object that is changed in place keeps its contents. The iOS app did not build before. The Android app built, but the value was new again after every update of the screen.
- Such a variable is no longer declared as state of the screen, which it never was on the web. A computed value can hold a cache or count its runs: on iOS it wrote state while the view was drawn, which Apple leaves undefined.
- `const other = seen` is the same value on iOS too. Where something else holds a value that changes (`const box = { log }`, `signal(log)`), the iOS build stops and names both places: Swift copies the value there, and the change was lost without a message.
- A `let` that may be `null` later (`let name: string | null = 'a'`, `let mode: 'on' | 'off' | null = null`) builds, and so does `signal<string | null>('a')` on Android.
- A list of a union in a component (`const modes: Mode[] = ['on', 'off']`) builds on iOS. `modes.includes(mode)` and `modes.push('on')` build on both.
- A text beside a value of a union (`row.mode ?? 'none'`, `row.mode ?? name()`) gives that text on both. On iOS `?? 'none'` gave `nil`, and the others did not build.
- A list that is changed inside a check (`if (last !== null) { names.unshift(last); names.reverse() }`) changes in place on both.
- A `let` can hold a function: `let stop: (() => void) | undefined = undefined`, and `stop?.()` calls it.
- A list that such a variable holds can be sorted with a comparator that reads the list. On iOS that ended the app.
- A function that is kept (`const jobs = [() => log.length]`) reads the values of the time it runs.
- The first value can come from a function or a computed value of the component (`const log = [first()]`).
- A `let` that starts as `null` or `[]` has the type you declared, and so does an empty list that nothing changes (`const none: Row[] = []`).
- New messages: a variable with the name of a prop, a held function that reads a prop, itself or through another function, a value that the callback of a row makes for itself, and a list that starts as `[]` without a type.

Upgrade: a `let` that a function of the component changes and the screen shows was declared as state on iOS and Android. Now the screen does not follow it there, as on the web. Write it as a `signal`.
