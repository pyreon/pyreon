# Plain Mode — reactive code as plain JavaScript

A module with the `'use plain'` directive, or one importing from `@pyreon/core/plain`, is rewritten by `transformPlain` (`@pyreon/compiler`) before the JSX transform. Both compiler backends then see classic code, so templates, SSR, hydration and native need no awareness of the dialect.

## Lowering

- `let count = state(0)` → `const count = signal(0)`. Every read becomes a tracked call; every write becomes `.set(...)`, including compound, update and logical-assign forms (expression positions keep JS value semantics). A write target is seen through every wrapper TypeScript allows on it — `as`, `!`, `satisfies`, `<T>` and parentheses, in any nesting — by one helper per backend (`targetIdentifier` / `target_identifier`) that every write site asks (`=`, compound, `++` / `--`, destructuring, for-in / for-of heads): `(count as any) = 1` → `count.set(1)`, and a wrapped write that is not rewritten (imported state, a for-in / for-of head) warns exactly as the bare one does.
- `derived(expr)` → `computed(() => expr)`.
- `effect(fn)` gets total tracking: conditionally read state is hoisted into a `void (…)` prologue, so a branch flip or a read after `await` never loses its subscription. Write-only bindings and write targets are never hoisted, so an effect cannot retrigger itself.
- Component props destructuring (`{ name, size = 'm' }`, parameter or body form) becomes live `props.*` reads; a default's own reads are rewritten too, with the other props in scope (`{ a, b = a + count }` → `(props.b ?? (props.a + count()))`). Nested patterns read live paths (`{ user: { name } }` → `props.user.name`); a top-level rest becomes `splitProps(props, [...keys])[1]` (injected as `__plainSplitProps` from `@pyreon/core`), so `{...rest}` stays reactive. The props variable is the first of `props`, `__props`, `__props2`, … bound nowhere in the function (declarations, parameters and catch bindings, nested functions included) and in no enclosing scope, so a component nested in another never shadows the outer's props (`function A({ x }) { const B = ({ y = x }) => … }` → `B = (__props) => … (__props.y ?? (props.x))`), and a closure parameter named `props` does not keep the pattern. Every parameter is in scope for every parameter default (a later one in its TDZ), as in JS.
- A props pattern that `props.*` reads cannot express is KEPT as written, with a warning naming the reason (its props are then read once, not live): a prop or the rest that is written anywhere in the function (`a = 2`, `(a as any) = 2`, `(a!)++`, destructuring or a for-of head; `rest = {}` would write the emitted `const`); a body `var` that re-declares a prop or the rest (`var a = String(a)` starts with the prop's value); a read site where a FREE NAME OF THE PASTED TEXT means something else — a read is pasted as `(props.k ?? (default))`, so its free names are the props variable and the default's names, a prop the default reads contributing its own props variable and default names transitively (flattened once per default, so a chain is linear and a cycle ends), never its local name: `{ a = count } … var count = 1` or `(count) => b` with `{ a = count, b = a }` keep the pattern, while `{ a, b = a }` read under `(a) => …` stays live; an inner `props` keeps it only when the component takes `props` whole and destructures it in the body; a default that reads a binding not yet initialized where JS evaluates it — a later parameter, the pattern's own or a later key, or its rest — outside a function that is not immediately invoked (TypeScript's error 2373 rule): JS throws a TDZ `ReferenceError` there when the prop is missing, while the pasted default would read the initialized binding, so the kept pattern still throws (`{ a = b }, b`, `{ a = c, c }`, `{ a = (() => b)() }, b` keep it; `{ a = () => b }, b` stays live). The sink that collects a default's reads (`defaultSink` / `DefaultSink`) carries the not-yet-initialized names (`tdz`: the pattern's names and the later parameters', each key leaving once its default is behind it) and the count of open non-IIFE functions (`lazy`). A prop read in a local `enum` initializer is NOT handled: enum initializers are not walked, so it compiles exactly as on main (it reads the removed local; read `props.<key>` there); `scripts/plain-no-regression.ts` checks that output equals main's. The pass that finds one reruns with that pattern kept (`transformPlain` / `transform_plain` loop over `plainPass` / `plain_pass`, keyed by the pattern's start), so a component with none of these compiles exactly as before. The warning is `<name> <reason>: props destructuring kept, read once, not live. <action>.` — one shared tail, one action per reason: `a` is written → write a local copy instead; `a` is re-declared with `var` → rename the `var`; `count` (or a whole `props` parameter) is re-bound where `b` is read → rename that inner binding; `b` is read before it is initialized → declare it before that default. Lock: `plain-props-kept.test.ts` EXECUTES each output against the same source with the state as a plain `let` (and asserts the live output of shapes that must stay live); the liveness test of `plain-scope-oracle.test.ts` and the liveness check of `scripts/plain-no-regression.ts` (`livenessInputs`) fail on a pattern kept for no reason; the props describe of `plain-scope-oracle.test.ts` tracks destructured props (plain, renamed, defaulted, nested, beside a rest, body form) through every read and write shape.
- Destructuring assignment onto state (`[a, b] = [b, a]`) becomes an IIFE over temporaries seeded with `.peek()`: `((v) => { let t0 = a.peek(), …; ([t0, t1] = v); a.set(t0); …; return v })(rhs)`. The pattern keeps its own shape (iteration, defaults, rest, nesting); defaults read the temporaries so `[a, b = a] = [5]` gives `b = 5` exactly as JS.
- `signalOf(x)` → the bare signal prefixed with `SIGNAL_OF_MARK` (`/*@pyreon:signal*/x`); `key: signalOf(key)` restores the shorthand `key`. The mark is the pre-pass → JSX-pass contract: the JSX auto-call reads a bare known signal inside JSX, so both JSX backends treat a marked identifier as the signal itself at every bare-signal-as-read site (`isSignalRead` / `is_signal_read`: the auto-call collector, the dynamic and fixed-deps classifiers, the bare `_bindText`/`_bindDirect` fast path, the component-child carve-out) — identity on every element path. A comment, so PMTC and source maps see the same bare reference, and classic code (which never contains it) compiles byte-identically. Locks: `compiler/src/tests/plain-signalof-identity.test.ts` (shape × path × mode, four implementations), `runtime-dom/src/tests/compiled-plain-signalof.test.tsx` (the receiver `.set()`s it). `state.from(sig)` / `derived.from(sig)` adopt an existing signal as a plain binding (the declaration becomes the bare expression).
- A component-body `if (<reactive>) return <jsx>` wraps the rest of the body in a returned accessor, so the branch re-evaluates.
- The Vite plugin also transforms `.ts`/`.mts` modules carrying the marker (`detectPlain` gate).

## Three laws

1. A read is a read: it yields the value everywhere an expression is evaluated — destructuring and parameter defaults (a props default's reads too), computed keys, decorators, class fields, `accessor` fields, abstract members and static blocks, `import()` options, `#p in x`. Positions evaluated once (a decorator, a class field, a static block, a default) read the value ONCE; code that wants the signal itself writes `signalOf(count)`. A decorator that gained a call is parenthesized (`@count.x` → `@(count().x)`, `@count(1)` → `@(count()(1))`).
   - **Not rewritten:** reads inside `namespace` / `module` / `declare global` bodies and `enum` initializers are left as written, exactly as before. Write `count()` there.
   - Scope: Plain Mode files are ES modules, so always strict. Every statement list (function, block, `switch`, `try` / `catch` / `finally`, class static block, the module) is walked after ONE enter-a-body step (`enterBody` / `enter_body`) that binds the functions declared at its own level (body-less `declare function` and overload signatures included) and every `var` it hoists, before any of it runs. A function declaration binds in its nearest block only; nothing but `var` leaves a block. A named function or class expression binds its own name inside itself. Parameter decorators resolve outside the function. A function's parameters have a scope of their own, outside the body's: a default sees the parameters and the outer scopes, never the body's own `var` / function names (`function f(a = count) { var count = 1 }` reads the state). `plain-walk-structure.test.ts` checks no statement list is walked another way.
   - The oracle overrides the checker in two places where TypeScript and the language disagree (checked against Node): a class decorator of a named class expression (`@dec(count) class count {}` — decorators run before the class's own name is bound), and a parameter default against a function declared in the body (the body's declarations are in a scope the defaults cannot see).
   - Tests: `plain-container-walk.test.ts` (a read is rewritten in every container), `plain-scope-oracle.test.ts` (the TypeScript checker as oracle: a shadowed name is not; every output parses; writes through every wrapper by the use oracle `resolveUses`, run on the source and on the output, so both directions hold without lining occurrences up), `plain-assertion-writes.test.ts` (exact output of both #5149 classes), the oracle over the fuzz in `plain-native-equivalence.test.ts`, and `scripts/plain-no-regression.ts` (wherever main agreed with the checker, this build must too).
2. Liveness comes from position.
3. Arguments are values; module exports are live. `export let x = state(0)` exports the signal, and the Vite plugin's registry feeds importers (classic and plain) via `knownSignals`. Assigning to an imported binding warns.

## Deep state

- A literal object or array initializer lowers to `signal(createStore(<literal>))`. The outer signal makes the root read a tracked call, so JSX children, attributes and props stay live with no downstream changes; the store proxy gives per-key updates (`todos.push(t)`, `user.name = x`).
- Whole reassignment `user = v` becomes `signal.set(createStore(v))`; later mutations on the new value still track.
- `state.raw(v)` opts a literal out: shallow signal, replace semantics, member mutation warns. A non-literal argument is always shallow.

## Project-wide mode

`pyreon({ plain: true })` passes `plain: true` to `transformJSX` for every non-`node_modules` module; `transformPlain(…, { force: true })` then runs even without a marker. A `'use classic'` directive opts a module out. A forced module WITHOUT a marker always takes the JS pre-pass (activation is not part of the byte-parity dialect, and an older per-platform native binary would return a `null` verdict and silently skip it). zero forwards the option to its SSR sub-build (`INNER_PYREON_OPTION_DISPOSITION.plain = 'forward'`).

## Unsupported shapes (each emits a warning)

- Deep mutation on shallow state (`state.raw` or non-literal) — replace the object instead.
- Rest inside a nested props pattern, computed props keys, a default on a nested props object.
- Compound assignment or `++` on a deep-state binding; `for (x of …)` writing state.
- Assigning (directly or by destructuring) to derived or imported state. (A written prop keeps its pattern as written — see above.)

Plain code that reaches the runtime unprocessed throws `[Pyreon] state() … reached the runtime`; the diagnose catalog explains the fix.

## Codemod and readiness report

`pyreon plain [paths] [--write] [--json]` runs `migrateToPlain` (`@pyreon/compiler`) per binding:

- `x()` → `x`, `.set` → assignment (an arrow returning the write becomes a block body, keeping `undefined`), `.peek` → `untrack(() => x)`.
- `.update(fn)`: a simple callback is substituted with GRANULAR edits (so rewrites of other bindings inside the body survive); anything else — and ANY `.update` inside an effect/computed, where a substituted read would subscribe — becomes `x = (fn)(untrack(() => x))`, the exact untracked read `_update` performs.
- Identity uses (passed, stored, `.subscribe`, a component prop) → `signalOf(x)`; inside call arguments / component props in TS it emits `signalOf<typeof x>(x)` because TypeScript otherwise infers from the contextual type. A bare signal in a JSX child or DOM attr stays a plain read (the compiler auto-calls it either way). A bare-signal COMPONENT prop is the one place the two forms differ at runtime: classic auto-calls it into a live getter, `signalOf` passes the signal; a prop typed to accept a callable — the only kind the classic bare form typechecks against — reads both the same (the round-trip fuzz covers it).
- Declines: called with arguments, `.set`/`.update` result used, reassigned binding, mixed declaration, and EXPORTED signals (importers still call `x()`).
- Marker names that collide with a binding anywhere in the file are imported under `plain*` aliases; kept reactivity specifiers keep their `type` modifier.
- Object-literal signals become `state.raw`, because the codemod never changes semantics.

`runtime-dom/src/tests/plain-roundtrip-fuzz.test.tsx` is a round-trip oracle: seeded classic programs → codemod → compile both → compare DOM behaviour.

## Integrations

- **PMTC**: `parsePyreon` runs the same pre-pass via the `@pyreon/compiler/plain` subpath; a plain file emits the same Swift/Compose as its classic twin. The total-tracking `(void (…), expr)` prologue lowers to `expr` (a `SequenceExpression` whose leading elements are all `void` — any other comma expression still warns); before that, PMTC fell back to an empty string for the whole derived value.
- **Reactivity Lens**: plain warnings appear as `plain-mode` findings in `analyzeReactivity`.

## Rust mirror

`native/src/plain.rs` (napi `transformPlain`) mirrors the pre-pass. `transformJSX` prefers it when the binary exports it; a throw falls back to JS, while a `null` result is a verdict.

- Byte equality of code and warnings is the contract, locked by `plain-native-equivalence.test.ts` (shape corpus plus 300 fuzz seeds in CI).
- The JS implementation is the oracle. Any dialect change lands in both implementations in one PR.
- The port's `Magic` replicates the MagicString subset used (left-before-right insert ordering at one position, call order within a side) and preserves JS `Set` insertion order with ordered `Vec`s.

## Tests

- `compiler/src/tests/plain.test.ts`, `plain-migrate.test.ts` — emit shapes.
- `runtime-dom/src/tests/plain-mode.test.tsx` — DOM updates, per-key deep state, classic/plain equivalence, SSR + hydrate.
- `vite-plugin/src/tests/plain-mode.test.ts` — cross-module exports, including deep and raw.
- `native/compiler/src/tests/native-plain-mode.test.ts` — PMTC emit equality; `native-plain-parity-fixes.test.ts` — the prologue lowering + emit determinism (per-file name counters reset on every emit).
- `core/src/tests/plain-markers.types.test.ts` — marker types (thunk `derived`, `signalOf`, `state.from`).
