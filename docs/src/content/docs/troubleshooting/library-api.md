---
title: "Library API-Shape Mistakes"
description: "Common library api-shape mistakes in Pyreon and how to fix them."
---

> **Generated** from `.agents/rules/anti-patterns.md` (the same source as MCP `get_anti_patterns`). Each entry is a real mistake + its fix; where a detector code is listed, the linter / `pyreon doctor` / MCP `validate` catches it automatically.

### [FIXED, 2026-12] A `catch` that calls every failure "not installed".

`try { await import('sharp') } catch { warn('sharp not installed') }` also catches a binary for another platform, a package that sharp needs, a chunk that is gone after a deployment, and, with more than the import in the `try`, a file sharp cannot draw. The reader installs what they have. Ask `isPackageMissing(error, name)` (`@pyreon/ansi/missing-package`, inlined at build), pass the error on as `cause`, and throw or show any other error as it is; the error code alone does not tell the package from one it needs. Reference: `zero/src/sharp.ts`, `document/src/renderers/library.ts`. Locked by the doc-claims gate (`install-hint-hides-error`), which sees only a `catch` next to a `bun add`.

---

### A secret stored with a backup-migratable class, or a class change that can lose it

(#4981): `KeychainSecureBackend` stored every item as `kSecAttrAccessibleAfterFirstUnlock`, which an encrypted iOS backup or a device-to-device transfer moves to another phone, so session and refresh tokens followed the user to a new device. Secrets default to a `…ThisDeviceOnly` class (`afterFirstUnlockThisDeviceOnly`: still readable while locked after the first unlock, which background refresh and push handlers need; `whenUnlocked…` would break them). Changing the class of EXISTING items is the dangerous half: never add `kSecAttrAccessible` to the item query (it is not part of the item's identity, so a query naming the new class misses every old item, and an add then hits `errSecDuplicateItem`), and never delete-then-add to change it (a failed add loses the secret and signs the user out). Re-protect in place with `SecItemUpdate` on read and write, and leave an item whose update is refused readable — but never report a class you did not apply: a write whose requested class is stricter than the one the item keeps returns false (and writes nothing under the weaker class), and the refusal is logged once per key. On Android the equivalent is a Keystore key (never backed up) plus backup rules that exclude the encrypted preferences file. Reference: `packages/fundamentals/storage/native/swift/PyreonSecureStorage.swift`, tests over `KeychainModel` in `native/tests/PyreonStorageTests.swift`, `ANDROID_BACKUP_RULES` in `packages/zero/create-multiplatform/src/scaffold.ts`.

---

### A component or editor that injects a `<style>` element with no CSP escape hatch

An inline `<style>` is refused under `style-src` without `'unsafe-inline'` — a console error on every page and no base layout — and the app had no way to avoid it (`@pyreon/toast`'s `<Toaster>` and `@pyreon/rich-text`'s placeholder rule plus TipTap's own base CSS, #4825). Rule: a package that injects a stylesheet takes a `nonce` (set on the element BEFORE insertion, since CSP checks it then) and an `injectStyles: false` opt-out, and ships the same rules as a `styles.css` export (`sideEffects: ["**/*.css"]`, listed in `files`) locked equal to the injected string by a test. A third-party engine's own injection counts too (TipTap's `injectCSS` / `injectNonce`). Inline `style` props are fine: runtime-dom applies them through CSSOM, which CSP does not restrict. Tests: `toast/src/tests/csp.browser.test.tsx`, `rich-text/src/tests/csp.browser.test.tsx` (a CSP meta tag; the control case proves the violation fires without the fix). `@pyreon/flow` exports `flowStyles` as a string for the app to place and does not inject. `@pyreon/styler` needs neither a nonce nor a file for the rules that it adds in the browser: when its element has no `sheet`, it writes into the linked file of a static page, else into `document.adoptedStyleSheets` (`mount` in `styler/src/sheet.ts`, #5538; `refused-styles.browser.test.ts`).

---

### A compat API that sorts its argument into the wrong shape

Vue-compat `watch` treated any non-ref source as a getter, so `watch(reactive(obj), cb)` — Vue's most common form — called the proxy as a function, threw inside the effect, and never fired; `Array.isArray` also took a `reactive([])` for a list of sources. Classify by the real library's order (ref → function → reactive → array of sources) and warn on anything else. Test: `vue-compat/src/tests/watch-reactive-source.test.ts`.

---

### Formatting with `toLocaleString()` / `new Intl.*Format()` in a component body or JSX, or building money by concatenation

A component runs once, so `value.toLocaleString('en-US', …)` captures the locale once and a later locale change never reaches the text; a formatter constructed in the body is rebuilt on every render (the dominant cost of a list row); `toLocaleString()` with no locale formats with the server's locale on the server and the user's in the browser, so hydration mismatches; and `'€' + n.toFixed(2)` hard-codes a symbol position, separators and minor-unit digits that differ per locale and currency. **Fix**: `@pyreon/format` (`formatCurrency`, `formatNumber`, `formatBytes`, `formatDate`, `formatRelativeTo`, or a reusable `currencyFormatter('EUR')`), which reads the active locale and time zone reactively, caches the `Intl` object, and is request-scoped on the server via `provideLocale`. Also: `new Date('2026-11-18')` for a calendar date is midnight UTC (the 17th west of Greenwich) — pass the string to `formatDate`. No static detector: `pyreon/no-locale-dependent-format` already flags the argument-less calls; telling "inside a component body" from a module-level helper needs scope analysis that a pattern matcher cannot do without false positives on correct code. Pattern: `get_pattern formatting`. Reference: `packages/fundamentals/format`.

---

### Importing `@pyreon/charts` through a pre-0.52 entry point

The main entry is now the engine (`<Chart>` with mark children, formerly `<Plot>` at `/plot`), and the ECharts wrapper is `<EChart>` at `/echarts`, with `/manual` and `/vite` under it. `<Chart options={…}>` from the root is the old wrapper and no longer type-checks.
  - `pyreon check --fix` rewrites each import to the entry that exports the name now, and renames `Plot`→`Chart`, `Tip`→`Tooltip` and the wrapper's `Chart`→`EChart` at every reference.
  - The wrapper is told apart from the grammar by an `options` attribute or a wrapper-only name in the same import.

**Detected by:** `charts-legacy-import` — surfaced by `@pyreon/lint` / `pyreon doctor` / MCP `validate`.

---

### Narrower projections silently drop a new struct field

A layer that copies a shared struct field by field into its own narrower type compiles and renders when a field is added, but loses it. In `@pyreon/charts`, `values2` (a band's second bound) was lost by the value labels, a11y description and tooltip types, and the bubble mark's reader surfaces held pixel `radii` instead of the datum. Rules:
  - When adding a field to a cross-layer struct, grep for every type that restates its shape. Pass by reference where possible.
  - A totality spec must have no unexamined exemptions; a documented limit and an unwritten branch look the same.
  - Classify every field in a total `Readonly<Record<keyof Series, 'data' | 'presentation'>>` so a new field does not compile until classified, and assert every `data` field reaches the reader-facing surface.
  - PMTC limits for these modules: `if (x !== undefined)` narrowing does not carry (use `?? []` / `?? NaN`); a TS `const` lowers to Swift `let`, so rebuild the object instead of assigning a property; index parameters are `number`, not `Double`.
  - Reference: `packages/fundamentals/charts/src/engine/{render,a11y,tooltip}.ts`; locks `series-channels.test.ts`, `show-values.test.ts`, `band-a11y.test.tsx`.

---

### An issue-count window across an `await` on a shared accumulator

Comparing `ctx.issues.length` before and after an await misattributes a sibling's concurrent issues. `@pyreon/validate`'s `.catch` runs its pipeline against a private child ctx (sharing only `path`/`context`) and merges up on success. Length windows are valid only across synchronous code (same family as leak Class A). Reference: `packages/fundamentals/validate/src/core/schema.ts:compiledWithCatch`/`finishCatch`; locked by `src/tests/jit-async-differential.test.ts` — keep async-capable grammar in differential fuzzers, sync fuzzers cannot interleave.

---

### A public union member with no runtime handler

`audit-types` checks interface fields, not union members, so a `kind`/`format` member with no dispatch entry slips through (`@pyreon/document`'s `'json' | 'jsonl'` once threw `No renderer registered`). Every member needs a handler or must leave the union. Related rules from the same package:
  - Each renderer has its own `switch (node.type)`; a missing case with no `default` drops a primitive for that target (docx handles `page-break`).
  - A renderer emitting parsed structured text escapes its delimiters: markdown table cells escape `\` then `|`, and newlines become `<br>` (`renderers/markdown.ts:mdTableCell`).
  - Locks: `tests/json-jsonl-md-table.test.ts`, `tests/integration.test.ts` (docx page-break).

---

### Guarding only the field a report named

When a value can break out of an attribute or style position, enumerate every value that reaches that position and route them through one funnel. In `@pyreon/document`: style values go through `sanitizeStyle` (`cssDecl`/`styleDecls` in `renderers/css.ts`); numerically typed fields (`width`, `height`, `thickness`, `borderRadius`, `size`, `lineHeight`, `gap`, `level`) are coerced with `sanitizeNumber` to a finite number or nothing, since document trees are data and `number` is only a claim. This covers `html`, `email` (whose `heading` once interpolated `level` into the tag name) and `svg` (where a non-numeric spacer string-concatenated into every later coordinate). Test with a parse (no `on*` attribute in the output), not a substring check. Lock: `tests/renderer-attribute-breakout.test.ts`.

---

### A rest-args factory where siblings take an array

`s.union` accepts both `s.union(a, b)` and `s.union([a, b])` (`args.length === 1 && Array.isArray(args[0])` is unambiguous because a schema is never an array), and rejects non-schema or too few members at construction with a `[Pyreon]` message instead of a crash deep in parse. Differential fuzzers need a wide schema grammar, not only a wide input grammar. Reference: `packages/fundamentals/validate/src/composition/union.ts`; lock `src/tests/union-call-forms.test.ts`.

---

### Detecting a schema by a vendor method or by `typeof === 'object'`

Detect Standard Schemas by `~standard.validate`, and gate the duck-type on `typeof value === 'object' || typeof value === 'function'` — ArkType's `type(...)` is a callable carrying `~standard`. Keep the brand check strict so a plain function still fails. `isStandardSchema` (`packages/fundamentals/validation/src/schema.ts`) implements this; `@pyreon/feature`'s `createValidator` and `@pyreon/form`'s `resolveSchemaValidator` check it before any Zod-specific or bare-function branch. Field introspection (`extractFields`) remains Zod-only, so a non-Zod feature dev-warns and needs explicit `initialValues`. Test with the real callable library, not a mock object. Locks: `validation/src/tests/callable-standard-schema.test.ts`, `feature/src/tests/schema-validators.test.tsx`.

---

### Re-declaring the Standard Schema type

The `~standard` contract's one type is `StandardSchemaV1` from the types-only `@standard-schema/spec` (zero runtime code). Import it from there — or from `@pyreon/validation`, which re-exports it, when the package already depends on validation — and spell the issue and result shapes as `StandardSchemaV1.Issue` / `StandardSchemaV1.Result<T>`. Do not write a local `interface { '~standard': … }`: five drifting copies (with two different `StandardSchemaShape`s) existed before 1.0. A package that cannot depend on validation (`@pyreon/zero`, `@pyreon/zero-content`) keeps a local runtime guard typed `value is StandardSchemaV1` that accepts callables (zero: `src/standard-schema.ts`).

---

### Discriminating a Standard Schema result on `'value' in r`

Valibot's failure result carries both `value` (the raw input) and `issues`, so a `'value' in r` check turns a raw valibot schema into a validation no-op that writes invalid data into store state. Failure iff `issues` is a non-empty array. `wrapStandardSchema` mirrors `standardSchemaToValidator` in the same file. Consumer tests of raw Standard Schemas run the full raw-library matrix (zod, valibot, arktype) because each library's result shape differs. Reference: `packages/fundamentals/validation/src/schema.ts:wrapStandardSchema`; lock `src/tests/standard-schema-result-discriminant.test.ts`.

---

### Reading observable properties in an `@Observable` class's `init`

The macro turns a read of `self.x` into an observation registration. When `init` runs inside a SwiftUI view's init, SwiftUI rebuilds the view, constructs a second instance, discards it, and the discarded instance's `deinit` releases process-wide state (for `PyreonRouter`: the deep-link listener, so warm links were dropped). Compute from local parameters only; make helpers `static` and pass values in (`initialPathAllowed`, `resolveChainInStatic` in `packages/native/router-swift/Sources/PyreonRouter/PyreonRouter.swift`). XCTest has no observation context, so only an on-device XCUITest that asserts a warm deep link catches it: `examples/native-router-demo/ios/UITests/PyreonRouterDemoUITests.swift:test_deepLinkOpensTheRouteColdAndWarm`.

---

### Release verification by sentinel, publish with no resume

Rules for release tooling:
  1. `check-published-state` sweeps every published package against npm (`classifyLag`); a sample of sentinels is not a measurement.
  2. `publish-retry` retries only evidence-based transient failures (5xx, dropped sockets) — never 404 (missing Trusted Publisher), 403, the cannot-publish-over conflict (already published), or `E422 Error verifying sigstore provenance bundle`, which is deterministic (for example an empty `repository.url` in the tarball manifest).
  3. An idempotent publish still needs a resume trigger: release.yml `resume-detect`/`resume-publish` rebuild from the release tag, never main, and attempt once per version before warning, since a tag-replay cannot fix a release broken by its own tag. A job that repairs a failed one needs a status function in its `if` (`!cancelled() && …`), and so does every job after it: without one GitHub skips it when any job before it failed, which is the case it exists for (`resume-publish` was skipped that way in four runs).
  4. Match the complete, case-sensitive repository identity before publishing, never a substring. `scripts/release-repository.ts` is shared by the readiness gate and the publisher; Phase 1 rejects missing or mismatched metadata across the whole selected plan before any manifest rewrite or npm publish. A fork sharing the repository-name prefix is a different provenance identity.
  Locks: `packages/internals/test-utils/src/tests/{check-published-state,publish-retry,release-repository,release-provenance-preflight}.test.ts`.

---

### A timeout gate that scans one workflow

`scripts/check-ci-job-timeouts.ts` scans every file in `.github/workflows/`; without `timeout-minutes` a job runs on GitHub's 6-hour default and a hung job holds one of the org's 20 runner slots. The parser skips the nested `on:` keys and accepts a `${{ … }}` expression as a declared budget. A gate's input set is a claim; a narrow one is silently false outside it.

---

### Using an own-key count as a membership test

`@pyreon/validate`'s `.strict()` emitters once short-circuited on `Object.keys(x).length === N`, but field checks read through the prototype chain, so a prototype-carried object and a typo'd key in place of a real one both slipped past the unknown-key scan. The short-circuit must prove each declared key is in `Object.keys(x)`: use `Object.prototype.propertyIsEnumerable.call` (own and enumerable), not `Object.hasOwn`, which also matches non-enumerable own keys. When optimizing a predicate, name what the cheap version assumes and what code establishes it. When two emitters share one predicate, a fuzz whose oracle is their agreement (`is() === parse().ok`) cannot catch it; differential-test against the interpreter. Reference: `packages/fundamentals/validate/src/core/jit.ts:strictShortCircuitMiss`; locks `src/tests/strict-prototype-keys.test.ts`, the schema-paired fuzz in `src/tests/jit-check-differential.test.ts`, and the `.strict()` block in `src/tests/jit-differential.test.ts`.

---

### A callback-or-object union whose OBJECT arm is `Partial<Record<string, unknown>>` silently swallows every callback

(`@pyreon/rocketstyle` `.theme()`, 2026-09). `{ [k: string]?: unknown }` accepts a FUNCTION, so `.theme((t: Anything) => …)` matched the object arm and its `ThemeCb` contract was never consulted: a wrong annotation on `t` compiled, and `@pyreon/atlas`/`@pyreon/loom` carried ~180 `(t: T)` annotations nothing verified. They annotated because the factory hard-coded the theme generic to `{}` — no channel for a token type except a global `ThemeDefault` augmentation (unsafe from a library) or a cast. **Fix: exclude functions from the object arm (`O & { call?: never; apply?: never }`) and give the type a LOCAL channel (`rocketstyle(cfg).withTheme<Tokens>()`, type-only).** General rule: when a parameter accepts "an object OR a callback", prove a mistyped callback is REJECTED — an index-signature object type accepts functions, so the union collapses to its loosest arm. Lock with an `@ts-expect-error` spec. Reference: `rocketstyle/src/types/rocketstyle.ts:ThemeObject` + `src/__tests__/with-theme.types.test.ts`.

A 27-package audit of `packages/fundamentals` (PRs #3642–#3653) found the same few shapes in many packages. Each entry names the class once; the per-package fixes live in those PRs.

---

### Setup-time `onCleanup` had no owner

`onCleanup` registers only while a collector window is open, and only effect runs opened one. Called during component setup it was DROPPED at a root mount, or CAPTURED by the enclosing `<For>`/`<Show>` effect, so adding one row ran the cleanups of rows still on screen. `onCleanup` inside `onMount` was dropped the same way. **Fix (#3653)**: `runWithHooks` and `EffectScope.runInScope` open their own frame (save-then-restore, never reset to a constant) and hand what they collect to the owner's unmount. **Rule: every owner that should receive registrations must open the window itself; a collector only effects open is a collector nothing else can reach.**

---

### Plain-object records keyed by user data hit `Object.prototype`

`groupBy` on a key `constructor` threw, `keyBy` on `__proto__` replaced the prototype, `machine.send('toString')` moved to an `undefined` state, and an error for a field named `constructor` read as already present so the form reported VALID. Six packages had it. **Fix**: `Object.create(null)` for records built from user keys, `Object.hasOwn` for lookups. **Rule: any object whose keys come from data (field names, event names, locale ids, store ids) must not inherit.**

---

### An async gate that attaches its listener after the `await`

`sync`'s relay attached `socket.on('message')` after `await authorize()`, so the client's first frame was lost and a late joiner never synced. **Fix**: listen immediately, buffer until the gate decides, bound the buffer, replay or drop. The same bug class covers a `ws` server socket with no `error` listener, where one malformed frame kills the process.

---

### Inbound cross-tab updates written through the persisting setter

`storage`'s `storage`-event handler set the persisting wrapper, which wrote the value back and undid another tab's removal; it also ignored `key === null`, which is `localStorage.clear()`, so "log out everywhere" left tokens in memory. **Rule: apply external state to the underlying signal, never the persisting wrapper; treat a null key as a clear.**

---

### Request dedupe keyed without credentials, and an abort link released at the headers

`http`'s default dedupe key was `METHOD url`, so two users' concurrent requests shared one response under SSR; separately, the abort/timeout link was cleaned up when headers arrived, so neither covered reading the body. **Rule: a shared in-flight key must include whatever makes the response user-specific; request lifetime ends when the body is consumed, not at the headers.**

---

### A single-flight slot over a request with no deadline, and a protocol step that treats a missing artifact as optional

(`@pyreon/auth`, #4930 / #4931): `createAuth().refresh()` correctly shared one in-flight refresh, but no request to the identity provider had a deadline, so one stalled response left the shared promise pending forever and every later `refresh()` returned it; and the code-exchange path verified the ID token only `if (t.id_token)`, so a response without one completed an `openid` sign-in with no identity and the nonce check skipped. **Rules: every request that a single-flight, dedupe or in-flight slot can share has a deadline covering the body (one abort signal combined with the caller's, timer cleared in `finally`, a typed timeout error the caller can retry on), so the slot always clears; a check that is optional only when the protocol says the artifact may be absent decides from the REQUEST (scope, flow kind) and the app's own configuration, never from the response's own shape — and a discovery document IS a response (a discovered provider without `jwks_uri` is refused, not treated as plain OAuth 2.0). Every construction-time check runs BEFORE the first process-wide registration (a throw after it returns nothing to dispose, so the registration leaks). A deadline option is validated once at the boundary: `0` / `Infinity` disable it, a value above 2^31 − 1 ms (which runtimes clamp to ~1 ms) means none, a negative or `NaN` value throws instead of silently disabling it. A refusal that needs no network (a refresh introducing an identity) runs before the step that can fail transiently, so an outage cannot turn it into a kept session.** Reference: `packages/fundamentals/auth/src/oidc.ts` (`request`, `resolveTimeoutMs`, `discover`, `requiresIdToken`); locks `auth/src/tests/request-deadline.test.ts`, `id-token-required.test.ts`.

---

### Chainable builders that push and `return this`

`validate`'s `.min()`/`.max()` mutated the schema they were called on, so a shared base schema changed under every schema built from it, and a JIT cache made the result depend on parse order. **Rule: builder methods return a copy with the new op (copy-on-write); `withField`-style metadata helpers wrap, never write into the argument.**

---

### Interpolate first, parse markup second

`i18n`'s `<Trans>` substituted `{{values}}` before parsing its `<tag>` syntax, so a user value could open a real component call. **Rule: parse the template's structure before any value can add to it.** Same family as `document`'s renderers trusting hrefs from a shared inline-link helper — sanitize where the data is produced, with a scheme ALLOWLIST checked after stripping control characters and decoding entities.

---

### A reset that clears values but not in-flight work

`form`'s `reset()` left the async-validation version counter unchanged, so a validator that resolved afterwards wrote its error onto the now-empty field. Related in the same package: a submit guard set after the first `await` let a double Enter submit twice, and an event-bound handler that rethrows produces an unhandled rejection because nothing awaits it. **Rules: reset bumps every version/abort token it owns; a re-entrancy guard is set synchronously before the first `await`; a handler bound to a DOM event must not rethrow.**

---

### An element getter read once, before the element exists

`dnd`'s hooks, `useEventListener` (which then fell back to `window`), `useIntersection`, `useElementSize` and `virtual` read their element getter once at setup or on a microtask, so an element behind `<Show>` or mounted later was never registered, with no warning. **Rule: resolve at mount or accept a ref callback, re-resolve on swap, and dev-warn when a target was requested but is still null.**

---

### Pointer gestures without an owner or a cancel path

`flow`'s node drag had no `pointercancel`/`lostpointercapture` handling and did not track the pointer id, so an OS-interrupted touch drag stayed live and an unrelated later pointer moved the node. **Rule: a gesture records its `pointerId`, ignores other pointers, and ends — uncommitted — on cancel or lost capture.**

---

### `setTimeout` delays above 2³¹−1 ms fire immediately

`toast`'s `duration: Infinity` dismissed after ~1ms, and `query`'s uncapped exponential reconnect backoff passed the limit and turned into a reconnect storm. **Rule: cap and jitter every computed delay; treat a non-finite duration as "never", not as a number.**

---

### A schema-chain walker that handles the modifiers it knows and ignores the rest is a silent validation bypass

(`@pyreon/validation` native lowering, 2026-10). The walker's `if (name === 'min') … else if (name === 'email') …` chain had no `else`, so `.refine()` / `.transform()` / `.default()` / `.nonempty()` / `.trim()` / a non-literal `.min(n)` vanished: the emit compiled, `warnings` was empty, and the device accepted input the web rejects. A sibling shape: the recognizers read `declarators[0]` and bailed on `length !== 1`, so `const a = zodSchema(…), b = zodSchema(…)` fell to a VERBATIM emit that compiles on neither target; and a declared schema's `.safeParse(x)` was a static method called through the instance (the `s` DSL had the lowering, the adapters did not). **Rules: a modifier chain needs an explicit `else` that names the dropped modifier (allowlist the genuinely no-op ones: `describe`/`brand`/`readonly`); a one-declarator recognizer must split a multi-declarator statement or warn, never fall through; a lowering that exists in one sibling plugin belongs in the shared model package so the other does not re-derive it.** Every lowering here is proven by compiling the emit (stub swiftc + kotlinc, uncached) — zero warnings is not evidence. Reference: `validation/src/native-plugin/{bound,recognize,safe-parse}.ts` + `native/compiler/src/tests/native-validation-bound-safeparse.test.ts`.

---

### [FIXED, 2026-10] A cross-plugin fact a consumer can IGNORE is a silent drop — make it OPT-IN per caller, and have the source refuse a caller that did not opt in

(the `@pyreon/http` client-middleware instance). `createHttp({ use: [...] })` was compile-time metadata only, so an endpoint call on a `use: [bearer(...)]` client lowered to a native request with NO `Authorization` header — the request source resolved URL, verb, headers and body and simply never read `use`. Adding a `middleware` field to `ResolvedRequest` would not have closed the class: `useFetch`, `useQuery` and `useStream` each build their own request, and any of them that did not know the new field would drop it just as silently. **Fix shape: the caller DECLARES it emits the field (`RequestOptions.middleware: true`), and the source REFUSES — warns by name, stays web — a caller that did not**, so `useStream` (which does not apply middleware) gets a named warning instead of a stream without auth. Same rule inside the array: an entry that cannot lower (`refresh`, `dedupe`, a custom function, a `backoff` callback) keeps the WHOLE client web rather than being dropped, because a request without one of its middleware is a different request. Parity with the web middleware is proven by execution (`native-http-middleware-parity.test.ts`: the web chain and both native runtimes, driven by the compiler's own emitted list, on 28 shared scenarios). Reference: `packages/fundamentals/http/src/native-plugin/{middleware,endpoint}.ts`, `PyreonHttpPipeline` in `PyreonHttp.{swift,kt}`.

---

### [FIXED, 2026-12] "Stays web" with a warning, while the view still reads the declaration, is a broken build that `check` passes

(#5162, the `@pyreon/http` / `@pyreon/query` instance). A recognizer verdict of `null` drops the declaration from the native emit; the component's reads of it stayed, so the output referenced a name nothing declared (swiftc "cannot find 'list' in scope") and a `mutate` handler became an empty closure, with exit 0. A decline only stays a warning when NOTHING reads the name. **Fix shape: the decision is the core's, not each plugin's, and it is made per target where the emit reaches the read**: the parse records a `Refusal` (a declined declaration the component reads, an unreachable import, a call whose recognizer called `fail`, a plain helper that cannot be emitted), and `refusals.ts` `raiseReachedRefusals` raises it for a target only when that target's emit reads it. **Second trap, found in review: never decide a refusal on the parsed IR.** It is target-blind and still holds `<Web>`, both escape hatches and helpers nothing calls, so a parse-time refusal made code an error that built and ran on main (a read inside `<Web>`, an unused helper, a `<NativeAndroid>` read refusing the iOS build too). Never a warning plus an emit that does not build or silently does nothing, and never an error for code the emit drops. Locked by `native-refusal-reachability.test.ts` and `native-http-cross-file-middleware.test.ts`; the golden records each refused fixture as an `error:` entry.

---

### A readonly Proxy that traps only `set` and `deleteProperty`

A Proxy forwards every internal method it does not trap to the target, so `Object.defineProperty`, `Object.setPrototypeOf` and `Object.preventExtensions` (and `Object.freeze`/`Object.seal`, built on them) mutate the source behind the "readonly" view, and `Object.getOwnPropertyDescriptor(ro, k).value` hands out the raw nested object. A readonly view traps all five write methods (`set`, `deleteProperty`, `defineProperty`, `setPrototypeOf`, `preventExtensions`) from one shared handler, and a deep one wraps nested values on BOTH read paths (`get` and `getOwnPropertyDescriptor`, except the invariant-pinned non-configurable non-writable case). Vue 3's own readonly traps only set/delete, so "match Vue" is not a defence. Reference: `vue-compat/src/index.ts:readonlyWriteTraps`; lock: `vue-compat/src/tests/readonly-write-traps.test.ts`.

---

### A scaffold's generated default is production code.

Whatever a template ships is what a deployed app runs until someone replaces it, and "STUB" in a comment does not change that. So a template must not ship: a seeded login outside development (gate it on `import.meta.env.DEV`, so the production build compiles it away); plain-text passwords (use salted PBKDF2 through Web Crypto); `Math.random` secrets (use `crypto.getRandomValues`); a session cookie written by page JavaScript (set it on the server, `HttpOnly; SameSite=Lax`, and `Secure` except on http://localhost); auth state imported into a page by value (it is then bundled into the browser); or a credential that is identical in every generated project (a keystore password: generate it per project, pass it through the environment instead of argv, and store it only in a gitignored, owner-only file). Test the GENERATED output: scaffold it, then drive the generated endpoints with real `Request`s and run the generated scripts. Locks: `create-zero/src/tests/dashboard-auth.test.ts`, `create-multiplatform/src/tests/scaffold.test.ts` ("random per project").

---

### [FIXED, 2026-11] A component that iterates or clones its children must accept every shape the compiler emits, not just `VNode`.

`@pyreon/kinetic`'s stagger renderers filtered children on `'type' in child`, but the compiler lowers literal markup (`<li>Install</li>`) to a pre-built `_tpl` item on the client and `_ssr` raw HTML on the server, so the docs' own stagger example rendered an empty `<ol>`. A forwarded `children` arrives as an accessor, and around a user's own `() => items.map(…)` as an accessor returning an accessor (one `typeof === 'function'` unwrap threw `children is not iterable`). **Rule: flatten children by unwrapping EVERY accessor level and every array/fragment; decorate a `_tpl` item by setting the extras on its element at mount (it has no props to clone), and pass raw server HTML through. Test it through the real compiler: kinetic's browser suite runs `@pyreon/vite-plugin` for exactly this.** Kinetic's group renderers also rebuilt every row on each change, so a removed row never unmounted: a keyed animated list keeps one row per key (`<For by>`), flips that row's `show` to leave, and drops it from its own `onAfterLeave`.

---

### Reading a whole file to upload it, trusting `file.type`, never revoking an object URL, using `fetch` for a large upload (`@pyreon/upload`).

`FileReader` / `arrayBuffer()` holds the whole file in memory; `file.type` and the extension are what the sender's machine claims (use `rules.sniff` for the interface and check content on the server); `URL.createObjectURL` leaks until `revokeObjectURL` (`preview: true` revokes on remove, clear and dispose); `fetch` has no upload progress (`xhrTransport` reports bytes). Also: hand-counting `dragenter` / `dragleave` (they fire on every child: `useFileDrop` counts them), and showing a file name with `innerHTML`. Reference: `packages/fundamentals/upload`, pattern `patterns/upload`.

---

### Date math with `setDate` or `+ 86_400_000` across a DST change

A day is 23 or 25 hours twice a year, so `new Date(t + 24 * 3_600_000)` is not "tomorrow" and `d.setDate(d.getDate() + 1)` depends on the machine's zone. Use `add(date, { days: 1 })` on a PlainDate, or `addInstant(instant, { days: 1 }, zone)`, which keeps the time of day. `@pyreon/time` tests the 23- and 25-hour days against `Temporal`.

---

### `new Date('2026-11-18')` displayed in local time

A date-only ISO string parses as UTC midnight, so formatting it in a zone west of Greenwich shows the previous day. A date-only string is a calendar date; keep it a string (`PlainDate`) and format it as that day, never through a `Date` in the viewer's zone.

---

### `new Date()` or `Date.now()` read in a component body

The body runs once, so the value freezes at mount, and on a server-rendered page the server's and the client's reads differ, which is a hydration mismatch. Read the clock inside an effect or an event handler, and pin it in tests with `setClock`.

---

### `toISOString().slice(0, 10)` as today's date

It is today in UTC, not in the user's zone. Use `today(zone)` from `@pyreon/time`.

---

### Float arithmetic on prices

`0.1 + 0.2` is `0.30000000000000004`, so adding, multiplying by a tax rate or dividing prices as `number` drifts by a cent and the error shows up on an invoice. Keep money as `{ amount: "9.99", currency: "EUR" }` and use `@pyreon/money` (`add`, `multiply`, `percentage`), which computes on `bigint`; `money(0.1 + 0.2, "EUR")` throws on purpose.

---

### `toFixed` (or `Math.round(x * 100) / 100`) as money rounding

It rounds the binary float, so `(1.005).toFixed(2)` is `"1.00"` and `(2.675).toFixed(2)` is `"2.67"`. Round the exact decimal with an explicit mode: `money("1.005", "EUR", { rounding: "halfExpand" })` is `1.01`.

---

### Summing rounded parts, or dividing a total and multiplying back

Three parts of `100 / 3` rounded to 33.33 lose a cent, and per-line VAT summed differs from VAT on the total (three 9.99 lines at 21% give 6.30 against 6.29). Share a total with `allocate` or `split` (the parts sum exactly), and decide whether rounding happens per line or once.

---

### Stepping day by day with `add` to find occurrences, storing every occurrence as a row, anchoring a recurring local time in UTC (`@pyreon/schedule`).

Stepping is slow, clamps the 31st where RFC 5545 skips the month, and misses nth-weekday and set-position rules; expanded rows turn "edit the series" into rewriting thousands of rows; a UTC-anchored 09:00 is 10:00 local after the clocks change. Store the rule (`{ every, on, start, timeZone }`), expand the window with `occurrencesBetween` / `nextOccurrence` / `expandEvents`, keep the wall time and the zone, and convert with `toInstants`. `count` counts the rule's own occurrences, so an excepted date still uses one up. Reference: `packages/fundamentals/schedule`, pattern `patterns/schedule`.

---

### Counting an SLA in hours with `add` (`@pyreon/schedule`).

`add('2026-11-20T15:00', { hours: 8 })` counts nights and weekends. Use `addBusinessTime(start, { hours: 8 }, calendar)` with opening hours, weekends and `holidays` (a list or a predicate; no holiday data is shipped).

---

### Lowering a web "no data" without checking what the library above does with it

A 204 makes `@pyreon/http`'s `.json()` and `@pyreon/feature`'s fetcher resolve `undefined`, but TanStack Query v5 FAILS a query whose `queryFn` resolves `undefined` (`<queryHash> data is undefined`, no retry) while a mutation SUCCEEDS with it, and `useFetch(endpoint(…))` settles with no data. The native lowering mirrors each path (`PyreonQueryDataUndefined` for a query, `resolveEmpty()` / `orEmpty` otherwise); a blanket "204 = success with no data" would make a native query succeed where the web one errors. Read the consuming library's source before claiming a web behaviour. Locked by `native-query-web-parity.test.ts` and the web corpora in `@pyreon/http` / `@pyreon/feature`.

---
