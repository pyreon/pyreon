# @pyreon/state-tree

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

MobX-State-Tree-inspired structured models on signals — `model({ state }).views(…).actions(…)`.

Structured reactive state trees built on `@pyreon/reactivity`: `model({ state })` declares signal-backed state, and the chained `.views((self) => …)` and `.actions((self) => …)` add computed views and the only legal mutation path (actions). Supports nested model composition, typed snapshots, JSON-patch record/replay (replace only), and action interception middleware. Fits when `@pyreon/store` is too flat — use it for tree-shaped domain models with undo/redo, time-travel, or audit-log requirements.

## Install

```bash
bun add @pyreon/state-tree @pyreon/reactivity
```

## Quick Start

```ts
// @check
import { model, getSnapshot, onPatch } from '@pyreon/state-tree'
import { computed } from '@pyreon/reactivity'

const Counter = model({ state: { count: 0 } })
  .views((self) => ({
    doubled: computed(() => self.count() * 2),
  }))
  .actions((self) => ({
    inc: () => self.count.update((c) => c + 1),
    reset: () => self.count.set(0),
  }))

const counter = Counter.create({ count: 5 })
counter.count() // 5
counter.inc()
counter.doubled() // 12

getSnapshot(counter) // { count: 6 }
```

Models are defined once, then instantiated with `.create()` or used as singletons with `.asHook(id)`.

## API

### `model(config)`

Define a reactive model. Returns a `ModelDefinition` with `.create()` and `.asHook()`. The config takes the state only (plain mode: `{ state }`; schema mode: `{ schema, initial? }`); views and actions are added by chaining, never as config keys. `model({ state, views, actions })` is not accepted (TypeScript reports TS2769, "No overload matches this call").

| Parameter      | Type         | Description                                                   |
| -------------- | ------------ | ------------------------------------------------------------- |
| `config.state` | `StateShape` | Plain object — each key becomes a `Signal<T>` on the instance |

| Chained method          | Type                                 | Description                                          |
| ----------------------- | ------------------------------------ | ---------------------------------------------------- |
| `.views(factory)`       | `(self) => Record<string, Computed>` | Factory returning computed signals for derived state |
| `.actions(factory)`     | `(self) => Record<string, Function>` | Factory returning functions that mutate state        |

Each chained method returns a new `ModelDefinition`, and every later layer sees the views and actions added before it on `self`.

**Returns:** `ModelDefinition<TState, TActions, TViews>`

The `self` parameter in views and actions is the instance, so `getSnapshot(self)`, `getParent(self)` and `destroy(self)` work inside them. It is strongly typed for state signals and loosely typed for actions/views to avoid circular type issues.

```ts
// @check
import { computed } from '@pyreon/reactivity'
import { model } from '@pyreon/state-tree'

const Todo = model({ state: { text: '', done: false } })
  .views((self) => ({
    summary: computed(() => `${self.done() ? '[x]' : '[ ]'} ${self.text()}`),
  }))
  .actions((self) => ({
    toggle: () => self.done.update((d) => !d),
  }))
```

### `ModelDefinition.create(initial?)`

Create an independent model instance, optionally overriding default state values.

| Parameter | Type                        | Description                           |
| --------- | --------------------------- | ------------------------------------- |
| `initial` | `Partial<Snapshot<TState>>` | Partial snapshot to override defaults |

**Returns:** `ModelInstance<TState, TActions, TViews>`

```ts
const todo = Todo.create({ text: 'Buy milk' })
todo.text() // "Buy milk"
todo.done() // false (default)
```

### `ModelDefinition.asHook(id)`

Return a singleton hook function. Every call returns the same instance for the given ID.

| Parameter | Type     | Description                         |
| --------- | -------- | ----------------------------------- |
| `id`      | `string` | Unique identifier for the singleton |

**Returns:** `() => ModelInstance<TState, TActions, TViews>`

```ts
const useCounter = Counter.asHook('app-counter')
const a = useCounter()
const b = useCounter()
// a === b (same instance)
```

### `getSnapshot(instance)`

Serialize a model instance to a plain JS object. Nested model instances are recursively serialized.

| Parameter  | Type     | Description                                             |
| ---------- | -------- | ------------------------------------------------------- |
| `instance` | `object` | A model instance created via `.create()` or `.asHook()` |

**Returns:** `Snapshot<TState>`

```ts
getSnapshot(counter) // { count: 6 }
```

### `applySnapshot(instance, snapshot)`

Restore state from a plain object. Writes are batched for a single reactive flush. Missing keys are left unchanged.

| Parameter  | Type                        | Description                       |
| ---------- | --------------------------- | --------------------------------- |
| `instance` | `object`                    | Target model instance             |
| `snapshot` | `Partial<Snapshot<TState>>` | Partial or full snapshot to apply |

```ts
applySnapshot(counter, { count: 0 })
counter.count() // 0
```

### `onPatch(instance, listener)`

Subscribe to state mutations as JSON patches. Returns an unsubscribe function.

| Parameter  | Type            | Description                        |
| ---------- | --------------- | ---------------------------------- |
| `instance` | `object`        | Model instance to observe          |
| `listener` | `PatchListener` | Callback receiving `Patch` objects |

**Returns:** `() => void` (unsubscribe)

```ts
const unsub = onPatch(counter, (patch) => {
  console.log(patch) // { op: "replace", path: "/count", value: 7 }
})
counter.inc()
unsub()
```

### `applyPatch(instance, patch)`

Apply a JSON patch (or array of patches) to a model instance. Only `"replace"` operations are supported. Multiple patches are batched.

| Parameter  | Type               | Description                      |
| ---------- | ------------------ | -------------------------------- |
| `instance` | `object`           | Target model instance            |
| `patch`    | `Patch \| Patch[]` | Single patch or array of patches |

```ts
applyPatch(counter, { op: 'replace', path: '/count', value: 10 })

// Replay recorded patches (time travel, sync):
applyPatch(counter, [
  { op: 'replace', path: '/count', value: 1 },
  { op: 'replace', path: '/count', value: 2 },
])
```

### `addMiddleware(instance, middleware)`

Intercept every action call. Middlewares run in registration order. Call `next(call)` to continue the chain.

| Parameter    | Type           | Description               |
| ------------ | -------------- | ------------------------- |
| `instance`   | `object`       | Model instance            |
| `middleware` | `MiddlewareFn` | `(call, next) => unknown` |

**Returns:** `() => void` (unsubscribe)

```ts
const unsub = addMiddleware(counter, (call, next) => {
  console.log(`> ${call.name}(${call.args})`)
  const result = next(call)
  console.log(`< ${call.name}`)
  return result
})
```

### `resetHook(id)` / `resetAllHooks()`

Clear singleton instances created via `.asHook()`. Useful for testing and HMR.

| Parameter | Type     | Description                        |
| --------- | -------- | ---------------------------------- |
| `id`      | `string` | Hook ID to reset (for `resetHook`) |

```ts
resetHook('app-counter') // Clear one hook
resetAllHooks() // Clear all hooks
```

## Patterns

### Nested Models

Use `ModelDefinition` values in `state` to compose models. Snapshots and patches resolve nested paths automatically.

```ts
const Profile = model({ state: { name: '', age: 0 } })

const App = model({
  state: { title: 'My App', profile: Profile },
})

const app = App.create({ title: 'Hello', profile: { name: 'Alice', age: 30 } })
getSnapshot(app) // { title: "Hello", profile: { name: "Alice", age: 30 } }
```

### Arrays and Maps of Models

Declare a field that holds model instances with `arrayOf(Model)` or `mapOf(Model)`. Element snapshots become instances, child writes emit patches addressed by index or key, patch values are plain snapshots, and `applySnapshot` / `applyPatch` recreate the elements, so patches and snapshots round-trip, also into a fresh instance in another process.

```ts
// @check
import { applyPatch, arrayOf, getPath, model, onPatch, type Patch } from '@pyreon/state-tree'

const Todo = model({ state: { title: '', done: false } }).actions((self) => ({
  toggle: () => self.done.update((d) => !d),
}))
const TodoList = model({ state: { todos: arrayOf(Todo) } })

const list = TodoList.create({ todos: [{ title: 'a', done: false }] })
getPath(list.todos()[0]!) // "/todos/0"

const log: Patch[] = []
onPatch(list, (p) => log.push(p))
list.todos()[0]!.toggle() // { op: "replace", path: "/todos/0/done", value: true }

const replica = TodoList.create({ todos: [{ title: 'a', done: false }] })
applyPatch(replica, log)  // replica.todos()[0].done() === true
```

A plain `todos: [] as Todo[]` default still holds instances and gets indexed paths, but carries no element type: restoring data into an empty field writes plain objects, and a dev warning names the field.

### Time-Travel Debugging

Record patches and replay them. Stop the listener first: it hears `applySnapshot` and `applyPatch` too.

```ts
const history: Patch[] = []
const stop = onPatch(counter, (p) => history.push(p))

counter.inc()
counter.inc()
stop()

applySnapshot(counter, { count: 0 })
applyPatch(counter, history) // replays to count: 2
```

## Sign-out

An `asHook` singleton belongs to the signed-in user: `resetScope('user')` (from `@pyreon/reactivity`) sets it back and destroys it, and the next use makes a new one. `Model.asHook('sidebar', { perUser: false })` keeps one. A destroyed instance drops every write, a field's `set()` included.

## Types

| Type              | Description                                                          |
| ----------------- | -------------------------------------------------------------------- |
| `ModelDefinition` | Returned by `model()` — has `.create()` and `.asHook()`              |
| `ModelInstance`   | The instance type: state signals + actions + views                   |
| `ModelSelf`       | The `self` type inside views/actions factories                       |
| `StateShape`      | `Record<string, unknown>` — the state config shape                   |
| `Snapshot`        | Recursive plain-object serialization of state                        |
| `SnapshotIn`      | What `.create()` accepts: a snapshot, with live instances allowed in `arrayOf` / `mapOf` fields |
| `ModelArray` / `ModelMap` | The value types of `arrayOf(Model)` / `mapOf(Model)` fields   |
| `Patch`           | `{ op: "replace", path: string, value: unknown }`                    |
| `PatchListener`   | `(patch: Patch) => void`                                             |
| `ActionCall`      | `{ name: string, args: unknown[], path: string }`                    |
| `MiddlewareFn`    | `(call: ActionCall, next: (call: ActionCall) => unknown) => unknown` |

## Gotchas

- Only `"replace"` patches are supported — no `"add"` or `"remove"` operations.
- A field holding model instances needs `arrayOf(Model)` / `mapOf(Model)` for snapshots and patches to recreate its elements.
- `applySnapshot` leaves missing keys unchanged; it does not delete extra state.
- `self` inside actions/views is loosely typed for non-state keys to prevent circular type resolution. Use explicit types if needed.
- Singletons live on between tests. The `@pyreon/testing/vitest` setup file resets them after each test; without it, call `resetAllHooks()` in `afterEach`.

## Devtools

```ts
import {
  getActiveModels,
  getModelSnapshot,
  onModelChange,
  registerInstance,
} from '@pyreon/state-tree/devtools'

// Registration is EXPLICIT — nothing self-registers, because only you can name
// an instance. Without this call `getActiveModels()` stays empty forever.
registerInstance('app-counter', counter)

const stop = onModelChange(() => {
  for (const name of getActiveModels()) console.log(name, getModelSnapshot(name))
})
```

Tree-shakeable live-instance introspection. The registry holds `WeakRef`s and
sweeps collected entries, so registering an instance never keeps it alive.

## Documentation

Full docs: [pyreon.dev/docs/state-tree](https://pyreon.dev/docs/state-tree) (or `docs/src/content/docs/state-tree.md` in this repo).

## License

MIT

### Native compiler plugin

The package owns its model recognition, member typing and Swift/Kotlin singleton emission. The native CLI discovers `@pyreon/state-tree/native-plugin` through the package manifest when your app imports `@pyreon/state-tree`. Direct compiler users must load the package plugin; the bare compiler has no built-in model lowering.

The native scope retains the existing limitations: unsupported setup/factory shapes report diagnostics, and native state lives on the generated singleton. The plugin subpath is optional compiler tooling and is separate from the runtime entry.
