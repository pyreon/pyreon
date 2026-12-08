---
title: "A coverage floor found eight real bugs in our native compiler"
description: "Six pull requests, each green on its own, took Pyreon's native compiler under its coverage floor. Writing the tests to climb back over it found eight real bugs in the Swift and Kotlin it emits, from a fragment printed as text to a function that Android showed as its own debug string. Every bug with the TSX that triggered it, and what we changed so a pull request sees the floor before main does."
date: 2026-12-20
slug: a-coverage-floor-found-eight-real-bugs
tags: [typescript, swift, kotlin, testing]
cover: /blog/covers/a-coverage-floor-found-eight-real-bugs.png
---

Coverage numbers have a bad reputation. Teams chase a percentage, write tests that touch lines without checking anything, and learn nothing. We had a floor on Pyreon's native compiler, and climbing back over it found eight real bugs in the Swift and Kotlin the compiler writes.

Here is what happened, every bug with the TSX that triggered it, and the one change to our CI that makes the floor useful instead of decorative.

## Six green pull requests, one red floor

`@pyreon/native-compiler` is the part of Pyreon (PMTC) that turns the same `.tsx` your web app runs into SwiftUI for iOS and Jetpack Compose for Android. Native targets are experimental, and the compiler is the riskiest code we have: every branch is a decision about what a TypeScript shape means in two other languages.

The package has a coverage floor of **96% of statements and 94% of branches**. The floor was measured on `main`, by the `Coverage (Native)` job, and nowhere else. Over the 0.56 cycle, six native pull requests each passed every check and merged. Together they took `main` to **95.91% and 92.98%**. No pull request ever saw the floor, because no pull request measured it.

Getting back over the line meant writing tests for the branches nothing exercised: 27 new test files, each asserting the emitted Swift or Kotlin, or the warning the compiler names. Where a test exercises a lowering, it compiles the output with the real `swiftc` and `kotlinc`. An uncovered branch is a question nobody had asked the compiler. Eight of the answers were wrong.

Each fix below has a regression test that fails without it and passes with it. All eight, and their tests, landed in [PR #5035](https://github.com/pyreon/pyreon/pull/5035), merged on 7 December.

## 1. A fragment became a string

```tsx
<Stack>
  <Text>Header</Text>
  <>
    <Text>a</Text>
    <Text>b</Text>
  </>
</Stack>
```

The compiler did not recognise a JSX fragment as a view. Both targets stringified it, as `Text(verbatim: "\(…)")` in Swift and `Text(text = "${…}")` in Kotlin, which compiles on neither, and the warning it printed pointed at `<For>`, which had nothing to do with it. A fragment is now transparent, as on the web: a SwiftUI `Group`, and on Compose its children in the parent's place.

The same fix caught a layout bug in a ternary branch. Inside an `<Inline>`, `{on() ? <><Text>f</Text><Text>g</Text></> : <Text>h</Text>}` used to wrap `f` and `g` in a Compose `Column`, stacking them inside a row. It is now `if (on) { f; g } else { h }`, side by side, as the web shows them.

## 2. A function that Android printed as text

```tsx
const run = () => {
  const f = () => 'x'
  const cb = f
  out.set(f() + cb())
}
```

Only a closure literal (`const f = () => …`) was known to be callable. So `cb()`, a binding that holds a function, was emitted as `cb`: the same bare read a signal's `count()` lowers to. Swift refused it ("function produces expected type 'String'; did you mean to call it"). Kotlin compiled it, concatenated a `String` with a `Function0`, and Android showed the lambda's debug text on screen.

Whether a binding holds a function is now decided by its declared type or by what its initialiser evaluates to, not by a list of spellings: an alias, a ternary between two functions (`c() ? f : g`), `m ?? stamp`, an optional function-typed local assigned later. On Kotlin, a function declared with `fun` and bound to a value is now its callable reference, `val cb = ::stamp`, where `val cb = stamp` did not compile. The regression test compiles nine shapes on both targets.

## 3. An optional local Kotlin would not compile

```tsx
let label: string | undefined
if (done()) label = 'Done'
out.set(label ?? '-')
```

On the web, a declared but unassigned `let` is `undefined`. Kotlin has no implicit value for a local, so on the path that never assigned it, the build failed: "variable 'label' must be initialized". An optional local with no initialiser now starts as `null`, as the web's starts as `undefined`.

## 4. `Map.size` was the wrong kind of number

```tsx
const count = signal(0)
const seen = new Map<string, number>()
count.set(seen.size)
```

A TypeScript integer is a Kotlin `Long`, and a Kotlin collection's `size` is an `Int`, so the assignment did not compile ("actual type is 'Int', but 'Long' was expected"). A `Map`'s or `Set`'s `.size` is now read as `.size.toLong()`, the same way a string's `.length` already was.

## 5. Parentheses refused a common idiom

```tsx
const byId = new Map(rows.map((r) => ([r.id, r])))
```

`new Map(xs.map((x) => [k, v]))` lowers to a native map built from pairs. Wrap the pair in parentheses and the compiler refused it with a warning, because it looked for an array literal and found a parenthesised one. The parenthesised pair is now the same idiom as the bare one.

## 6. An optional callback prop lost its types

```tsx
// Grid.tsx
export type GridProps = {
  items: Item[]
  cell?: ((item: Item, i: number) => VNodeChild) | undefined
}

// App.tsx
<Grid items={items} cell={(it, i) => <Text>{it.name}</Text>} />
```

When you pass an untyped callback to a component from another file of your app, the native compiler types its parameters from that component's declaration. The lookup did not see through the parentheses TypeScript's parser keeps around a function type inside a union, so this optional form, the one you write under `exactOptionalPropertyTypes`, was never typed natively. It now reads `cell={(it: Item, i: number) => …}`.

## 7. Swift's reserved names, through a namespace

Swift and SwiftUI already own names like `Task`, `Group`, `Data` and `Error`, so the compiler renames an app's own type called `Data` to `Data_` on iOS. Three shapes slipped past the rename:

```tsx
import * as M from './models'

interface Rich extends M.Data { more: string }
```

`M.Data` in an `extends` or `implements` clause stayed `Data` while the sibling file declared `Data_`, so the type named a parent that does not exist natively. `export { local as Task }` in a file with no other reserved name stayed `Task` while every importer spelled it `Task_`. And two synthesized types could be given the same new name. All three are renamed consistently now.

## 8. An empty `<Tabs>` rendered nothing, in silence

```tsx
<Tabs value={tab}></Tabs>
```

The native tab bar is built at compile time from the `<Tab>` elements written directly inside `<Tabs>`. With none, iOS rendered an `EmptyView` and Android a comment, and nothing told you. The emitted code does not change; the bug was the silence. Both targets now warn: `<Tabs>: no usable <Tab> entries, so it renders NOTHING on iOS/Android. Write each <Tab value="…" label="…"> directly inside it.`

## What we did not fix, and said so

Coverage work surfaces limits as well as bugs. One we kept: an `effect()` whose body throws ends the app natively (`try!` in Swift, an uncaught exception in Kotlin), where the web keeps running. The compiler names it with a warning, both targets agree, and fixing it needs a native error-reporting path neither runtime has yet. It is locked as an expected failure in the test suite, so the day it changes, the test says so. A second limit is still open and listed in the pull request: a handler local bound by a ternary that shadows a top-level function of the same name is still read by its syntax, not its type.

## Making the floor visible before main

The real fix is not eight bug fixes. With #5035, a pull request meets the floor on its own merge ref.

The required `Validate emitted Swift + Kotlin` job, which runs the native compiler's suite against real toolchains on pull requests, measures coverage there when it can do so safely. When its cache of compile verdicts is warm, it runs the coverage check with a deadline, and a pull request under the floor fails. When the cache is cold, or the attempt runs out of time, it runs the plain suite as before and prints a warning that the floor was not measured. A coverage timeout never fails a pull request whose tests pass.

It narrows the class rather than closing it. Our branch protection does not require a branch to be up to date before merging, so two pull requests that each clear the floor on the same base can still land below it together. `Coverage (Native)` on `main` stays the gate that catches the sum.

Through all of it, the native golden files (1,620 entries of expected Swift and Kotlin) stayed byte-identical after every change.

## Steal this

If you maintain a compiler, a code generator or anything that writes code for another language:

1. **Read an uncovered branch as a question.** "What happens when the pair is in parentheses?" is a better test brief than "cover line 4,212".
2. **Compile the output.** A snapshot of generated Swift proves the text did not change. `swiftc` proves it means something. Bug 2 compiled on Android and was still wrong, so we assert the emitted call too.
3. **Measure the floor where the change is.** A floor that only `main` sees is a report on last week. Put it on the pull request, and say plainly when it was not measured.
4. **Lock the limits you keep.** An expected-failure test turns "known issue" into a contract that tells you when it moves.

Pyreon's native targets are experimental, and this is how we make them less so. Try them with `npm create @pyreon/multiplatform@latest`, read [what compiles today](https://pyreon.dev/docs/multiplatform), and if a shape of yours does not lower, [open an issue](https://github.com/pyreon/pyreon/issues) with the TSX.
