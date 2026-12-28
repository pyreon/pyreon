---
title: "@pyreon/store — API Reference"
description: "Global state management — Pinia-inspired composition stores returning StoreApi<T>"
---

> **Generated** from `store`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [store](/docs/store).

Composition-style global state management built on @pyreon/reactivity signals. Stores are singletons identified by string ID — the setup function runs once, returning signals (auto-tracked as state), computeds (pass-through), and functions (auto-wrapped as actions with onAction interception). The returned StoreApi provides batch patching, mutation subscription, action hooks, reset, and dispose. On the server every request gets its own store registry automatically (through @pyreon/runtime-server); setStoreRegistryProvider() installs a registry of your own for other contexts. Under @pyreon/server and @pyreon/zero each request's store state reaches the browser by itself, in string AND streamed rendering (after the shell, after each late Suspense boundary, at the end; only the top-level fields that changed, which the browser patches, so a late write never resets a field the visitor changed; an unserializable store is reported and left out; CSP nonce; never for a redirected or guard-refused page; `ssr: false` stores never): the server writes the page's `__PYREON_TRANSFER__` scripts from the registry a store access uses (your provider's included), and the store applies them itself when its module loads, then each later streamed script.

## Multiplatform

**Tier:** Service backend — the API is shared; the native runtimes host it

defineStore lowers to @Observable singleton (Swift) / mutableStateOf object (Kotlin); cross-screen state device-proven

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- defineStore(id, setup) — composition stores, singleton by ID
- Auto-classifies setup returns: signals as state, functions as wrapped actions
- Store-owned effect scope — setup/plugin computeds+effects die on dispose(), never with the first-creating component
- StoreApi with patch(), subscribe(), onAction(), reset(), dispose()
- Global plugin system via addStorePlugin() — plugins may return a dispose-time cleanup
- SSR isolation per request, automatic with @pyreon/runtime-server; setStoreRegistryProvider() for a registry of your own
- Devtools subpath export — live registry introspection (getRegisteredStores/getStoreById/onStoreChange)
- Persistence by composition — return useStorage() signals from setup (no persist middleware needed)
- resetScope('user') ends every store at sign-out; `{ perUser: false }` keeps one

## Complete example

A full, end-to-end usage of the package:

```tsx
import { signal, computed } from '@pyreon/reactivity'
import { defineStore, addStorePlugin, resetAllStores, defineSchemaStore } from '@pyreon/store'

// Define a store — setup function runs once per store ID.
// Signals → tracked state, functions → wrapped actions.
const useCounter = defineStore('counter', () => {
  const count = signal(0)
  const double = computed(() => count() * 2)
  const increment = () => count.update(n => n + 1)
  return { count, double, increment }
})

// Use anywhere — singleton, no provider needed:
const { store, patch, subscribe, onAction, reset, dispose } = useCounter()
store.count()       // 0 — reactive signal read
store.increment()   // wrapped action — triggers onAction listeners

// Batch-update multiple signals:
patch({ count: 42 })
// Or functional form for complex updates:
patch((state) => state.count.set(99))

// Subscribe to mutations:
const unsub = subscribe((mutation) => {
  console.log(mutation.type, mutation.events) // 'direct' | 'patch'
  console.log(mutation.state) // lazy snapshot, built on first read
})

// Action interception:
onAction((ctx) => {
  console.log(`${ctx.name} called with`, ctx.args)
  ctx.after((result) => console.log('Action returned', result))
  ctx.onError((err) => console.error('Action failed', err))
})

// Reset to initial values:
reset()

// Global plugin system:
addStorePlugin((api) => {
  api.subscribe((mutation) => {
    console.log(`[${api.id}] ${mutation.type}`)
  })
})

// SSR: each request gets its own store registry automatically.
// A registry of your own (a test harness, another renderer):
import { setStoreRegistryProvider } from '@pyreon/store'
import { AsyncLocalStorage } from 'node:async_hooks'
const als = new AsyncLocalStorage<Map<string, unknown>>()
setStoreRegistryProvider(() => als.getStore()) // undefined: no scope of yours
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`defineStore`](#definestore-function) | function | Define a composition-style store. |
| [`defineSchemaStore`](#defineschemastore-function) | function | Define a schema-validated store (a separate export from `defineStore`, so a plain store's bundle never carries the… |
| [`SchemaStoreApi`](#schemastoreapi-type) | type | Return type of the schema-driven `defineStore` overload — STRICTLY TYPED from the schema. |
| [`DeepPartial`](#deeppartial-type) | type | Recursive partial — every property optional at every depth. |
| [`SchemaStoreConfig`](#schemastoreconfig-type) | type | Config object passed as the 2nd arg of the schema-mode `defineStore` overload. |
| [`SchemaStoreContext`](#schemastorecontext-type) | type | Argument passed to the schema-mode `setup` function. |
| [`StoreApi`](#storeapi-type) | type | The object the `defineStore` hook returns. |
| [`addStorePlugin`](#addstoreplugin-function) | function | Register a global store plugin. |
| [`setStoreRegistryProvider`](#setstoreregistryprovider-function) | function | Install a store registry of your own. |
| [`resetStore`](#resetstore-function) | function | Remove ONE store from the registry by ID. |
| [`resetAllStores`](#resetallstores-function) | function | Clear the ENTIRE store registry. |
| [`dehydrateStores`](#dehydratestores-function) | function | For a CUSTOM server: under `@pyreon/server` / `@pyreon/zero` store state reaches the browser by itself (string and… |
| [`hydrateStores`](#hydratestores-function) | function | For a CUSTOM server's snapshot: pages rendered by `@pyreon/server` / `@pyreon/zero` need no call (the store applies… |
| [`StoreState`](#storestate-type) | type | Derive the UNWRAPPED per-field value shape of a store from its api object — the inverse of `SignalsOf`. |
| [`StoreActions`](#storeactions-type) | type | Derive the ACTIONS surface of a store from its api object — the plain function fields of the setup return (schema… |
| [`signal`](#signal-function) | function | Convenience re-exports of the four `@pyreon/reactivity` primitives a `setup()` function reaches for constantly, so a… |

## API

### `defineStore` `function`

```ts
<T extends Record<string, unknown>>(id: string, setup: () => T, options?: StoreOptions) => () => StoreApi<T>
```

Define a composition-style store. The setup function runs once per store ID — inside a store-OWNED effect scope, so `computed()`/`effect()` created in setup belong to the STORE (disposed by `dispose()`), never to the component whose mount happened to create the store first (a component unmount cannot freeze a singleton's computeds). Setup returns an object whose signals become tracked state and whose functions become interceptable actions. Returns a hook function that produces a StoreApi with `.store` (user state/actions), `.patch()`, `.subscribe()`, `.onAction()`, `.reset()`, and `.dispose()`. Stores are singletons — calling the hook twice with the same ID returns the same instance; redefining an ID from a DIFFERENT setup function dev-warns once (the existing instance wins). `options.ssr` (default `true`) includes the store in the SSR state payload; `ssr: false` keeps it out of the HTML (a session, a token) and ignores any incoming server snapshot.

**Example**

```tsx
const useCounter = defineStore('counter', () => {
  const count = signal(0)
  const double = computed(() => count() * 2)
  const increment = () => count.update(n => n + 1)
  return { count, double, increment }
})

const { store, patch, subscribe, reset } = useCounter()
store.count()       // 0
store.increment()   // reactive update
patch({ count: 42 })

// Never serialized into the page, never seeded from it:
const useSession = defineStore('session', () => ({ token: signal('') }), { ssr: false })

// Not the signed-in user's: resetScope('user') leaves it alone.
const useSidebar = defineStore('sidebar', () => ({ open: signal(true) }), { perUser: false })
```

**Common mistakes**

- Calling `useCounter()` expecting a new instance — stores are singletons by ID. The setup runs once; the registry returns the same `StoreApi` for every later call with that ID until `resetStore(id)` / `resetAllStores()`
- Reading `store.count` without calling it — signals are functions; use `store.count()` to read
- Calling `store.count.set()` for multi-field updates instead of `patch()` — separate `.set()` calls each notify subscribers; `patch()` batches them into ONE `type: "patch"` mutation
- Tests without the `@pyreon/testing/vitest` setup file and without a reset — the store persists in the global registry across test cases, leaking state into the next test. Add the setup file, or `afterEach(() => resetAllStores())`
- Returning a non-signal, non-function value from `setup` (a plain object/array) and expecting it to be reactive — only signals become tracked state. Classification is duck-typed: signals = `.set` + `.peek`, computeds = `.dispose` (and not a signal), everything-else-callable = action. A plain object is none of these and is passed through inert
- Mutating state by reassigning `store.count` — it is a frozen accessor; write via `store.increment()` (an action) or `patch({ count })`. Direct property assignment is silently ineffective
- Passing a schema config (`{ schema, initial }`) to `defineStore` — schema-validated stores are `defineSchemaStore(id, config)`. `defineStore` takes a setup function only (dev builds throw with this pointer)
- Registering an `addStorePlugin` AFTER the store was first created and expecting it to apply — plugins run only at creation time. The already-created store never sees it (see `addStorePlugin` mistakes)
- Defining the same id twice with different setups (or editing a store module under HMR) and expecting the new setup to apply — the registry returns the FIRST instance; the second definition dev-warns once per id and is otherwise inert until `resetStore(id)` or a full reload
- Expecting persisted state to need a middleware — return `useStorage()` (from `@pyreon/storage`) signals from setup instead; a StorageSignal IS a signal, so it classifies as state and `patch`/`reset`/`subscribe`/`dehydrateStores` all flow through it (cross-tab sync included)

**See also:** `StoreApi` · `addStorePlugin` · `resetStore` · `defineSchemaStore`

---

### `defineSchemaStore` `function`

```ts
<S, U extends Record<string, unknown> = {}>(id: string, config: SchemaStoreConfig<S, U>) => () => SchemaStoreApi<SignalsOf<InferSchema<S>> & U>
```

Define a schema-validated store (a separate export from `defineStore`, so a plain store's bundle never carries the validation bridge). Accepts a `TypedSchemaAdapter` (from `@pyreon/validation` — Tier A.1) OR a Standard Schema-compliant schema (Tier A.2, e.g. raw zod 3.24+ / valibot 1.0+ / arktype 2.0+ / Effect Schema) plus an `initial` state. Field types are inferred from the schema — zero manual annotations. Returns a hook whose `store` exposes per-field signals at the top level alongside any setup-returned actions/computeds. `set` (full replace) and `patch` (partial merge) validate every write through the schema; direct signal writes (`store.field.set(v)`) bypass validation by design as an escape hatch for hot paths. The PARSED initial is written to signals — zod `.default()` / `.transform()` work correctly. Async validators are rejected at `defineSchemaStore`-time. For libraries without Standard Schema support (yup, joi, ajv, io-ts, etc.), users author a 5-10 line adapter (Tier B) matching the `_infer` + `parse` shape.

**Example**

```tsx
import { zodSchema } from '@pyreon/validation'
import { computed, defineSchemaStore } from '@pyreon/store'
import { z } from 'zod'

const UserSchema = zodSchema(z.object({
  name: z.string().min(1),
  age: z.number(),
}))

const useUser = defineSchemaStore('user', {
  schema: UserSchema,
  initial: { name: '', age: 0 },
  setup: ({ state }) => ({
    // state.name: Signal<string>  ← inferred from schema
    // state.age:  Signal<number>
    greet: computed(() => `Hello, ${state.name()}`),
  }),
})

const u = useUser()
u.store.name()                              // Signal read
u.store.greet()                             // computed
u.set({ name: 'Alice', age: 30 })           // validates + replaces
u.patch({ age: 31 })                        // validates merged + writes only changed
u.store.age.set(-1)                         // direct write — bypasses validation
```

**Common mistakes**

- **Direct signal writes bypass validation.** `store.fieldName.set(v)` writes directly to the underlying signal — the schema is NOT consulted. Intentional escape hatch for hot paths, but easy to hit by accident. Use `.set(full)` or `.patch(partial)` for guaranteed validation
- **Top-level fields only get signals.** Nested objects (e.g. `prefs: { theme: "light" }`) remain as VALUES inside the parent signal. To mutate a nested field: `patch({ prefs: { ...store.prefs(), theme: "dark" } })`. Recursive signal-ization is NOT supported — would require library-specific schema introspection
- **Async validators are unsupported.** If the schema validator returns a Promise, `defineStore` throws at definition-time. Use `@pyreon/form` for async refinements, or validate manually before calling `.set()`
- **`initial` is validated ONCE at defineStore-time.** A bad initial throws immediately (fail-fast). The PARSED initial (defaults applied, transforms run) is what gets written to signals — `z.string().default("Alice")` with `initial: { name: undefined }` yields `store.name() === "Alice"`
- **Reserved StoreApi keys can't be schema fields.** `set` is reserved on the returned API. A schema with `set: z.string()` throws at defineStore-time. Rename the schema field
- **setup() return-value collision with schema fields throws.** If your setup returns `{ name: ... }` but `name` is also a schema field, defineStore throws. Schema field signals always live on `store` at the top level — actions/computeds named identically would silently overwrite them, so the check is strict
- **`patch((s) => ...)` (functional form) skips validation.** The functional patch receives raw signals and is an explicit escape hatch. Use object form `patch({ key: value })` for validated writes
- **`onValidationError` callback suppresses the throw.** When set, validation failures invoke the callback with `{ issues, op }` and skip the write — state stays at its previous value. Without the callback, the same failure throws. Choose the mode that matches your UX (e.g. callback → show toast; throw → developer-time error boundary)

**See also:** `SchemaStoreApi` · `SchemaStoreConfig` · `SchemaStoreContext` · `StoreApi`

---

### `SchemaStoreApi` `type`

```ts
interface SchemaStoreApi<TRaw, TStore = SignalsOf<TRaw>> extends Omit<StoreApi<TStore>, "state" | "patch"> { readonly state: TRaw; set(next: TRaw): void; patch(partial: Partial<TRaw>): void; deepPatch(partial: DeepPartial<TRaw>): void; update<K extends keyof TRaw>(key: K, fn: (current: TRaw[K]) => TRaw[K]): void }
```

Return type of the schema-driven `defineStore` overload — STRICTLY TYPED from the schema. Two type params: `TRaw` = the schema-inferred field VALUES (`InferSchema<S>`), and `TStore` = the `.store` shape (per-field `Signal`s + setup-returned actions/computeds). Extends `StoreApi<TStore>` with four validated mutation methods, every one checked against the real field types at compile time (no manual annotations, no casts): `set(next: TRaw)` REPLACES the whole state atomically; `patch(partial: Partial<TRaw>)` SHALLOW-merges top-level fields; `deepPatch(partial: DeepPartial<TRaw>)` recursively merges nested plain objects while REPLACING arrays / class instances / primitives; `update(key, current => next)` transforms a single field via callback whose value is typed `TRaw[K]` (covers add / remove / map / filter / object-key-delete in one method). `state` is the typed field-value snapshot `TRaw`. All four validate the merged result against the schema and throw on failure (or invoke `onValidationError` if configured). Escape hatches (unvalidated by design): the FUNCTIONAL `patch(fn)` form and direct signal writes (`store.field.set(v)`).

**Example**

```tsx
const u = useUser()  // SchemaStoreApi<{ name: Signal<string>; prefs: Signal<{theme: string}> }>
u.set({ name: 'Alice', prefs: { theme: 'dark' } })   // full replace, validated
u.patch({ name: 'Bob' })                              // shallow per-field replace, validated
u.deepPatch({ prefs: { theme: 'dark' } })             // deep-merge nested objects, validated
u.update('items', items => items.filter(x => x.id !== 1))  // transform single field, validated
```

**Common mistakes**

- Passing the wrong shape to `set` — it requires the FULL state matching the schema. Use `patch` / `deepPatch` for partial updates
- Expecting `set` to silently merge — it REPLACES. Use `patch` (shallow) or `deepPatch` (recursive) to merge with current state
- Using `patch({ prefs: { theme: "dark" } })` expecting other `prefs` keys to survive — `patch` is SHALLOW, the whole `prefs` object is replaced. Use `deepPatch` for nested-object merging
- `deepPatch` REPLACES arrays / class instances / Dates — it only recurses into PLAIN objects. To merge an array, use `update` with a callback
- Using `update` for multi-field changes — it transforms ONE top-level field at a time. For multi-field updates, use `patch` / `deepPatch` / `set`
- Calling `update` on a setup-returned action/computed key — `update`'s key is constrained to the schema FIELD names only (typos and non-field keys fail typecheck). Actions/computeds are not writable state
- Expecting the FUNCTIONAL `patch(fn)` form to validate — only the OBJECT form (`patch({ … })`) runs through the schema. The `patch(state => …)` callback is a raw-signal escape hatch, unvalidated by design (same as direct `store.field.set(v)`)

**See also:** `defineSchemaStore` · `DeepPartial` · `StoreApi`

---

### `DeepPartial` `type`

```ts
type DeepPartial<T> = T extends ReadonlyArray<unknown> ? T : T extends object ? { readonly [K in keyof T]?: DeepPartial<T[K]> } : T
```

Recursive partial — every property optional at every depth. Used by `SchemaStoreApi.deepPatch` as the partial-shape constraint. Arrays and primitives pass through unchanged (because `deepPatch` REPLACES them); only plain objects get the recursive optional treatment, matching the runtime merge semantics.

**Example**

```tsx
// State { count: number; prefs: { theme: string; density: string } }
// DeepPartial admits:
deepPatch({ count: 5 })                          // primitive field
deepPatch({ prefs: { theme: 'dark' } })          // partial nested object — density survives
deepPatch({ prefs: { theme: 'dark', density: 'compact' } })  // full nested object
// Arrays REPLACE — DeepPartial<T[]> = T[], must pass full array shape
```

**Common mistakes**

- `DeepPartial<T[]>` is `T[]` (no element-level optionality) — arrays REPLACE in `deepPatch`. To mutate array contents, use `update`
- Class instances (Date, Map, Set) keep their full shape under `DeepPartial` — they are NOT plain objects and replace wholesale

**See also:** `SchemaStoreApi`

---

### `SchemaStoreConfig` `type`

```ts
interface SchemaStoreConfig<S, U> { schema: S; initial: InferSchema<S>; setup?: (ctx: SchemaStoreContext<InferSchema<S>>) => U; onValidationError?: (issues: FieldIssue[], op: "set" | "patch" | "init") => void }
```

Config object passed as the 2nd arg of the schema-mode `defineStore` overload. `schema` accepts either a Pyreon `TypedSchemaAdapter` (from `@pyreon/validation`) or a Standard Schema-compliant instance — duck-typed at runtime. `initial` is validated once at definition time; the parsed (coerced) value is written to signals. `setup` (optional) runs once at store-creation; it receives the per-field signals + validated mutation helpers. `onValidationError`, if provided, replaces the default throw-on-invalid behavior — useful for non-fatal UX (e.g. show a toast instead of crashing the render).

**Example**

```tsx
defineSchemaStore('user', {
  schema: zodSchema(z.object({ name: z.string(), age: z.number() })),
  initial: { name: '', age: 0 },
  setup: ({ state, set, patch, reset }) => ({
    greet: computed(() => 'Hi, ' + state.name()),
  }),
  onValidationError: (issues, op) => toast.error(`${op}: ${issues.length} errors`),
})
```

**Common mistakes**

- `schema` must carry the type-inference brand — pass `zodSchema(z.object(...))`, not `z.object(...)` directly (for the Tier A.1 path). For Tier A.2 (Standard Schema), pass the raw schema — auto-detected via `~standard`
- `initial` is REQUIRED and is type-checked against `InferSchema<S>`. A bad shape is a TypeScript error
- `setup`-returned keys MUST NOT collide with schema field names — defineStore throws at construction

**See also:** `defineSchemaStore` · `SchemaStoreContext`

---

### `SchemaStoreContext` `type`

```ts
interface SchemaStoreContext<T> { state: SignalsOf<T>; set: (next: T) => void; patch: (partial: Partial<T>) => void; reset: () => void }
```

Argument passed to the schema-mode `setup` function. `state` is the per-field signals map (`state.name` is `Signal<string>` etc.). `set` / `patch` / `reset` are validated mutation helpers — calling them from inside setup actions is the canonical way to write validated state.

**Example**

```tsx
defineSchemaStore('counter', {
  schema: zodSchema(z.object({ count: z.number().nonnegative() })),
  initial: { count: 0 },
  setup: ({ state, patch }) => ({
    inc: () => patch({ count: state.count() + 1 }),    // validated
    dec: () => state.count.update(n => n - 1),         // BYPASSES validation — can go negative
  }),
})
```

**Common mistakes**

- `state.x.set(v)` skips validation — for guaranteed validation, call `set`/`patch` from the context
- `state` contains SIGNALS, not values. Read via `state.x()`; assign via `set`/`patch` or direct `state.x.set()`

**See also:** `defineSchemaStore` · `SchemaStoreConfig`

---

### `StoreApi` `type`

```ts
interface StoreApi<T> { store: T; id: string; state: Snapshot<T>; patch(p: Partial|fn): void; subscribe(cb): () => void; onAction(cb): () => void; reset(): void; dispose(): void }
```

The object the `defineStore` hook returns. `store` is the user state + actions; `id` the registry key; `state` a plain-value snapshot getter (signals read via `.peek()`, no tracking — safe to log / serialize). `patch` batch-updates signals; `subscribe` fires per mutation with `{ storeId, type: "direct" | "patch", events }` (per-key `{ key, oldValue, newValue }` events); `onAction` intercepts wrapped actions (`ctx.name`, `ctx.args`, `ctx.after(fn)`, `ctx.onError(fn)`); `reset` restores each signal to its setup-time `.peek()` value; `dispose` is the full teardown — runs plugin cleanups, unsubscribes all listeners, stops the store-owned effect scope (disposing every computed/effect created in setup or plugin bodies), and removes the store from the registry.

**Example**

```tsx
const { store, patch, subscribe, onAction, reset, dispose } = useCounter()
patch({ count: 42 })                       // object form — batched
patch((s) => { s.count.set(s.count.peek() + 1) }) // functional form: real signals
const off = subscribe((m) => console.log(m.type, m.events))
onAction((ctx) => { ctx.after((r) => log(r)); ctx.onError((e) => report(e)) })
reset()      // signals → setup-time values
dispose()    // teardown + registry removal
```

**Common mistakes**

- `patch({ typoKey: 1 })` drops the key — it WARNS in dev (`[Pyreon] patch(...): key "typoKey" is not a signal field`) and is silent in production. Object-form patch only writes keys that are signal fields; computeds/actions are not patchable
- Worrying about `__proto__` keys in patch payloads — membership is checked against the store's signal-field Set FIRST, so unknown keys (including `__proto__`-shaped keys from parsed JSON) never touch anything; a LEGITIMATE signal field named `constructor`/`prototype` IS patchable
- Expecting `dispose()` to leave setup-created effects running — dispose stops the store-owned scope: every `computed`/`effect` from setup (and plugin bodies) is disposed with the store. An orphaned `StoreApi` reference still reads signals but its computeds are frozen
- Expecting `reset()` to restore the "last good" or current-default value — it restores the value captured by `.peek()` when `setup` first ran. A signal whose initial value was itself derived at setup resets to THAT, not to a fresh recomputation
- Reading `.state` and expecting it to be reactive — it is a one-shot plain snapshot via `.peek()` (no tracking). Reading it inside an `effect`/`computed` will NOT re-run on change; read `store.x()` for reactive access
- Keeping a destructured `store`/`patch` reference after `resetStore(id)` — the old `StoreApi` keeps working but is detached from the registry; the next hook call creates a NEW instance and your stale reference points at the orphan
- Returning the `subscribe` / `onAction` disposer and never calling it — listeners live until disposed (or the store is disposed); in long-lived stores this leaks

**See also:** `defineStore` · `addStorePlugin`

---

### `addStorePlugin` `function`

```ts
(plugin: StorePlugin) => () => void  // StorePlugin: (api) => void | (() => void)
```

Register a global store plugin. The plugin runs ONCE per store, at first creation of that store, receiving its full `StoreApi` — for logging, persistence, devtools, etc. Runs for every store created AFTER registration. The returned function removes the plugin again, for a test or a hot reload. A plugin may RETURN a cleanup function — it runs on that store's `dispose()` (for external resources: timers, sockets, sync loops); `effect()`/`computed()` created in the plugin body need no cleanup because plugins run inside the store's effect scope (auto-disposed). Plugin throws are caught and (dev-only) `console.warn`ed so one bad plugin cannot break store creation — but in production a throwing plugin fails completely silently. The plugin chain is uncached: cost is O(stores × plugins) across all fresh store creations.

**Example**

```tsx
// Register BEFORE any store hook is first called.
addStorePlugin((api) => {
  api.subscribe((mutation) => {
    console.log(`[${api.id}] ${mutation.type}:`, mutation.events)
  })
})
```

**Common mistakes**

- Registering AFTER a store was already created — plugins run only at creation. Stores already in the registry never receive the plugin. Register at module init before the first hook call, or `resetStore(id)` to force re-creation through the plugin chain
- Relying on a plugin throw surfacing in production — errors are swallowed with only a dev-mode `console.warn`. A plugin that throws in prod silently does nothing; make the plugin itself defensive
- Calling `api.subscribe` / `api.onAction` in a plugin without ever disposing — those listeners live for the whole store lifetime; in tests they accumulate across cases unless `resetAllStores()` runs in cleanup
- Tearing down plugin-created `effect`s manually in the returned cleanup — unnecessary: plugin bodies run inside the store's effect scope, so reactive primitives are auto-disposed on `dispose()`. The returned cleanup is for EXTERNAL resources (timers, sockets, subscriptions to other systems)
- Registering many plugins and not noticing the cost — the chain is uncached and runs per fresh store creation (O(stores × plugins)); the `store.pluginRun` perf counter scales exactly with this
- Assuming plugin registration is idempotent — `addStorePlugin` pushes onto a list every call; registering the same plugin twice runs it twice per store

**See also:** `defineStore` · `StoreApi`

---

### `setStoreRegistryProvider` `function`

```ts
(provider: () => Map<string, unknown> | undefined) => void
```

Install a store registry of your own. Not needed for SSR isolation: with `@pyreon/runtime-server` (and so `@pyreon/server` / `@pyreon/zero`) every request already gets its own registry, disposed when the request ends. Use it to scope stores to a context the renderer does not know about (a test harness, another renderer, a worker). The map the provider returns wins, also during a `@pyreon/runtime-server` render; where it returns `undefined` the store uses the active request's registry, else the process default. Outside a render of `@pyreon/runtime-server`, a module-level `computed` over a store in such a registry is evaluated on every read; inside one it has one value per request.

**Example**

```tsx
import { setStoreRegistryProvider } from '@pyreon/store'
import { AsyncLocalStorage } from 'node:async_hooks'

const als = new AsyncLocalStorage<Map<string, unknown>>()
setStoreRegistryProvider(() => als.getStore()) // undefined outside als.run
// als.run(new Map(), () => renderToString(app))
```

**Common mistakes**

- Returning a fresh map for "no scope" (`() => als.getStore() ?? new Map()`) — that map is thrown away after the call, so a store written there is silently lost on the next read. Return `undefined`
- Calling it to get per-request isolation with `@pyreon/runtime-server` — that is automatic; a custom provider replaces it wherever the provider returns a map
- Restoring the default in a test with `setStoreRegistryProvider(() => new Map())` — that is a throwaway map per call; restore with `setStoreRegistryProvider(() => undefined)`

**See also:** `defineStore`

---

### `resetStore` `function`

```ts
(id: string) => void
```

Remove ONE store from the registry by ID. The next call to that store hook re-runs `setup` from scratch, producing a brand-new `StoreApi`. For per-test isolation and HMR. It disposes the old instance: its effects and plugin cleanups end.

**Example**

```tsx
resetStore('counter') // next useCounter() call builds a fresh store
```

**Common mistakes**

- Expecting components/closures holding the OLD `StoreApi` to pick up the new one — they keep operating on the now-orphaned old instance. `resetStore` only affects what the NEXT hook call resolves
- Using it as a "clear state" within a live app — it swaps the instance, so any active subscribers/effects bound to the old store go stale. For in-app state clearing use `reset()` on the StoreApi (restores setup-time values, keeps the instance + subscribers)
- Calling it without re-invoking the hook and expecting fresh state — the new store is created lazily on the next hook call, not by `resetStore` itself
- Passing a wrong / mistyped ID — silently no-ops (the ID simply is not in the registry); state is not reset and you get no error

**See also:** `resetAllStores` · `defineStore` · `StoreApi`

---

### `resetAllStores` `function`

```ts
() => void
```

Clear the ENTIRE store registry. Every subsequent store hook call creates a fresh instance. Primary use: test cleanup (the canonical `afterEach`) and forcing a clean slate. Like `resetStore`, it disposes each store: its effects and plugin cleanups end.

**Example**

```tsx
afterEach(() => resetAllStores()) // canonical test isolation
```

**Common mistakes**

- Forgetting it in test cleanup — THE store-test footgun: a store mutated in one test persists into the next, causing order-dependent failures that pass in isolation. The `@pyreon/testing/vitest` setup file does it after each test; without it, write `afterEach(() => resetAllStores())`
- Expecting it to also clear registered plugins — `addStorePlugin` registrations are global and survive `resetAllStores()`. Stores re-created afterward still run the previously-registered plugins
- Calling it mid-render in a live app — every component holding a destructured store keeps its orphaned instance while new hook calls build fresh ones; you get a split-brain UI. This is a test/SSR-isolation tool, not runtime state management
- Calling it per request for SSR isolation — it is racy under concurrency (one request wipes stores belonging to a concurrent request mid-flight) and unnecessary: with `@pyreon/runtime-server` (and so `@pyreon/server` / `@pyreon/zero`) every request already gets its own registry

**See also:** `resetStore` · `setStoreRegistryProvider`

---

### `dehydrateStores` `function`

```ts
(filter?: (id: string) => boolean) => Record<string, Record<string, unknown>>
```

For a CUSTOM server: under `@pyreon/server` / `@pyreon/zero` store state reaches the browser by itself (string and streamed pages; see the package summary). SERVER side of the manual SSR store-hydration handshake (the `@pyreon/store` analogue of TanStack Query `dehydrate`). Call after `renderToString` completes — it walks the active per-request registry and snapshots each store's signal-backed `.state` into a plain, JSON-serializable object keyed by store id. Actions and computeds are excluded (they are not in `.state`). Pass a `filter` predicate to scope which stores ship to the client (e.g. exclude server-only / sensitive stores). Your server serializes the result into the HTML (escape `<`, U+2028 and U+2029); `hydrateStores` reads it back on the client. This is what makes cross-island shared state production-complete: a store shared by multiple islands hydrates ONCE with server state instead of per-island.

**Example**

```tsx
// server, after render. Store state is user data: a bare JSON.stringify lets a
// stored string close the <script> or open the script-data-double-escaped state,
// U+2028/U+2029 are line terminators inside a script, and the payload is
// evaluated as an object literal, where a "__proto__": key sets the prototype.
// stringifyLoaderDataForScript (what @pyreon/server uses for this payload)
// handles all of it.
import { stringifyLoaderDataForScript } from '@pyreon/router'

const stores = dehydrateStores(id => !id.startsWith('server:'))
html = html.replace('</head>',
  `<script>window.__PYREON_STORE_STATE__=${stringifyLoaderDataForScript(stores)}</script></head>`)
```

**Common mistakes**

- Embedding the snapshot with a bare `JSON.stringify` — store state is user data, so a stored string containing `</script>` or `<!--<script` breaks out of the inline script, and a `"__proto__"` key becomes the prototype when the literal is evaluated. Use `stringifyLoaderDataForScript` from `@pyreon/router`, as the example does
- Storing non-JSON-serializable values (Date / Map / Set / class instances) in a dehydrated store — the framework `JSON.stringify`s the snapshot, so those silently degrade. Keep dehydrated state plain, or revive on read
- Calling it BEFORE render completes — it snapshots current signal values; run it after `renderToString` so loaders/server mutations are reflected
- Forgetting the `filter` for sensitive stores — by default EVERY active store is dehydrated and shipped to the client. Exclude server-only state with the predicate

**See also:** `hydrateStores` · `setStoreRegistryProvider`

---

### `hydrateStores` `function`

```ts
(data: unknown) => void
```

For a CUSTOM server's snapshot: pages rendered by `@pyreon/server` / `@pyreon/zero` need no call (the store applies their state when its module loads, and each later streamed script). CLIENT side of the manual SSR store-hydration handshake. Call once at boot BEFORE the app mounts — it seeds stores from the server snapshot so components/islands read the hydrated values immediately (no flash of default state). Stores that already exist are patched in place; stores not yet created (the common lazy-island case) are seeded on their first use. Each store seeds exactly once (a boot-time one-shot) — a later `resetStore` + re-create falls back to the store's own `setup()` initial values, not stale boot state. Unknown keys in the snapshot are ignored (patch writes only the store's declared signal keys). Pass the global as it is: anything that is not an object literal is ignored — including the element (or, for `<iframe name>`, the WindowProxy) a browser returns for `window.__PYREON_STORE_STATE__` when page markup has that `id` and no inline script was written (named access on Window).

**Example**

```tsx
// client entry, before mount:
hydrateStores(window.__PYREON_STORE_STATE__)
```

**Common mistakes**

- Calling it AFTER mount — components already read default state; hydrate before `mount`/`hydrateRoot` so the first render sees server values
- Expecting it to create stores eagerly — it seeds lazily: a store only hydrates when first used. The snapshot is stashed until then
- Trusting the snapshot blob as validated input for a schema store — hydration patches the inner per-field store directly, bypassing schema validation (the value was validated server-side when set). Treat the embedded JSON as the same trust boundary as loader data

**See also:** `dehydrateStores` · `setStoreRegistryProvider`

---

### `StoreState` `type`

```ts
type StoreState<Api> // SchemaStoreApi<TRaw, TStore> → TRaw; StoreApi<T> → unwrapped signal fields of T
```

Derive the UNWRAPPED per-field value shape of a store from its api object — the inverse of `SignalsOf`. For a schema store it's the schema-inferred raw values (`TRaw`); for a composition store it's the signal fields of the setup return, each unwrapped to its value type. Computeds and actions are EXCLUDED, mirroring the runtime `api.state` snapshot (a computed has no `.set`, an action is a plain function). Type-only, zero runtime bytes.

**Example**

```tsx
const useCart = defineStore('cart', () => {
  const items = signal<string[]>([])
  const count = computed(() => items().length)
  const add = (item: string) => items.update((xs) => [...xs, item])
  return { items, count, add }
})
type CartState = StoreState<ReturnType<typeof useCart>>
// → { items: string[] }  (count/add excluded — not snapshot state)
```

**Common mistakes**

- Passing the setup-return type instead of the API — the input is `ReturnType<typeof useStore>` (the `StoreApi`), not the object your setup function returns
- Expecting computeds in the state shape — they are derived, not snapshot state; the runtime `api.state` excludes them too (no `.set` → not signal-like)
- `StoreState<typeof useCart>` — that's the HOOK type; call-site is `StoreState<ReturnType<typeof useCart>>`
- Re-declaring the state interface by hand next to the store — the drift this type exists to remove; derive it

**See also:** `StoreActions` · `SignalsOf` · `defineStore`

---

### `StoreActions` `type`

```ts
type StoreActions<Api> // plain function fields of the store shape (signals + computeds excluded)
```

Derive the ACTIONS surface of a store from its api object — the plain function fields of the setup return (schema stores: of `TStore`, so auto-generated field signals drop out). Signals and computeds are excluded even though both are callable. Useful for typing an action-dispatching wrapper or a test double without re-annotating. Type-only, zero runtime bytes.

**Example**

```tsx
type CartActions = StoreActions<ReturnType<typeof useCart>>
// → { add: (item: string) => void }
function callAction<K extends keyof CartActions>(name: K, ...args: Parameters<CartActions[K]>) { /* … */ }
```

**Common mistakes**

- Expecting signals/computeds to appear — they are callable but deliberately excluded (they are state/derivation, not actions)
- Using it to type `patch()` payloads — that is `Partial<StoreState<Api>>`, not the actions record

**See also:** `StoreState` · `defineStore`

---

### `signal` `function`

```ts
re-exported verbatim from @pyreon/reactivity: signal, computed, effect, batch
```

Convenience re-exports of the four `@pyreon/reactivity` primitives a `setup()` function reaches for constantly, so a store module rarely needs a second import from `@pyreon/reactivity` alongside `defineStore`. `signal`/`computed` are what setup CLASSIFIES into store state (a returned `signal(...)` becomes tracked state; a returned `computed(...)` is passed through as a derived read); `effect`/`batch` are for internal setup logic (a store-owned effect runs inside the store's own scope — see the "Scope ownership" gotcha — and `batch` groups several signal writes inside an action into one notification, same as anywhere else in the framework). See `@pyreon/reactivity`'s manifest for the full API of each — this package adds no behavior on top, it only re-exports.

**Example**

```tsx
import { defineStore, signal, computed, batch, defineSchemaStore } from '@pyreon/store'

export const useCounter = defineStore('counter', () => {
  const count = signal(0)
  const doubled = computed(() => count() * 2)
  return {
    count, doubled,
    incrementTwice: () => batch(() => { count.update((n) => n + 1); count.update((n) => n + 1) }),
  }
})
```

**Common mistakes**

- Importing these from `@pyreon/reactivity` in the SAME file that already imports `defineStore` from `@pyreon/store` — harmless, but the store package re-exports them precisely so you don't need the second import
- Expecting a store-specific variant of `signal`/`computed`/`effect`/`batch` — they are the exact same functions as `@pyreon/reactivity`'s; classification into state/action happens by DUCK-TYPING the setup return, not by a special wrapped version of these primitives

**See also:** `defineStore` · `StoreState`

---

## Package-level notes

> **Singleton semantics:** Stores are singletons by ID — the setup function runs once. Calling the returned hook multiple times returns the same StoreApi instance. Use `resetStore(id)` or `resetAllStores()` to force re-creation.

> **SSR state isolation:** Automatic: with `@pyreon/runtime-server` (and so `@pyreon/server` / `@pyreon/zero`) every request gets its own store registry, with nothing to call. `setStoreRegistryProvider()` is only for a context of your own (a test harness, another renderer); where its provider returns `undefined`, the store uses the request registry, then the process default. Outside a request (a browser, a script) there is one process-wide map.

> **Action classification:** Only plain functions in the setup return become actions. Signals and computeds are classified by duck-typing (`.set` + `.peek` for signals, `.dispose` for computeds). Arrow functions assigned to variables are classified as actions.

> **Devtools:** Import `@pyreon/store/devtools` to introspect the live store registry (`getRegisteredStores()` / `getStoreById(id)` / `onStoreChange(listener)`). Tree-shakeable — zero cost unless imported.

> **Scope ownership:** setup() runs inside a store-OWNED effect scope: computeds/effects created there belong to the store (disposed by `dispose()`), NOT to the component that happened to create the store first — a component unmount can never freeze a singleton's computeds.

> **Persistence:** No persist middleware — return `useStorage()` (from `@pyreon/storage`) signals from setup. A StorageSignal IS a signal, so classification/patch/reset/subscribe/dehydrate all flow through it, with cross-tab sync free. You persist exactly the fields you wrap.

> **HMR / same-id redefinition:** Redefining a store id from a DIFFERENT setup function dev-warns once per id: the registered instance keeps the OLD setup (state preserved, edited actions/computeds silently inert) until `resetStore(id)` or a full reload.

> **Sign-out:** A store belongs to the signed-in user: `resetScope('user')` (from `@pyreon/reactivity`) sets its values back, disposes it and drops it, and the next `useX()` runs `setup()` again. A store kept in a variable stays the old, emptied one, and a write to it is dropped: call `useX()` where you use it. `defineStore(id, setup, { perUser: false })` keeps a store every user of the browser shares. Create the signals of a store inside `setup()`.
