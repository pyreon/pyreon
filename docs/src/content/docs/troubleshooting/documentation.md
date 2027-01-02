---
title: "Documentation Mistakes"
description: "Common documentation mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### Demote body headings when a markdown level is structural

`@pyreon/mcp`'s changelog splits versions on `## `. A changeset body with its own `## Title` is indented under a bullet, the parser strips the indent, and the heading becomes a fake version. `demoteBodyHeadings` (`packages/tools/mcp/src/changelog.ts`) demotes h2→h3 and floors at h3. Test with synthetic bodies that plant a heading; a spec over the real CHANGELOG only covers its current state.

---

### Forgetting to update all surfaces

AGENTS.md, docs/, README, llms.txt, llms-full.txt, MCP api-reference must all stay in sync

---

### Outdated examples

Examples must compile and run — no pseudocode in docs

---

### Gating a value while adjacent prose restates it unchecked

The prose is what people follow, so it rots while the gate stays green (the krausest submission README pinned a version twelve minors stale and told readers to run `npm ci` where no lockfile existed). Either gate every surface that restates the value or replace the restatement with a pointer. Match only the exact form that contradicts (`@pkg@^x.y.z`) so historical narrative stays writable. Gate: `scripts/check-krausest-entry.ts` (`checkReadme`), tested in `packages/internals/test-utils/src/tests/check-krausest-entry.test.ts`.

---

### Literal backslashes in manifest string values

`renderStringLiteral` in `packages/internals/manifest/src/render.ts` escapes `\` first, then backticks and `${`. If that order is reverted, a value containing `` \` `` closes the template literal early and `api-reference.ts` fails to parse — look for a parse error in a generated region after `bun run gen-docs`.

---

### `<Playground code={…}>` in docs (deprecated)

String-blob code with nested template-literal escaping breaks easily. Use `<Example file="./examples/<topic>/<slug>" />`. `scripts/migrate-playground-to-example.ts` and `scripts/batch-fix-example-types.ts` convert old usages.

---

### `<Example>` components that require `props.shared`

Accept `{ shared?: Signal<T> }` and fall back to a local signal (`const count = props.shared ?? signal(0)`) so the example also works standalone. Reference: `docs/src/examples/reactivity/signals-read-write-react.tsx`.

---

### `as never` casts on accessor-form JSX attributes

Reactive attributes use `attr={() => …}`. If an attr's type in `packages/core/core/src/jsx-runtime.ts` lacks the `| (() => T | undefined)` variant, add it there (as `aria-selected`/`aria-disabled`/`aria-hidden` do) instead of casting at the call site.

---

### Looking a binding up by its NAME in an emitter

A set such as `_signalNames.has(e.name)` answers for every binding of that spelling, so a parameter, a loop variable or a callback's local that is spelled like a signal, a prop or a module constant is emitted as the outer one. Swift and Kotlin build that and say nothing: `(id) => id + props.id` becomes `id + id`.
  - Ask with the identifier NODE (`ownerHere(e.name, e)`, `isNearerName(e, ctx)`, `declByName(name, ref)`): `scope-resolve.ts` knows the binding of each one.
  - A set of locals kept during the emit is not enough: it misses a local whose type is unknown and keeps names of a scope that has ended. The TYPES of the locals are such a set (`ctx.locals`): a list of statements enters it with `enterList`, which hides what the list declares itself, and a local whose type is unknown hides the outer one (`bindLocal`).
  - The test is one rule over all combinations, not a list of known cases: give the OUTER binding another name, and nothing in the output may change but that name (`nearest-binding-pairs.test.ts`).

---

### Matching a hook by its bare callee name misclassifies a same-named user function, a foreign import and an aliased import

PMTC compared `callee.name === 'useOnline'` at about sixty sites, so a user's own `useOnline` lowered to the framework container, `import { useOnline } from './my-hooks'` was claimed as `@pyreon/hooks`, and an aliased import matched nothing and dropped the declaration with no warning. Fixed once at the AST seam all sites read: `canonical-names.ts` renames the AST (alias to canonical, and what the app declares under such a name to an own name, `own-names.ts`). A name that is neither imported nor declared still lowers, deliberately, since snippets omit imports. Resolve what a name is bound to before a recognizer keys on it. Reference: `packages/native/compiler/src/canonical-names.ts`; tests `canonical-names.test.ts`, `hook-binding.test.ts` and the `check-native-golden` corpus.

---

### Making room for a name by asking about the file, not about the scope

An alias (`announce as say`) was written back to the export's own name, and what the app had under that name gave way only where it was a function that is called somewhere in the file. A local `announce` then called the framework, a prop `effect` that the component called lost its key, and a constant `signal` kept the alias from being lowered. Two things that can have one name need two spellings for every scope: `own-names.ts` gives whatever the app declares under the name of an export a spelling of its own, and takes it back in what the compiler writes. Lock such a rule with the product of the names and the kinds of declarations, against the output for a free name (`native-own-names.test.ts`): a corpus of real files holds almost none of these pairs.

---

### SwiftUI presentation modifiers on `EmptyView()` never present

`EmptyView` is not in the render tree, so `.sheet`/`.alert`/`.popover` attached to it are inert, and it still typechecks. PMTC's `<Modal>` anchors to `Color.clear.frame(width: 0, height: 0).sheet(…)`. Compose composes a `Dialog` node and has no such requirement, so check each target on a device when the mechanisms differ. Reference: `packages/native/compiler/src/emit-swift.ts` (Modal); test `examples/native-counter/ios/UITests/PyreonCounterUITests.swift`.

---

### Special-case emitters that return before the generic modifier tail

The generic tail turns `data-testid` into `.accessibilityIdentifier` / `Modifier.testTag`. Emitters that return early (`emitSwiftLink`/`emitKotlinLink`, `emitKotlinToggle`, the `<WebView>`/`<ChartWebView>`/`<FlowWebView>` hosts) dropped it, so the element could not be selected in device tests. When writing or touching any special-case emitter, audit which tail responsibilities it skips (test ids, a11y props, layout).
  - Swift wrappers such as `PyreonLink` need `.accessibilityElement(children: .contain)` so the identifier survives flattening and the child stays queryable.
  - A host that lowers some props itself passes them in the tail's `omit` set, from its own handled-prop registry (e.g. `background` is the page's background on a WebView).
  - A handler emitter that special-cases the parameter must still delegate the body to the one generic action emitter; otherwise block-bodied handlers (`onMessage`, `onSelect`, …) lower to empty closures.
  - Keep stubs at fidelity: the kotlinc `Switch` stub lacked `modifier` and rejected the corrected emit.
  - Tests: `canonical-primitives.test.ts`, `flow-webview-native.test.ts`, `chart-webview-native.test.ts`, `webview-reverse-bridge.test.ts` in `packages/native/compiler/src/tests/`.

---

### XCUITest cannot deliver Return or Escape to a simulator app

Nor Backspace or forward-delete, via `onKeyPress` or `.keyboardShortcut`. Before fixing an iOS keyboard path, log what the app receives. Drive Space for activation on iOS and assert Enter/Escape on Android. `XCUIElement.hasFocus` is not a reliable focus signal. If a failure does not match the source, uninstall the stale `.xctrunner` from the simulator and rerun.

---

### Android root activity needs `android:configChanges`

Without it, rotation or a dark-mode switch recreates `MainActivity` and every emitted `remember { mutableStateOf(...) }` resets. Declare `keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode`. `ActivityScenario.recreate()` ignores `configChanges`, so test by changing orientation or `UiModeManager.setApplicationNightMode` and asserting the activity instance is unchanged. Test: `packages/zero/create-multiplatform/src/tests/android-config-changes.test.ts`.

---

### Read XCUITest element types and frames off the device

Dump `app.debugDescription` once before writing assertions. A container with `.accessibilityElement(children: .contain)` appears as `otherElements` (so a `<Link>` id is not in `app.buttons`); `<Scroll>` appears as `scrollViews`; `<Toggle>`'s outer element spans the row, so tap `element.switches.firstMatch` rather than `element.tap()`, which lands in label space and does not flip.

---

### An XCUITest drag must not start or end in an auto-pan band

XCUITest resolves a drag's destination once, before the gesture starts. A flow connect drag pressed or held inside the canvas's 40pt auto-pan band (`autoPanOnConnect`, default on) pans the graph under the pointer, so the release misses the handle's 6pt drop radius by however many frames ran — a timing race that passes locally and fails on slower CI (`test_directNativeFlowRendersNodes` failed 9 of 13 CI attempts, 0 of 7 locally). Measure the endpoints' distance from the canvas edges first; move them out of the band, or turn auto-pan off in a fixture that does not assert it, and assert the viewport did not move during the drag so a regression fails instead of flaking.

---

### Conditional-import predicates must match every call shape

`packages/native/cli/src/build.ts:conditionalKotlinImports` adds an import when emitted Kotlin contains a symbol. Match `/\.foo\s*[({]/`, not `includes('.foo(')`: `<Link>` emits the trailing-lambda form `Modifier.clickable { … }`. The `validate-kotlin` loop concatenates stubs into one unit, so it cannot catch a missing import; only a real Gradle build can. When touching one arm, cross-check the emitter's trailing-lambda surface (`grep -ohE "\.\w+ \{" emit-kotlin.ts`) and avoid over-matching (`combinedClickable` is not `.clickable`). Test: `packages/native/cli/src/tests/build.test.ts`.

---

### A URL-to-route rule with no test fails on the SHAPE everyone uses, and passes on the shape its author tried

(native deep links, #3984): `PyreonDeepLink` folded a URL's host into the route only when the path was EMPTY, so `myapp://about` worked and `myapp://item/42` arrived as `/42`, with the first segment silently gone. Both runtimes shipped that, and neither had a test for the URL-to-path step (the tests fed `receive(path:)` directly), so the only thing that could find it was sending a real link to a real simulator. The rule is now one pure function over `(scheme, host, path)` on both platforms: a custom scheme's host is the first segment, a web link's host is its domain and is ignored. Keep it pure and string-typed so it is testable without constructing a `URL` / `Uri` (the Kotlin verify stub's `Uri` has fixed null fields), and test both shapes plus the real `URL` parse. Device-check a link channel COLD and WARM: they are separate code paths (launch intent vs `onNewIntent`; initial `pending` vs live listener).

---

### Every route entry, cold or warm, goes through the guard

(native routers): a router whose guards run only from `push`/`replace` leaves the INITIAL path ungated, and the initial path is where a cold-launch deep link lands — a web page doing `location.href = "<scheme>://<guarded route>"` opens the app on a page whose `beforeEnter` refuses it, while the same link into a running app is gated. Run the matched chain's `beforeEnter` over the initial path at construction (`initialPathAllowed` in both `router-swift` and `router-kotlin`); a refusal falls back to the root (on a tab router: the FIRST tab, because selecting the target's tab would still render its root, which may be the refused path) and contributes no params. Global `beforeEach` guards cannot run there (they are registered after construction) and must not be re-applied to the standing path when added later (registering `beforeEach { false }` would eject the user), so a guard that must cover a cold link belongs on `beforeEnter`. Test cold entry with the DEFAULT `initialPath` and no live listener (`PyreonDeepLink.reset()` first): with a listener registered, `receive` takes the warm, already-gated `push` path and the test passes against the bug.

---

### An integer literal in a position that EXPECTS a Double is an Int unless something says otherwise

(PMTC, #3956): Kotlin never coerces an integer literal into a `Double`, and Swift drops a local's annotation, so `const ZERO: Double = 0`, `const MARKS: Double[] = [0, 1]`, `function zero(): Double { return 0 }`, `half(0)` and `half(geo.latitude ?? 0)` each failed one target or both. The issue named two spellings; probing showed every position that names a Double, so the fix is the RULE, not the spelling. `contextual-double-literals.ts` runs after the other float passes and sets `float` on an integer literal wherever a Double is declared or required (module/local/signal initializers, returns, call arguments to a known function, parameter defaults, and the partner of a `??`/`||` whose other side infers Double); `Double` is read by NAME (`type Double = number` is the documented alias) as well as inferred. Locked by `native-contextual-double-literals.test.ts`, compiled with the real `kotlinc`/`swiftc` and bisect-verified (removing the one call reproduces the issue's exact Kotlin errors). An Int context must stay an Int: the control specs keep the pass from widening every number.

---

### A reactive boundary must not mount an unchanged child again

`<Show>`'s accessor can return the same compiled element on each run. `mountReactive` (`packages/core/runtime-dom/src/nodes.ts`) skips the teardown then, or the page would lose focus, scroll and local state for nothing. It records the value only after the teardown and resets the record when a newer generation supersedes the run (counter `runtime.mountReactive.identitySkip`). An array is skipped when every element is the same object as at the last mount (a snapshot, so `signal.trigger()` after an in-place mutation still mounts again). Test with a second update that keeps the verdict constant, compiled through the real `transformJSX`: `packages/core/runtime-dom/src/tests/show-child-retrack.test.tsx`. **An element that is shown again must be alive (#3955, #5433).** At first each boundary, then the item, brought a dead build back to life; a place that forgot (the keyed reconciler, a `fallback`) froze the content at its last value. Now nothing dies: a compiled element is a recipe, each mount calls `t()` and owns the build with its cleanup (`_take` in `late.ts`), and two mounts are two elements. A spec that asserts a re-shown `<Show>` shows the OLD text encodes the bug.

---

### A code generator must typecheck and run its output

String assertions only prove the emitter agrees with itself. `@pyreon/lathe`'s first pass had six bugs its unit suite missed: an `Infer` import that makes PMTC reject a native module; the response generic on `.query<T>()` instead of `useQuery<T>`; no `schema: standardSchema` on the client (so `@pyreon/http` rejects a 200 at runtime); `{ response }` emitted only for bare `$ref`; `x?: T` where the schema infers `x?: T | undefined` under `exactOptionalPropertyTypes`; mock fixtures with a wrong field, imported from the package root.
  - Include a fixture consumer that typechecks and runs the output (`examples/lathe-bookshelf`, `test:e2e:lathe`; `packages/tools/lathe/src/tests/generated-typecheck.test.ts`).
  - Read the target library's exports map and option types (`mock`/`MockRoute` from `@pyreon/http/mock`, `standardSchema` from `@pyreon/http/schema`).
  - Emit any opt-in capability the generated code depends on.
  - Test: `packages/tools/lathe/src/tests/generate.test.ts`.

---

### Order emitted `const` declarations by dependency

`const` is not hoisted, so a model referencing a later one throws `Cannot access 'X' before initialization` on import. Sort topologically with name tie-breaks for byte-identical output; break genuine cycles (including self-references) with `s.lazy(() => X)` on back edges only; a module that inlines rather than imports must carry the transitive closure. Test by evaluating the emitted module, not inspecting its text. Reference: `packages/tools/lathe/src/core/graph.ts`; test `tests/graph.test.ts`.

---

### Emitter allowlists hide everything outside them

A hand-maintained allowlist in an emitter plus a test enumerating it hides everything outside it that falls through to a verbatim emit. In PMTC this shipped `Math.sign`/constants as `Math.x` in Swift, spreads emitting `()` or wrong precedence, helper `.length` as `.count` (graphemes, not UTF-16 units), and a view interpolated into a string.
  - Make the test total over the language surface (a hand-written ECMAScript `Math` member list, not the runtime's), requiring each member to lower and compile or warn by name.
  - Pick the validation rung by what the failure is: name-resolution and arity errors need a typecheck (`swiftc -parse` accepts `Math.sign(-3)`); a different answer needs execution against the web's own result, computed in the test.
  - `min`/`max`/`hypot` are variadic; a single argument is valid.
  - A diagnostic that cannot separate the broken case from correct emit is not worth its false-positive rate: an "untypeable `.length` receiver" warning was removed because most hits were already-correct arrays; add type information instead (helper return types, `<For>` row params typed from `each`).
  - When a shape cannot be lowered faithfully, emit the closest approximation (for `{ ...p, ...q }`, the last source) so misuse fails at its use site, not a silently compiling fall-through.
  - Reference: `packages/native/compiler/src/{math-lowering,spread-lowering,jsx-helper-call}.ts`; tests `native-math-totality`, `native-length-helper-receiver`, `native-object-spread-shapes`, `native-jsx-helper-call` (`.test.ts`).

---

### Every spec-controlled string is an injection surface for a code generator

A spec's `title`, `summary`, `description`, `enum`, parameter names, `pattern` and paths all land in emitted source. Sanitize per lexical context, and apply each sanitizer at every site that reaches that context.
  - Line comment: collapse every line terminator (`\n`, `\r`, U+2028, U+2029) — `safeLineComment`.
  - Block comment: break `*/` as `*\/` — `safeBlockComment`.
  - String literal: escape all four line terminators and C0 controls, round-tripping — `q`.
  - `JSON.stringify` leaves U+2028/U+2029 raw; re-escape before pasting into source — `jsonLiteral`.
  - Regex literal: refuse `/` and all four line terminators (`REGEX_LITERAL_TERMINATOR`); both `emit/schema.ts` and `mockPath` in `emit/mock.ts` go through the escape-aware `regexLiteral`, which must not double-escape `\/`.
  - Parameter names in type position: path names use the same `ident()` normalization as their placeholder; query names are wire names, kept verbatim and quoted.
  - Docs output: escape `|` and newlines in Markdown table cells, strip control characters from double-quoted YAML scalars (`CONTROL_CHARS`), and quote wire names and enum values in fenced usage snippets.
  - Guard on the output: every emitted module must parse and execute, for a spec hostile in every string, without setting an injected global. A grep for regex literals in emitters cannot tell them from path templates.
  - Reference: `packages/tools/lathe/src/emit/{writer,schema,mock,docs}.ts`; tests `tests/injection.test.ts`, `tests/docs-emit.test.ts`, `tests/schema-emit-edges.test.ts`.

---

### An import guard fed by a hardcoded name list silently disables itself for every name not on it

(the PMTC alias-import guard, 2026-10). It suppressed a claim when the tag was imported from another package, but it could only judge names whose import `parse.ts` RECORDED — and the recorder kept a fixed set (`Element`, `Row`, `Col`, …). An untracked name was "claimed", so a plugin's new tag would have been claimed even from `./mine`, with no error and no test failing. Every element now carries what its name stands for (`bindingOf`), and a claim asks that (`elementClaims` in `element-lowering.ts`). **Rule: a guard and the list that feeds it must share one source; a second list "kept in sync by comment" is the silent hole.** Locked by `tests/element-lowering.test.ts` (third-party claim from `./mine` is left alone; bisect: guard ignored → 7 specs and the `element-lowering-user` golden entries fail).

---

### An element rewritten to a built-in one, and then looked up by its name again

(PMTC element dispatch). A retag's result went back to the start of the dispatcher, where a plugin or a component of the app could claim it by its tag: `<Element>` beside the app's own `const Stack = attrs({ component: Element })` became that component, and `<Stack>` itself went round without end. The compile then ends with "Maximum call stack size exceeded", or, because the dispatcher calls itself in tail position and JavaScriptCore turns that into a loop, never. A step that replaces a node by something the compiler knows hands it to the step behind the lookup (`emitSwiftUnclaimedElement`), and a lookup that follows names of the app remembers which ones it has passed.

---

### An `island()` call read as text

The server writes an island's name into the page and the browser looks its loader up under that name, so the name in the call and the name in the registry have to come from ONE reading of the call. A regular expression missed what a formatter or TypeScript adds (a comma behind the last argument, a type argument, `as const`, a comment with `name:`), and a plain `.ts` file was read for the registry only. Such an island either stops with "island() has no name" or stays on the page without ever becoming interactive. Read the call from the syntax tree, once, for both users, and give each file the path that Vite uses as its id (links followed, forward slashes), because the name contains it. Examples in strings, comments and regular expressions must stay inert. Reference: `packages/tools/vite-plugin/src/island-calls.ts`; `island-calls.test.ts` builds every form with Vite and compares the names in the running app.

---

### Backend parity masking the same invalid emit in both compilers

Parse emitted source independently and keep fallback assertions alive without the optional binary. Prop inlining and signal auto-calls use the same original AST offsets, so compose their edits before emission; static hoist declarations terminate explicitly before a following JSX statement. Controls: `packages/core/compiler/src/tests/jsx-composed-edits.test.ts`, the curated syntax corpus and seeded fallback grammar.

---

### A global `keydown` listener per command, a hand-kept list of commands, a palette built from a `div` (`@pyreon/command`)

A bare `window.addEventListener('keydown', ...)` fires while the user types in a field, differs between macOS and Windows (`metaKey` against `ctrlKey`; use `mod`), and registers twice when the module loads twice — give the command a `shortcut` and let `@pyreon/command` register it through `@pyreon/hotkeys` once, while the command is registered and enabled. A list of commands someone keeps in sync with the screens goes stale (it offers "Mark paid" on a page with no invoice): `useCommand` in the screen, so the list is true by construction and the shortcut is released on unmount. A palette that is a positioned `div` has no inert background and no focus return: use `<CommandPalette>` (a native modal `<dialog>`). Reading a title once (`title: i18n.t('save')`) pins the locale: pass a function. Reference: `packages/fundamentals/command`, pattern `patterns/command`.

---

### Positioning calendar events by hand, an all-day event that ends on its own day, rows keyed by index (`@pyreon/calendar`)

Pixels computed from a `Date` in a component put overlapping events on top of each other, lose an event across midnight and are wrong on the 23 and 25 hour days — `createCalendar` places events with pure layout functions (column packing, lanes) and a wall-clock grid with defined DST behaviour. An event's `end` is exclusive: an all-day event on the 18th ends on the 19th (`allDay(date)` makes the pair); one that ends on its own day is a single moment. A wall clock without a `timeZone` is floating (it shows the same clock in every zone), "9:00 in Prague" needs `timeZone: 'Europe/Prague'`. Key rows by `occurrence.key` (`<id>:<original start>`, the same in every window), not by index. Fetch the window `onRangeChange` reports, not every event. Edit through `onEventChange` (return `false` to refuse; the calendar shows the change at once and rolls it back), never with your own drag handlers, never by mutating the events array on drop; edit a recurring series with `chooseScope` and `applyEventChange`, not by moving its first event. Reference: `packages/fundamentals/calendar`, pattern `patterns/calendar`.

---
