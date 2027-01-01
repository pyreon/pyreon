# @pyreon/native-runtime-kotlin

## 0.64.0

No changes in this release.

## 0.63.0

### Patch Changes

- [#5891](https://github.com/pyreon/pyreon/pull/5891) [`5058f63`](https://github.com/pyreon/pyreon/commit/5058f639e4f6b68e6039e67227a3d88701960776) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Long names in a chart no longer lie over each other, and no longer push the bars out of it, on the web, iOS and Android.

  - Two long names beside each other slant (or are left out, with `xLabels="thin"`), also when the other names are short. They were drawn over one another.
  - Names beside a `horizontal` chart take 40 percent of its width at most, and slanted names 40 percent of the height. A longer name ends in `...`. The tooltip and the table for screen readers keep the whole name.
  - Names that begin the same are cut before the word that differs too: `Production...7`, `https:...104/reviews...`. Where two different names would still look the same, they take up to 60 percent of the chart. Past that the bars win.
  - Names of a boxplot and of `candlestickToSvg` slant as in every other chart.
  - The same holds for the rows and columns of a heatmap.
  - Task names of a Gantt chart end before the bars; they ran over them. A row of `layoutGantt` holds the drawn text in `shortLabel`; `label` is still the whole name.
  - A name is cut between two characters: an accent stays with its letter, also in Hindi or Thai, and an emoji stays whole. This holds for the labels of a pie too, which were cut through an emoji.

  Upgrade: nothing to change in your code. If you compare images of charts, take new ones of charts with long names.

## 0.62.0

### Minor Changes

- [#5747](https://github.com/pyreon/pyreon/pull/5747) [`dbfa997`](https://github.com/pyreon/pyreon/commit/dbfa9970d72d336364d97f51f4edd34703d83c55) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A `<GraphChart>` with the force layout spreads over its chart, on the web, iOS and Android. Its nodes were bunched in the middle, on 2 to 10 % of a large chart; now they take about half of it or more, in a small chart as in a large one, and keep off the edge.

  - Nodes push each other away more strongly by default. A `repulsion` that you pass has the same meaning as before.
  - `gravity` no longer depends on the size of the chart in pixels: one value gives the same picture in a chart of 300 px and of 1200 px.

  Upgrade: manual — only for a `<GraphChart>` whose `graph` has a `repulsion` or a `gravity`. If they are there to spread the nodes, remove them. To keep a picture that you tuned with `repulsion`, multiply `gravity` (`0.05` when you pass none) by the side of the chart in px and divide by 3000: in a chart of 600 px, `0.5` becomes `0.1`, and none becomes `0.01`.

### Patch Changes

- [#5757](https://github.com/pyreon/pyreon/pull/5757) [`2e767af`](https://github.com/pyreon/pyreon/commit/2e767af81f48a8d26c0315c6ff0c08d7220d410b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bars and areas start at zero, and `showValues` prints each value at the free end of its bar, on the web, iOS and Android.

  - A bar chart with only negative values is no longer upside down. Each bar hangs from zero and is as long as its value. On an axis that you set by hand and that ends below zero, the bars hang from its upper end.
  - An `<Area>` is filled between its line and zero, and no longer down to the lowest value of the axis. This moves every area on an axis with negative values.
  - The value of a horizontal grouped bar stands past the end of its bar, and no longer on the bar before it. A gap in the data no longer prints "0".
  - Grouped bars, stacked bars and stacked areas print their values on a log, `sqrt()` or `symlog()` axis. They printed the place on the axis, for example "2" for 1,000 on a log axis that begins at 10.
  - On a reversed axis the value of a bar stands at the free end of the bar, and no longer at the zero line.

  Upgrade: nothing to change in your code. If you compare images of charts, take new ones of areas with negative values, of bars with only negative values, and of bars with `showValues`.

- [#5736](https://github.com/pyreon/pyreon/pull/5736) [`3e29d5c`](https://github.com/pyreon/pyreon/commit/3e29d5cc4a480a164c37631b976bc6de4d151487) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stacked and horizontal grouped bars stand in the right place while the chart appears, and no longer jump in the last frame. A stacked segment stays on the one below it from the first frame on, and a horizontal bar grows sideways from the zero line. A stack of negative values grows from zero too, on a reversed axis as well. The finished chart, plain bars and vertical grouped bars are as before.

  Upgrade: none

- [#5773](https://github.com/pyreon/pyreon/pull/5773) [`e085862`](https://github.com/pyreon/pyreon/commit/e085862cb31cfbc41e43d0a77f21bc5092ca560f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The names in a chart are no longer cut at its edge or drawn on top of each other, on the web, iOS and Android.

  - Graph: with `showLabels: true` the name of a node stands on its right, and on its left where the right side has no room for it.
  - Map: the names of points (`overlayOptions={{ showLabels: true }}`) do the same.
  - Heatmap: column names that are wider than their columns slant by 45 degrees, and names that still have too little room are left out, as on the axis of a `<Chart>`.
  - Slanted names, in every chart with an axis of names and in a heatmap: a name near the left edge keeps its beginning. The plot begins further to the right when a name needs that room, by half of its width at most. Charts in which no name was cut do not move.

  Upgrade: nothing to change in your code. If you compare images of charts, take new ones of heatmaps, of charts with slanted names, and of graphs and maps with names.

## 0.61.1

No changes in this release.

## 0.61.0

No changes in this release.

## 0.60.1

No changes in this release.

## 0.60.0

### Patch Changes

- [#5598](https://github.com/pyreon/pyreon/pull/5598) [`fdacf2a`](https://github.com/pyreon/pyreon/commit/fdacf2a59f132968abe9f072e761c2b5afceb311) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Links in the native READMEs and in the explanation of `default-value=` open the right section of the docs.

- [#5588](https://github.com/pyreon/pyreon/pull/5588) [`9c75c30`](https://github.com/pyreon/pyreon/commit/9c75c30c488ead979c3dd43b3bea32e2b4d0095f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JavaScript truthiness now follows one rule in these positions: `!v`, `!!v`, `Boolean(v)`, and the condition of an `if`, a `while` or a ternary. There, `''`, `0`, `NaN`, `false`, `null` and `undefined` are falsy on both native targets, as on the web. Not covered yet: the value of `a && b` / `a || b` over non-boolean operands, and a `filter` / `some` / `every` predicate that returns a non-boolean ([#5241](https://github.com/pyreon/pyreon/issues/5241)). Before, each covered position had its own table, and some gave wrong values with no warning:

  - `!v` and `!!v` on an optional string or boolean tested presence only, so `!''` and `!false` gave `false` ([#5191](https://github.com/pyreon/pyreon/issues/5191)).
  - `Boolean(v)` on an optional boolean did the same.
  - No position treated `NaN` as falsy.
  - A plain number used as a condition (`if (count)`, `n ? a : b`) did not build.

  A fractional number is tested through the new runtime helper `pyreonTruthy`, which evaluates its argument once. All three type gates know it (`pyreon-native check --typecheck`, the stubs gate and the Kotlin gate), and a test now requires every runtime helper the compiler or a native plugin emits to be in all three. That test also found `pyreonSchemaObjectOf` (Kotlin) and `pyreonSchemaValue` (Swift), both emitted by the validation plugin.

  A literal operand folds to its JS truth value: `!0`, `!''`, `!!'a'`, `if ('')` and `Boolean(0)` build and give the web's result. A sign on a string converts it as `Number(s)` does (`+'0'` is 0, so `!+'0'` is `true`), on its own as well: `+s` / `-s` lowered verbatim and did not build. A present object, array, map or function read by name or property path is truthy, so `!obj` is `false`.

  `Boolean(c ? a : b)` keeps the ternary's grouping. It gave `((c ? a : b ?? 0) != 0)` before, a wrong value on both targets ([#5207](https://github.com/pyreon/pyreon/issues/5207)).

  `join` on a fractional array prints a whole number as JavaScript does: `[0.5, 1.5, 2].join(',')` is `0.5,1.5,2`, not `0.5,1.5,2.0` ([#5199](https://github.com/pyreon/pyreon/issues/5199)). `toString()` on a fractional number follows the same rule. An array literal mixing whole and fractional numbers (`[0.5, 2]`) is now typed as a fractional array; before, it was untyped and Swift `joined` did not build. `indexOf` / `lastIndexOf` / `includes` on an array of numbers compare by value, as on the web, through the new runtime helpers `pyreonNumIndexOf` / `pyreonNumLastIndexOf` / `pyreonNumIncludes`: on Kotlin for every numeric list (a list spelled `listOf(1L, 2.5)` holds both kinds, and `List.indexOf` never matches `1L` with `1.0`), on Swift wherever the element type or the needle is fractional. `[1, 2.5].indexOf(1)` is 0, `[1, 2, 3].indexOf(1.5)` is -1, `includes(NaN)` finds a NaN and `indexOf(NaN)` does not, and a start position (negative counting from the end) works as on the web. A helper parameter typed `number[]` that a caller passes an array of fractions (`h([1, 2.5])`) is now stored as a fractional array, as a `number` parameter passed a fraction already was; before, it was an integer array and the call did not build. (A component prop has the same gap and keeps it for now: [#5289](https://github.com/pyreon/pyreon/issues/5289).)

  A destructured prop default that is a ternary, a logical or an arrow keeps its grouping: `({ size = COMPACT ? 10 : 20 })` read `(size ?? COMPACT) ? 10 : 20` before ([#5208](https://github.com/pyreon/pyreon/issues/5208)).

  A helper that reads or writes a module-scope signal and returns its value (`function tick() { count.set(count() + 1); return count() }`) is typed through the signal and emitted. Before, it was dropped as un-inferable, and every handler naming it failed to build ([#5151](https://github.com/pyreon/pyreon/issues/5151)).

  A camelCase function with no JSX anywhere, whose returns are all `null` / `undefined` and whose body does more than return (or whose return is annotated), is a helper, not a component that renders nothing ([#5152](https://github.com/pyreon/pyreon/issues/5152)). It returns an optional of no value (Swift `Never?`, Kotlin `Nothing?`), typed with the nils its returns can give; a bare `return` and a path that falls off the end return `undefined`. Every read of its result lowers:

  - Reads that do not ask which nil lower for every such helper: `??`, `== null` / `!= null`, a condition, `!`, an optional parameter or prop, a declared optional return, an array element (`[maybe(1), 'x'].join('-')` is `-x`), a container child (renders nothing, also as a ternary or `&&` branch and as a `.map` result), a `<Text>` / `<Heading>` child (adds ""), a ternary arm beside a value (`` `A${on ? u(1) : 'z'}` `` prints `Aundefined`), and a statement. Swift converts the value through the new runtime helper `pyreonAbsent` where a typed optional is expected; Kotlin tests it through the new `pyreonIsAbsent`, so kotlinc does not warn that the condition is always true.
  - Reads that ask which nil (its text in a template, `String(…)`, `+` or `console.log`; `=== null` / `=== undefined`; `typeof`) take the answer from the helper's returns: an `undefined`-only helper prints `undefined`, is `=== undefined` and not `=== null`, and its `typeof` is `"undefined"`; a `null`-only one prints `null` and its `typeof` is `"object"`.
  - Where the value can be either nil, such a read is a compile error that names the value and the read: natively there is one nil, so no answer would match the web's ([#5310](https://github.com/pyreon/pyreon/issues/5310)). The nils travel with the type, through a ternary, `??`, a local, a field, a return, a parameter and an array element, so this covers any value typed `T | null | undefined`, not only the helper's own call. It printed `undefined` before, whichever nil the web held.
  - The same rule covers a strict comparison or search that may compare a `null` with an `undefined` (`maybe(1) === maybe(9)`, `xs.find(…) === null`, `[maybe(1)].includes(undefined)`: true natively, false on the web), and `JSON.stringify` of a value that may be `undefined`.
  - An always-nil value passed to a parameter or prop typed `unknown`, `Number(maybe(1))`, and a sign on a nil, a boolean or an array (`+maybe(1)`, `-true`, `-[]`) are named compile errors. They failed to build with no message.

  A local annotated optional whose first value is present (`let v: string | null = 'a'`) keeps its optional type when a later write may make it a nil. Swift did not build, and Android printed `null` where the web prints `undefined`.

  An array becomes text as on the web in every position (`` `${xs}` ``, `String(xs)`, `'a' + xs`, `xs.toString()`, and an array inside a joined array): its elements joined by `,`, with a fractional number as JavaScript prints it. It printed `[7.0, 0.5]`. On Swift, a text of several computed parts with a callback or a joined list among them (`'a' + xs + '|' + rows.map(…).join(',')`), or of more than six computed parts, is one call of the runtime's `pyreonText`, so the type checker of Swift 6.1 solves it.

  `typeof x` lowers from the static type (`"string"`, `"number"`, `"boolean"`, `"function"`, `"object"`, and for an optional `"undefined"` or `"object"` when absent). Before, it was not supported and emitted "". A value whose type the compiler cannot tell is named and still emits "". `join` prints an absent element as "" on both targets (Kotlin printed `null`). `console.log` of an optional prints `undefined` / `null` as the web does (Swift printed `nil` or `Optional(…)`).

  On Android, a `<Heading>`'s text goes through the same builder as `<Text>`, so a nil-only helper child adds "" (it printed `null`) and a whole Double prints `2` (it printed `2.0`). A container ternary with a branch that is not a view (`{on() ? maybe(1) : 'x'}`, or a nested ternary) gives each branch its own child on Android, as on iOS. The value branch was a bare string inside a Compose block, which showed nothing. On iOS, a nested ternary branch in parentheses lowers as a conditional view too (it did not build).

  A file-scope helper named like a SwiftUI `View` member (`hidden`, `padding`, `body`, …) builds when a component calls it. Inside the component's `View` struct, the bare name resolved to the member, and swiftc rejected the call. The Swift emit calls the helper through a file-scope forwarding function with the helper's own parameters, so a call that leaves a defaulted parameter out builds too (a `let` alias, which is a closure, had no defaults). The member list is generated from the iOS SDK (`swiftui-view-members.ts`). It now includes the protocol's own `body`, and a test checks that it holds every member of the installed SDK. Kotlin needs no equivalent: a Compose component is a function, so no member can capture the name. A module constant with such a name (`const padding = 8`) is read through an alias in the same way.

  A call that leaves out a defaulted argument through a function value (`const f = hidden; f()`) is a named compile error: a native function value has no defaults.

  A fractional search start (`xs.indexOf(1, xs.length / 2)`) gets the web's ToIntegerOrInfinity on both targets: NaN is 0, a fraction truncates toward zero, and ±Infinity lies past either end. It did not build on Kotlin, and on Swift a positioned search over NaN or Infinity trapped.

  Not lowered yet: an integer-typed array, struct field or prop given a fraction, a helper annotated `number[]` that returns fractions, and concat or spread of an integer list with fractions on Swift ([#5289](https://github.com/pyreon/pyreon/issues/5289)), `&&` / `||` over non-boolean operands ([#5241](https://github.com/pyreon/pyreon/issues/5241)), and the both-nils reads above.

## 0.59.1

No changes in this release.

## 0.59.0

No changes in this release.

## 0.58.0

No changes in this release.

## 0.57.0

### Minor Changes

- [#5036](https://github.com/pyreon/pyreon/pull/5036) [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335) Thanks [@vitbokisch](https://github.com/vitbokisch)! - On iOS and Android, `@pyreon/http`'s `timeout` now covers the whole call, as on the web ([#4978](https://github.com/pyreon/pyreon/issues/4978)): one deadline around the client's whole middleware chain, so every attempt `retry` makes and every backoff wait count against it. When it passes, the attempt in flight is cancelled and the call fails with `PyreonHttpTimeoutError`, which carries the web `TimeoutError`'s name and message. `retry` never replays it. `timeout: false` turns the deadline off.

  - Swift (`PyreonHttpPipeline.run`, which `PyreonHttp.send` / `call` now always go through): a timer task races the chain, and whichever settles first cancels the other, so the timer never outlives the call.
  - Kotlin (`PyreonHttpPipeline.run`, likewise always used by `PyreonHttp.send`): no timer of its own. Each attempt reaches the executor with `timeoutMs` set to the time LEFT (OkHttp's `callTimeout` then cuts the attempt in flight at the deadline), and a backoff wait that would end past the deadline waits only until it.

  **What changes for existing native apps (why minor):**

  - **iOS: every lowered request now has a hard 30-second deadline by default, the web's.** A lowered endpoint call that never sets `timeout` carries the web client's default, 30 000 ms. On iOS that value used to be `URLRequest.timeoutInterval`, Apple's IDLE timeout: an upload or download that kept transferring could run for minutes. It is now the deadline for the whole call, so a transfer that takes longer than 30 seconds fails with `PyreonHttpTimeoutError`, exactly as it does on the web. Give long transfers their own `timeout` (on the call, the endpoint declaration or the client, e.g. `timeout: 300_000`), or `timeout: false` for none. Android is unaffected by this part: OkHttp's `callTimeout` already ended each attempt at the same value.
  - A request that is retried (or waits for a backoff) can now fail sooner than before: it fails when the call's total time reaches `timeout`, where before each attempt had the full `timeout` of its own. The error a timed-out call rejects with is now `PyreonHttpTimeoutError` (Swift: it was `URLError.timedOut`; Kotlin: OkHttp's `InterruptedIOException`, which `PyreonHttpTimeoutError` extends). Kotlin measures the deadline on a monotonic clock (`PyreonHttpPipelineEnv.clock`, `System.nanoTime()`), and an `InterruptedIOException` that arrives before the deadline (a thread interrupt) is rethrown as it is, not reported as the timeout. `@pyreon/http`'s docs and manifest no longer describe the native deadline as per attempt.

- [#5036](https://github.com/pyreon/pyreon/pull/5036) [`26cdee8`](https://github.com/pyreon/pyreon/commit/26cdee8544127fd5d0e0db8a13c8030807a5d335) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The native schema lowering (shared by `@pyreon/validation`'s adapters and `@pyreon/validate`'s `s` DSL) now treats an explicit JSON `null`, an absent key and a value the way the web libraries do, for every field kind, whichever way input reaches `parse` / `safeParse`: JSON text, an object literal in the source (spreads and conditionals included), and a typed value ([#4975](https://github.com/pyreon/pyreon/issues/4975)). Where what a nil is cannot be settled at build time (a value typed both `null` and `undefined`, an untyped value, a spread copy stored before the parse that writes a nil its type does not declare), the build warns by name. The emitted Swift and Kotlin build without warnings ([#4951](https://github.com/pyreon/pyreon/issues/4951)).

  - `.optional()` accepts an absent key and rejects `null` (as before). `.nullable()` accepts `null`, which parses to nil, and still requires the key. `.nullish()` and `.nullable().optional()` accept both. `.nullish()` was not lowered at all before: it was warned as a dropped modifier and the field was required and non-null natively.
  - `.default(d)` is lowered wherever it sits in the chain (`.default(d)`, `.nullable().default(d)`, `.default(d).nullable()`, `.optional().default(d)`): an absent key parses to `d` when `d` is a string, number or boolean literal of the field's type (an `.int()` field's a whole number within ±(2^53 − 1)), `[]` or `{}`, and a `.nullable()` in the same chain still accepts `null`. A `.default()` field without `.nullable()` stays a plain `T`, as its web output type is. Any other default (or `.catch()` fallback) value leaves the absent key nil, with a warning naming it. `.catch(d)` is lowered for an absent key; its web fallback for a `null`, a wrong-typed or an invalid value is not, and a warning says so.
  - An object literal's `null` (`Pet.safeParse({ name: 'a', tag: null })`) is written as `NSNull` in Swift; it was a boxed `Optional.none`, which no field accepted (and swiftc warned about).
  - Where input carries a nil, what the nil is gets settled at build time, as on the web. `undefined` is written as the runtime's new `PyreonUndefined` marker (Swift `PyreonUndefined()`, Kotlin `PyreonUndefined`), which an object field reads as an absent key (`pyreonSchemaPresent` / `pyreonSchemaHasValue`, and the new `pyreonSchemaAbsent` for a `.nullable()` field's required key and a default) and a `z.record` rejects, as zod does. A variable in an object literal typed `T | undefined` is `undefined` when nil; `T | null` writes `null`. An expression that makes its own nil is read by its branches: `{ tag: undefined }`, `c ? x : undefined` and `x ?? undefined` are `undefined`, `c ? x : null` writes `null` (all four were wrong natively, with no warning: the compiler lowered `undefined` to the same literal as `null`). A typed value's property declared `tag?: T` left out is an absent key, `tag: T | null` holding null is `null` (`pyreonSchemaInput(p, nils: PyreonSchemaNils(…))`), through nested objects, lists of objects and `Record`s of objects at any depth (`PyreonSchemaNils(each:)`; a `Record` of objects accepted what zod rejects before). The rule for every nil is ONE, on both targets: **an unproven nil is an absent key; it is `null` only where the source proves `null`.** A nil typed both ways (`tag?: T | null`, `T | null | undefined`, an expression with both), a nil of a value whose type the compiler does not know, and a nil property no rule names are all read as an absent key (the conversion marks a typed value's nil members while it applies the rules, then settles every unmarked one as absent, so no reader ever sees a "typed nil" that both `.optional()` and `.nullable()` would accept). The build warns at the call where that can change the result (the schema has the field and parses its absent key and `null` differently), and for every value whose type it does not know. A body-local initialized with an object literal and never changed (`const o = { id: 'i' }; S.parse(o)`), and a call to a file-scope helper whose whole body is `return { … }`, are converted with the nils the literal WROTE (each key by its own value, a helper's values typed by its parameters, a key the literal leaves out absent), not the declared nils of the struct the compiler emitted it as (picked by field names, by subset, or synthesized). A written value of unknown type takes the nil of the struct's property; where neither is typed, it is an absent key, warned (`nil-unknown`). A name declared more than once in the function is not read through its literal (warned as unknown), and an argument whose type is still unknown is warned (`nil-unknown`). Swift's and Kotlin's `pyreonSchemaWithUndefined` take the set of keys whose nil is `undefined` (Swift dropped every nil entry, so a literal mixing an absent variable with a `null` expression passed `.optional()` on iOS only). Swift converts typed values with an encoder of its own instead of `JSONEncoder` (which drops nil properties); Kotlin with `Json { encodeDefaults = true; explicitNulls = true }`. An interface property `x?: T | null` keeps its `?` in the compiler's type model for this.
  - A literal value whose type the compiler cannot infer (an `any` variable) goes through `pyreonSchemaUntyped` on both runtimes, so its nil is `undefined` (an absent key to an object field) on iOS and Android alike (Swift passed a boxed `Optional.none`, which no field accepted, where Kotlin passed `null`), and the build warns naming the property. `a ?? b` with an `a` of unknown type keeps `b` (it was dropped, as if `a` could not be nil). A `Record`'s nil value follows its value type (`PyreonSchemaNils(nilValues:)`, applied by the runtime's `pyreonSchemaNilValue`): `Record<string, T | null>` → `null`, `Record<string, T | undefined>` → `undefined`, `Record<string, T | null | undefined>` → `undefined` (warned where the reader parses the two differently), on both targets, for every reader of the map (a `z.object` field, a `z.record` with plain or `.nullable()` values, an object in a list) and on every path (a typed value, a variable in a literal, an expression over one, an inline literal map). Kotlin read a `null` value as an absent key and accepted what zod rejects, and applied no rule at all to a `Record` of scalars held in a variable or an expression (Swift did, so the two disagreed); a `z.record` accepted an `undefined` value on both (zod rejects it); Swift passed a list of `Record`s unconverted, so a `z.array(z.object(…))` field rejected it. A record's values are now schema paths of their own (`m.*`), so a value whose nil is untyped or typed both ways is warned where a `z.record` reads it.
  - An object literal with spreads (`Pet.parse({ ...pet, tag: undefined })`, `{ tag: 'x', ...pet }`, `{ ...a, ...b }`, a spread of a `Record`, at any depth) is lowered as its parts merged in source order (the runtime's new `pyreonSchemaSpread`, both targets), each part with its own nil rule: a written field by its own value, a spread value by its own type. It was lowered as one copy of the first spread's struct, its nils read from that struct's declared types, so `Opt.parse({ ...q, tag: undefined })` with `q.tag: string | null` failed `.optional()` natively, `Opt.parse({ ...p, tag: null })` with `p.tag?: string` passed it, and a spread of several values or of a `Record` did not compile. A conditional with an object literal in a branch (`Pet.parse(c ? { ...pet, id: undefined } : pet)`, also as a field's value) is lowered branch by branch when its condition is a boolean, and warned by name otherwise. A spread value of unknown type is warned (natively a struct in it contributes nothing). Every argument form that can hand an object literal to the parse (a conditional, a nil branch, `m ?? { … }`, `m || { … }` over an object, nested and spread) is lowered by one recursive rule, so the literal stays a dictionary with its own nils: `Opt.parse(m ?? { id, tag: undefined })`, `Opt.parse(c ? { id, tag: undefined } : undefined)`, `Box.parse({ box: m ?? { … } })` and `Opt.parse({ ...(m ?? { … }) })` constructed the struct the literal's field names matched (`Q.tag: string | null`) and failed `.optional()` natively, silently. A value typed exactly `undefined` or `null` is read as that nil (it was passed raw). A spread whose typed value has an optional property after a part that writes the same key (`{ tag: 'x', ...p }`) cannot be settled at build time (on the web an explicit `tag: undefined` in `p` replaces the earlier value, a missing one keeps it; natively the earlier value stays) and is warned by name with the unambiguous spelling (`{ ...p, tag: p.tag ?? 'x' }`).
  - A nil WHOLE input (`S.parse(c ? { … } : undefined)` with `c` false, or `S.parse(p)` with `p: T | undefined` holding nil) fails as on the web, where `undefined` / `null` is not an object (`pyreonSchemaObject`, with no field in the issue path; `safeParse` returns `{ success: false }`). It was an empty dictionary natively, which a schema with no required field accepted.
  - Every build warning about a nil the lowering cannot settle ends with a stable `[<code>: <subject>]` naming the value it concerns (see `@pyreon/native-compiler`).
  - A failed read says why: `PyreonSchemaError.missing(field:expected:nullable:)` (Kotlin `Missing`) for no value, with the hint that `.nullable()` requires the key and `.nullish()` allows it to be absent, and `wrongType(field:expected:)` (Kotlin `WrongType`) for a value of the wrong type. They replace `missingOrWrongType` / `MissingOrWrongType`.
  - Swift: `validateField` emits no `do` / `catch` when none of the schema's string fields has a check (one `'catch' block is unreachable` warning per schema before), and a schema with no fields declares its `parse` result with `let`.
  - Kotlin: list and object fields are read element by element instead of through an unchecked `as? List<String>` / `as? Map<String, Any?>` cast, and an optional field's checks read the smart-cast value with no `?.` / `!!`. All of these were kotlinc warnings in every app build.

  **What changes for existing native apps (why minor):**

  - A `.nullable()` field whose key is ABSENT in JSON text or a literal now fails `parse` / `safeParse` on iOS and Android, as on the web. It used to parse to nil. A server that omits such a key needs the field declared `.nullish()` (or `.nullable().optional()`). A typed value's property declared `tag?: T` left out fails such a field too, as on the web.
  - A JSON `null` for a `.nullable()` / `.nullish()` field now parses to nil instead of failing.
  - A `.default(d)` field parses an absent key to `d` (it failed, or with `.nullable()` parsed to nil), and is a plain `T` natively when it has no `.nullable()`.
  - `PyreonSchemaError.missingOrWrongType` / `MissingOrWrongType` is gone: catch `missing` / `wrongType` (`Missing` / `WrongType`), or the error type as a whole. The messages changed accordingly.
  - Kotlin: a list field holding an element of the wrong type (`["a", 1]` for `z.array(z.string())`) now fails `parse` with the field's `WrongType`. It used to pass `parse` and throw a `ClassCastException` later, outside `safeParse`.

  Not changed: natively a nil does not record whether it came from `null` or an absent key, so a `.nullish()` field encoded back to JSON omits the key where the web writes `"f": null`; a typed property declared `tag?: T | null` holding `null` reads as an absent key where the web passes the `null` (warned). `PyreonSchemaNils` is a `final class` in Swift now (it holds one of its own kind for a `Record`'s values).

## 0.56.0

### Minor Changes

- [#4989](https://github.com/pyreon/pyreon/pull/4989) [`04e504c`](https://github.com/pyreon/pyreon/commit/04e504ce46eaec3c217dfd409e13ed835bdc1669) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A string-literal union value now reaches every position typed by the union. A binding annotated with the union (`const m: Mode = 'off'`, `'on' as Mode`, `computed<Mode>(…)`) stays the String it was before, so every existing String use of it compiles and prints as before; where a parameter, prop, struct field, `.set(…)`, signal seed, array element, return or default is typed by the union, a literal is the case and any other String is looked up by its raw value (`Mode(rawValue:)` / `Mode.entries.firstOrNull { it.rawValue == … }`). Before, `show(m)` with `show(m: Mode)` did not compile. A string that is no member of the union (only reachable through a cast) becomes the union's first member natively; the web keeps the string. When that string is known at compile time (a literal, `'tiles' as Mode`, or a module `const` holding one) the build warns at the site, naming the union, the value and the first member. An optional union with a string fallback no longer fails to compile: read as a string, `m ?? 'none'` is the value's string or `'none'`, and in a position typed by the union the fallback is looked up like any other string.

  An enum value (a `signal<Mode>`, a `Mode` parameter or prop, a struct field) read as a string is its original string on both targets: on iOS a text child rendered the case name (`listView` for `'list-view'`), and concatenation, a `string` parameter or prop, `String(x)` and String methods did not compile.

  Upgrade notes (Android unless a bullet names iOS):

  - Every generated enum class changes its declaration line: `enum class Filter { all, active }` is now ``enum class Filter(val rawValue: String) { `all`("all"), `active`("active"); override fun toString(): String = this.rawValue }``. For a union of plain identifiers that line is the only change: same entry names, same JSON and storage format, same uses. The generated `PyreonChartEngine.kt` changes the same way for its four enums.
  - A value that is not an identifier gets a plain entry name and `@SerialName` with the original string (``@SerialName("list-view") `listView`("list-view")``), so generated Kotlin that holds such a union names `@SerialName`, and `pyreon-native build`'s header now imports `kotlinx.serialization.SerialName` (plus `kotlinx.serialization.ExperimentalSerializationApi` and `kotlinx.serialization.json.JsonNames` in a file whose enum carries `@JsonNames`, below). A file compiled without that header needs those imports.
  - Wire format: a value holding `. / : ; < > [ ] \` was written by 0.55 under its mangled entry name (`text_plain`, `v1_0`, `_settings`). It is now written as the original string (`text/plain`), what the web and iOS always wrote. The old name is still READ (`@JsonNames`), so JSON and `useStorage` data stored by an older build decodes. Residual: an older build cannot read data written by this one for such values, and an old name that equals another value of the same union, or another value's old name, is not accepted (it was a duplicate entry before, which did not compile).
  - A value named like a member the enum declares itself (`name`, `ordinal`, `entries`, `rawValue` on Android; `rawValue`, `Type`, `Protocol` on iOS) gets a `_` suffix on its case name (`name_`) and keeps its raw value; such unions did not compile before. Every Kotlin entry is declared backticked, so a soft or modifier keyword (`context`, `open`, `value`, …) is a valid entry.
  - A union with an empty-string value (`'' | 'asc'`) is now an enum on both targets (its case is `empty`); before, the whole union was dropped with a warning and every annotation naming it failed to compile. Two values that mangle to the same name (`'a.b' | 'a_b'`) get distinct names.

### Patch Changes

- [#4959](https://github.com/pyreon/pyreon/pull/4959) [`0d22010`](https://github.com/pyreon/pyreon/commit/0d22010e92bfaf3968904091ef8ebca17b959375) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A fresh multiplatform app builds warning-free on Android. The scaffold's `android/app/build.gradle.kts` adds the Pyreon source roots with `directories.addAll(...)` / `directories.add(...)` instead of `srcDir(...)`, which AGP 9 deprecates. The Kotlin sources every app compiles no longer warn: `@pyreon/native-runtime-kotlin` drops a redundant `toLong()` in the chart canvas, writes an invalid `Date` field as JSON `null` through the stable `JsonEncoder` API (other formats still get their own null, through one narrow opt-in), and reads the OkHttp response body in a form that compiles warning-free on both OkHttp 4.12 (apps scaffolded by create-multiplatform 0.52/0.53) and 5.x; `@pyreon/flow` draws quadratic edge segments with `Path.quadraticTo` (`quadraticBezierTo` is deprecated) and loses an always-true condition and a no-op elvis; `@pyreon/dnd` builds its drag-payload JSON format once instead of per drop. An existing app can make the same `srcDir` change in its own `android/app/build.gradle.kts`.

- [#4947](https://github.com/pyreon/pyreon/pull/4947) [`e6b9c0d`](https://github.com/pyreon/pyreon/commit/e6b9c0d5530019184a4e15e2935b65ca4ac1146a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A middleware can now tell a client timeout from a cancellation ([#4936](https://github.com/pyreon/pyreon/issues/4936)). The client's `timeout` aborts the request signal with the request's own `TimeoutError`, the default transport rejects with that same object, and the caller receives it, so a middleware sees `req.signal.reason` and the error as a `TimeoutError` and can map it to the app's own error. A caller's `abort(reason)` keeps `reason` on the signal unchanged and settles as an `AbortError`.

  A timeout on the caller's own signal is now a timeout too: an abort whose reason is named `TimeoutError` (what `AbortSignal.timeout(ms)` produces) settles as a `TimeoutError` with `timeout: undefined` and the reason as `cause`. Through the default transport it used to end as a `NetworkError` (`fetch` rejects with the reason itself, which was read as a network failure). Through a mock route or a custom transport that rejects with an abort-shaped error it ended as an `AbortError`, which consumers are told never to report, so there the platform timeout went silent.

  What changes for existing code:
  - a middleware's `catch` receives a `TimeoutError` (not an `AbortError`) when the request times out, and `req.signal.reason` is that `TimeoutError` instead of a `DOMException` named `AbortError`. A custom middleware that used `isAbortError(e)` to detect "the request's own signal ended it" should also check `e instanceof TimeoutError`;
  - a request ended by the caller's `AbortSignal.timeout()` rejects with a `TimeoutError`, not a `NetworkError` (default transport) or an `AbortError` (mock or custom transport);
  - `TimeoutError.timeout` is typed `number | undefined` (`undefined` for a timeout on the caller's signal), and the constructor takes an optional `{ cause }`.

  The rule every layer follows: decide by the signal, but re-label only the failure the abort itself caused (the signal's reason, or an abort-shaped rejection). An error a middleware mapped the abort to passes through unchanged, and so does a custom transport's own error.
  - `createFetchTransport` classifies a rejection by the signal, not its shape: it never reports an abort as a `NetworkError` (a cancellation with a custom reason used to become one). A custom transport that rejects with its own error while the signal is aborted is passed through unchanged;
  - `retry()` never replays a cancellation or a timeout, reports a timeout that fires during the backoff as the `TimeoutError` (it reported the earlier network error), and rethrows an error a middleware below it mapped the abort to, unchanged;
  - `dedupe()` aborts its shared request with an `AbortError` reason, and a caller whose timeout fired leaves with a `TimeoutError`. A mapper must sit above `dedupe()`: dedupe settles each caller itself, so a mapper below it never sees a caller's timeout or cancellation (documented);
  - a mock route's `delay` rejects like the transport does; an error body cut off by an abort reports the abort, not an unreadable body;
  - a stream's `ctx.signal` aborts with an `AbortError` on `close()` / `break` and with the external signal's own reason when `options.signal` aborts; an `options.signal` that times out ends the stream in `error` with a `TimeoutError` instead of closing it quietly, also when it fires while the consumer is still inside its loop body (the next pull throws);
  - the native `retry` (Swift and Kotlin runtimes) no longer replays a timeout: `URLError.timedOut` on iOS, and on Android any `InterruptedIOException`, which is OkHttp's call deadline and also its connect and read timeouts (`SocketTimeoutException`). A connect or read timeout was retried before. The native deadline still applies per attempt, not to the whole call.

  `@pyreon/upload`:
  - `xhrHttpTransport` classifies an abort the way the fetch transport does: a timeout rejects with its reason, so a middleware above sees a timeout as a timeout; any other reason, the upload queue's own cancel included, rejects with a `DOMException` named `AbortError`, so `isAbortError(e)` holds and a user cancel is never reported as a failure;
  - `toUploadError` maps a `TimeoutError` (from `@pyreon/http` or `AbortSignal.timeout()`) to a retryable `timeout` error, as the `xhrTransport` docs promise; it was a non-retryable `network` error.

## 0.55.0

### Minor Changes

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/query`, `@pyreon/http` and `useFetch` now behave as the web does on iOS and Android, identically on both:

  - A non-2xx answer rejects with the web's error. Every lowered `@pyreon/http` endpoint request (`useFetch`, `useQuery`, `useMutation`, an awaited or fired call) runs through the client's `throwHttpErrors` check, a new outermost `PyreonHttpMiddleware` layer (`.throwHttpErrors` / `ThrowHttpErrors`), so `error.message` is `[Pyreon] <METHOD> <url> — HTTP <status>` with the URL redacted, named `ClientError` / `ServerError` / `HttpError`. `useFetch(url)` rejects with `[Pyreon] useFetch <url>: HTTP <status>`; its plain GET now goes through `PyreonHttp` on both targets (it used to read any status as data on iOS). `PyreonHttpMessageError` gains `name`, and `PyreonHttpResponse` gains `httpError(method:url:)`, `fetchError(url:)` and `isNoContent`. An awaited endpoint call or a mutation on a client with `use: [...]` middleware now lowers instead of staying web.
  - An answer without JSON follows the web path by path. On an endpoint `useQuery`, and on `@pyreon/feature`'s `useList` / `useById`, a 204 FAILS the query with TanStack's `<queryHash> data is undefined` (`PyreonQueryDataUndefined`), the hash emitted from the web key. On `useFetch(endpoint(…))` it settles with no data (the harness registers the request through the new `PyreonFetch.runAllowingEmpty`, whose fetcher returns no value for such an answer, so `refetch()` keeps working), and on a `useMutation` over an endpoint it succeeds with none (204 / 205 / 304 / empty body, as `.json()` resolves `undefined`).
  - `useQueryClient()` lowers: `qc.invalidateQueries({ queryKey, exact })`, the filterless `invalidateQueries()`, and `useMutation({ invalidates: [...] })` invalidate through `PyreonQueryCache` (new `invalidateQueries(_:exact:)` and `invalidateAllQueries()`) with the web's prefix semantics over the colon-joined native key: `exact: false` matches the key or a key continuing it with `:`, while the one-argument `invalidateQueries(root)` keeps its URL-root rule for endpoint invalidation. A key part the join cannot hold, another filter, and every other client method are refused by name; so is the wait for the refetches that an awaited or returned invalidation has on the web.
  - `q.error()?.message` on a `useQuery` now lowers to the error's message on both targets.

### Patch Changes

- [#4882](https://github.com/pyreon/pyreon/pull/4882) [`88315c8`](https://github.com/pyreon/pyreon/commit/88315c8df8dc530d5974fb8862aa0da455e9caf3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Charts speak the app's language. The accessible description, the table's headers and truncated caption, the keyboard announcements, the scale note, the data view's close button and the gauge, candlestick and heatmap sentences were English-only; they now come from `ChartMessages` (templates with `{slots}`, unset fields English), given in a `registerLocale(tag, { messages })` pack picked by `locale`, or as a chart's own `messages` prop (which wins field by field; family hosts and the `*ToSvg` functions that derive a description take it too). `description` replaces the sentence outright. The `messages` prop lowers to iOS and Android: the regenerated native chart engine reads it, so VoiceOver and TalkBack, the data view and an untitled family chart's name use the same words. A gauge's description now ends with a full stop, like its SVG twin, and the candlestick and heatmap sentences format their numbers with the chart's `format`. The mark kind inside the description (`kindBars`, `kindLine`, …), the series names the family charts give themselves (`valueLabel`, `openLabel`, `closeLabel`, `medianLabel`, `q1Label`, `q3Label`, `seriesLabel`, `totalFlowLabel`, `durationLabel` and the untitled family names), a selected item's `(selected)`, the map legend's `No data` and the sign of a change (`percent`, `multiple`) are messages too, and with `locale` the figures the sentences write themselves (`3,2×`, counts) use that locale's digits, on the web and natively (`NumberFormatter` / `java.text.NumberFormat`). The family charts take a `locale` prop for their pack's words and every number they say or draw: the description and table, the tooltips, the gauge's value, the candlestick and boxplot axes, the polar, parallel and single-axis ticks and the visualMap strip. Natively the same `locale` lowers to the platform number formatter for each of those (the regenerated engine's tooltip, layout and strip functions take an optional formatter). Every `*ToSvg` export (`chartToSvg`, the family exports, `boxplotToSvg`, `geoToSvg`, `singleAxisToSvg`) takes `locale`: the registered pack's words, the call's own `messages` winning field by field, and the locale's digits in the description and in what it draws; the descriptions the family exports derive are new messages (`funnelDescription` … `singleAxisDescription`, `noneLabel`, `mapOverlays`). Fixed on the way: `hitBoxplotChart` laid its frame out without the axis format, so a tap could miss the box a wide label had moved. `<ChordChart>`'s accessible series is described as `bars` (it was `bar`, the one kind with no other use). Fixes [#4832](https://github.com/pyreon/pyreon/issues/4832).

- [#4903](https://github.com/pyreon/pyreon/pull/4903) [`06931ef`](https://github.com/pyreon/pyreon/commit/06931ef6638e35f10d1fe47bb87b9b9623e8251f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/http`'s `timeout` lowers to iOS and Android. An endpoint request carries the deadline the web gives it (the call's `timeout`, else the endpoint declaration's, else the client's, else the 30 s default; `false` for none), and a request that runs past it ends in the error state. Before, `timeout` was named and ignored, so native requests waited for the platform default.

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4886](https://github.com/pyreon/pyreon/pull/4886) [`990d518`](https://github.com/pyreon/pyreon/commit/990d518ae59a070d69c460f6f9fc73b1e2f19bd7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<WebView>` reports how its page loaded, can retry, and lets a full-screen web view go back in its own history ([#4827](https://github.com/pyreon/pyreon/issues/4827), [#4829](https://github.com/pyreon/pyreon/issues/4829)).

  - `onLoad` runs each time the main frame finishes loading a document (iOS `didFinish`, Android `onPageFinished`, the web `<iframe>`'s `load` event).
  - `onError(error: WebViewError)` runs when the main frame fails to load, on iOS and Android: `kind: 'load'` (offline, DNS, refused, TLS), `'http'` (a status of 400 or more; `code` is the status) or `'crash'` (the content process kept dying and the host stopped reloading it). A failed image or XHR and a cancelled navigation are not reported. The web never calls it, because a browser does not tell the parent document that an `<iframe>` failed.
  - A changed `reloadKey` loads `html` / `src` again on every target. Setting the same `src` again is not a change, so this is how a failed page is retried.
  - `backNavigation` (native) sends Android system Back into the page's history while it has one (a `BackHandler` enabled only while `canGoBack()`, so at the first page Back still pops the route or finishes the activity) and turns on iOS `allowsBackForwardNavigationGestures`. It defaults to `true` for a `grow` view and `false` otherwise.

  - A new `html`, `src` or `reloadKey` starts a new history (Android clears it when the new page commits; iOS creates a new WKWebView), so Back never returns to a page the app replaced. `onLoad` runs once per document on both platforms (not for an in-page `#hash` or `pushState` navigation), and iOS no longer reports WebKit 204 (a media URL handed to the player) as an error.
  - iOS loads `html` with `loadSimulatedRequest` at the same bundle `file://` URL instead of `loadHTMLString`. WebKit gives a document loaded from a string no history for its in-page navigations (a followed `#two` link replaced the only entry, so `canGoBack` stayed false), so the edge swipe had nothing to go back to in an `html` page. Android's `loadDataWithBaseURL` already kept that history.
  - `WebViewError` is declared in both native runtimes (an alias of `PyreonWebViewError`), so a named handler annotated with it compiles.

  `@pyreon/native-runtime-kotlin`: content that `<Tabs>` and `<Split>` keep composed while hidden no longer receives system Back. A hidden tab's web view, or its split view's handler, used to take Back from the visible tab's route stack. The hidden content gets both a detached `OnBackPressedDispatcher` and a disabled child `NavigationEventDispatcher`, because since activity-compose 1.12 `BackHandler` registers with the navigation-event dispatcher.

  Behaviour change: a `<WebView grow>` now takes Android Back and the iOS edge swipe for its page history by default. Pass `backNavigation={false}` to keep the old behaviour.

  `PyreonWebView` (Swift and Kotlin) gains the `onLoad`, `onError`, `reloadKey` and `backNavigation` parameters, all optional and after `onDownload` / `saveDownloads`, and the `PyreonWebViewError` type. On iOS a main-frame response with a status of 400 or more is reported as `kind: 'http'` and is never treated as a download.

## 0.54.0

### Minor Changes

- [#4065](https://github.com/pyreon/pyreon/pull/4065) [`1cc7355`](https://github.com/pyreon/pyreon/commit/1cc7355def1b6470e1ac7961469e4608c819f79a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `createHttp({ use: [...] })` middleware now crosses to iOS and Android.

  Until now the client's `use` array was never read by the native compiler, so an endpoint call on a `use: [bearer(...)]` client lowered to a native request with no `Authorization` header, and a `retry()` client to one that never retried — on both targets, with no warning.

  A literal `use` array now lowers when its entries are statically readable: `bearer(() => useSession().store.token(), { crossOrigin })`, `retry({ limit, methods, statuses, network, respectRetryAfter, maxDelay })` and `logger({ production })` become a `PyreonHttpMiddleware` list that the `useFetch` and `useQuery` harnesses pass to `PyreonHttp.send(…, middleware:)`. Both runtimes apply it as an onion with the web's semantics — array order, the same full-jitter backoff and `Retry-After` handling, the same header replacement and `baseUrl` origin boundary — and a differential test runs the web middleware and both native runtimes on 28 shared scenarios. `forwardHeaders` lowers to nothing, as it does in a browser.

  Anything that cannot lower — `refresh`, `dedupe`, a custom middleware function, a `backoff` or `log` callback, a non-literal option, a token that reads a file-scope `signal()` — now keeps every call on that client on the web, with a warning naming the entry, instead of producing a request the web would never send. `useStream` refuses a client with middleware by name.

  On Android, `logger()` cannot see the app's `BuildConfig`; set `PyreonHttpPipelineEnv.debugBuild = BuildConfig.DEBUG` at startup to silence it in release builds.

- [#4064](https://github.com/pyreon/pyreon/pull/4064) [`1496a84`](https://github.com/pyreon/pyreon/commit/1496a84df5e8f51df9bca3decda388e0a75b427e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Canvas>` vector-drawing primitive ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Canvas width height>` is a fixed-size, clipped drawing surface. Its children are the shape primitives `CanvasRect`, `CanvasCircle`, `CanvasLine`, `CanvasPath` (full SVG path data, arcs included) and `CanvasText`, with `fill` / `stroke` / `strokeWidth` taking a colour token or a `#hex` literal. Shapes are ordinary JSX children, so `<For>`, `<Show>` and signal-driven props work inside a canvas.

  On the web each shape is an absolutely positioned `<svg>` layer. On iOS the canvas is `PyreonCanvas` (a clipped `ZStack` of SwiftUI `Path`s, with a runtime SVG path parser). On Android it is `PyreonCanvas` (a clipped `Box` of Compose `Canvas` layers, using androidx's `PathParser`).

- [#4057](https://github.com/pyreon/pyreon/pull/4057) [`4d8a3e0`](https://github.com/pyreon/pyreon/commit/4d8a3e07a94000d2cff9dff642b108cfc188879d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Field kind="date" | "time" | "datetime">` picks a date, a time or both, on the web, iOS and Android.

  The value is the zone-free wall-clock string an `<input type="date" | "time" | "datetime-local">` produces: `YYYY-MM-DD`, `HH:mm` (24-hour) or `YYYY-MM-DDTHH:mm`. `''` means no value. `min` and `max` take strings in the same format and bound what can be picked.

  On the web it renders the matching `<input>`. On iOS it is a `DatePicker`; on Android, Material 3's date picker and time picker dialogs. With no value the native field shows the placeholder (or the locale's date pattern), and a clear button returns it to `''`. Material's time picker cannot disable hours, so on Android a time bound is applied when the choice is confirmed.

  A static `min` or `max` that is not in the kind's format, or is not a real date, is ignored by a browser; the compiler drops it on iOS and Android too and names it. `min` after `max` is kept and named. `onSubmit` is not allowed on a date kind, because a picker has no keyboard submit.

- [#4154](https://github.com/pyreon/pyreon/pull/4154) [`bc42b74`](https://github.com/pyreon/pyreon/commit/bc42b74a245f60028028f264f5c3968a330a2fe0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JavaScript `Date` now works on iOS and Android. Before, `new Date(…)` was dropped with a warning, and every date method such as `d.getFullYear()` broke the native build.

  On native, a date is its epoch milliseconds: a number, or NaN for an invalid date. That is already how `Date.now()` and the `Intl` formatters represent it, and a `Date`-typed field or parameter becomes a number. New runtime functions (`pyreonDateFrom`, `pyreonDateMake`, `pyreonDateGet`, `pyreonDateTimezoneOffset`, `pyreonDateISO`) support:

  - `new Date(x)`, from milliseconds or an ISO date string;
  - `new Date(y, m, d, h, mi, s, ms)`, in local time, with the web's roll-over;
  - `Date.parse` and `Date.UTC`;
  - the local and UTC getters;
  - `getTime`, `getTimezoneOffset` and `toISOString`.

  Each follows the web's conventions: a 0-based month, Sunday = 0, and the device's time zone. Parsing accepts only the ISO date format, so other strings that browsers guess at give NaN.

- [#4062](https://github.com/pyreon/pyreon/pull/4062) [`1ece4c0`](https://github.com/pyreon/pyreon/commit/1ece4c0cd31a8ed21b14ad41fe794969f2a80d18) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `<Gesture>` primitive and transform props ([#3985](https://github.com/pyreon/pyreon/issues/3985)).

  `<Gesture onPan onPinch onRotate>` reports continuous gestures with cumulative values (`dx`/`dy`/`x`/`y`, `scale`/`centerX`/`centerY`, `degrees`) and a `start` / `change` / `end` phase. Pan, pinch and rotate run at the same time, and nothing is reported until the pointer passes the touch slop, so a button inside the region still receives taps. It lowers to pointer events on the web, simultaneous `DragGesture` / `MagnifyGesture` / `RotateGesture` on iOS (`PyreonGesture`), and one `pointerInput` loop on Android (`PyreonGesture`).

  Every primitive now accepts `translateX`, `translateY`, `scale` and `rotate`. Values can be signal reads and update in place: CSS `transform` on the web, `.offset` / `.scaleEffect` / `.rotationEffect` on iOS, `Modifier.offset` / `.scale` / `.rotate` on Android. The order is the same on every target (rotate, then scale, then translate).

  The native compiler now honours a closure parameter's declared type when it widens signals to `Double`, so `x.set(e.dx)` in a gesture handler no longer leaves `x` an `Int`.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native integer arithmetic gives the web's results. An integer `+ - *` that left the 64-bit range crashed iOS and wrapped silently on Android; it now gives the web's value, exactly up to 2^63 and saturated beyond. Integer `% 0` no longer crashes (it is 0, NaN's integer value). Bitwise operators are 32-bit as on the web (`3 << 31` is -2147483648), and `>>>` and `~` now lower. `Math.max(...xs)` / `Math.min(...xs)` return ±Infinity for an empty list, so their result is a Double on both targets.

- [#4050](https://github.com/pyreon/pyreon/pull/4050) [`06621cc`](https://github.com/pyreon/pyreon/commit/06621cc7fc5c1c591cafc4a2f56fbaf6a90afcea) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `Intl.DateTimeFormat`, `Intl.NumberFormat` and `toLocaleString` now work on iOS and Android.

  `new Intl.DateTimeFormat(locale, options).format(ms)`, `new Intl.NumberFormat(locale, options).format(n)`, `n.toLocaleString(locale, options)` and `new Date(ms).toLocaleDateString / toLocaleTimeString / toLocaleString(…)` lower to new runtime formatters: `PyreonDateTimeFormat` and `PyreonNumberFormat`, built on Foundation on iOS and `android.icu` on Android. A formatter can be bound to a `const` (in a component or at module scope) or used inline. The locale, the time zone, the currency and the digit counts can be runtime values. On native a date is its epoch milliseconds, so `format` takes `Date.now()`, a number, or `new Date(ms)` written at the call.

  Supported options: `dateStyle`, `timeStyle`, `timeZone`, `weekday`, `year`, `month`, `day`, `hour`, `minute`, `second`, `hour12`, `hourCycle` and `timeZoneName` for dates. For numbers: `style` (decimal, currency or percent), `currency`, `currencyDisplay` (symbol, code or name), `minimumFractionDigits`, `maximumFractionDigits`, `minimumIntegerDigits` and `useGrouping`. Component options become the same ICU skeleton V8 builds, so the native platform picks its pattern the way the web does. Numbers round half away from zero, as on the web. Every other option, `Intl` member and formatter method gets a named warning.

  The output agrees with the web except where each platform's locale data differs. On iOS it matched Safari's `Intl` on all 350 cases of the differential table. A curated set of cases matches Chrome/Node exactly on both platforms.

  `n.toLocaleString()` with no arguments used to emit a plain `String(n)` with a warning. It now formats with the device locale, as on the web.

  `toLocaleString()` on a non-number follows the web too: a string is returned unchanged and a boolean becomes `"true"` / `"false"`. On an array or an object it gets a named warning rather than a number format.

- [#4101](https://github.com/pyreon/pyreon/pull/4101) [`adeaef9`](https://github.com/pyreon/pyreon/commit/adeaef94fdd962ccfd19558dbc91ef52b5b71cee) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `JSON.parse` now lowers to iOS and Android. It decodes into the type the source names — `JSON.parse(s) as T`, `const x: T = JSON.parse(s)`, or the return type of a helper that returns it — through the new runtime `PyreonJSON.parse` (Swift `JSONDecoder`) and `PyreonJson.parse` (kotlinx-serialization, unknown keys ignored as on the web). It throws on malformed input, so it rides the `try`/`catch` lowering. An untyped call or a reviver argument is named in a warning instead of being guessed. The native decode is stricter than the web: input whose shape does not match the type throws.

- [#4061](https://github.com/pyreon/pyreon/pull/4061) [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native apps can upload picked images and files ([#3979](https://github.com/pyreon/pyreon/issues/3979)).

  - New `fileFromUri(uri, { name, type })` in `@pyreon/hooks` turns the URI a picker or the camera returned into a file a request can send. On the web it returns the picker's own `File`, with its real name and type, or reads the URI through `fetch`. On iOS and Android it becomes a `PyreonUploadFile`. Android reads `content://` URIs through the app's `ContentResolver`. The file is streamed from disk when the request is sent, so a large video is never held in memory.
  - An endpoint call's `multipart` body lowers to the new `PyreonMultipartBody`. Parts keep source order. A struct value is sent as a `JSON.stringify` text part, and an array sends one part per element. Names, filenames and text values are normalized and escaped the way `FormData` does it. An executed test checks the runtime writer byte for byte against the web's `FormData` on both targets.
  - `body: file` sends the file's bytes as the whole body, typed by the file. A string `body` is a text body.
  - A `form` body is encoded by the web's own `encodeForm` at compile time when every value is a literal. When a value is only known at runtime, `PyreonURL.query` encodes it when the request is sent.
  - A `data:` URI is decoded the way `fetch` decodes it: percent escapes become raw bytes, `;base64` matches in any case, and a URI with no type defaults to `text/plain;charset=US-ASCII`.
  - Named warnings: an unawaited `fileFromUri`, two body encodings in one call, a runtime array of objects in `multipart`, and a nested object in `form`.
  - `useImagePicker().pick()`, `useFilePicker().pick()` and `useCamera().capture()` are now typed as `String?` natively. `if (uri === null) return` therefore narrows the URI for the code after it on iOS. Before, every later read was an optional and failed to compile.
  - Fixed: an early `return` inside an event handler did not compile on Android. Kotlin forbids a bare `return` in a lambda. An async handler now emits `return@launch`, and a plain handler is labelled.
  - Fixed: on iOS, a value of a type declared at file scope, such as `interface Meta { … }`, was not recognized as a struct inside a request. iOS and Android could therefore encode the same field differently.

- [#4133](https://github.com/pyreon/pyreon/pull/4133) [`544a762`](https://github.com/pyreon/pyreon/commit/544a762b866a2fd526f0e20636cc4c256ab9fc15) Thanks [@vitbokisch](https://github.com/vitbokisch)! - JavaScript globals in native code now either lower correctly or are named, instead of compiling with no warning and failing the native build.

  - `parseInt`, `parseFloat` and `Number(text)` follow the web's rules on both targets, through new runtime functions `pyreonParseInt`, `pyreonParseFloat` and `pyreonToNumber`. A valid prefix now parses: `parseInt("3.5")` is 3 and `parseFloat("12px")` is 12 (both were 0 natively). `Number` trims whitespace and reads `""` as 0. A failed `parseFloat` or `Number` is `NaN`, as on the web (it was 0), and Swift prints it as `NaN`.
  - `isNaN(parseInt(text))` checks whether the parse failed. A native integer cannot be NaN, so a NaN test on an integer variable now warns.
  - `Number.isNaN`, `Number.isFinite`, `Number.parseInt`, `Number.parseFloat` and `isFinite` lower.
  - `a.localeCompare(b)` and `crypto.randomUUID()` lower.
  - `console.info`, `debug`, `warn` and `error` lower. On Kotlin, a `console.log` call with several arguments now compiles.
  - Any other browser global (`setTimeout`, `fetch`, `Promise`, `localStorage`, `window`, …) or JavaScript-only method (`toISOString`, `toPrecision`, …) that reaches the emitted Swift or Kotlin is now named in a warning that says what to use instead.

- [#4095](https://github.com/pyreon/pyreon/pull/4095) [`c0df87c`](https://github.com/pyreon/pyreon/commit/c0df87ca58a9c23fcc0035cb46c3db5f9f399c46) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A rocketstyle `active:` (or `pressed:`) style on a `Button` or `Press` base now lowers to iOS and Android, driven by the platform's own press state: a `PyreonPressStyle` ButtonStyle reading `configuration.isPressed` on iOS, and a hoisted interaction source with `collectIsPressedAsState()` on Android. `hover` / `focus` blocks are named in a warning instead of being dropped as a "non-literal value".

- [#4061](https://github.com/pyreon/pyreon/pull/4061) [`fd8d8ec`](https://github.com/pyreon/pyreon/commit/fd8d8ec5b359691205defe02c7184f5a331ae155) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native requests can now carry what the user entered ([#3978](https://github.com/pyreon/pyreon/issues/3978)).

  - `useMutation` lowers on iOS and Android. `useMutation<T>(endpoint.mutation())` and `useMutation({ mutationFn: (vars) => endpoint({ json: vars }) })` become a `PyreonMutation` container with `mutate`, `mutateAsync`, `reset` and `data` / `error` / `status` / `isPending` / `isSuccess` / `isError` / `isIdle`. Each request is built where `mutate` is called, so it carries the values of that moment. The latest call owns the state, and `onSuccess` / `onError` / `onSettled` run in TanStack Query's order at both layers. When the view goes away nothing is written and no callback runs; the request itself is not aborted. `invalidates`, `onMutate` and `retry` produce a named warning.
  - An endpoint awaited in an `async` event handler (`await signIn({ json: { email: email() } })`) lowers to the new `PyreonHttp.call`. A non-2xx rejects and ends the handler there; the failure is reported to the log instead of crashing the app on Android. A call that is not awaited is sent fire-and-forget. Reading the awaited value has no decode type natively and gets a warning pointing at `useMutation<T>`.
  - Endpoint calls accept runtime values: a `json` body (serialized byte for byte like the web's `JSON.stringify`), header values, and query values. Query values are serialized at request time by the new `PyreonURL.query`, which matches the web's `buildQuery`.
  - `useFetch` and a `useQuery` `fetch` accept a runtime `body` (`JSON.stringify(draft)`).
  - Per-call headers now merge over an endpoint's declared headers, as the web does. Before, they replaced them. A number or boolean header value is sent as its string, and a `null` one removes the header.
  - A string body sent without a content type now gets `text/plain;charset=UTF-8`, the Fetch standard default. Before, iOS, Android and the web each sent something different.

- [`7270e41`](https://github.com/pyreon/pyreon/commit/7270e41ba3cbb0597265129877c060f7d2a7b3d5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New `<Select>` primitive: choose one value from a list with each platform's own picker.

  ```tsx
  <Select
    value={fruit()}
    options={[{ value: 'apple', label: 'Apple' }]}
    onChange={(v) => fruit.set(v)}
    placeholder="Pick a fruit"
  />
  ```

  On the web it renders a `<select>`. On iOS it lowers to `PyreonSelect`, a menu-style `Picker`. On Android it lowers to `PyreonSelect`, a Material 3 `ExposedDropdownMenuBox`. `options` is `{ value, label, disabled? }[]`, exported as the `SelectOption` type. `value` is the chosen option's value. `''`, or any value no option has, selects nothing and shows the placeholder. A disabled option is listed but cannot be chosen, and the placeholder cannot be chosen once something is. Every user choice goes through `onChange`.

  A list typed `SelectOption[]` is passed to the native runtime unchanged. A list of your own type is mapped to `SelectOption`, which reads `disabled` only when your type declares it. A type without `value` and `label` gets a named compiler warning.

  Also fixed: a signal write is now typed by the signal. `xs.set([{ value, label }])` used to build its objects from whichever declared struct matched their fields first. In a file that also imports `@pyreon/charts`, that was the chart engine's `PolarTick`, so the assignment did not compile.

- [#4059](https://github.com/pyreon/pyreon/pull/4059) [`6e0d14c`](https://github.com/pyreon/pyreon/commit/6e0d14c14ee19339d25e3b974d90eb571694cb9e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add top-level navigation primitives: `<Tabs>` / `<Tab>` and `<Split>` ([#3983](https://github.com/pyreon/pyreon/issues/3983)).

  `<Tabs value onChange>` with literal `<Tab value label icon>` entries is a tab bar that keeps every visited tab mounted, so a tab's local state, typed text and scroll position survive switching away and back. On the web it is the WAI-ARIA tabs pattern (tablist, roving tabindex, arrow keys / Home / End) as a bottom bar below 600px and a side rail at 600px and wider. On iOS it lowers to `TabView(selection:)`, using the iOS 18 `Tab` API with `.sidebarAdaptable` where available. On Android it lowers to Material `BottomNavigation` below 600dp of window width and `NavigationRail` at 600dp and wider, the `useSizeClass()` breakpoint. A selection signal typed by a string-literal union lowers to the native enum.

  `<Split sidebar showDetail onBack>` is a list/detail layout: two panes on a wide window, one pane on a narrow one. On iOS that is `NavigationSplitView`, or on a compact width the detail pushed onto a navigation stack. Inside a `RouterProvider` it reuses the router's stack rather than nesting a second one. On Android, `BackHandler` routes the system back gesture to `onBack`.

  Both primitives are router-agnostic, like `<Link>`: the selection and the visible pane are your signals. The native tab bar is built at compile time, so a `<Tab>` produced by `<For>`, or one with a computed `value`, is dropped with a named warning.

- [#4136](https://github.com/pyreon/pyreon/pull/4136) [`be9720b`](https://github.com/pyreon/pyreon/commit/be9720b4d801e8f5aac8d5c2e400c179ca129984) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `setTimeout`, `setInterval`, `clearTimeout` and `clearInterval` now work in iOS and Android code. Before, each was copied into the Swift or Kotlin output as written, and the native build failed with no warning from the compiler.

  They lower to a new runtime type, `PyreonTimers`, which behaves like the web. Callbacks run on the main thread. Ids are positive and never reused, so you can keep one in a signal and clear it later. Clearing an id that already fired or never existed does nothing. A timeout is forgotten once it has run. An interval keeps running until you clear it. On iOS, timers keep firing while the user scrolls.

- [#4091](https://github.com/pyreon/pyreon/pull/4091) [`2fe2c1e`](https://github.com/pyreon/pyreon/commit/2fe2c1e6bcc4dbcfe1d8d349c46e97a7353e85c5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add per-tab back stacks for tab-bar apps: `createRouter({ tabs })` with `<Tabs router={router}>` ([#4060](https://github.com/pyreon/pyreon/issues/4060)).

  `createRouter({ routes, tabs: [{ name, root }] })` keeps one stack per tab and an active tab. `push` / `replace` / `useNavigate()` act on the active tab. A path under another tab's root selects that tab and pushes onto it, a tab's root path selects it and pops it to the root, and `router.selectTab(name)` switches tabs and keeps every stack. Selecting the tab that is already active pops it to its root. `router.activeTab()` (reactive) and `router.tabStack(name)` read the state.

  `<Tabs router={router}>` from `@pyreon/primitives` binds the tab bar to the router. Put a `<RouterView />` in each `<Tab>`: it shows that tab's top entry, and `useRoute()` / `useParams()` inside it read that tab's route, so a hidden tab keeps its page, params and loader data while another tab navigates. Tapping the active tab pops it to its root.

  - **Web:** the URL is the active tab's top entry. Every history entry the router writes is stamped with its tab and that tab's stack, so Back and Forward restore both through the full navigation pipeline (guards, blockers, loaders). A reload restores the stack stamped on the current entry.
  - **iOS:** `RouterProvider` adds no stack of its own for a tab-bar router. Each tab is its own `NavigationStack` inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from inside a tab stays in it and the tab bar stays visible.
  - **Android:** each tab keeps its own stack (`PyreonTabStack`). The system Back pops the active tab first, then returns from another tab's root to the first tab. `PyreonTabs` gains an `onReselect` callback.
  - **Deep links** select the tab whose root prefixes the path and push it there, on all three targets.

  The native compiler lowers `tabs` (an array literal of string-literal `{ name, root }`). A `<Tab value>` that names no configured tab, a tab whose root matches no top-level literal route, and a `<RouterView />` outside a `<Tab>` are named in warnings. A signal-bound `<Tabs value onChange>` is unchanged.

  `pyreon doctor diagnose` / MCP `diagnose` explain the two router-tab warnings (`selectTab` of an unknown tab, `<Tabs router>` on a router without `tabs`).

### Patch Changes

- [#3954](https://github.com/pyreon/pyreon/pull/3954) [`597eff1`](https://github.com/pyreon/pyreon/commit/597eff15a534373d09bb290e8749608611b8319f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android: `useFetch` and `useQuery` requests with a method, headers or a body now work with no setup. They used to throw `NoExecutor` in any app that did not call `PyreonHttp.install(PyreonHttpOkHttp)` itself, and a scaffolded app does not. The generated code now passes the bundled OkHttp executor as a fallback (`PyreonHttp.send(request, fallback = PyreonHttpOkHttp)`); an installed executor still wins. The fallback is a direct reference rather than reflection, so R8 keeps it in minified release builds.

- [#4110](https://github.com/pyreon/pyreon/pull/4110) [`52c9d4b`](https://github.com/pyreon/pyreon/commit/52c9d4bcde30760e12790f24c934083efcc575a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android `<CanvasPath>` now draws malformed SVG path data up to the first invalid command, matching the web (SVG's error rule) and iOS. androidx `PathParser` throws on an unknown command such as `X`, so `d="M10 10 L20 20 X 5 5"` previously drew nothing on Android while drawing the line on the other two targets. The path is now cut to its well-formed prefix (`pyreonSvgPathValidPrefix`, the same grammar as the iOS parser) before it reaches the parser.

- [#4476](https://github.com/pyreon/pyreon/pull/4476) [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The labels at the ends of an x value axis are no longer cut off by the canvas, and `<Axis y format>` now overrides a chart-level `format` as documented.

  An upright x tick label is centred on its tick, so the first and last ones hang past the plot by half their width. The right gutter was a fixed 12px and the left one held only the y labels, so a wide label was clipped: a horizontal bar chart in milliseconds showed `300.0 r` at its right edge. The layout now measures that overhang and widens the gutter to hold it with the usual 6px label gap, on the web and in the native chart engines. Category axes keep their slim gutter.

  `<Chart format={a}><Axis y format={b} /></Chart>` used `a` for the axis, the tooltip and the description, although `ChartProps.format` says the axis format overrides it. It now uses `b`, on plot and family charts alike.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Per-axis grid and minor lines in `@pyreon/charts`: `<Axis y grid={false}>` hides the value-axis lines, `<Axis x grid>` adds vertical lines at the x ticks (the category rows on a horizontal chart), and `<Axis y minor={4}>` / `<Axis x minor>` draw thin lines at equal steps between major ticks on linear axes. `showGrid` keeps meaning what it always did; a chart that sets none of these draws the same lines as before. They lower to iOS and Android as literals.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A reversed value axis for `@pyreon/charts`: `<Axis y inverse>` and `<Axis y2 inverse>` (or `yInverse` / `y2Inverse` on `<PlotChart>`).

  The high end of the axis goes to the bottom (the left, on a horizontal chart), so a rank chart reads 1 at the top and a depth profile reads depth going down. Bars and areas hang from the top (their baseline is the axis floor, now the top), their rounded ends move to the free end, and the ticks run the other way. It composes with log and time axes, dual axes (each reverses on its own), a zoom window, the crosshair, the tooltip and the hit targets, and with `rtl` (RTL mirrors x, inverse flips y, so they commute). Only the value-to-pixel mapping flips: the data, the tooltip rows and the accessible table keep their order. `yInverse` / `y2Inverse` lower to iOS and Android as literals; reversing the x (category) axis is not supported yet and warns by name.

  Internally every value-to-pixel mapping now goes through one `yPx` / `xPx` seam over `Domain.inverse`; the refactor is behaviour-neutral (every existing draw-list golden and native-golden entry is unchanged).

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Axis x inverse>` for `@pyreon/charts`: reverse the DIRECTION of the x axis (first category, or the smallest x, at the right) without moving the y axis.

  Only the picture reverses. Clicks, the tooltip, brush ranges and `onSelect` report data indices, the keyboard walk stays in data order, the accessible table keeps its order, and a zoom window stays in data fractions. Under `rtl` the two cancel (RTL mirrors the plot, `inverse` reverses the direction within it), so the plot reads left to right again. Works on category, numeric and time axes and on horizontal charts; lowers to iOS and Android as a literal `xInverse` field (the engine is handed the rows reversed through the same keep map `maxPoints` uses, so taps map back to data order).

  Also fixes the keyboard pick on a thinned (`maxPoints`) chart, which reported the position in the thinned list instead of the datum's row.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bars on a numeric or time x axis for `@pyreon/charts`. With `xValue` (and `<Axis x time>`), plain, grouped, stacked and waterfall bars sit at their own x instead of in an equal band: the slot is the smallest positive gap between two x values, or the new `barSpan` prop (in x units), bars are centred on x and the axis is padded by half a slot. `barWidth`, `barGap` and `barCategoryGap` work inside the slot. Horizontal charts tick the numeric axis down the y side; `<Axis x inverse>`, RTL, the hit rects, the tooltip, the keyed update morph (bars only), the focus ring and the server-rendered first frame follow. `barSpan` lowers to iOS and Android as a literal. `chartToSvg` gains `xTime`.

  Also gates every dev-only warning at its call site (`process.env.NODE_ENV !== 'production'`), so the message strings no longer ship in production bundles (about 250 B gzip off a `PlotChart`, about 215 B off a `Chart` pie).

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bar thickness, per-datum colour and bridged gaps in `@pyreon/charts`.

  - **Bar thickness.** `<Chart barWidth barGap barCategoryGap>` (and the same props on `<PlotChart>`). `barWidth` is a px ceiling on one bar, `barGap` the space between the bars of a group as a fraction of a bar, `barCategoryGap` the space between categories as a fraction of the band (0.25 by default, as before). They reach plain, stacked, grouped and waterfall bars in both orientations, and the hit target, the keyed morph and the server-rendered frame follow the drawn bar. They lower to iOS and Android as literals. A chart that sets none draws exactly as before.
  - **Per-datum colour.** `fill={fillBy('tone')}` reads a colour off the row; `fill={shadeBy('margin', { ramp })}` maps a value through a ramp. Both are imported bindings, so a chart that does not use them does not bundle them, and `fill` is a descriptor rather than a string so it cannot be mistaken for the series colour (`color="#hex"`) or the long-format split (`<Chart color="field">`). A shaded chart draws a ramp legend above the plot (low and high values at its ends; also in server SVG and mirrored under `rtl`), and the value behind each colour is a `(shade)` row in the tooltip and a column in the accessible table. The default ramp follows the theme. Bars and dots. `fillBy('field')` / `shadeBy('field', { ramp, domain })` with a literal field name lower to iOS and Android (the engine colours from data); an accessor function, the legend and the `(shade)` rows are web-only and the compiler names each.
  - **`connectNulls`** on `<Line>` and `<Area>` draws one stroke (or fill) through the finite points instead of breaking at each gap. The gap stays missing data in the tooltip and the table. Default off. Lowers to iOS and Android.

  The generated native chart engine gains the bar-geometry parameters and the new `Series` fields; apps that do not use the options emit and draw the same as before.

- [#3899](https://github.com/pyreon/pyreon/pull/3899) [`597cdf7`](https://github.com/pyreon/pyreon/commit/597cdf7d050ea8782625e360054787aaf5addb3e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Marks accept a column. `line(prices)`, `bars(values)` and the other single-channel marks take a `Float64Array` or `number[]` in place of an accessor, and `<PlotChart>`'s `data` is optional when every mark is a column (the chart has one row per index of the longest column). A column resolves with an indexed read rather than a function call per row, and a plain `number[]` of the chart's length whose entries are all numbers or `NaN` is used as the series without a copy (a typed array, a short array or one holding an infinity is copied once). Against uPlot 1.6 with the same `number[]` input, a 1M-point line now mounts in a statistical tie (14.9ms each, from 22.8ms), a 10k-point line is 1.14× behind (was 1.35×), and updates are 2–2.5× faster. New `Column` and `YChannel` types are exported from `@pyreon/charts/engine`. The native lowering does not read columns yet and warns on one.

  Faster `<PlotChart>` mounts. For a chart over 200 rows, both the accessible table and the canvas's spoken description (`aria-label`) are now BUILT after the first paint rather than before it; the canvas carries its title until then, and a server render still describes in full. The y-extent scan runs as a seed pass plus a bare min/max loop (V8 1.48 → 0.53ms over 1M values). The M4 decimation scan reads the scale and band constants once instead of per point (same arithmetic, bit-identical output; 16–18% faster on V8, 35–40% on JavaScriptCore). The generated Swift and Kotlin engines carry both engine changes. Measured on a 1M-point line mount: 22.8ms → 19.6ms.

  New `density` prop on `<PlotChart>` and `<Chart>`: `'fine'` (the default, two M4 decimation columns per CSS pixel) or `'device'` (one per device pixel, uPlot's trade: about half the points on a 1× display, a faster mount, and a measurably coarser noisy line). Web only; native warns and keeps the default.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Consolidation of the cartesian-basics campaign in `@pyreon/charts`, with no change in behaviour: the grid lines share one builder (`tickLines`), the scale-view dispatch moves into the descriptors (`apply` skips an axis it already applied; the layout calls the descriptor's `ticks` directly), and the axis domains carry `inverse` without a helper. A chart that imports none of `fillBy`, `shadeBy`, `sqrt`, `symlog` or `log` bundles none of their code (locked by `plot-treeshake` for the `PlotChart`, `chartToSvg` and `<Chart>` entries).

- [#3912](https://github.com/pyreon/pyreon/pull/3912) [`550ab23`](https://github.com/pyreon/pyreon/commit/550ab230b1e96bb8a5af6a418450df622d961ba6) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Line decimation finds each pixel column's end once per column instead of testing every point, and checks for gaps inside that same pass instead of a separate scan first. The output is bit-identical. A 1,000,000-point line given as a column mounts in ~12.5 ms instead of ~14.6 ms in Chromium, now ahead of uPlot; the native chart engines carry the same change.

- [#4132](https://github.com/pyreon/pyreon/pull/4132) [`b84bd09`](https://github.com/pyreon/pyreon/commit/b84bd0933dadfba3350e1128f9b0d9ef13186a03) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Faster M4 decimation for dense category lines. Within each pixel column, a value's y is now computed only when the value goes past the column's current lowest or highest value. A value between them cannot change either extreme, because y is monotone in the value. The chosen points are unchanged, bit for bit. The generated Swift and Kotlin chart engines are regenerated with the same loop.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Maps in `@pyreon/charts`, first slice: correctness and a usable interaction model.

  - **Holes.** GeoJSON inner rings (lakes, enclaves) are kept end to end and cut out of the fill and the hit test: South Africa has Lesotho cut out and a point in a lake is not in the country. The fill is one "keyhole" ring per outer ring (the holes are joined in along zero-width bridges), so every draw executor, the tween and the mirror, and both native runtimes draw it unchanged; borders stroke the outline and each hole, never the bridge. A shape without holes draws exactly as before.
  - **Speed.** Region values are read into region order once per change (a roam frame reads one array slot per region), and the projected features of a GeoJSON or registry map are memoised, so a pan or zoom frame re-projects no vertex (asserted with counters).
  - **Interaction.** Hover outlines the region (`emphasis`), `selectedMode` `'single'` / `'multiple'` keeps a selection (`onSelectionChange`) from a click or Enter / Space, and the canvas description and the accessible table name the selected regions. It is a wrapper over the shared canvas host (`withItemStates`), so no other family's bundle changes; pie, treemap and sankey can adopt it. Web-only: iOS and Android warn by name.
  - **Join and properties.** `options.idProperty` joins `values` on the feature `id` or any property; `onSelect` and the new `tooltipFormatter` receive the region's key, label, value and the feature's GeoJSON properties.
  - **`geoToSvg`** draws the same layers as the live host (points, paths, heat, pies) and accepts the value list as well as a record.

  Breaking (0.x, minor): the older duplicate overlay module is removed. `geoPointsToSvg`, `renderGeoPoints`, `renderGeoPaths`, `hitGeoPoint`, `geoPointRadii` and the types `GeoPoint`, `GeoPath`, `GeoPointsOptions`, `GeoPointsToSvgOptions` are gone; use `geoToSvg` (now with `points`, `paths`, `heat`, `pies`) and `renderGeoOverlayPoints`, `renderGeoOverlayPaths`, `hitGeoOverlayPoint`, `geoOverlayPointRadii`. Nothing in this repository used them.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Map layers for `@pyreon/charts`. `options.sphere` draws the outline of the whole sphere behind the regions and fits the box to it; `options.graticule` draws meridians and parallels. `flows` draw great-circle arcs (`flowOptions.progress` reveals each by arc length on the sphere; an arc crossing the seam is drawn as two runs, never a chord); `sizeLegend` adds a key of nested circles for sized point marks; Point, MultiPoint, LineString and MultiLineString features in a map's GeoJSON or TopoJSON become point marks and paths; `fitTo` zooms to named regions and `zoomOnClick` to a clicked one. Rings that cross the seam half a turn from the central meridian (Russia, Fiji, the Aleutians) are cut at it for Equal Earth, Natural Earth and Albers, for any central meridian, so no shape draws a chord across the map. `sphere`, `graticule` and the geometry lower to iOS and Android; `flows`, `sizeLegend`, `fitTo` and `zoomOnClick` are web-only (named warnings). A gallery for choropleth, bubble and flow maps uses `@pyreon/charts-maps`.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Map projections for `@pyreon/charts`: `equalEarth` (Šavrič, Patterson and Jenny 2018), `naturalEarth1`, `albers` (equal-area conic with `parallel1`, `parallel2`, `centerLon`, `centerLat`) and `albersUsa` (the lower 48 with Alaska and Hawaii in insets; overlays project into the right inset), alongside `equirectangular` and `mercator`. Each has a forward and an inverse (`geoProject` / `geoUnproject`: a pointer back to lon/lat), with property tests (equal-area Jacobian, round trip, monotone along a parallel, published reference values). A central meridian rotates a world projection; a shape crossing the new seam is not clipped (stated in the docs). The arithmetic is engine code shared with iOS and Android, and `options={{ projection: 'equalEarth' }}` lowers (the compiler writes the enum case).

  Also: a map's default colour ramp is the map's own, with each stop at least 3:1 against the dark page (the theme ramp's lowest stop WAS the dark page, so the lowest regions vanished), the lightest light stop at least 1.4:1 against white, and contrast rising with the value; a region with no value is hatched over the neutral fill (`options.hatchColor`) and a `visualMap` strip gets a "No data" swatch (web). Albers USA wraps longitude relative to each inset's own central meridian, so the Aleutians west of the antimeridian land in the Alaska inset instead of being thrown across the map; the composite's bounds drive the fit.

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Non-linear axes for `@pyreon/charts`: scale descriptors `sqrt()`, `symlog({ constant })` and `log()`, imported bindings accepted by `<Scale y|x>` and `<Axis y|x scale>` (a numeric `xValue` x axis takes a descriptor; `yScale="log"` stays a string for the value axis). A chart that never imports one bundles none of the scale code.

  Each scale is a view of the data: the geometry stays linear over transformed values, ticks are nice in the real values (decades with 1-2-5 minors for log, the ordinary nice values for sqrt, zero and decades either side for symlog) and labelled with them. A value a scale cannot place (log: not above zero, sqrt: below zero) is a gap, never a NaN pixel; symlog places everything (`sign(v) * log10(1 + |v|)`). The tooltip, the table and the labels keep the real values, a time axis stays linear, and the spoken description names a non-linear scale. On iOS and Android the compiler recognises the imported descriptor with its literal `constant` (a non-literal one warns by name) and builds the engine's own view (the transform and ticks are the generated engine's); the native spoken description names the scale too.

  Also fixes the nearest-point hit (tooltip, crosshair) on a numeric x axis, which found the nearest EVENLY SPACED slot instead of the nearest drawn point.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/feature`'s CRUD hooks now behave as the web does on iOS and Android, identically on both:

  - A non-2xx answer rejects with the web helper's error, `PyreonHttpMessageError`: `error.message` is the body's non-empty string `message`, else `<METHOD> <url> failed: <status>`, plus `status` and the JSON text of a truthy `errors`. Every lowered request runs through a new `.reject` / `Reject` HTTP middleware that builds it.
  - A 204 on `useCreate` / `useUpdate` resolves with no data (status `success`, `data` absent) instead of failing to decode. `PyreonMutation` gains `orEmpty` entry points (`mutate(_:orEmpty:)`, `mutateAsync(_:orEmpty:)`; Kotlin `runOrEmpty` / `runAsyncOrEmpty`) whose callbacks receive the optional value, so read the `onSuccess` data and an awaited `mutateAsync` result with `?.`.
  - A record missing a schema field decodes that field to its `initialValues` default on Swift too, as Kotlin already did; Swift's synthesized decode used to fail the whole response.

  `<error>.message` on a value typed `Error` (`q.error()?.message`, an `onError` parameter) now compiles on both targets and reads the error's message. Swift's `PyreonHttpError` reads `HTTP <status>` there, as the Kotlin twin does.

- [#4207](https://github.com/pyreon/pyreon/pull/4207) [`606d713`](https://github.com/pyreon/pyreon/commit/606d713f5265a250b078fb7481fec9c6262cca40) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A path parameter whose value is exactly `.` or `..` is now encoded as `%252E` / `%252E%252E`. `encodeURIComponent` left it intact and the URL parser (fetch, OkHttp) resolves it — and `%2E` — as a dot segment, so the request, credentials included, reached a different endpoint. Applied identically by `@pyreon/http` (new export `encodePathParam`, used by `applyPathParams` and the native compile-time literal path), the iOS/Android `PyreonURL.encodePathParam`, and lathe's generated client runtime. Every other value is unchanged.

- [#4110](https://github.com/pyreon/pyreon/pull/4110) [`52c9d4b`](https://github.com/pyreon/pyreon/commit/52c9d4bcde30760e12790f24c934083efcc575a7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Docs only: the `retry` middleware's default backoff is EQUAL jitter (a delay drawn uniformly from half to all of the exponential step), not "full jitter" as the comments, manifest and docs said. The algorithm is unchanged.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a struct field typed `Date` now decodes from the web's ISO string and encodes back to it.

  A `Date` is still its epoch milliseconds (a `Double`) in emitted logic. Before this fix, a decoded struct with a `Date` field failed the whole decode on iOS and Android when the JSON held the ISO string a server sends. `JSON.stringify` wrote the milliseconds.

  The field is now declared with an ISO-string codec:
  - Swift: the `@PyreonISODate`, `@PyreonOptionalISODate` and `@PyreonISODates` property wrappers.
  - Kotlin: `@Serializable(with = PyreonDateSerializer::class)` and its list twin.

  The codec covers a `Date` field, an optional `Date` field and a `Date[]` field. A `Date` nested deeper, for example in `Record<string, Date>`, gets a warning.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native JSON decodes now accept what the web accepts:
  - A quoted member name in a type (`'content-type': string`) is no longer dropped from the struct.
  - Android accepts `3.0` for a field typed as an integer.
  - iOS decodes and encodes `Record<number, T>` as a JSON object.

  `@pyreon/validation`'s `number()` is a Double natively, so a fraction such as `1.5` passes, as it does on the web. Only `number().int()` is an integer.

- [#4757](https://github.com/pyreon/pyreon/pull/4757) [`5496b3f`](https://github.com/pyreon/pyreon/commit/5496b3f079f3c60750b726b9bf4f8ff02ba9b606) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Emitted Swift and Kotlin compile without warnings, and an indexed read the code tests for absence no longer traps natively.

  - **Behaviour fix:** `xs[i] ?? d`, `xs[i] === undefined` and `xs[i]?.x` on an array now read bounds-checked on both targets (`xs.indices.contains(i) ? xs[i] : nil` or the new runtime helper `pyreonAt(xs, i)` on Swift, `xs.getOrNull(i)` on Kotlin), so the guard runs instead of the subscript trapping first. A NUMBER index is absent unless whole and in range (`xs[0.5]`, `xs[NaN]`, `xs[Infinity]`), as on the web. A local `const v = xs[i]` tested later becomes optional only when every use of that binding (resolved by scope) is an absence test or flow-narrowed (an early-exit guard, `if (v !== undefined)`, the matching ternary branch); `let v = xs[i]; if (v === undefined) v = d` folds to `xs[i] ?? d`; any other use keeps the plain read it compiled to before and gets a named warning.
  - `Number(n)` over a number is the documented int→double conversion: `Double(n)` / `(n).toDouble()` over an integer, the identity over a Double. Before it fell into the string lowering (`(Double(n) ?? 0)` on Swift, a compile error on Kotlin).
  - `NaN`, `Infinity` and `Number.NaN` / `POSITIVE_INFINITY` / `NEGATIVE_INFINITY` / `MAX_VALUE` / `MIN_VALUE` / `EPSILON` lower to the Double constants; they used to be emitted verbatim and failed to compile.
  - Warnings removed from every emit: an unused loop variable is bound as `_` (Swift); a `const` is no longer emitted `var` because a same-named binding elsewhere was reassigned (mutability is now resolved through block scopes); a keyword argument label is written bare (`Mark(repeat: true)`); Kotlin no longer converts a value already known to be a Double or Long (`.toDouble()` / `.toLong()`).
  - Integer arithmetic in a callback whose parameters are now typed goes through the overflow-safe helpers, as integer arithmetic elsewhere already did (`x * 2` → `pyreonMul(x, 2)` in, for example, `xs.map((x: number) => x * 2)`).
  - `x ?? null` over a non-optional `x` emits `Optional(x)` on Swift and `x` on Kotlin (a declared optional type is kept: `val m: String? = n`).
  - **Visible on iOS / Android:** number formatting follows the web where a value's type was a `Double` alias or narrowed in a ternary: `String(v === undefined ? 0 : v)`, templates and `+` concatenation print `2`, not `2.0`. Native charts change with it: generated chart-engine labels that printed `2.0`, tick labels like `10.0`, and colours like `rgba(255.0, 0.0, 0.0, 0.5)` now print `2`, `10` and `rgba(255, 0, 0, 0.5)`, exactly as the web chart does.
  - Swift: `v === undefined ? v : f(v)` where `f` returns an optional no longer turns `f`'s own `undefined` into `v`.
  - Kotlin: a top-level function passed as a value is a function reference (`::measure`).
  - Swift: a `try` whose body cannot throw drops its unreachable `catch`.
  - A warning for a tested indexed read that stays a plain subscript names the file and line, one per binding.
  - Inference: calls through a function-typed parameter or an annotated local arrow, a `let x: Double` declared without an initializer, a ternary of a struct and an object literal of that struct, annotated arrow parameters, and `Math.abs` / `min` / `max` over `Double`-alias values are now typed.
  - The generated chart engine is regenerated with all of the above (and its counting loops replaced by `Number(n)`); `PyreonChartCanvas.swift` uses the two-parameter `onChange(of:)`. The Swift runtime packages build and the generated Kotlin engine compiles with zero warnings, locked by `native-chart-engine-generated.test.ts` (kotlinc's CLI does not report unused or never-mutated variables, so the Kotlin side covers what kotlinc reports); the engine functions whose source changed run the same on the web, Swift and Kotlin (`native-chart-engine-execution-parity.test.ts`).

- [#4514](https://github.com/pyreon/pyreon/pull/4514) [`542ec9a`](https://github.com/pyreon/pyreon/commit/542ec9a6e31be64efb8a767012deff6b36b108b1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments point at the native counter, finance and router-demo examples in their new one-directory layout (`examples/native-<app>/{src,ios,android}`). No runtime change.

- [#4098](https://github.com/pyreon/pyreon/pull/4098) [`769d852`](https://github.com/pyreon/pyreon/commit/769d8524cbf4d4ac9627a039d0015a831a31151e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The early-exit null-check narrowing (`if (v === null) continue; use(v)` → Swift `guard let v else { continue }`) now applies in every statement list: loop bodies, `switch` cases, `onMount` bodies and closure bodies, not only function bodies and `if` branches. A local declared inside a nested list is now typed, and a `for … of` item carries its element type on both targets, so the guard can see that the value is optional. Kotlin binds a mutable member subject the same way inside a loop (`val tags = b.tags ?: run { continue }`).

  Also, an integer literal beside a nullable or `Double`-aliased value now emits as a Double on Kotlin: `fmt(1)` for a `Double | null` parameter emits `fmt(1.0)` (was `1L`), and `x === 0` with `x: Double` emits `x == 0.0` (was `x == 0L`). Both were kotlinc type errors.

  The generated native chart engine is regenerated with the new emit: Swift `rectCmd` binds its optional `grad`/`corners` with `guard let`, a band annotation's optional label is bound before use on both targets, a single-axis tick label prints a whole number without a trailing `.0` on Android, and a time-tick guard compares `target <= 0.0`.

  Part of [#3956](https://github.com/pyreon/pyreon/issues/3956).

- [#4296](https://github.com/pyreon/pyreon/pull/4296) [`bbac2d8`](https://github.com/pyreon/pyreon/commit/bbac2d834fe4be327ae31dfba2fa92ee3fb7d744) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: `Math.round` now gives the same result on iOS and Android, matching the web. Both targets call a new runtime function, `pyreonRound`, which uses JavaScript's rule: a tie rounds toward +Infinity, and NaN, ±Infinity and values that are already whole are returned unchanged. Before this change, Android used `java.lang.Math.round`. Its `Long` result turned NaN into 0 and capped large values at `Long.MAX_VALUE`, so `{ id: Math.round(0 / 0) + 1 }` stored 1 on Android and 0 on iOS, and `Math.round(1e300)` displayed 9223372036854775807. iOS used `floor(x + 0.5)`, which returns 1 for `Math.round(0.49999999999999994)` and gives wrong results above 2^52.

- [#4694](https://github.com/pyreon/pyreon/pull/4694) [`26a2a11`](https://github.com/pyreon/pyreon/commit/26a2a110695374f3ce00a045bc8a0d10541ad656) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A local declared inside a nested block (an `if` branch, a `try` body, a loop body, a `switch` case) is now typed for inference on iOS and Android. Before, only a nested local whose type was optional was recorded, so every type-gated lowering of such a local missed: `try { const r = rec(text); return Object.keys(r).join(',') } catch { … }` over a `Record` emitted an empty array with an "Object.keys(...) has no native equivalent" warning, where the same code at function level lowers to the record's keys.

  The generated native chart engine is regenerated with the new emit: integer counters declared inside loops now add through the overflow-checked `pyreonAdd` / `pyreonSub` like function-level ones, and divisions between locals already known to be `Double` drop their redundant `Double(…)` / `.toDouble()` casts.

- [#4532](https://github.com/pyreon/pyreon/pull/4532) [`4cf113d`](https://github.com/pyreon/pyreon/commit/4cf113d22a660b2168b4d62968647eb0517e8b5f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native number-to-text now prints exactly what the web prints. `String(x)` and `'text' + x` used a private helper that printed `1e15` as `1000000000000000.0` (iOS) / `1.0E15` (Android) and `0.000001` as `1e-06` / `1.0E-6`; template literals kept the native exponent form (`1e-07`, `1.0E-7`); and `x.toFixed(d)` rounded differently from the web (`(2.5).toFixed(0)` was `"2"` on iOS, `(1.005).toFixed(2)` was `"1.01"` on Android). All three now go through the runtimes' `pyreonNumberString` (ECMAScript `Number::toString`) and the new `pyreonToFixed` (the web's rounding of the exact value). A whole literal at or past 1e21 (`1e21 + x`) no longer emits the invalid `1e+21.0`.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - An optional value turned into text now reads as it does on the web. `` `Picked: ${xs.find(p)}` `` printed `Picked: Optional(2)` on iOS and, when absent, `nil` (iOS) / `null` (Android) where the web prints `undefined`; the same for optional fields, `.at`, `.findLast`, `map.get`, `?.` chains, `'text' + x` and `String(x)`. These positions now go through the runtimes' new `pyreonOptionalText(value, absent)`, which spells the absent value as the TypeScript type names it (`undefined` or `null`). The Swift typecheck gates also reject any emitted interpolation of an optional (swiftc's "debug description for an optional value" warning), so a position the emitters miss fails validation instead of shipping.

- [#4604](https://github.com/pyreon/pyreon/pull/4604) [`5556eb8`](https://github.com/pyreon/pyreon/commit/5556eb8612bfea2023320e382dc823ca19d41431) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native: a `Record` lists its keys in the web's own-property order, and a decoded JSON object keeps the web's rule for a repeated key.

  - `Object.keys(record)`, `Object.values(record)` and `JSON.stringify(record)` list array-index keys (`"0"`, `"7"`, `"42"`) first in ascending order, then the other keys in insertion order. This now holds on iOS and Android for a literal, an assignment or a decode. A `Map` keeps plain insertion order.
  - On iOS, a repeated key in decoded JSON keeps its last value at its first position, as `JSON.parse` does. Before, iOS kept the first value. This applies to records and to struct fields.
  - On iOS, `useStream` payloads and `@PyreonAppStorage` / `PyreonStorage` values now decode in document order instead of hash order. Storage now writes the web's `JSON.stringify` bytes.
  - On Swift, `const r: Record<…> = {}; r[k] = v` now compiles. The local is declared `var`.

- [#4759](https://github.com/pyreon/pyreon/pull/4759) [`9af132f`](https://github.com/pyreon/pyreon/commit/9af132f8857e83035d2ffb497b4fa06a3949dd2a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin runtime and router verify scripts find the JDK `kotlinc` runs on instead of a bare `java`. `resolveJava()` (`runtime-kotlin/scripts/java-runtime.ts`) tries `JAVACMD` / `JAVA_HOME`, `java` on PATH, then the JVM `kotlinc` itself runs on. On a Mac where `java` on PATH is the system stub, `bun install` no longer reports "smoke SKIPPED, no working JDK" for the Kotlin runtime and router packages, and the compiler's Kotlin execution specs no longer crash; the skip message, when no JDK exists at all, says how to install one.

- [#4107](https://github.com/pyreon/pyreon/pull/4107) [`a9fe968`](https://github.com/pyreon/pyreon/commit/a9fe9688c142e1652513a74b293555d8ae40c1ac) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Four iOS/Android emit fixes, each of which shipped code that did not compile, or that crashed on one platform only, with no warning:

  - **A zero-argument helper called from another helper keeps its call.** `function label() { return 'L' + String(k()) }` emitted `String(k)` — the bare function reference — on both targets, because module scope did not treat the file's own helpers as callable. Calls from a component body were unaffected.
  - **`substring` behaves like JavaScript.** Kotlin's own `String.substring` throws for a bound past the end, a negative bound or `start > end`, where JavaScript clamps and swaps — so the everyday `title.substring(0, 10)` on a shorter title crashed an Android app. On iOS a negative or variable bound trapped or did not compile. Both now go through a new runtime helper, `pyreonSubstring`. This also fixes the generated chart engine's date formatter on Android, which read `pattern.substring(i, i + 4)` and threw `StringIndexOutOfBoundsException` near the end of every date pattern.
  - **A fractional `slice` bound compiles on iOS.** `xs.slice(0, xs.length / 2)` passed a `Double` where `pyreonSlice` takes `Int`. It now converts through `pyreonSliceIndex`, which truncates like JavaScript and reads NaN as 0 (a bare `Int(x)` would trap).
  - **A `throw` inside an array callback propagates on iOS.** `xs.map(s => { if (!s) throw new Error('bad'); … })` inside a helper became `fatalError` on iOS while the web and Android propagate it to the caller's `try`/`catch`. A callback of `map` / `filter` / `forEach` / `find` / `findIndex` / `some` / `every` / `reduce` / `flatMap` now keeps the enclosing throw context (Swift's own versions are `rethrows`), and the call is marked `try`.

  The component-body destructuring warning also stopped claiming that nesting, holes and a trailing array rest do not lower (they have since [#4085](https://github.com/pyreon/pyreon/issues/4085)); it now names what still does not: a default value, an object rest and a computed key. The real-SDK Swift typecheck links `PyreonIntl.swift` for emits that use `Intl` formatting, which it previously could not type-check at all.

- [#4111](https://github.com/pyreon/pyreon/pull/4111) [`d47fa5a`](https://github.com/pyreon/pyreon/commit/d47fa5a2ff23761f04a7f81a97bdf677ed55b9fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Native schema parsing now returns each library's own web result shape.** This CHANGES the fields native code reads — read it before upgrading an app that validates on iOS/Android.

  The native lowering gave both schema libraries zod's shapes, which neither of them has:

  - `@pyreon/validate` — on the web `s.object(…).parse(x)` and `.safeParse(x)` are the SAME method: both return `{ ok: true, value } | { ok: false, issues }` and neither throws. Natively `.safeParse` returned zod's `{ success, data }` (since 0.53.0) and `.parse` THREW. Both now return `{ ok, value, issues }` (an issue's `path` an array of keys), never throwing.
  - `@pyreon/validation` — an adapter (`zodSchema(…)`, `valibotSchema(…)`, `arktypeSchema(…)`) is `{ _infer, validator, parse }`; its `parse` returns `{ ok, value } | { ok: false, issues }` (an issue's `path` a dot-string) and never throws, and it has NO `safeParse`. Natively `adapter.safeParse` returned `{ success, data }` and `adapter.parse` threw. `adapter.parse` now returns the adapter's own result (inline `zodSchema(z.object({ … })).parse(x)` lowers too), and `adapter.safeParse` is declined with a warning that names the fix — on the web it is `undefined`.

  - `@pyreon/feature` — `Todo.schema` is the schema the author passed, but every `<ns>.object({ … })` feature schema was treated as zod. An `s.object` feature schema's `.safeParse` / `.parse` now return `{ ok, value, issues }`; a valibot `v.object` schema (which has no `.safeParse` method on the web) is reported by name instead of lowering to one; a zod schema keeps `{ success, data }`. The false "`s` has NO native lowering" warning on a `@pyreon/validate` feature schema is gone.

  So code that compiled for native against the old shapes did not work on the web, and code written for the web did not compile for native. Shared source should read `r.ok` / `r.value` / `r.issues`. If you wrote `.success` / `.data` (validate) or wrapped `.parse` in `try`/`catch` for native, switch to `const r = X.parse(input); if (r.ok) use(r.value)`.

  Two honest limits remain: a native parse stops at the first failing field, so `issues` has at most one entry; and the issue `message` is the platform's own text (`Field 'sku' violated constraint 'min length 1'`), not the web validator's, so branch on `ok` and read `path`. A RAW zod/valibot schema (`z.object(…)` with no adapter) does not lower and keeps its library's own `parse` (throws) / `safeParse` (`{ success, data, error }`) on the web.

  The manifests and docs that described the old `{ success, data }` / throwing behaviour are corrected.

- [#4047](https://github.com/pyreon/pyreon/pull/4047) [`6e1a7be`](https://github.com/pyreon/pyreon/commit/6e1a7be711eb7858ad5612df5c0062a2a427c194) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `slice` with a bound held in a variable now behaves like JavaScript on iOS and Android, instead of crashing when the value is negative.

  Literal bounds still lower to the platform's own operations (`slice(-2)` → `suffix(2)` / `takeLast(2)`), because the sign is known at compile time. A variable bound took the same path, and `dropFirst` / `suffix` / `drop` / `takeLast` trap or throw on a negative count, while JavaScript reads a negative bound as counting from the end. `slice(n, -m)` did not lower at all. Any bound whose sign isn't known at compile time now goes through a new runtime helper, `pyreonSlice`, which has JavaScript's exact semantics: negative bounds count from the end, bounds clamp, and start ≥ end is empty.

- [#4547](https://github.com/pyreon/pyreon/pull/4547) [`a4ff7c3`](https://github.com/pyreon/pyreon/commit/a4ff7c318127f246599fcc9541163b8a9990ac14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native `str.split('')` splits into UTF-16 code units, as on the web. Before, iOS returned the whole string as one element, and Android added an empty string at each end. `[...str]` and `Array.from(str)` now give code points on both targets: Android had counted UTF-16 units and iOS grapheme clusters.

- [#4519](https://github.com/pyreon/pyreon/pull/4519) [`5fdb9c7`](https://github.com/pyreon/pyreon/commit/5fdb9c726905b8b20907a03b5c41fe5b144add14) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Comments name the one-folder TodoMVC and Tasks example apps (`examples/native-todomvc/`, `examples/native-tasks/`). No behaviour change.

- [#4563](https://github.com/pyreon/pyreon/pull/4563) [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package now declares its tier in `package.json`: `"pyreon": { "stability": "stable" | "experimental", "experimentalSubpaths"?: [...] }`. From 1.0 the semver promise covers Stable packages only; Experimental packages, and the experimental subpaths of Stable packages (every `./native-plugin`, `@pyreon/core/plain`, `@pyreon/compiler/audits` and `/plain`, `@pyreon/charts/engine`, and the `./webview` subpaths of code, flow and rich-text), may break in a minor release. Each README opens with a status line generated from the field. The policy, including the compiler-helper ABI rule and deprecations, is at https://pyreon.dev/docs/stability-and-direction.

  The `@pyreon/http` and `@pyreon/loom` READMEs no longer claim the packages are unpublished.

  **Breaking (`@pyreon/meta`):** the barrel no longer re-exports `@pyreon/document-primitives` (the `Doc*` components, `createDocumentExport`, `documentTheme`, `extractDocNode`, `DocumentPreview`) or `@pyreon/connector-document` (`extractDocumentTree`, `resolveStyles`), because both are Experimental and meta is Stable. Upgrade: install those packages and import from them directly.

  The ui-core, unistyle, rocketstyle, coolgrid and elements manifests no longer claim that the low-level `Provider` logs a dev warning; it has not warned for some time.

- [#4105](https://github.com/pyreon/pyreon/pull/4105) [`28ec100`](https://github.com/pyreon/pyreon/commit/28ec10036dbbbd192b65c5503921d6e7fd1c5ccc) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Fix four web↔native parity and accessibility gaps in the new primitives.

  - `<Tabs>`: when `value` names no tab, the first tab is now tabbable. Before, every tab had `tabindex="-1"` and the tab bar could not be reached by keyboard.
  - `<CanvasText>`: its web `<svg>` layer is no longer `aria-hidden`. Screen readers now read canvas text on the web, as VoiceOver and TalkBack already do natively. Shape layers stay decorative.
  - iOS `<Field kind="date" | "time" | "datetime">`: an unpadded or short value (`"2026-2-3"`, `"26-02-03"`, `"9:30"`) now counts as "no value". `DateFormatter` accepted these even with `isLenient = false`, so iOS showed a date where the web and Android show an empty field.
  - Android `<Select>`: choosing the option that is already selected no longer calls `onChange`. A web `<select>` fires no `change` event in that case.

## 0.53.0

### Patch Changes

- [#3838](https://github.com/pyreon/pyreon/pull/3838) [`c253ae2`](https://github.com/pyreon/pyreon/commit/c253ae23978b06904768d171f3eb7e2b7114e273) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The `@pyreon/charts` native plugin moves out of `@pyreon/native-compiler` into `@pyreon/charts` itself (`@pyreon/charts/native-plugin`), and the compiler no longer depends on `@pyreon/charts`. Emitted Swift and Kotlin are byte-identical for every golden entry (394, none updated).

  `@pyreon/native-compiler` gains what a package-owned plugin of that size needs: a published plugin-author entry `@pyreon/native-compiler/plugin-api` (the IR types, the `EmitContext` / `ParseContext` facades, `forEachExpr`, `substituteIdentifier` and the pure spelling helpers — a plugin imports nothing else from the compiler); `CompilerPlugin.scopes` (compile-time colour-scope providers: the core keeps the `<PyreonUI mode>` / `<ColorModeProvider mode>` plumbing, the plugin supplies the scope value and may declare a scope-only element such as `<ChartThemeProvider>`); and `CompilerPlugin.stubs` + `ValidateOptions.augment` on `validateSwiftWithStubs` / `validateSwiftFilesWithStubs` / `validateKotlin` / `validateKotlinFiles` (the chart engine's type-gate stubs now come from the plugin). `pyreon-native plugins` lists the colour-scope providers.

  `@pyreon/charts` ships the plugin (manifest `pyreon.native.plugin`, optional peer on `@pyreon/native-compiler`), so `pyreon-native build|check` loads it when a source file imports the package. Behaviour change: a bare `transform()` / `createCompiler()` call with no discovery no longer lowers `@pyreon/charts` hosts, and `--no-plugins` turns them off — load `@pyreon/charts/native-plugin` yourself in that case. The engine generator moved with the registry it writes (`bun packages/fundamentals/charts/scripts/gen-native-engine.ts`); the generated runtime engine files only change their header comment.

  `@pyreon/native-cli`: plugin discovery now defaults the app to the package containing `--source` (not the working directory), so a monorepo example built from the repo root finds the libraries ITS package declares; and the source entry (`bun …/cli.ts build`, what the repo's example build scripts run) now goes through `mainWithPlugins` like the shipped bin, instead of the plugin-less `main` — which would have compiled every plugin-owned library as if it had no native lowering.

- [#3862](https://github.com/pyreon/pyreon/pull/3862) [`2edea31`](https://github.com/pyreon/pyreon/commit/2edea31efd113364eebbd8fcc3150d730acd44a0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Require working native tools before accepting cached smoke results in strict validation. Keep compile-only results separate from executed tests, preserve skipped-smoke diagnostics, discard legacy records that could have hidden an unrun test, and invalidate executed-smoke verdicts when the Java runtime changes independently of the compiler JDK.

## 0.52.0

### Minor Changes

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine's value and category axes draw split areas (`ChartSpec.ySplitArea`: bands between the ticks, the colours cycled from the axis start, one per category on a category axis), and a value axis draws minor ticks and minor split lines, each interval cut into a set number of pieces. Series labels take a rotation (about the anchor, with the offset turned with it, as zrender does), an offset, `align` and `verticalAlign`. All of it crosses to iOS and Android through the generated engine.

  The native chart spec printer wrote every array field as numbers, which turned a colour list into `[NaN, NaN]`. It now keeps strings.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Charts: a horizontal bar chart (a category y axis over a value x axis) now lays out as ECharts does — it previously drew nothing, on web and native — including split areas and minor lines on the value axis. A scrolling legend clips the entry the window cuts instead of dropping it, pages vertically, and honours `pageButtonPosition: 'start'`; the draw list gains `clip` / `unclip` commands, executed by the canvas, SVG, SwiftUI and Compose painters. Rich and multi-line labels now rotate as one block, with ECharts' line height.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Charts look right out of the box:

  - **Legend and colour by label** (web and native). Marks sharing a label share one legend entry, which toggles all of them, and one palette colour, as ECharts treats a series name. An area under a line, both labelled Revenue, no longer shows two Revenue swatches in two colours.
  - **Area marks** fill translucent (0.3) by default instead of opaque; the new `areaOpacity` mark option sets it.
  - **Charts follow the page's declared scheme.** They read the CSS `color-scheme` on `<html>` when it names one, else the OS preference, so a site with its own theme toggle gets matching charts.
  - **Dark gauges.** Under a non-default theme a gauge takes the theme's text and label colours instead of ECharts' light-theme greys.
  - **Candlesticks.** A candlestick's x labels thin and slant to what fits instead of overlapping, and its zoom's opening window is applied.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bar labels sit and colour themselves as ECharts does. They sit inside the bar by default, and take a position (`top`, `bottom`, `left`, `right`, `inside*` and the inside corners) and a distance. An unstyled label takes zrender's automatic fill: light text haloed in the bar's colour inside it, dark text haloed in the background outside. The halo colour and width can be set. Text draw commands gain an optional halo (`stroke` and `strokeWidth`), painted by the web canvas, the SVG export and both native canvases.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine's default tooltip rows show what ECharts shows: a header and, per value, a round colour swatch, the name, and the value in bold at the right, comma-grouped (`2,500`) unless a `valueFormatter` shapes it. The box is edged in the series colour for an item tooltip. A pie's family tooltip no longer appends a `(100%)` share.

  The rows are built by the new engine `renderTooltipRows` / `pieTipRowsWith`, so iOS and Android draw the same rows.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Linear gradients — `gradient` on a bar-family or `area` mark (ECharts' `LinearGradient` item and area style), the second command of DrawCmd v2. You give the stops and a direction; the engine resolves the two points against the PLOT box, so one ramp spans the chart instead of repeating inside every bar, and the same mark reads correctly at any size. The web canvas builds a `CanvasGradient`, the SSR SVG emits a `<linearGradient>` in `<defs>` with `gradientUnits="userSpaceOnUse"` and references it by id, SwiftUI fills with a `.linearGradient` shading and Compose with a `Brush.linearGradient` — all from the same `ChartGradient` in the draw list. Every gradient-bearing command still carries its solid `fill`, so a backend that cannot paint one, or a caller serializing commands without a `<defs>` to put them in, falls back to the colour rather than to nothing.

- [#3416](https://github.com/pyreon/pyreon/pull/3416) [`81e52fb`](https://github.com/pyreon/pyreon/commit/81e52fb2c2c92596497f741cedb2398b426e2df7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Legend PLACEMENT crosses to native — `legendPosition` lowers, and an 8px divergence closes

  `chrome.ts` already crossed what a legend LISTS and what a tap SAYS. Where the
  legend GOES stayed in the web host as a four-branch block, so the native
  emitters drew every legend at the top and warned that `legendPosition` does not
  lower — and the one placement both targets did implement disagreed anyway: the
  emit drew the legend at `x: 0` across the full width while the web host inset it
  by 8 on each side and pushed the plot 8 further down.

  `placeLegend(entries, area, position, opts, measure)` in the crossing
  `legend.ts` is now the single implementation. The web host calls it, both
  emitters call it, and `legendPosition` (`top` / `bottom` / `left` / `right`)
  lowers on every host that draws its chrome through the shared seam — a side
  legend narrows and indents the plot on a phone exactly as in a browser, with the
  tap offset folded into the chrome's own `tapX` so no host can forget it.

  The four hosts whose engines draw their own frame (Gauge, Candlestick, Heatmap,
  Boxplot) do not read the prop and still say so. `legendColumnWidth` moved from
  the web host into `legend.ts` with it, and the runtime gained
  `pyreonShiftCmdsXY` for the two-axis offset a side legend needs.

  Separately, every unlowered `<PlotChart>` prop now says WHY. Sixteen of the
  nineteen warned with only their name — a status, not a reason — against this
  repo's own standard, which `<MapChart>`'s decline had a spec for and nothing
  held the rest to. The reasons divide deliberately into two kinds: a prop whose
  MECHANISM is the web platform (a DOM element, a hover, a download) and one that
  is EMIT WORK, so a reader can tell a wall from a backlog item.

  `<PlotChart>` carried its OWN copy of the four branches — a THIRD
  implementation — and the copies had already drifted: a top legend sat at
  `x: 0` there and `x: 8` in the family hosts, and a bottom one reserved
  `height + 4` against `height + 8`. Neither difference was reported by anything.
  It now calls `placeLegend` too, so the plot host, the sixteen family hosts and
  both native emitters share one placement.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native charts now expose their data to screen readers, not just a one-sentence description.

  - **iOS:** the plot host carries an `AXChartDescriptor` (`.accessibilityChartDescriptor(PyreonChartDescriptor(input))`), so VoiceOver offers the Audio Graph and its per-point data explorer.
  - **Android:** `PyreonChartPoints` places one TalkBack node per visible category over its column, labelled with the web table's row ("art, Score 91"). The nodes take no pointer input, so taps still reach the canvas. A zoomed chart labels its visible rows from the full data. Decimated and continuous-x charts keep the description alone.

  Both are built from the same `A11yInput` as the description and the web's hidden table.

- [#3376](https://github.com/pyreon/pyreon/pull/3376) [`9f271ae`](https://github.com/pyreon/pyreon/commit/9f271aeb2c28c58a04d443c945d30c8114a355ff) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every native chart canvas is now NAMED, and the plot host is DESCRIBED from its own data.

  A canvas is one opaque node to a screen reader. The web hosts have always answered that with the engine's `describeChart` sentence as the `aria-label` plus an offscreen table; natively only a `title` was ever applied — so an untitled chart was a blank rectangle to VoiceOver and TalkBack, and a titled one said its title and nothing about its data.

  - `a11y.ts` crosses with the engine (`ENGINE_FILES`), so `describeChart` / `chartTable` are generated into `PyreonChartEngine.swift` / `.kt` and both targets read the SAME sentence the web does. Its two subscript reads are bounds-checked for the native subset (a Swift subscript is never optional), which also fixes a real web edge: a series longer than the categories, or shorter than its siblings, now renders an empty cell instead of reading past the end.
  - Both emitters apply the label in the web host's order of precedence: an explicit `accessibilityLabel`, else the data description (the plot host, built from the series and categories the canvas painted and through the chart's own `format`), else `title`, else the family word (`chartDefaultLabel`: `PieChart` → "Pie chart", `PlotChart` → "Chart"). The description is emitted INSIDE the scope holding the hoisted series, which is the only place those bindings exist.
  - Device-asserted on both platforms: the tasks showcase's bar chart is queried for its label / content description and must carry the title, the series and the category count.

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Native chrome parity for the family hosts.** `showTitle` / `subtitle`, `showLegend` and `tooltip` now lower on every generic and accessor host (treemap, sunburst, tree, river, sankey, graph, gantt, polar, calendar, funnel, pie) on both native targets — not only on the plot host. The legend's entries and the tooltip's lines come from ONE crossing module, `chrome.ts` (`treemapLegend`, `sankeyTip`, `pieTip`, … plus `renderTooltip`, which draws the box into the draw list), and the web canvas host now calls the same functions, so what a legend lists and what a tap says agree by construction. On native a tap shows the tooltip and a tap on nothing dismisses it; a host with a tap lays out ONCE (the paint and the hit used to compute the layout twice). `animate` is the one chrome prop still named as unlowered.

  PMTC: an annotated local (`const e: LegendEntry = { … }`) steers its object literal to the named struct — the field set alone picked a same-shaped sibling (`Slice` for a `TooltipRow`) or, with an optional field omitted, no struct at all (a tuple); `readonly T[]` / `ReadonlyArray<T>` lower like `T[]`; `keyof` / `unique` warn by name.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Calendar geometry joins the generated native chart engine. `layoutCalendar` / `renderCalendar` / `calendarDomain` / `hitCalendarIndex` are rewritten Date-free (proleptic-Gregorian civil arithmetic in exact Doubles: `daysFromCivil`, `civilFromDays`, `weekdayOfDays`, `parseIsoDays`, `formatIsoDays` — all new exports) and bundled into `PyreonChartEngine.swift` / `.kt`. BREAKING for direct engine callers: `calendarDomain` and `renderCalendar` take a `CalendarValue[]` (`{ date, value }`) instead of a record — wrap a record with the new `calendarValues(record)`; `calendarDomain` returns a `Domain` (`{ min, max }`) and `CalendarOptions.domain` is a `Domain`, not a tuple; `CalendarLayout` gains `startDay` / `days`. `parseIsoDate` / `formatIsoDate` (epoch ms) and the nullable `hitCalendar` move to `engine/calendar-web.ts`, `calendarToSvg` to `family-svg.ts` — the `@pyreon/charts/plot` re-exports and `<CalendarChart values={record}>` are unchanged.

- [#3216](https://github.com/pyreon/pyreon/pull/3216) [`e669817`](https://github.com/pyreon/pyreon/commit/e6698175ffe21651057be52086b2706177e854d0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The candlestick and heatmap geometry join the generated native chart engine (`PyreonChartEngine.swift` / `.kt`): `ohlcExtent`, `renderCandles`, `buildHeatGrid`, `colorRamp`, `HEAT_RAMP` and `renderHeat` now lower with zero transform warnings and compile on both toolchains. Two engine-side idioms made it possible with no behavior change on web: `renderCandles` takes an OPTIONAL options object (an empty-object-literal default has no native lowering) and `buildHeatGrid` keys its aggregation map by an INDEX into the cells array (a Map with a struct value has no native lowering).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The funnel family's geometry (`layoutFunnel` / `renderFunnel` / `hitFunnel`) joins the generated native chart engine — one TypeScript source, compiled by PMTC into `PyreonChartEngine.swift` / `.kt`, so a funnel lays out identically on iOS and Android. `funnelToSvg` moved to `family-svg.ts` (still exported from `@pyreon/charts/plot`).

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Gantt geometry joins the generated native chart engine, built on the calendar family's Date-free civil arithmetic. BREAKING (pre-1.0, clean API): time is DAYS since 1970-01-01 everywhere — `GanttTask.start` / `end` and `GanttOptions.today` are ISO `YYYY-MM-DD` strings only (epoch-ms values and the `Date.parse` fallback are gone; convert with `formatIsoDate`), `GanttOptions.domain` is a `GanttRange` (`{ start, end }`, ISO) instead of a tuple, `GanttLayout.domain` is a `Domain` (`{ min, max }` in days), `GanttRow.startMs` / `endMs` become `startDay` / `endDay`, `GanttRow.label` is the name string with `labelAt` beside it, and `GanttLayout.today` becomes `hasToday` + `todayX`. `ganttTicks` takes and returns days (`GanttTick[]`, `x` filled by the layout). The engine answers hits as an index (`hitGanttIndex`); the nullable `hitGantt` lives in `engine/gantt-web.ts` and `ganttToSvg` in `family-svg.ts` — the `@pyreon/charts/plot` re-exports and `<GanttChart>` are unchanged.

- [#3173](https://github.com/pyreon/pyreon/pull/3173) [`6c32d06`](https://github.com/pyreon/pyreon/commit/6c32d06f66afbb7fd50613e757c0b7c8dcaff957) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart engine crosses to native as GENERATED runtime source: `gen-chart-engine.ts` compiles the ten `@pyreon/charts` engine modules through the real PMTC transform (zero warnings is a hard precondition — a warning is a silently-gutted function) into committed `PyreonChartEngine.swift` / `PyreonChartEngine.kt`, with the draw-list types renamed to the canvas-owned `PyreonChartPt`/`PyreonChartRect`/`PyreonDrawCmd`. The Swift emit is publicized (explicit public memberwise inits — SPM module boundary), and `PyreonDrawCmd` gains a full defaulted-parameter init in the synthesized field order so the emitted named-subset constructions compile. Drift-locked: `native-chart-engine-generated.test.ts` regenerates, asserts byte-equality, and compiles both targets against the verbatim canvas types.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Graph geometry joins the generated native chart engine. `layoutGraph` / `renderGraph` are rewritten in the PMTC subset and bundled into `PyreonChartEngine.swift` / `.kt`. The force layout's PRNG is now a Park–Miller LCG in exact Double arithmetic (`graphNextSeed`, exported) instead of mulberry32 — still deterministic per `seed`, but a given seed produces a DIFFERENT arrangement than before. The engine answers hits as an INDEX (`hitGraphIndex`, -1 for none); the web-facing nullable `hitGraph` lives in `graph-hit.ts` and `graphToSvg` moves to `family-svg.ts` (`@pyreon/charts/plot` re-exports are unchanged). `renderGraph` no longer takes a measurer. `GraphLayoutLink` gains `index` (position among the kept links) and `GraphLayout` gains `mode` (the layout that ran) — additive, and what keeps the crossed structs distinct from sankey's.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Heatmap and candlestick geometry join the generated native chart engine. `buildHeatGrid` / `renderHeat` / `hitHeatCell` and `ohlcExtent` / `renderCandles` / `hitCandle` are bundled into `PyreonChartEngine.swift` / `.kt`. The colour ramp is now a plain function, `rampColor(stops, t)` (new export); `HeatmapOptions.ramp` (a closure) is REPLACED by `stops?: string[]` (default `HEAT_RAMP`), and the closure factory `colorRamp(stops)` moves to `engine/heat-ramp.ts` (still exported from `@pyreon/charts/plot`, built on `rampColor`). `renderCandles`' options parameter is optional instead of defaulting to `{}`; `hitCandle` is now exported from `/plot`.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Parallel coordinates join the generated native chart engine — the last chart family to cross. BREAKING (pre-1.0, clean API): the engine takes NUMERIC rows (`Double[][]`; a category as its index in the axis's `categories`, a gap as `NaN`) — the web `ParallelRow` (`(number | string | null)[]`) is converted with the new `parallelRows(axes, rows)` (`<ParallelChart>` and `parallelToSvg` do this for you); `ParallelAxis.domain` and `ParallelLayoutAxis.domain` are `Domain` structs; the per-axis `place` closure is the function `parallelPlace(axis, value)` → `{ ok, y }`; `ParallelLine.points` is `Pt[]` with a parallel `present: boolean[]` (a gap is an absent point, not `null`) and `lineRuns(points, present)` matches; `ParallelOptions.lineColor` is a string only, with the per-row callback expressed as `lineColors: string[]` (`parallelLineColors(rows, fn)`, or `<ParallelChart rowColor={fn}>`). `hitParallelIndex` is the engine's hit; the nullable `hitParallel`, `parallelRows`, `parallelLineColors` and `lineRuns` live in `engine/parallel-web.ts`; `parallelToSvg` in `family-svg.ts`. The `@pyreon/charts/plot` re-exports are unchanged.

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Polar geometry (`layoutPolar` / `renderPolar` / `hitPolarIndex` / `polarTicks`) joins the generated native chart engine. The engine's hit answers indices (`PolarHitIndex`); the web-facing `hitPolar` + `PolarHit` union live in `polar-hit.ts`; `PolarLayout.lines` / `categoryLabels` / `ticks` are the named `PolarLine` / `PolarCategoryLabel` / `PolarTick`; `renderPolar` drops its unused measurer; `polarToSvg` moved to `family-svg.ts` (all still exported from `@pyreon/charts/plot`).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Sankey geometry joins the generated native chart engine. `layoutSankey` / `renderSankey` / `ribbonPoints` are rewritten in the PMTC subset (name lookups are scans, the relaxation stack/resolve steps are inlined, comparator sorts are insertion sorts, no `Infinity`) and bundled into `PyreonChartEngine.swift` / `.kt`. The engine answers hits as INDICES (`hitSankeyIndex` → `{ node, link }`); the web-facing `hitSankey` union lives in `sankey-hit.ts` and `sankeyToSvg` moves to `family-svg.ts` (`@pyreon/charts/plot` re-exports are unchanged). `renderSankey` no longer takes a measurer (labels do not need one).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Tree and theme-river geometry (`layoutTree` / `renderTree` / `hitTree` / `linkPoints`, `layoutRiver` / `renderRiver` / `hitRiver` / `smoothPoints` / `layerPolygon`) join the generated native chart engine. `TreeLink` carries the entered node's `depth`; `RiverLayout.ticks` is a named `RiverTick`; `renderTree` drops its unused measurer parameter; `treeToSvg` / `riverToSvg` moved to `family-svg.ts` (still exported from `@pyreon/charts/plot`).

- [#3290](https://github.com/pyreon/pyreon/pull/3290) [`61fea37`](https://github.com/pyreon/pyreon/commit/61fea37ff48712bad92baa5a0ff4deaa6afad1db) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Treemap and sunburst geometry (`layoutTreemap` / `renderTreemap` / `hitTreemap`, `layoutSunburst` / `renderSunburst` / `hitSunburst`, `nodeValue`, `treeDepth`, `tintHex`) join the generated native chart engine — squarify and the radial partition run from one TypeScript source on iOS and Android. `treemapToSvg` / `sunburstToSvg` moved to `family-svg.ts` (still exported from `@pyreon/charts/plot`).

- [#3345](https://github.com/pyreon/pyreon/pull/3345) [`50a5cea`](https://github.com/pyreon/pyreon/commit/50a5cea0e2594a6335dd1fd2324e65ed756a137c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The entrance animation crosses. On the web, `animate` was wired on `<PlotChart>` only: the fourteen canvas-host families (treemap, sunburst, tree, river, sankey, graph, gantt, polar, calendar, parallel, funnel, map, boxplot, heatmap) took the prop and never passed the tween's progress to their engine, so they painted fully formed. Each now declares `animates` and hands `progress` to its render (`renderHeatChart` takes it as an optional trailing argument). Natively, both emitters render every host whose engine takes a `progress` — the same set — inside a new `PyreonChartEntrance` runtime view (SwiftUI `TimelineView`, paused once the tween ends; a Compose `Animatable`), which hands the cubic ease-out progress into `ChartSpec.progress`, into a copy of the host's `XOptions`, or as the heatmap wrapper's argument, over `theme.enterMs`; Reduce Motion on iOS and a zero animator scale on Android render at once, like `prefers-reduced-motion`. `animate={false}` emits the host exactly as before. An engine with no entrance (Pie, Radar, Candlestick, Gauge) now names `animate` as inert on every target instead of "not lowered on native".

  Two fixes the copy exposed: an inline options literal (`tree={{ symbolSize: 8 }}`) lowered to a synthesized `__Obj0` that swiftc rejected against `TreeOptions` — it is steered to the engine struct now — and a non-nil options value was read with optional chaining in the tooltip and hit paths, an error on a non-optional in Swift.

- [#3167](https://github.com/pyreon/pyreon/pull/3167) [`73719ca`](https://github.com/pyreon/pyreon/commit/73719ca3190345da6d54c86e55233be599e9baa3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Chart Canvas executors: `PyreonChartCanvas` (SwiftUI `Canvas` / Compose `Canvas`) walks the chart engine's flat `PyreonDrawCmd` draw list — the native twins of the web canvas renderer, with identical dispatch (rect/line/polyline/polygon/circle/text), the same text-anchor semantics, and a shared color-string parser (`#rgb`, `#rrggbb`, `rgb()`, `rgba()`; an unknown color paints transparent rather than throwing). The RUNTIME owns the `PyreonChartPt`/`PyreonChartRect`/`PyreonDrawCmd` contract — the generated chart-engine geometry (gen-native-chart-engine, follow-up) references these types rather than re-declaring them, so concatenation can never collide.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The candlestick and heatmap frames move into the engine — `candlestickFrame` / `renderCandlestickChart` / `hitCandlestickChart` and `heatGridFrom` / `heatPlotFor` / `renderHeatChart` / `hitHeatChart` (exported from `@pyreon/charts/plot`) — so the web hosts and the native canvas paint the SAME command list; both modules cross into the generated native engine. The native runtimes gain `pyreonChartMeasure` (UIKit / `Paint` text width in engine units), the measurer a laid-out frame needs. `<CandlestickChart>`, `<HeatmapChart>` and `<RadarChart>` lower to native (accessor bodies inlined; a `theme` override, a cell-shaped heatmap `onSelect` and `showLegend` warn by name).

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot` family hosts lower to native. `<SankeyChart>`, `<GraphChart>`, `<TreemapChart>`, `<SunburstChart>`, `<TreeChart>`, `<RiverChart>`, `<GanttChart>` and `<PolarChart>` — the hosts whose props are plain data — now emit `PyreonChartCanvas` over the generated engine (`renderX(layoutX(...))` with the web host's own box arithmetic), sized by a `GeometryReader` / `BoxWithConstraints` or by `width` / `height`, with `title` as the accessibility label and `data-testid` as the identifier. The accessor-prop hosts (`PlotChart`, `PieChart`, `GaugeChart`, `RadarChart`, `FunnelChart`, `HeatmapChart`, `CandlestickChart`), `CalendarChart` (a record) and `ParallelChart` (mixed rows) warn BY NAME on native instead of naming a view that does not exist. Importing from `@pyreon/charts/plot` no longer raises the package's web-only warning. The Swift/Kotlin stub typecheck links the REAL generated engine when a chart host is present. `PyreonChartCanvas.kt` scales its draw list by the display density so the engine's units read as dp, matching CSS px on the web and points on iOS. README: the native-geometry section names the lowered hosts.

- [#3403](https://github.com/pyreon/pyreon/pull/3403) [`d4e3a2f`](https://github.com/pyreon/pyreon/commit/d4e3a2ff77159bdfffb386313c4a7854fd07f7dd) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `sma`, `ema` and `trend` lower to iOS and Android

  The indicator arithmetic moves to `indicator-values.ts`, which joins
  `ENGINE_FILES`, so `smaValues` / `emaValues` / `stdevValues` / `trendValues`
  cross to Swift and Kotlin. The emitters then recognise the marks the way they
  already recognise `bubble` → `bubbleRadii`: map the rows, hand them to the
  named engine function.

  The generic mark constructors stay web-only — PMTC cannot represent a type
  parameter, and the generator refuses an emit with warnings, so one generic
  function in the file would take the whole thing with it. That is why the split
  exists, and it mirrors `boxplot.ts` / `boxplot-chart.ts`.

  `bollinger` lowers too. It returns an ARRAY of marks, so it arrives as a
  spread element rather than a call, and the emitters expand it into the two
  Series it names — the envelope as a band (upper in `values`, lower in
  `values2`) and its middle line. Its edge arithmetic moved into the crossing
  module as `bollingerEdge`, which the web form now calls as well, so the two
  cannot drift.

  A non-literal window or width still warns by name rather than lowering
  something the emit cannot type, as does a spread of anything other than
  `bollinger`.

- [#3757](https://github.com/pyreon/pyreon/pull/3757) [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<Chart by>` morphs by row key on iOS and Android. `by` lowers to the new `ChartSpec.rowKeys`; with it set, the engine tags every plain, stacked and grouped bar command with its row `key` and the `enter` rect it grows from (`growEdgeRect`, the same helper the web morph uses), and a line whose points are its rows one-to-one with `pointKeys`. `PyreonChartCanvas` on both platforms matches keyed commands by key: a surviving bar slides between slots, an entering one grows from its zero-side edge, an exiting one shrinks into it, and keyed line points move by key. Unkeyed charts and the web draw byte-identically. The compile-time warning that `by` was web-only is gone.

  The Kotlin stub extractor used by the native compile checks now ignores comments, so a parenthesis in a runtime data class's doc comment no longer truncates the class.

- [#3293](https://github.com/pyreon/pyreon/pull/3293) [`8d1ff30`](https://github.com/pyreon/pyreon/commit/8d1ff300e0a0904a29cec4160a2c3a75da091019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The legend and title blocks draw natively. `renderLegend` is rewritten in the crossing subset (`legendPlan` is a named top-level plan; `LegendPager.prev` / `next` are plain rects guarded by `hasPrev` / `hasNext` instead of `Rect | null`; the page label goes through `plain`), and it crosses into the generated engine together with `renderTitle`. The native runtimes gain `pyreonShiftCmds(cmds, dy)` — the web hosts' `shiftCmd`, which sits the plot below the chrome. `<PlotChart showLegend showTitle subtitle legendMaxRows>`, `<PieChart showLegend>` and `<RadarChart showLegend>` now emit the title block, the legend, and the plot translated down by both, with the tap offset to match; a host without the flags emits exactly what it did before.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine gains ECharts' default tooltip rows for cartesian charts and funnels: `tooltipAxisCells`, `tooltipItemCells` and `funnelTipRowsWith`. An item tooltip shows the series under the pointer or tap, an axis tooltip a row per series, and a series with no name shows no generated "Series 1". They are generated into the native engines, so iOS and Android show the same rows. A formatted tooltip keeps the plain lines on native, since native runs no formatter function.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add backend-neutral repeating pattern fills for bar and area marks, rendered consistently by canvas, SVG, SwiftUI, and Compose.

- [#3177](https://github.com/pyreon/pyreon/pull/3177) [`f22774f`](https://github.com/pyreon/pyreon/commit/f22774ffe70af6d7be01313b27eefdbb97bd0a8f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<PieChart>` and `<GaugeChart>` from `@pyreon/charts/plot` cross to native: PMTC lowers them to the new runtime `PyreonPieChart` / `PyreonGaugeChart` views (SwiftUI + Compose), drawn by the generated `PyreonChartEngine` — web and native render the same byte-locked geometry. Accessor props pass through as closures (the wrappers are generic over the row type, with `Number`/`Int` seams for integer columns), `data-testid` + a11y ride the special-emitter tail, and the decline paths warn by name (an `(d, index)` accessor, missing required props, the web-only legend/hit-testing surface). The charts manifest now declares `nativeFrontend`, so subpath imports of the web-only components (`PlotChart`, heatmap, candlestick) get the per-package advice instead of silence — the symbol-level warn table lookup is root-normalized (`@pyreon/charts/plot` matches the `@pyreon/charts` entry).

  The diagnose catalog teaches the unlowered-chart-tag error: `cannot find 'PieChart' in scope` / `Unresolved reference 'PlotChart'` now explains the radial decline paths and the web-only cartesian family, with the `<Web>` remedy.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts` no longer carries an ECharts-compatibility layer. It is Pyreon's own engine only: `<Chart>` with mark children, the family components, `/svg` and `/engine`.

  - The chart engine drops every `Series` / `ChartSpec` field and helper that only an ECharts option could set: the ECharts bar layout and nice-domain algorithm, label placement and rich text, emphasis/select/blur states, extra and secondary x axes, axis-line / tick / minor-tick / split-area options, grid insets, inverse axes, pictorial symbol layout and the `lines` series. None of them was reachable from `<Chart>`; the generated native engines shrink by the same amount.
  - `<FunnelChart echarts>` is removed; `funnel` covers sorting and alignment.
  - `<GaugeChart dial>` takes a spec built with the new `gaugeDial({ data, … })`, every part defaulted. On iOS and Android `dial` now warns and draws the half-circle track.
  - `visualMap` on `<HeatmapChart>`, `<CalendarChart>` and `<MapChart>` takes a spec built with the new `visualMap({ domain, … })`, which also lowers to native.
  - `<CandlestickChart zoom>` takes a `CandlestickZoom` whose fields are all optional (`inside`, `slider`, `window`, `lock`, `minSpan`, `maxSpan`).
  - `ChartHandle` loses the timeline (`step`, `playing`, `timelineChange`, `timelinePlayChange`), which only an option chart had; the native `PyreonChartHandle` follows.
  - `tweenCmds` passes `clip` / `unclip` through instead of dropping them.

  The native compiler drops the `<OptionChart>` and `<ChartWebView>` lowering. `pyreon/no-web-only-import-in-portable` no longer flags `@pyreon/charts`, which draws natively.

- [#3294](https://github.com/pyreon/pyreon/pull/3294) [`e6ef4e3`](https://github.com/pyreon/pyreon/commit/e6ef4e33cc2556346f4a8a790e14272a7baf225d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rounded bars — `borderRadius` on a bar-family mark (ECharts' `itemStyle.borderRadius`), the first command of DrawCmd v2. A number rounds all four corners, `[topLeft, topRight, bottomRight, bottomLeft]` rounds them individually, and the radius travels in the draw list as `corners` on the rect command rather than in any one backend: the web canvas traces four arcs, the SSR SVG emits a path of the same four arcs, and the SwiftUI and Compose canvases build the same path from the same clamped numbers. The clamping lives in the ENGINE (`cornerRadii`, half the shorter side), so it crosses to native with the generated engine and a bar animating up from the zero line rounds proportionally on all four backends instead of by four platform conventions. A mark without `borderRadius` emits no `corners` key at all, so existing charts serialize byte-identically.

- [#3379](https://github.com/pyreon/pyreon/pull/3379) [`7e489de`](https://github.com/pyreon/pyreon/commit/7e489de122f59b4e4e8db032a61a254ed0e10019) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Right-to-left charts: `rtl` on `<PlotChart>` and every canvas host, and on the
  static `chartToSvg` path.

  RTL is implemented as a MIRROR of the finished draw list about the canvas's
  vertical centreline rather than as a flag threaded through layout and every
  mark. Mirroring about the CANVAS centreline (not the plot's) is what swaps the
  gutters, so no layout code changes: a measured value-label gutter lands as a
  right gutter of the same width. Bands run from the right, the legend's swatch
  sits right of its label, and a line reads from the right — all of which are
  the same fact, which is why one seam produces them together.

  Text is repositioned, never reversed. What flips is the anchor, a rotated
  label's angle, and a rect's corner radii.

  Every pointer is mirrored back before it is hit tested, so a click, a hover,
  the legend pager, the preset strip and a brush all still report the thing
  under the finger. A chart that painted mirrored and reported unmirrored would
  name the wrong bar in one locale only.

  Native lowers through `pyreonMirrorCmds` in both runtimes, hand-written per
  target for the same reason `pyreonShiftCmds` is (the draw command is a union
  in TypeScript and a flat struct on native). All three implementations are
  executed against the same commands and compared, so they cannot drift.

  On native both halves live on the CHROME helper — `mirror` beside `tapX` —
  so every host built through it (the plot, treemap, sankey, pie, polar, gantt,
  radar, …) gets the paint and the pointer together rather than each emitter
  remembering to take both. The three hosts whose emitters bypass the chrome
  (gauge, candlestick, heatmap) name `rtl` as unlowered instead of dropping it,
  and carry explicit prop lists so that adding a prop to the shared default can
  never silently claim a host that does not read it.

  Cost: the mirror is a static import of every canvas host, so a chart that
  never sets `rtl` still carries it — measured +86 B gz on the pie import and
  +31 B on the SVG one. That is the trade for `rtl` meaning the same thing on
  every host: putting the mirror behind an opt-in import would make the prop
  silently do nothing unless the consumer also imported the seam, which is the
  typed-but-unimplemented shape this PR otherwise avoids.

  Also closes two of the three limits this batch started with:

  `<Histogram>` now crosses. It was named web-only because it is not a mark —
  it REPLACES the plot's rows with bins — so the native form is that same
  substitution expressed in the IR: the row basis becomes
  `binValues(rows.map(x), bins)`, the category is the engine's own `binLabel`
  (newly shared with the web `histogram()` helper, so the two cannot label a
  bin differently), and the mark is an ordinary bar over `count`. Everything
  downstream — tooltip, accessible table, selection — comes from paths that
  already worked. Kotlin needed the channel widened through
  `pyreonChartDouble`, which the Swift runtime already had and the Kotlin one
  now does: PMTC types a bare `number` as Int, so an un-widened map is a
  `List<Int>` that `binValues` refuses. kotlinc catches that; swiftc does not.

  `locale` and `facet` stay web-only, and now say WHY rather than "not lowered
  yet": `locale` formats through `Intl`, which the crossed engine cannot call,
  and `facet` renders a grid of sub-plots rather than a chart setting. "Yet" is
  the right word for work not done and the wrong word for a mechanism, because
  a reader waits for a release that is never coming.

- [#3368](https://github.com/pyreon/pyreon/pull/3368) [`74e9151`](https://github.com/pyreon/pyreon/commit/74e9151bd2ee24171e3239f0e187842521c0e582) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot` grows the scale and mark vocabulary a production chart needs, in the engine so it crosses to iOS/Android:

  - **Log y scale** (`yScale="log"` / `<Scale y="log">` / `<Axis y scale="log">`): every left-axis mark lays out in the log view, the axis draws real decades (with 2×/5× minors under two decades), non-positive values are gaps, bars grow from the axis floor; tooltip, table and value labels keep the real values.
  - **Time y axis** (`yTime` / `<Scale y="time">`), the twin of `xTime`.
  - **100% stacked bars** (`stackNormalize` / `<Scale normalize>`): each column drawn as shares over a `{0, 1}` domain labelled as percent; raw values stay on every read surface.
  - **Waterfall** (`waterfall(y, { negativeColor })` / `<Bar waterfall>`): floating steps from running total to running total with dashed connectors, an entrance from each step's start level, hits by row.
  - **Error bars** (`errorLow` / `errorHigh` accessors on `bars`, `line`, `area`, `points` and their grammar twins): capped whiskers through each datum, the bounds joining the domain.
  - **Histogram** (`histogram(rows, x, { bins })` spread into `<PlotChart>`, or `<Histogram x bins>` in `<Plot>`) over the crossing `binValues` (nice-step edges, clamped extremes).
  - **Axis titles** (`xTitle` / `yTitle` / `y2Title`, `<Axis title>`), each in its own gutter line, the y titles rotated along their axes.
  - **Axis label thinning and rotation** (`xLabels`: `auto` slants overflowing category labels 45° and thins numeric ones; `rotate` / `thin` / `all` force one); the horizontal frame thins its category rows. The draw list's text command carries `rotate`, executed by the web canvas, the SVG serializer and both native canvases.
  - **Locale** (`locale="de-DE"` on `<PlotChart>` / `<Plot>`): numbers and, under a time axis, dates format through `Intl` on every surface; an explicit `format` wins. Web only (Intl), named on native.
  - **Facets** (`<Plot facet="region" facetColumns>`): small multiples in a grid, one titled panel per value, every panel sharing the y domain; a new value adds a panel, persisting values keep their panel.

  Native: the spec switches (`yScale`, `yTime`, `stackNormalize`, the titles, `xLabels`) lower as literals on both targets through the generated engine, `<Scale>` / `<Axis title labels scale time>` desugar, the waterfall mark lowers, and error bars lower as a second per-row accessor pair (the bubble radius channel's shape); `<Histogram>`, `locale` and `facet` are named as web-only rather than dropped. The engine regenerates with `bin.ts` and compiles on the real toolchains.

- [#3315](https://github.com/pyreon/pyreon/pull/3315) [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **`@pyreon/charts/plot` gets one theme.** `ChartTheme` is now a token map — `palette`, `background`, `surface`, `text`, `label`, `axis`, `grid`, `fontFamily`, `fontSize`, `titleSize`, `radius`, `enterMs`, `updateMs` — and every host, family, legend, title and tooltip reads from it. Series colours come from `theme.palette` (the nine private copies of one hex list are gone), so "change the series colours" is finally a theme. `chartThemes.light` / `chartThemes.dark` ship built in, `palettes` exports the named sets (`pyreon`, `pyreonDark`, `echarts6`, `echarts5`, `echartsDark`, `observable10`, `tableau10`, `okabeIto`, `tailwind`), and the new default palette is Pyreon's own. `<ChartThemeProvider theme>` provides a theme to every chart below it, in the colour mode in scope (`<PyreonUI mode>`, `<ColorModeProvider>`, else the page's scheme and the OS). Breaking: `ChartTheme` gained required fields — a hand-built full `ChartTheme` needs them (a `Partial` on the `theme` prop is unchanged).

  Also on `/plot`: `<BoxplotChart>` + `fiveNumber` and the `sma` / `ema` / `bollinger` / `trend` indicator marks were built and tested but never exported — they are now.

  Native: the theme struct crosses with every field, `theme={{ palette: [...] }}` colours a plot's marks on iOS/Android, and `palette.ts` joins the generated engine.

  PMTC lowers `readonly T[]` / `ReadonlyArray<T>` exactly like `T[]` (the theme palettes are `readonly string[]` end to end, so an `as const` palette typechecks as a theme override); `keyof` / `unique` types warn by name.

- [#2766](https://github.com/pyreon/pyreon/pull/2766) [`c4c2d52`](https://github.com/pyreon/pyreon/commit/c4c2d5232856e31b733dbc992ea8cbb37201f53f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add `useCrashReporter()` — cross-platform crash capture, persistence, and rehydration. Captures uncaught errors (web `window.onerror`/`unhandledrejection`, iOS `NSSetUncaughtExceptionHandler`, Android `Thread.setDefaultUncaughtExceptionHandler` chaining to the previous handler), persists the report (localStorage / Application Support / app files dir), and rehydrates the previous session's report on the next launch — the credential-free half of crash reporting. The vendor transport (Sentry, a custom endpoint) is app-wired via `setCrashTransport` / `PyreonCrashTransportRegistry`, so the framework never fakes an upload. `useCrashReporter()` lowers to both native targets (SwiftUI + Compose); the Android factory self-installs a file-backed backend so the report survives the crash it reports. Signal crashes (iOS) and NDK crashes (Android) are disclosed out of v1 scope.

- [#3414](https://github.com/pyreon/pyreon/pull/3414) [`ae94355`](https://github.com/pyreon/pyreon/commit/ae94355b40dc371a558c7d923eee646c20148a62) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<MapChart>` lowers to iOS and Android from a precomputed `GeoShape[]`

  `<MapChart>` was the last `@pyreon/charts/plot` host with no native lowering,
  and the recorded reason was a data shape rather than the geometry: GeoJSON's
  `geometry` is a `Polygon | MultiPolygon` union whose `coordinates` are
  `number[][][]` and `number[][][][]` — one field at two array depths, which the
  native struct lowering correctly refuses to merge.

  `map` now takes a third shape, `GeoShape[]`, which is that union already
  normalised to rings — and that shape crosses. A `<MapChart map={SHAPES}
  values={{ A: 5 }}>` emits `layoutGeoShapes` / `renderGeo` / `hitGeoIndex` /
  `geoTip` over the generated engine on both targets, with the tap, the tooltip
  and the theme defaults every other family host already had. An inline `values`
  record becomes the crossing `[GeoValue]` at compile time (the shape
  `<CalendarChart values>` already used); a `GeoValue[]` passes through.

  The two web-only `map` shapes — a `registerMap` name and a raw
  FeatureCollection — now refuse BY NAME and say which shape does cross, instead
  of the host declining wholesale. `geoShapes(json)` itself reads GeoJSON, so
  shared multiplatform source passes a precomputed const and projects on the web
  or in a build step.

  Also fixed, and visible on the web too: a geo border defaults from the page
  GROUND, and `background: ''` ("inherit the page") is the one theme field a
  chart cannot paint with. The native emit resolved it to an empty colour;
  `ChartThemeText` now carries a derived `pageGround` that resolves it to white,
  so a native map's borders read `#ffffff` on light and `[#141821](https://github.com/pyreon/pyreon/issues/141821)` on dark —
  the same values the web host computes.

- [#2795](https://github.com/pyreon/pyreon/pull/2795) [`84e7444`](https://github.com/pyreon/pyreon/commit/84e7444cbde8b3f0259a1bdc91674d893d19d26c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate the @pyreon/hooks native runtimes (Batch 3).

  Moves 21 hook service runtimes (AppState, Auth, Biometrics, Clipboard,
  CrashReporter, Database, Fetch, FilePicker, Geolocation, Haptics, ImagePicker,
  Linking, MapState, NetworkStatus, Notifications, Payments, PushNotifications,
  Share, VideoPlayer, WebSocket, WebView + their Android/OkHttp variants — 28
  Kotlin, 21 Swift files) out of the monolith into @pyreon/hooks/native, using the
  per-service-group gate from the storage batch: 20 kotlinServices groups (each
  under its own --service stub bundle; the 6 hooks with base dependencies —
  Auth→PyreonHttp, CrashReporter→StorageBackends+Json, Database/Fetch/WebView→Json,
  Geolocation→StorageBackends — reference the retained monolith primitives via
  @base/ companions). WebView's Kotlin is device-only (android.webkit was never
  stub-covered in the monolith).

  The monolith now holds ONLY the framework-base runtimes (Reactivity, Tokens,
  ViewModifier, Json, Assets, Http/OkHttp, StorageBackends). All 10 native example
  apps gain the @pyreon/hooks/native source root.

  Follow-up: the monolith's Swift hook-logic tests are removed here (the Kotlin
  tests moved with their runtimes and run in the co-source gate; the Swift side is
  typecheck + device-verified) — relocating them as co-located @main programs is a
  tracked follow-up.

- [#2790](https://github.com/pyreon/pyreon/pull/2790) [`ed6518a`](https://github.com/pyreon/pyreon/commit/ed6518a68ec678e546713abf4e2551a3297a794f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate native runtimes into their own packages.

  The Swift/Kotlin runtimes for form, store, state-tree, machine, i18n, permissions,
  and query move out of the `@pyreon/native-runtime-*` monolith into each package's
  `native/{swift,kotlin}/` (declared via the `pyreon.native` package.json field,
  aggregated by `pyreon-native wire`). Framework-base runtimes (reactivity/styling/JSON
  helpers) stay in the monolith. A new `scripts/check-native-cosource.ts` gate compiles
  and smoke-runs every co-located `.swift`/`.kt` against the stub harness so a relocated
  runtime can't rot silently. No API change — this is a source-location move.

- [#2793](https://github.com/pyreon/pyreon/pull/2793) [`dfdb7f4`](https://github.com/pyreon/pyreon/commit/dfdb7f4952d6f61dfe22fadab1e7bc31175d619f) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Co-locate the @pyreon/storage native runtime.

  Moves the storage-specific Swift/Kotlin runtimes (PyreonStorage,
  PyreonSecureStorage + the Android impls) out of the monolith into
  `@pyreon/storage/native/{swift,kotlin}`. `PyreonStorageBackends.kt` — the
  shared persistence primitive (backend interface / registry / file backend /
  codec, also used by PyreonCrashReporter) — deliberately STAYS in the base
  monolith runtime; the co-located storage group references it via a new
  `@base/<File>.kt` companion in the co-source gate.

  Gate work (reusable for future batches): `verify-kotlin --files=<set>`
  (per-service-group compile) + a companion-suppression filter that drops the
  monolith companion append while keeping explicitly-listed `@base/` files;
  `check-native-cosource` grows a `pyreon.native.kotlinServices` map (each group
  compiles under one `--service` stub bundle) and a `@base/` prefix for
  framework-base companions. The `PyreonSecureStorageAndroid` stub service now
  also writes the compose-ui LocalContext stub so the whole storage graph
  verifies as one group.

  The six example apps whose shared source uses `useStorage`/`useSecureStorage`
  (finance, router-demo, todomvc × android+ios) gain the co-located storage
  source roots. No public API change — a native-source relocation.

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC lowers a TS integer `number` to Kotlin `Long` (64-bit) instead of `Int` (32-bit), matching Swift's `Int`. One shared source now holds the same values on both targets: `{ createdAt: 1726000000000 }` decoded on iOS and threw `Failed to parse int` on Android, and integer arithmetic past 2147483647 overflowed on Android only. Integer literals emit with the `L` suffix, and the emitter converts at every Kotlin/Compose API that takes `Int` (subscripts, `take`/`drop`/`substring`/`padStart`, `List(n)`, Compose dimensions, shift counts) and widens at every one that returns `Int` (`.size`, `.length`, `indexOf`). `parseInt` lowers to `toLongOrNull`, and a `useUrlState` integer accepts the JS safe-integer range on both targets (it was pinned to 32 bits on iOS too).

  Breaking for hand-written Kotlin against these runtime surfaces: `PyreonFieldArray` (`length`, `key`, and every index parameter) and `PyreonTableState` (`page`, `pageCount()`, `filteredCount()`, `setPage`, the `pageSize` and `rowId` index parameters) now use `Long`; the generated chart engine and `PyreonChartHandle` state (`hover`, `selected`, `hidden`, `step`, `seriesCount`) use `Long` indices and counts.

- [#3755](https://github.com/pyreon/pyreon/pull/3755) [`489cba8`](https://github.com/pyreon/pyreon/commit/489cba8f7bb308ca26d27607a0c14c6dfa42da50) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Finish the Kotlin `Int` to `Long` move for the runtime APIs emitted code reaches. `PyreonToast.maxToasts`, `PyreonSortable.moveIndex`, `PyreonRateLimit` delays and scheduler, `PyreonSizedMap` (`maxEntries`, `size`), `PyreonScreenOrientation.angle`, `PyreonStream` (`maxEvents`, reconnect `attempts`) and the chart web-view selection indices now use `Long`, and the emit adds the `L` suffix to the literals it passes them. `PyreonChartPoints` takes `Long` counts, which fixes a real `gradle assembleDebug` failure in every chart-bearing Android example. `syncedSignal` and `PyreonCrdtMap.set` now accept `Long` (a `Long` signal previously threw `unsupported value type`).

- [#3526](https://github.com/pyreon/pyreon/pull/3526) [`dfc7231`](https://github.com/pyreon/pyreon/commit/dfc7231c48b58fb2fcd90f066d847f2c0d4faf36) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart canvas paints radial gradients: `PyreonChartGradient` carries a `radial` flag (the centre plus a point on the outer circle), and the mirror / transpose passes carry it through. The generated chart engine is regenerated from the shared TypeScript source.

  The generated chart engine also carries the series state fields (`focus`, `emphasisColor`, `selectColor`, `blurOpacity`) and paints them through one `stateFill`.

- [#3740](https://github.com/pyreon/pyreon/pull/3740) [`ea12a88`](https://github.com/pyreon/pyreon/commit/ea12a887e736882b5019388ad0c61ba0d1e1490c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native streams behave like the web in three more places.

  - `@pyreon/http` native runtime (Kotlin): the stream loop reads on its own thread but no longer writes from it. Every state write (`events`, `latest`, `status`, `error`) and every `onEvent` call is handed to a main executor — the emit passes `PyreonStreamMain`, the Android main looper (new `PyreonStreamAndroid.kt`) — so `onEvent` code touching main-bound state behaves as it does on the web, where the whole hook runs on one thread. Each queued write re-checks that its stream is still the live one, so a write queued before `stop()` / `idle()` / `abort()` can no longer land after it. On Swift the loop already ran on the main actor; the loop parity test now asserts it.
  - `@pyreon/native-runtime-swift` / `@pyreon/native-runtime-kotlin`: `PyreonJSON.stringify` / `PyreonJson.stringify` write exactly the bytes the web's `JSON.stringify` writes for the same value — keys in source order (Swift's `JSONEncoder` did not keep it), numbers laid out by ECMAScript's `Number::toString` (`1`, not `1.0`; `1e+21`; `-0` → `0`; `NaN` → `null`), and strings escaped as `JSON.stringify` escapes them (no `\/`).
  - `@pyreon/native-compiler`: `JSON.stringify(x)` lowers to those, so a stream's runtime `json` body (and every other stringified value) is byte-identical across web, iOS and Android. The Kotlin `useStream` emit passes `main = PyreonStreamMain`.
  - `@pyreon/lathe`: a stream-only non-GET operation with a JSON body (or none) now reaches native as a TRIGGERED `<Op>Stream` component — `enabled: boolean` opens the stream while true, the body is the `json` prop — the `useStream(src, { enabled })` + runtime `json` shape the native compiler lowers. A form / multipart / text / binary body, or a path parameter named `enabled` / `json` / `children`, stays web and the reach report says which.
  - `@pyreon/query`: the `useStream` manifest entry records the main-thread `onEvent` and the byte-identical body.

- [#3104](https://github.com/pyreon/pyreon/pull/3104) [`6ff12da`](https://github.com/pyreon/pyreon/commit/6ff12daac8f97c36ddc5c083810718a551a588f5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PMTC: an `@pyreon/http` endpoint whose `:param` is a RUNTIME value now lowers to iOS and Android through `useQuery`.

  `useQuery<User>(() => getUser.query({ params: { id: props.userId } }))` previously warned and stayed web, because the URL was resolved as a compile-time constant and a signal read has no compile-time value. That made the most ordinary thing an API-backed screen does — fetch the record named by a prop — the one thing that did not cross. It now emits native string interpolation, and the runtime value is carried in the CACHE KEY as well as the URL, so the harness re-fetches when the value changes exactly as the web does.

  The value is percent-encoded at runtime by a new `PyreonURL.encodePathParam` in both runtimes, which mirrors the web's `encodeURIComponent(String(value))` — verified by executing both shipped encoders against the real `encodeURIComponent` over a 60-case corpus (delimiters, whitespace, multi-byte UTF-8, numbers).

  `useFetch` deliberately still bails: it lowers to a one-shot task with nothing to re-run it, so a runtime URL there would fetch once and freeze at that first value while the web kept re-fetching. Its warning now names `useQuery` as the fix rather than describing the limitation.

### Patch Changes

- [#3602](https://github.com/pyreon/pyreon/pull/3602) [`2ac084f`](https://github.com/pyreon/pyreon/commit/2ac084f5c3c762902e38004b3787f806d155d338) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The repo's contributor rules moved from `.claude/rules/` to `.agents/rules/`, and the agent instructions from `CLAUDE.md` to `AGENTS.md`, so they work with any coding agent. Tools that read those files now look in the new places: the MCP `get_anti_patterns` and `get_browser_smoke_status` tools, the lint rule `pyreon/require-browser-smoke-test`, and the `pyreon doctor` doc-claims gate. Messages and comments that pointed at the old paths are updated.

  The six `@pyreon/native-*` packages no longer describe themselves on npm as "PRIVATE / EXPERIMENTAL" or "Not published"; they are published, and their descriptions now say what each one is.

  `@pyreon/mcp`: `get_content_collection` and `get_content_entry` were registered and callable but missing from the manifest, so `mcp_overview` and the API reference did not list them. They are listed now, and `check-mcp-docs` fails when a registered tool and the manifest disagree in either direction.

- [#3774](https://github.com/pyreon/pyreon/pull/3774) [`cdb8a24`](https://github.com/pyreon/pyreon/commit/cdb8a24d46e2c9b8e1ee0813df8ff6410647fb69) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Keep band regions paired across missing bounds on canvas, SVG and native. Resolve both band boundaries once per frame to avoid repeated full-channel scans, and preserve infinite-value gaps during keyed updates of transformed marks.

- [#3473](https://github.com/pyreon/pyreon/pull/3473) [`c6bcb95`](https://github.com/pyreon/pyreon/commit/c6bcb955d3d93745b8cb9dfe9b188bcf53f58f8b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Lower `PlotChart` locale formatting to native number and UTC date formatters on Swift and Kotlin.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Accessibility on `<Chart>` / `<PlotChart>`:

  - **Up/Down now step through the series.** Left/Right still walk the data. With a series picked, the live region reads just that series — `Revenue: 3,200 at Mar, 3 of 12` — so a keyboard user can follow one line across the chart instead of hearing every series at every point. Stepping past the last series returns to the whole row; Escape clears both. Up/Down used to duplicate Left/Right.
  - **The spoken summary says how much a series moved,** not only which way: `rising 45% from 100 to 145`, `rising 3.2× from 100 to 320`. No percentage is stated from a zero or negative start. The native `describeChart` says the same.
  - **Fix:** the web canvas's description, table and announcements named series "Series 1", "Series 2" even when each mark had a `label`, so a screen reader heard names no sighted reader saw. They now use the mark's label, as the legend, the tooltip and the native hosts already did.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The area brush (ECharts' `brush` model) works on web and native.

  - `PlotChart` takes `brushType` (rect, polygon, lineX, lineY), `brushMode`, `outOfBrushOpacity`, `brushSeriesIndex` and `onBrushSelected`. Datums outside the brush fade, and the callback reports the brushed data indices per series.
  - `toolbox.brush` adds the rect / polygon / lineX / lineY / keep / clear tools.
  - iOS and Android lower all of it onto the chart host. The selection geometry is one shared engine module.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Axis `offset` maps on web and native: the x axis and both y axes move off the plot edge by their offset, with their labels, and the gutter grows by the same amount so nothing clips. Native spec literals now accept numbers.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Axis `position` maps on web and native: `xAxis.position: 'top'` draws the x axis above the plot, a lone `yAxis.position: 'right'` draws the value axis on the right, and two y axes whose first is placed right swap sides with `yAxisIndex` following. Two y axes placed on the same side warn by name.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `date(pattern)` formats epoch milliseconds for a time axis, a tooltip or a table: `<Axis x time format={date('MMM YYYY')} />`. It formats in UTC, so labels never shift with the reader's timezone, and prints the same on the web, iOS and Android. Tokens: `YYYY` `YY` `MMMM` `MMM` `MM` `M` `DD` `D` `HH` `H` `mm` `ss`; `[text]` is printed as written. `formatDate(ms, pattern)` is the one-shot form.

  Numbers now print the same on iOS and Android as on the web:

  - A template literal or a `<Text>` child holding a whole-valued `Double` printed `7.0` on both native targets where the web prints `7`. The generated chart engine goes through the same path: on iOS, axis ticks read `20.0` and percentage labels `42.0%`; on both targets, calendar year labels read `2024.0`. Such values now go through a JavaScript-faithful `pyreonNumberString`.
  - A numeric `x` field used as categories (`<Chart x="year">`) did not compile on iOS. Such values are now converted to strings.
  - An integer literal outside the 32-bit range, such as an epoch-millisecond timestamp in fixture data, typed its field `Int` and failed to compile on Android. It is now a `Double`, like every other JavaScript number that cannot fit.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Decals follow ECharts' model on web and native. A decal tiles its `symbol` (rect, circle, triangle, diamond, pin or arrow) on the `dashArrayX`/`dashArrayY` pitch, scaled by `symbolSize` and turned by `rotation`. Previously every decal collapsed to diagonal, cross or dots. `aria.decal.show` gives each series without a decal a distinct default texture. Pattern geometry now lives in one engine function (`patternMarks`) that the web canvas, SVG, SwiftUI and Compose painters all draw, so a texture cannot differ by target. `ChartPattern` gains `angle`, `symbol` and `spacingY`, and a `symbols` kind.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart handle's `dispatch` (ECharts' `dispatchAction`) is now one pure reducer, `applyChartAction`, and it runs on web, iOS and Android.

  - New actions: `takeGlobalCursor` (arm the area brush) and `brush` (set or clear its areas).
  - A dispatched `brush` fires `onBrushSelected`, as a drag does.
  - On native, `createChartHandle()` lowers to a `PyreonChartHandle`. A bound `PlotChart` reads and writes its fields, and `handle.dispatch({ ... })` with an inline action object lowers too.
  - Fixed: a `PlotChart` with `selectedMode` under a zoom window no longer fails to compile on native.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine can lay a cartesian chart out on ECharts 6's default grid: the plot sits 15% from the left, 65 px from the top, 10% from the right and 80 px from the bottom, and grows only where an axis label would otherwise leave the chart (`outerBoundsMode: 'auto'`). The title, legend and zoom slider draw in the grid's margins instead of pushing the plot around.

  - **Line symbols:** a line series can show ECharts' `emptyCircle` at its data, and `showAllSymbol` is honoured. A crowded category axis keeps only the symbols at its label interval, as ECharts does. Empty symbols (`emptyCircle`, `emptyRect`, …) draw as a ring round the chart surface.
  - **Axis labels:** category x-axis labels thin by ECharts' own `calculateCategoryInterval` instead of rotating, and take an explicit rotation or interval.

- [#3596](https://github.com/pyreon/pyreon/pull/3596) [`812c47d`](https://github.com/pyreon/pyreon/commit/812c47df785ec793076d86ef32739f42c7e634e2) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Stacks now follow ECharts' `dataStack`, and negative values in a stack are no
  longer dropped. A stacked bar with a negative value used to lose that segment
  silently, and its value axis ignored the negatives. Stacks now diverge from
  zero as ECharts' default `stackStrategy: 'samesign'` does: positives up,
  negatives down. `stackStrategy: 'all' | 'positive' | 'negative'`,
  `stackOrder: 'seriesDesc'` and separate `stack` groups are honoured for bars
  and lines. Two differently named stacks used to share one
  running total. The engine exposes this as `stackLevels`,
  `layoutStackLevels(H)` and `stackLevelsExtent`; `layoutStackedBars(H)` and
  `stackedExtent` keep their signatures with the new, ECharts-default
  behaviour.

  Bars honour `barMinHeight`: a shorter bar grows to it from its base, clipped
  to the grid. `showBackground` draws a strip behind each bar in
  `backgroundStyle.color` and `opacity`.

  A `NaN` datum is an empty datum, like `null`: it leaves a gap instead of
  being zeroed with a warning.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Chart engine hardening:

  - Small values no longer print as `0`: `plain` keeps about three significant digits below 0.01 and switches to exponent notation outside 1e-4…1e15, and tick labels carry the precision their step needs. A chart of 0.00012-scale data used to label every tick and tooltip `0`.
  - Numeric strings (`"42"`, the usual shape of CSV or form data) are coerced with a one-time dev warning instead of silently plotting as gaps, and an unknown mark kind warns.
  - Month, quarter and year time-axis ticks sit on calendar boundaries in UTC; they used to drift from a fixed-length step counted from the epoch.
  - `maxPoints` below 3 and a log axis over values ≤ 0 warn.
  - The canvas backing store is no longer reallocated on every draw when its size is unchanged, and a devicePixelRatio change redraws at the new density.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A third and later y axis (`yAxis[2]`, `yAxis[3]`, …) is now drawn on web and native, on its `position` side at its `offset`, with its own domain, tick labels and title. A series with `yAxisIndex: 2` or higher scales on it. A `yAxisIndex` that names no declared axis warns by name.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `<GaugeChart dial>` draws a gauge the way ECharts does, from a spec built by the new `gaugeDial()` builder:
  - the axis line in colour bands (colour stops, `roundCap`);
  - split lines, ticks and labels round the dial (lengths in pixels or percent of the radius, `auto` colours, label formatter / rotation);
  - a pointer and an optional progress arc per value (`overlap`, `clip`, `roundCap`);
  - the anchor, and each value's title and detail, with per-datum offsets;
  - the detail box (background, border, width, height, padding);
  - pointer and anchor icons (rect, circle, diamond, triangle, arrow);
  - start and end angles, direction, `min` / `max` and `splitNumber`.

  Text draw commands gain an optional `weight` ('bold'), drawn by the web canvas, the SVG string and both native canvases.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every series on a `geo` now draws. Previously only the first series rendered and the rest were silently dropped. `scatter`, `effectScatter` and `lines` combine. A `heatmap` on the geo draws soft radial blobs coloured by the visual map, a `pie` with `center: [lon, lat]` draws at that point, and a `map` series with `geoIndex` colours the geo's regions. `<MapChart>` gains `heat`, `heatRadius`, `heatStops` and `pies` on web and native. Anything else on a geo (a series off it, a pie without a centre, an unsupported type, a trail on geo lines) warns by name. `withAlpha` now applies alpha to `rgb(...)` colours; it used to return them fully opaque.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Geo lines animate an `effect` trail on web and native. `<MapChart trail>` (`period`, `trailLength`, `color`, `symbolSize`) runs it along `paths` on the same frame clock as cartesian lines: the web canvas host's clock, or `PyreonChartClock` on native. Under reduced motion the trail holds still.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Image patterns and `path://` / `image://` decal symbols draw on web and native. An ECharts `color: { image, repeat }` fill (a URL, a data URI, an `<img>` or a `<canvas>`) tiles at its natural size with `repeat`, `repeat-x`, `repeat-y` or `no-repeat`; an `image://` decal tiles the image on the decal pitch; a `path://` decal draws its SVG path (`M L H V C Q Z`), fitted to the symbol size. The web canvas, SwiftUI and Compose load each image once and repaint when it arrives. A line stroke image is named, since only fills take patterns.

- [#3592](https://github.com/pyreon/pyreon/pull/3592) [`bd76a4a`](https://github.com/pyreon/pyreon/commit/bd76a4ac437a0b7c6dd5bc4495ef2a7573f3afe5) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Moving the keyboard focus through a chart formats the one row it announces. It
  used to build the chart's whole data table, uncapped, on every arrow key, Home
  or End to read that row back out: on a 100,000-point line chart, 100,024
  formatted values per keystroke, now 25. The native chart engines are
  regenerated from the same table code; their behaviour is unchanged.

- [#3757](https://github.com/pyreon/pyreon/pull/3757) [`6888c29`](https://github.com/pyreon/pyreon/commit/6888c2982adcfd0fe333255efeae3cfc1107304d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Two gaps in the keyed `<Chart by>` morph are closed. On iOS and Android, value labels no longer jump to their new place while the bars slide: every value label of a keyed chart carries its row key, and the native tween hides keyed labels until it lands — what the web morph already did. And a line with gaps now morphs by key on every target: the engine keys each unbroken run with its own rows (and the series by its label), native matches a point across runs a gap opened or closed, and the web morph breaks the line at a gap instead of bridging it mid-animation. A curved line keeps the positional tween on native, where curves do not lower.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Charts: a 100,000-point line mounts ~9× faster in real Chromium (~320ms → ~36ms), measured head-to-head against ECharts 6 in `examples/benchmark` (`bun run bench:charts`). The layout measured every category label with `measureText`; it now samples them the way ECharts' `calculateCategoryInterval` does (every `floor(n/40)`-th label past 40). The label step is no longer capped at 200, which drew ~500 overlapping labels on a 100,000-category axis. The accessible table formats only the rows it shows (`chartTable` takes a `limit` and reports `total`) and updates its cells in place instead of remounting 1,000 rows per draw. The y extent is streamed instead of copied twice per resolve, and the accessibility input reuses the drawn layout instead of laying the chart out a second time.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - ECharts `lines` series are now an engine feature, and their animated `effect` trail works. The head travels each line once per `period`, trailing `trailLength` of it in `effect.color`, driven by a frame clock in the web canvas host and in new `PyreonChartClock` native views. Under reduced motion the clock holds at 0 and the chart is still.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A dense category line (straight segments, no gaps) is now reduced straight from its value array instead of creating one point per datum and then dropping almost all of them. The drawn points are bit-identical to before. At 1M points the engine's line render drops from about 470 ms to about 46 ms, most of which was garbage collection of the dropped points. iOS and Android use the same path.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A line with more points than its plot has pixels is drawn from at most eight points per CSS pixel (M4: the first, lowest, highest and last point of each half-pixel column), which is how uPlot draws large series. A 1,000,000-point line on an 800px plot now strokes about 3,000 points instead of a million. Measured in real Chromium, the reduced line covers exactly the same pixels as the full one; antialiasing shade along a dense zigzag can differ slightly, because the full path overlaps itself hundreds of times per column. Horizontal charts and non-monotone point sets are drawn unchanged. iOS and Android use the same reduction.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Maps roam on web and native. `<MapChart roam>` pans on drag and zooms on the wheel or pinch, about the pointer, within `scaleLimit`. `roam: 'scale'` only zooms and `roam: 'move'` only pans. The view is part of the engine's `GeoOptions` (`zoom`, `panX`, `panY`), so regions, overlays and hit tests follow it. On native the gestures run the same `geoRoamPan` / `geoRoamZoom`.

- [#3362](https://github.com/pyreon/pyreon/pull/3362) [`0295aaa`](https://github.com/pyreon/pyreon/commit/0295aaaac118b3f8716a09b2549179be3110e8a0) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/charts/plot` on iOS/Android — the native side of the host-parity audit.

  - **A bare host follows the runtime colour scheme.** With no `theme` and no `<ChartThemeProvider>`, a chart on the web follows `prefers-color-scheme`; on a phone it was hard-wired to the light theme, silently. Every field the two built-in themes disagree on now lowers to a runtime conditional over SwiftUI's `colorScheme` environment / Compose's `isSystemInDarkTheme()`; sizes and timings stay literals; a named theme or a provider scope pins it as before.
  - **`<BoxplotChart>` crosses**: its `fiveNumber` reduction and the whole frame (`boxplot-chart.ts`) are generated into both engines; the host lowers with an entrance, a tap per band and the theme. `boxplotToSvg` moves to `boxplot-svg.ts` (same export from `/plot`); `boxplotFrame` / `renderBoxplotChart` / `hitBoxplotChart` are exported.
  - **`<RadarChart>` gets a tap on both targets** (`onSelect` / `onSelectIndex` receive the engine's `{ series, axis }` hit) — it had none on either.
  - **What does not cross says so**: a rich-hit `onSelect` on the eleven table-driven hosts warns and names `onSelectIndex` (it vanished); `<ParallelChart tooltip>` warns (the policy claimed it lowered); `<MapChart>` declines by name instead of falling into the generic component emit as a symbol no target has.
  - The Kotlin frame hosts (Heatmap, Candlestick, Boxplot, Radar) key their tap on the vals it captures, so a tap after a data change resolves against the current geometry (`pointerInput(Unit)` kept the first composition's).
  - Device assertions in the tasks showcase on both platforms: a tap on the radar's first vertex reports series 0 / axis 0, a tap per boxplot band reports its index.

- [#3631](https://github.com/pyreon/pyreon/pull/3631) [`d5a7c06`](https://github.com/pyreon/pyreon/commit/d5a7c06a689e392bb3274e8cbd16b4c48989c88d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Numbers read as ECharts shows them: axis ticks, tooltips, the spoken description and the accessible table now group thousands by default (`60,000`, not `60000`), matching ECharts' `addCommas`. `currency('$')` groups too (`$60,000`). Series value labels are unchanged, since ECharts' `{c}` shows the raw value, and an explicit `format` still wins everywhere.

  A `<Band>`, and the envelope of `<Bollinger>`, now fills translucently by default (opacity 0.3, as `<Area>` does) instead of opaquely in the palette colour, which hid the lines drawn over it. `areaOpacity` sets it.

  The generated Swift and Kotlin chart engines are regenerated, so iOS and Android show the same numbers.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `PlotChart`'s zoom gains `initialZoom` (the opening window) and `zoomLimits` (`zoomLock`, `minSpan`, `maxSpan`) on web and native, with the limits applied to every gesture by a new engine function.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The engine lays a pie out the way ECharts does. `layoutArcsWith` and `ArcConfig` take the start and end angles, direction, minimum and pad angles, rose type and the zero-sum rule. The new `pie-labels` module places the slice names outside the pie on two-part guide lines, pushed apart so they never overlap and cut with an ellipsis when they would leave the chart. The native engine carries the same maths. A hit on a pie now reports the slice's input index when a slice before it draws nothing.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Presentation states — ECharts `emphasis`/`select`/`blur` — go further, on web and native.

  - A state's own stroke width (`lineStyle.width`) and area fill opacity (`areaStyle.opacity`) apply while that state is active.
  - `emphasis.scale` grows the highlighted point's radius (`true` reads as ECharts' own 1.1); `emphasis.disabled` stops a series from ever highlighting.
  - `emphasis.label` / `select.label` print the datum's label only in that state.
  - `selectedMode: 'series'` pins a whole series with one tap, on `PlotChart`, on web, iOS and Android — the bar/stacked/grouped outline and the line/area/point fill both honour it.
  - `emphasis.blurScope`'s three real values are accepted; an unknown one, `select.disabled`, `select.lineStyle`/`areaStyle`, `blur.label` and a state label's own styling are still named — a pinned datum has no line to stroke, and a blurred one keeps its own label.

  Found on the way:
  - `PlotChart` with `selectedMode` under a zoom window referenced rows a decimated chart never declares on native — fixed for the width-computed selection expressions too.

- [#3709](https://github.com/pyreon/pyreon/pull/3709) [`5c5c0c7`](https://github.com/pyreon/pyreon/commit/5c5c0c72b1e10e03908c3d9dfc5fd729579b806c) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Axis tick density now follows the chart's size: about one value tick per 40px of plot height (per 80px of width for a horizontal chart's value axis and for a numeric x axis), between 2 and 10. A phone-width chart no longer crowds six labels into 120px, and a tall dashboard chart is no longer left with five. The value domain is rounded to the same step, so the top of the axis is always a labelled tick. Charts whose size differs from the old five-tick sweet spot will show a different number of ticks.

  `<Axis y ticks={n} />` and `<Axis x ticks={n} />` pin the target (`yTicks` / `xTicks` on the spec). Both lower to iOS and Android.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A second x axis whose `data` has the same number of categories as the first is drawn on web and native, as a second set of labels (and its `name` as a title) on the opposite edge. Series may name it with `xAxisIndex: 1`. Any other second x axis warns by name.

- [#3315](https://github.com/pyreon/pyreon/pull/3315) [`02255a2`](https://github.com/pyreon/pyreon/commit/02255a26ad0c83244633436858a178441d061b95) Thanks [@vitbokisch](https://github.com/vitbokisch)! - **Every `@pyreon/charts/plot` host gets the interaction stack.** Seventeen hosts now share one canvas host (`canvas-host.tsx`): `showTitle` / `subtitle`, `showLegend`, `tooltip`, `animate` (an entrance tween honouring `prefers-reduced-motion`), the resize observer, the accessible table and the theme resolution are one implementation instead of seventeen copies — and Treemap, Sunburst, Tree, Sankey, Graph, River, Polar, Gantt, Calendar, Parallel, Map, Funnel, Pie, Radar, Boxplot, Heatmap and Candlestick all draw a title, a legend (where the family has named entries) and a pointer tooltip for the first time. Selection is uniform: every host carries `onSelectIndex` (the engine's index — what the native tap reports) beside its rich `onSelect`; `<RadarChart>` gains a hit test (`hitRadarIndex` → `{ series, axis }`) and so its first `onSelect`.

  Bars are rounded by default: `theme.radius` (3) rounds the corners AWAY from the baseline on plain bars (top for positive, bottom for negative, right/left when horizontal); a mark's own `borderRadius` still wins; `radius: 0` restores square bars. Stacked and grouped segments keep only their mark radii.

  `<PlotChart maxPoints>` thins the visible slice with LTTB on the first mark when it exceeds the cap (rows stay aligned across marks); hits, tooltips and selection report the GLOBAL index of the row actually drawn.

  `bun run --filter=@pyreon/charts bench:engine` measures layout + render throughput of the engine itself (bars/line/area/points at 1k–100k, treemap, sankey, LTTB), with a command-count correctness gate.

  Native: the compiler warns BY NAME for chrome props a target does not draw yet (`tooltip` / `animate` everywhere; `showTitle` / `showLegend` outside PlotChart / Pie / Radar) and for `maxPoints`, instead of dropping them silently; the rounded default crosses through the generated engine.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The chart toolbox (ECharts' `toolbox` model) works on web and native.

  - `PlotChart toolbox` gains `magicType` stack / tiled, a box-select `dataZoom` with a back button, and a data view of the chart's table.
  - On iOS and Android, every tool lowers onto the chart host. `saveAsImage` opens the share sheet, or hands `onSaveImage` a PNG data URL, on the plot host and on the family charts (pie, heatmap, sankey, …).
  - A custom `myTool`, whose `onclick` is a function, and a y-axis box zoom are named in a warning, not silently dropped.

  Also fixed:
  - Two charts on one native screen with zoom state no longer declare the same SwiftUI state twice.
  - `describeChart` no longer indexes past an empty category list, which crashed Android on a chart without categories.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A second value (or time) x axis maps on web and native: a series with `xAxisIndex: 1` is placed at its own x positions over that axis's domain, whose ticks and title sit on the opposite edge, and the accessible data table prints those positions.

- [#3531](https://github.com/pyreon/pyreon/pull/3531) [`244fe91`](https://github.com/pyreon/pyreon/commit/244fe91356cda4076d0b4900c8e61bc6b013c8d1) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The visualMap is interactive on web and native. A `calculable` continuous strip has two handles that drag the in-range interval, and a piecewise strip's swatches toggle their pieces. Values outside the selection take `inactiveColor` (`#ccc` by default). `range` and `selected` set the initial selection. The heatmap, calendar and map hosts draw the strip and own the gesture: `<HeatmapChart visualMap>`, `<CalendarChart visualMap>`, `<MapChart visualMap>` with `onVisualMapChange`, each built with the `visualMap({ domain })` builder. Native builds the strip at compile time and keeps the selection in host state. The strip geometry, hit tests and colouring rule are one engine module shared by every target.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `xAxis.inverse: true` runs the x axis right to left, on web and native. Category charts reverse every per-datum channel together, and hits still report the original datum index. A continuous x axis inverts through its domain.

- [#3530](https://github.com/pyreon/pyreon/pull/3530) [`69391bd`](https://github.com/pyreon/pyreon/commit/69391bd7d96e11996b67f9f679efc1ff8e3dacc3) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `yAxis.inverse: true` draws the value axis upside down, on web and native. The engine's `Domain` gained an `inverse` flag honoured by the linear scale, so marks, ticks and hit-testing all invert together. Stacked bars and filled areas now build their geometry through the scale, so they invert too.

- [#3424](https://github.com/pyreon/pyreon/pull/3424) [`a3e9994`](https://github.com/pyreon/pyreon/commit/a3e9994189c98223ff442435dc783b5c96194082) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The Kotlin co-source gate reports whether the behaviour test actually RAN

  `verify-kotlin` builds a JAR and runs its smoke `main()` through `java`. With no
  JDK on PATH it degrades to compile-only, warns on stdout, and exits 0 —
  and `check-native-cosource` discards a successful child's stdout, then reported
  `(compiled + ran test)` purely because a `*Test.kt` FILE existed.

  So on any machine without a JDK, every Kotlin behaviour assertion in the repo
  was typecheck-only while the log said otherwise. Measured on a macOS laptop:
  **43 of them.** The warning that was supposed to prevent this was added after a
  `@pyreon/flow` selectAll/deleteSelected divergence shipped past exactly this
  line — it just had nowhere to be seen.

  Three changes: the skip marker is a shared token both halves read; the gate
  reports the outcome it observed rather than the one the file layout implies; and
  `smokeRuns` joins the verdict-cache key, so a compile-only pass can no longer be
  replayed as a behaviour pass (the cache is restored across CI runs, so one
  JDK-less runner would have retired the behaviour tests permanently). The ubuntu
  CI step now sets `PYREON_REQUIRE_NATIVE_VALIDATE=1`, making a missing JVM a
  broken runner rather than a passing gate.

  Note this invalidates existing cached verdicts once — the key gained a
  component, so every Kotlin co-source verdict is re-derived on the next run.

- [#2782](https://github.com/pyreon/pyreon/pull/2782) [`ea67510`](https://github.com/pyreon/pyreon/commit/ea675109d5977a92fe75fa6298c53cede3ebb4d9) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Build tooling: the per-service Kotlin verification list is now DERIVED from the sources and runs in parallel with a content-addressed verdict cache, replacing three hand-maintained `&&` chains that had drifted (8 services were verified by only one of `build` / `test` / `typecheck`).

  No shipped content changes — the package's `files` is `src`, `README.md`, `LICENSE`, and only `scripts/` and `package.json`'s script strings were touched.

- [#2786](https://github.com/pyreon/pyreon/pull/2786) [`02c2bd9`](https://github.com/pyreon/pyreon/commit/02c2bd9140968826fb1251f818dc5bb919e5ba78) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/a11y`'s `announce(...)` works on iOS + Android, and its native runtime is **co-located in the package** (`@pyreon/a11y/native/{swift,kotlin}/`) — the per-package architecture, not the monolithic `@pyreon/native-runtime-*`.

  **Runtime (co-located) — `PyreonA11y`:**
  - Swift: `announce(_:assertive:)` posts a VoiceOver announcement (`UIAccessibility.post(.announcement)`), raising the iOS 17+ speech priority when `assertive`.
  - Kotlin: `announce(message, assertive)` routes to a registered announcer (`PyreonA11y.setAnnouncer { rootView.announceForAccessibility(it) }`), the "Android needs a host" seam — a safe no-op before wiring.

  Ships in `@pyreon/a11y/native/`, declared via the `pyreon.native` field, so `pyreon-native wire` aggregates it from the installed package. The co-source verify gate (`scripts/check-native-cosource.ts`, wired into native-validate CI) compiles + smoke-runs it against the stub harness — the Kotlin announcer seam is asserted, the Swift wrapper typechecks.

  **Lowering:** `announce("m")` → `PyreonA11y.announce("m", assertive: false)`; `announce("m", { politeness: 'assertive' })` → `assertive: true`. Message is any expression; a renamed import (`announce as say`) is handled. A new `announce-call` ExprIR kind is threaded through `parse` (gated on the `@pyreon/a11y` import) + both emits + the `expr-utils` walkers + `infer-type`.

  The **DOM-based helpers stay web-only** — `VisuallyHidden` / `LiveRegion` / `SkipLink` / `createA11yId` still warn (per-export, `announce` excepted).

  Proven R2 (emit) + R3 (typecheck vs the compiler's `PyreonA11y` stubs on swiftc + kotlinc); `native-a11y.test.ts` 7 cases + the co-source gate. Full native-compiler suite 2818 pass (fixing two tests that had encoded the old "announce warns" behavior). No device proof yet; `politeness` isn't distinguished on Android.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Bundle native-safe geographic point and path overlay geometry into the generated Swift and Kotlin chart runtimes.

- [#3588](https://github.com/pyreon/pyreon/pull/3588) [`896d747`](https://github.com/pyreon/pyreon/commit/896d7478d732a06345f48dc5c57a476d7578a013) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Android charts draw their text at the right size. The chart canvas paints under `scale(density)`, and the native canvas it draws text through carries that transform, but text size and the label halo's stroke were multiplied by the density again. Text came out density² — about 2.6× too large on a 420dpi phone — while layout measured it at 1×, so axis labels overlapped each other and the dataZoom strip.

- [#3683](https://github.com/pyreon/pyreon/pull/3683) [`ab42b2c`](https://github.com/pyreon/pyreon/commit/ab42b2c82195ad8a875a3a639454a7d836926489) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Optional narrowing now lowers on iOS and Android.

  A branch TypeScript narrowed — `books === undefined ? <Loading/> : <List books={books}/>`, `{sel() && <Detail item={sel()}/>}`, `if (b.tags) { … b.tags.length }`, `if (b === undefined) return 0; return b.title.length`, `s ? s.length : -1` — reads an unwrapped binding on both targets. Swift, which never narrows through a nil test, gets `if let` / `guard let` / `x.map { x in … } ?? fallback`; Kotlin, which smart-casts only parameters and locals, binds a signal, a computed or a data-class `var` field with `when (val x = …)`, `x?.let { x -> … }` or `val x = … ?: run { … }`. The subject may be an identifier, a signal or computed read, or a member chain. Truthiness on a string, number or boolean keeps JS semantics (the empty string, `0` and `false` take the falsy branch). Before, only a bare identifier in a value ternary or a statement `if` narrowed, and only on Swift; every other shape failed to compile on one target or both.

  A branch that writes the narrowed value, or re-declares its name, is not rewritten and warns by name.

  The generated native chart engine (compiled from the same sources) is regenerated: its early-return and member guards now bind with `guard let` / `when (val ...)` instead of re-reading the optional.

- [#3694](https://github.com/pyreon/pyreon/pull/3694) [`6250032`](https://github.com/pyreon/pyreon/commit/6250032a88299dbf1208904ac7596afa0cd0be83) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Rewrote all six READMEs against current source. Every one still described a Phase-0/A4/C1/C2 implementation state and claimed `PRIVATE / EXPERIMENTAL, not published to npm` — false since the native stack was made publishable. No runtime changes.

- [#2727](https://github.com/pyreon/pyreon/pull/2727) [`2b5be05`](https://github.com/pyreon/pyreon/commit/2b5be059737e000aa8ccd7d481242816f235075e) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Add the `repository` field npm provenance requires. All six packages were
  rejected from the 0.51.0 release with a 422 (`"repository.url" is "",
  expected to match "https://github.com/pyreon/pyreon"`) — `--provenance`
  publishing validates the field against the OIDC attestation, so its absence
  is a publish blocker, not cosmetic metadata.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The generated chart engine draws segment annotations and `average` point markers — the twins of the web renderer's new paths.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The generated chart engine lays out and draws polar scatter series.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The generated chart engine draws scatter datum symbols and opt-in line datum symbols.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The generated chart engine's `tooltipAt` lists a series' extra tooltip dimensions under its value, and the accessible table prints one column per extra.

- [#3501](https://github.com/pyreon/pyreon/pull/3501) [`f2b1d43`](https://github.com/pyreon/pyreon/commit/f2b1d433b0f833c56b173d300144436dcdcd53ae) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `pyreonTransposeCmds` — the draw-list transpose behind vertical sankey / calendar / parallel charts, the twin of the web engine's `transposeCmds`; parity with the web and between the two runtimes is asserted by execution.

- [#2778](https://github.com/pyreon/pyreon/pull/2778) [`ff73c97`](https://github.com/pyreon/pyreon/commit/ff73c97c74a8d668acc7b6a8ad74aa2484c77c49) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Native-source resolve-and-scan toolchain — the monorepo Gap-1 fix, and the keystone for per-package native co-location.

  The scaffold hard-coded the native runtime location into the app build (iOS `project.yml` `packages:` and Android Gradle `srcDir` both pointed at a fixed `../node_modules/@pyreon/native-runtime-*` path). npm/yarn HOISTING and pnpm's symlinked store both break that: in a monorepo the runtime is usually installed at the workspace root, not the app's local `node_modules`, so the fixed path dangles and the build cannot find the runtime sources.

  `@pyreon/native-cli` gains a `wire` command and a resolver:

  - `resolveNativeSources(appDir)` walks the app's declared `@pyreon/*` deps and resolves each one's install location by walking `node_modules` upward — the same algorithm Node's resolver uses, so it is hoisting- and pnpm-symlink-safe.
  - Each package declares its native sources via a `pyreon.native` field in `package.json`, or the zero-config default dirs `native/swift/` and `native/kotlin/`. The four base runtime/router packages now declare the field pointing at their existing `Sources/PyreonRuntime` / `Sources/PyreonRouter` / `src/main/kotlin` layout, so they resolve through the SAME convention as a co-located feature package — no name-based special-casing. This is what makes per-package native co-location possible: a feature package can ship `native/{swift,kotlin}/` and it aggregates into the app build with zero config, and a third-party package opts in by declaring the field.
  - `pyreon-native wire [--app=<dir>] [--android-out=<file>] [--json]` emits the resolved build wiring: the Gradle srcDirs list (base runtime/router + every co-located feature `native/kotlin/`, deduped, absolute), the iOS SwiftPM package paths (resolved absolute), and the co-located Swift target sources grouped by module. A DECLARED-but-missing native dir is surfaced as a broken declaration (exit 2).

  Scaffolded Android apps now resolve their Kotlin source roots through this: `scripts/build-android.sh` runs `pyreon-native wire --android-out=android/app/pyreon-native.srcdirs` after the emit (before Gradle configures), and `build.gradle.kts` prefers that resolved list, falling back to the legacy fixed `node_modules` paths for a flat layout. Existing flat apps are unaffected; monorepo apps now build.

  iOS co-location target wiring (compiling co-located feature `native/swift/` into the runtime target) is a follow-up that pairs with relocating the first feature runtime; the base Swift packages already resolve through `wire` today.

- [#2784](https://github.com/pyreon/pyreon/pull/2784) [`5fc3b9f`](https://github.com/pyreon/pyreon/commit/5fc3b9fda70b8d96a412b08f7e58e6e0df35e8fe) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `@pyreon/toast` works on iOS + Android — and its native runtime is **co-located in the package** (`@pyreon/toast/native/{swift,kotlin}/`), the per-package architecture rather than the monolithic `@pyreon/native-runtime-*`. This is the first package to prove that model end-to-end.

  **Runtime (co-located) — `PyreonToast`** (Swift `@Observable` singleton / Kotlin `object`): a process-global observable queue (add/dismiss/remove/clear), newest-last, distinct monotonic ids, a bounded stack (drops the oldest past `maxToasts`), and an auto-dismiss timer. It ships in `@pyreon/toast/native/`, declared via the package.json `pyreon.native` field, so `pyreon-native wire` aggregates it into a native app build straight from the installed package — no monolith, native tree-shakes to what you import, and a third-party package can follow the same convention.

  **Co-source verify gate** (`scripts/check-native-cosource.ts`, wired into the native-validate CI job): scans every package's `pyreon.native` sources and compiles + smoke-runs them against the stub harness (Kotlin via `verify-kotlin --source`, which gained a path override; Swift via `swiftc -parse-as-library` + run), so a co-located `.swift`/`.kt` can't rot silently now that it lives outside `@pyreon/native-runtime-*`'s own `src/`. Toast's queue behavior is unit-tested this way on both toolchains.

  **Lowering:**
  - `toast("msg")` → `PyreonToast.shared.add("msg", type: "info")` (Swift) / `PyreonToast.add("msg", "info")` (Kotlin). The message is any expression; a renamed import (`toast as notify`) is handled; a literal `{ duration }` (ms → the auto-dismiss; `0` = persistent) lowers.
  - Preset methods `toast.success/error/warning/info/loading("msg")` select the type.
  - `<Toaster />` → a native overlay iterating the reactive queue.

  A new `toast-call` ExprIR kind is threaded through `parse` (gated on the `@pyreon/toast` import) + both emits + the `expr-utils` walkers + `infer-type`. Proven R2 (emit) + R3 (typecheck vs the compiler's `PyreonToast` stubs on swiftc + kotlinc); `native-toast.test.ts` 7 cases + the co-source gate.

  **v1 scope (disclosed):** message + preset type + literal `duration` lower; the other options (`onDismiss`/`description`/`icon`/`action`) are dropped, and `toast.promise()` / `toast.update()` aren't lowered. `<Toaster />` is a minimal message stack (positioning/styling/animation are a follow-up). No device (Simulator/Emulator) proof yet — the runtime is unit-tested by the co-source gate and the emit is stub-typechecked.

- [#3750](https://github.com/pyreon/pyreon/pull/3750) [`5f5bedf`](https://github.com/pyreon/pyreon/commit/5f5bedf81133dc6128486b083cdf59b8496c7c29) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Schema-bearing native modules now compile TOGETHER. PMTC used to emit `PyreonSchemaError` (and `PyreonParseResult`) into every file that declared a schema, so two such files in one Xcode target or Gradle source set failed with `invalid redeclaration` / `Redeclaration` even though each compiled on its own. Both types now live in the native runtime (`PyreonSchema.swift` / `PyreonSchema.kt`) and are declared once. An app must link the updated `@pyreon/native-runtime-swift` / `-kotlin`; emitted code from this compiler no longer declares them.

  `Pet.safeParse(value)` now lowers when `value` holds a typed struct or data class (a signal read, a variable, a call), and when a typed value sits inside an object-literal argument. It is converted through the value's own `Codable` / `@Serializable` encoding by the new runtime helpers `pyreonSchemaInput` / `pyreonSchemaValue`. Previously the whole-value form did not compile, and the nested form compiled but rejected valid data.

  A schema's nested structs now follow a value/type rename: `PyreonZodSchema_BookValue_Author` instead of `PyreonZodSchema_Book_Author` beside `PyreonZodSchema_BookValue`.

  New: `validateSwiftFilesWithStubs` / `validateKotlinFiles` compile several emitted files as one module, the only check that can see a collision between files. `@pyreon/lathe`'s verify uses them when present and reports the result as `report.modules`; a failure there makes the report `broken`.

- [#2779](https://github.com/pyreon/pyreon/pull/2779) [`9d40d85`](https://github.com/pyreon/pyreon/commit/9d40d85f43002f9b53c3cb83236f4a92ba66418b) Thanks [@vitbokisch](https://github.com/vitbokisch)! - PyreonQuery — the native cached data-fetching runtime, the core of `useQuery` on iOS and Android.

  The delta over `PyreonFetch` is exactly what a query library adds over a bare fetch: a **keyed cache with stale-while-revalidate**, so the same `queryKey` shared across screens serves instantly and refetches in the background.

  - `PyreonQueryCache` — a process-global cache shared across every `PyreonQuery` instance (two screens reading `["todos"]` hit the same entry). `invalidate(key)` + `clearAll()`. Swift: `@unchecked Sendable` + `NSLock`; Kotlin: `synchronized` `HashMap`.
  - `PyreonQuery<T>` (`@Observable` / Compose `MutableState`) with the web `useQuery` result contract: `data` (nil until first success), `error` (last failure, nil on success), `isPending` (true only when there is NO data yet AND a fetch runs — a background refresh does NOT flip it, so shown data never blanks), `isFetching` (any in-flight fetch), `refetch()`. `begin`/`resolve`/`reject` mirror `PyreonFetch`, so it drives from the compiler-emitted async harness; `resolve` writes through to the cache. Coroutine-free — the network call is injected — so it stays dependency-light and synchronously unit-testable with a stub fetcher.

  Both runtimes build + pass their unit tests (Swift `swift test`: 4 PyreonQuery cases; Kotlin `verify-kotlin --service=PyreonQuery`: typecheck + smoke) and join the per-service verify + service-coverage gates.

  Deferred (disclosed): mutations, infinite queries, prefetch, cross-instance invalidation, retries/backoff, persistence, and bounded cache eviction. The `useQuery` **compiler lowering** (emitting `PyreonQuery` from `useQuery(() => ({ queryKey, queryFn, staleTime }))`) is a tracked follow-up; until it lands, `useQuery` still warns as unsupported on native — this PR ships the runtime it targets.

## 0.51.0

### Minor Changes

- `geo.start()` compiled on iOS and web and failed to build on Android. (ed5eff8)

  Swift's `PyreonGeolocation.start()` is 0-arg. Kotlin's only overload took a host
  closure — `start(register: (GeolocationHandlers) -> (() -> Unit))` — because
  taking a real location source would drag the Android SDK into a file that must
  stay stub-verifiable. So the SAME source built for two targets and not the
  third, silently, with no warning: the documented "OkHttp-for-WebSocket
  asymmetry".

  That was not academic. `native-counter-android` compiles the SAME `Counter.tsx`
  as `native-counter-ios`, so geolocation could not be added to the shared counter
  example at all — which is why the maps/geolocation matrix row could not be
  raised by a device test even with the runtimes present and the harness working.

  Closed with the seam this runtime already uses twice: a registry plus an
  `installDefault…` guard that only fills an EMPTY slot, mirroring
  `PyreonStorageRegistry` / `installDefaultStorageBackend`. An app that chose its
  own source in `Application.onCreate` is never overwritten.

  The Android-SDK half lives in its own file (`PyreonGeolocationAndroid.kt`).
  That is a gate decision, not a style one: `run-kotlin-tests.ts` EXECUTES only
  modules importing no `android.*` / `androidx.*` / `kotlinx.*`, so folding it
  into the core would silently drop the whole class out of the executing test set
  — the same split already used by `PyreonDatabaseAndroid` and
  `PyreonStorageAndroid`.

  With no source installed, the 0-arg `start()` fails LOUDLY through the same
  error channel a denial takes. A silent no-op would leave `latitude` null forever
  — indistinguishable from "no fix yet", the harder bug to diagnose — so the error
  names the wiring call instead.

  Uses the platform `LocationManager` rather than Play Services'
  `FusedLocationProviderClient`: fused lives in a separate Google dependency this
  runtime does not take, and taking it would force it on every consumer. An app
  wanting fused assigns `PyreonGeolocationRegistry.source` with its own
  implementation — which is what the seam is for. `applicationContext` is used
  internally so a rotated-away Activity is never retained by a running watch, and
  `hasAccuracy()` guards the platform's 0.0 sentinel rather than reporting it as a
  real 0-metre fix.

  The kotlinc stub now mirrors BOTH overloads. Mirroring only the 0-arg one would
  be a SUBSET stub, which manufactures failures for the closure form exactly as an
  over-strict `PyreonPermissions` stub rejected correct code.

  Bisect-verified: reverting the stub reproduces `unresolved reference 'start'` —
  the literal Android build failure. Full compiler suite 245 files / 2501 tests;
  Kotlin runtime smoke tests 8/8; duplicate-declaration gate clean across 87
  top-level declarations.

- `useFieldArray` lowers to native on both targets — dynamic form lists with (9590027)
  stable keys, device-proven.

  - **Runtimes**: `PyreonFieldArray` (Swift `@Observable` / Kotlin
    `SnapshotStateList`) mirrors the web `@pyreon/form` surface one-for-one:
    `items` (keyed rows), `length`, `append`, `prepend`, `insert`, `remove`,
    `update`, `move`, `swap`, `replace`, `values`. Keys are monotone and never
    reused — a removal never re-keys survivors (row identity/focus survives),
    `replace` always re-keys. Byte-aligned contract suites on both platforms.
  - **Compiler**: `useFieldArray(['a'])` lowers on both targets (String-
    specialized v1 — the PMTC form vocabulary is String-typed; initial must be
    an array literal, the useWebSocket literal rule). The load-bearing seam is
    the ACCESSOR UNWRAP: on web `tags.items()` / `tags.length()` /
    `item.value()` are signal calls, natively they are properties — the emit
    strips the parens (For-item params tracked through
    `<For each={tags.items()} by={i => i.key}>`, which lowers to
    `ForEach(tags.items, id: \.key)` / `items(tags.items, key = { it.key })`),
    and the validate stubs mirror the property shape so a paren-keeping emit
    fails both toolchain gates by construction. `move` emits with Swift labels
    (`move(from:to:)`).

  Device-proven in router-demo on both platforms (add renders the row,
  remove-first drops exactly row 0 with the survivor still rendered, count
  tracks length) and bisect-verified by no-oping the runtime `remove()` on
  both.

- Give `useOnline()` a real connectivity monitor on Android, and make the database presence check compile. (d62ce1a)

  - **`useOnline()` on Android reported `true` forever.** `PyreonNetworkStatus` shipped as a pure state container defaulting to online, with a `start(register)` seam for the app to wire its own `ConnectivityManager.NetworkCallback` — and nothing wired it, so the hook could not report the device's real state no matter what the radios did. A new `rememberPyreonNetworkStatus()` self-installs a real callback (seeded from the current state, torn down on leave, degrading to the optimistic default if `ACCESS_NETWORK_STATE` is missing rather than crashing). An app that wants different semantics still calls `start()` with its own registrar. Same shape as the geolocation registry fix: a default that requires a step nobody takes is not a default.
  - **`const found = db.get(c, id); if (found) { … }` compiled on neither target.** Reading a row and branching on whether it exists is the single most common database shape, and `db.get`'s optional record return had no inference model, so the condition emitted a bare optional — swiftc "optional type 'PyreonRecord?' cannot be used as a boolean", kotlinc "condition type mismatch". `database.get` now joins `SERVICE_METHOD_RETURNS`, which also gives Swift the `if let` binding so the body sees the unwrapped value.

  - **Compose state was written from background threads, crashing layout-heavy screens.** Android delivers `ConnectivityManager.NetworkCallback` on a binder thread and OkHttp delivers `WebSocketListener` callbacks on its reader thread. Both drive Compose `MutableState`, so both raced the UI thread's measure/layout and made Compose throw `IllegalArgumentException: Detected multithreaded access to SnapshotStateObserver`. It is load-dependent, so it does not fail every run — it surfaced as a 10,000-row lazy-list test failing while nineteen siblings passed, in an app whose only change was adding `useOnline()`. Connectivity callbacks now register with a main-looper `Handler`, and the OkHttp transport hops every listener callback to the main thread. `PyreonGeolocationAndroid` already did this correctly; the two new call sites had simply diverged from it.

  The first two were found by writing the natural offline-first shape for the Offline/sync matrix row and bisect-verified on device. The threading bug was found BY the device gate; its WebSocket twin was found by auditing the same shape rather than by a failure of its own — no compile-level gate can see either, since the emitted Kotlin typechecks clean with the bug present.

- `useSecureStorage` is real on all three targets — the encrypted secret store (9590027)
  (iOS Keychain / Android Keystore AES-GCM / web in-memory), device-proven.

  The sub-capability was three-quarters missing: the PMTC emit was a warn-drop
  ("deferred v1"), the Kotlin runtime shipped no real backend (in-memory only,
  behind an app-injection requirement the compiler could not satisfy), and the
  web half did not exist, so the shared import resolved on neither web app.

  - **`@pyreon/native-runtime-kotlin`**: `KeystoreSecureBackend(context)` —
    AndroidKeyStore AES-256-GCM over app-private SharedPreferences (no new
    gradle dependency; androidx security-crypto is deprecated and wrapped
    exactly this surface) + a `PyreonSecureStorage(context)` factory, the
    `PyreonDatabase(context)` shape. Fail-closed reads (tampered/undecryptable
    → null).
  - **`@pyreon/native-runtime-swift` + `-kotlin` (BREAKING, pre-1.0)**:
    `write` is now KEY-FIRST — `write(key:value:)` / `write(key, value)`. The
    old `write(value, key)` order was a live hazard: both parameters are
    String, so a positional lowering of the natural TS call
    `sec.write('auth', token)` would have compiled with the arguments crossed
    and stored the secret under the wrong key.
  - **`@pyreon/native-compiler`**: `useSecureStorage()` lowers on both targets
    (Swift `PyreonSecureStorage()` Keychain default; Kotlin Context-threaded
    Keystore default); method calls emit with Swift labels
    (`write(key:value:)`), making a crossed positional call uncompilable.
    Validate stubs mirror the real key-first surface on both toolchains.
  - **`@pyreon/hooks`**: the web `useSecureStorage()` — a module-scoped
    in-memory store (the web has no OS secret store; persisting secrets to
    localStorage would be the exact bug the hook prevents), same key-first
    surface.

  Device-proven in router-demo and bisect-verified on both platforms by
  swapping the defaults to the in-memory backend: iOS's secret survives a
  genuine terminate+relaunch only with the real Keychain; Android's cold
  `PyreonSecureStorage(context)` decrypts the UI's write and the raw prefs
  value is asserted to be ciphertext, not plaintext (encryption at rest).

### Patch Changes

- `useAppState()` now observes the real app lifecycle with zero wiring — the third member of the never-wired class. Swift: the emit calls `PyreonAppState.start()` from `.onAppear` on the stable host (the UIApplication notification observers existed from inception; nothing called them). Kotlin: `rememberPyreonAppState()` installs a `LifecycleEventObserver` on the hosting Activity for the composable's lifetime (ON_RESUME/ON_PAUSE/ON_STOP → active/inactive/background). Both containers gain a sticky `wasBackgrounded` flag — the device-assertable end-state a frozen container can never reach. (a8c9fab)
- A form `onSubmit` that references the form ITSELF — `onSubmit: () => form.setFieldValue('note', '')`, the "clear the field after submit" idiom — now compiles on Android. The Kotlin emit passed `onSubmit` as a constructor argument inside `remember { PyreonForm(…) }`, making the handler body a self-reference in the form's own initializer (`unresolved reference 'form'`), so the shape built on iOS and failed to compile on Android. The emit now assigns `form.onSubmit` after the declaration — mirroring what Swift already did from `.onAppear` — and `PyreonForm.onSubmit` becomes a settable `var`. (8f3b127)
- `useFetch(url, { method, headers, body })` now reaches the wire on iOS and (25b5f5a)
  Android. Every field of that init object was previously read by nobody — the
  native parser only looked at the first argument — so both targets emitted a
  plain GET and an app asking for a POST silently performed the wrong verb with
  no diagnostic anywhere.

  Requests carrying a verb, headers or a body now lower to `PyreonHttp`, which
  had shipped on both runtimes with full verb support and nothing calling it:
  Swift had a live `URLSession` edge no emit reached, and Android had an executor
  interface whose real OkHttp implementation did not exist (`PyreonHttpOkHttp`,
  new here). A non-2xx now rejects rather than being handed to the JSON decoder,
  where it read as "the server sent bad JSON" instead of a 404. Values the
  compiler cannot bake — a computed method, a `JSON.stringify(...)` body — now
  WARN loudly instead of degrading to a GET.

  Two pre-existing breaks in the same container, both fixed here and both hidden
  by the fact that every existing example fetches an array and reads
  `data() ?? []`:

  - a single-object `data()?.field` read emitted `data.field` on Swift, which
    does not compile — the inference reported the container's `data` as
    non-optional even though the web hook, Swift and Kotlin all declare it
    optional, so the member emit stripped the `?.` the author wrote;
  - `error()` in call form inferred `unknown`, so `{f.error() ? … }` emitted a
    bare `Throwable?` as a Kotlin condition ("condition type mismatch").

  `@pyreon/hooks`: `useFetch` takes an optional second argument (`UseFetchInit` —
  `method` / `headers` / `body`), matching the native lowering.

  **`useFetch` decoding on Android now matches iOS.** kotlinx.serialization's
  default `Json` THROWS on a JSON key the target type does not declare; Swift's
  `JSONDecoder` silently ignores it. The emit used the bare default, so the same
  shared `useFetch<T>(url)` against the same server decoded fine on iOS and threw
  on Android the moment the response carried one extra field — i.e. against
  essentially every real API, since a server returning exactly the fields one
  client declares is the exception. Decoding now goes through
  `PyreonFetchJson` (`Json { ignoreUnknownKeys = true }`).

  This was PRE-EXISTING and is not limited to the new verb path — the plain GET
  path decoded the same way. It stayed invisible because the only device-proven
  fetch fixture is a hand-written `quotes.json` whose shape matches its type
  exactly; measured on a real emulator, a 200 response with one extra field
  raised `JsonDecodingException: Encountered an unknown key 'contentType'` while
  the identical iOS run passed.

  Deliberately scoped: `ignoreUnknownKeys` only. NOT `isLenient` (malformed JSON
  is a real error worth surfacing) and NOT `explicitNulls = false`.

- Move OkHttp WebSocket callbacks onto the main thread before they write Compose state. (c8b0cca)

  OkHttp delivers every `WebSocketListener` callback on its own reader thread, and those handlers drive `PyreonWebSocket`'s `MutableState` fields (`isConnected` / `messages` / `lastMessage` / `error`). Writing Compose state off the main thread races the UI thread's measure/layout, and Compose throws `IllegalArgumentException: Detected multithreaded access to SnapshotStateObserver`.

  The race needs a callback to land while a frame is still laying out, so the same commit passes on one run and fails on the next — which is why it read as flake. It is not: `native-router-demo-android` calls `useWebSocket`, and its device gate fails on `tenThousandRowListIsLazyAndDeepRowReachable` (the frame most likely to still be laying out) with exactly that error.

  Every callback now hops to the main looper. `rememberPyreonGeolocation` already passed `Looper.getMainLooper()` to `requestLocationUpdates`; this call site had diverged from that pattern. No compile-level gate can catch the class — the emitted Kotlin typechecks clean with the bug present — so the device gate is the proof.

- Make the native stack publishable — it was `private: true` while `pyreon new --native` shipped and advertised it. (6378982)

  A scaffolded multiplatform app declares five `@pyreon/native-*` packages and
  resolves the Swift/Kotlin runtimes **out of `node_modules`** — XcodeGen consumes
  `../node_modules/@pyreon/native-runtime-swift` as a local SPM package, Gradle
  adds `../../node_modules/@pyreon/native-runtime-kotlin/src/main/kotlin` as a
  source set. So npm is not an incidental channel, it is the required one. With
  every package private, `npm install` could never fetch them: the paths did not
  exist and the native build could not run. That is why multiplatform was
  unusable outside a workspace checkout, regardless of compiler capability.

  Two of the six needed real work, not just a manifest flag:

  **`@pyreon/native-cli` shipped a `.ts` bin.** `bin` pointed at `./src/cli.ts`,
  and the scaffolded builds invoke it as `npx pyreon-native build …` — i.e. under
  **node**. Measured: node cannot execute it even on v26's type-stripping path,
  because the source uses extensionless relative imports (`./build`) that bun
  accepts and node's ESM resolver rejects. Now builds to `lib/` and ships a
  hand-written `bin/pyreon-native.js` that calls `main()` **explicitly** rather
  than relying on `cli.ts`'s `import.meta.main` guard — that guard is Bun-only
  (undefined on Node < 24.2) _and_ is dropped by the bundler, the exact
  combination that shipped `pyreon-lint` as a silent no-op in every published
  version.

  **`@pyreon/native-compiler` had no build at all** — its exports pointed straight
  at `src/index.ts`, so publishing would have shipped raw TypeScript to a
  consumer resolving `import`. Now builds to `lib/` with proper types.

  The four runtime/router packages ship SOURCE by design (Swift files for SPM,
  Kotlin for Gradle) and needed only `publishConfig.access` + `sideEffects`;
  tarball contents verified (Package.swift + Sources; 65 `.kt` files).

  Also fixes `--help`, which exited **1** and printed to **stderr**. For a
  published CLI that breaks any script or CI step checking exit codes, and hides
  usage from a plain `| grep`. Now exit 0 on stdout; error paths unchanged.

  Verified end to end: the built bin runs under **both node and bun**, produces
  byte-identical Swift and Kotlin for both targets, and `check-bin-liveness` now
  covers it — the gate caught the new bin as uncovered and failed closed, which is
  what it exists to do. `publish.ts --dry-run` completes with all six included.

  Nothing is published by this change; it only makes publishing possible.

- `usePush()` now receives notifications with zero app wiring — the receipt half was the never-wired class. Swift: the no-arg `PyreonPushNotifications.start()` (called by the emit from `.onAppear` on the stable host) installs a container-owned `UNUserNotificationCenter` delegate — foreground presentation and taps land in `notificationReceived`, `requestAuthorization` drives `authorize`; `simctl push` exercises exactly this pipeline, credential-free. Kotlin: `rememberPyreonPushNotifications()` registers a NOT_EXPORTED BroadcastReceiver delivery seam on `PYREON_PUSH_ACTION` for the composable's lifetime (an FCM service forwards into the same seam). The APNs token and FCM transport stay app-wired via `start(register)` — the first start of either kind wins. (5abe7c4)
- `<Video src autoPlay? loop? muted? controls? onStatusChange?>` — the canonical video-playback primitive. Web `<video>` (playsinline, media events → `onStatusChange`); iOS `PyreonVideoPlayer` (AVKit `VideoPlayer` over `AVPlayer`, KVO `timeControlStatus` → the same `waiting`/`playing`/`paused` vocabulary); Android `PyreonVideoPlayer` (Media3 ExoPlayer in an `AndroidView`, `Player.Listener`). The create-multiplatform Android template gains the media3 artifacts — and the okhttp artifact the runtime srcDir has required since the networking arc (absent from the template, masked because scaffolds install the runtime from npm, which lagged the workspace; the next release would have shipped scaffolded Android apps uncompilable). (5ca9b4c)
