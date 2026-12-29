---
title: '@pyreon/reactivity'
description: Signals-based reactive primitives powering Pyreon's fine-grained reactivity system.
---

<ProductPitch id="reactivity" />

<LiveDemo id="reactivity" />

`@pyreon/reactivity` is the foundation of Pyreon's reactivity system. It provides signals, computed values, effects, stores, and other primitives that enable fine-grained, automatic dependency tracking without a virtual DOM. Every reactive update in Pyreon flows through these primitives.

<PackageBadge name="@pyreon/reactivity" href="/docs/reactivity" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/reactivity
```

```bash [bun]
bun add @pyreon/reactivity
```

```bash [pnpm]
pnpm add @pyreon/reactivity
```

```bash [yarn]
yarn add @pyreon/reactivity
```

:::

## Signals

A signal is a reactive container for a value. Reading a signal inside an effect automatically subscribes that effect to the signal. When the signal's value changes, all subscribed effects re-run. Signals use `Object.is` for equality -- setting a signal to the same value is a no-op.

```ts
import { signal } from '@pyreon/reactivity'

const count = signal(0)

// Read the value by calling the signal as a function
console.log(count()) // 0

// Set a new value
count.set(5)

// Update based on the current value
count.update((n) => n + 1) // now 6
```

<Example file="./examples/reactivity/signals-read-write-react" title="Signals — read, write, react" />

**One way to read: `count()`, everywhere.** Inside JSX the compiler also accepts a bare `{count}` and calls it for you, but only for a `const` signal or computed it can see, and TypeScript rejects the bare form in expressions (`count > 0`) and in typed component props, so the called form is the one that works in every position and survives copy-paste out of JSX. That includes props that accept a signal, such as `<Chart data={rows()}>` and `<DiffEditor original={saved()}>`: the compiler passes the read as a reactive prop. It includes bound inputs too: `<Field value={draft()} onChangeText={(t) => draft.set(t)} />` lowers to SwiftUI's `$draft` binding, as the bare form does. The `readable` lint preset enforces it (`pyreon/consistent-signal-read`). For code without parentheses, use [Plain Mode](/docs/plain-mode), where `count` is the value by design.

### Signal Interface

```ts
interface Signal<T> {
  /** Read the current value and register a reactive dependency. */
  (): T
  /** Read the current value WITHOUT registering a reactive dependency. */
  peek(): T
  /** Set a new value. No-op if the new value is identical (Object.is). */
  set(value: T): void
  /** Update the value based on the current value. */
  update(fn: (current: T) => T): void
  /** Force subscribers to re-run WITHOUT changing the value (see below). */
  trigger(): void
  /** Subscribe a static listener directly. Returns a disposer function. */
  subscribe(listener: () => void): () => void
  /** Framework-internal fast path used by compiled bindings: register a
   *  direct updater, lighter than subscribe(). Returns a disposer. */
  direct(updater: () => void): () => void
  /** Debug name for devtools and logging. */
  label: string | undefined
  /** Returns a snapshot of the signal's debug info. */
  debug(): SignalDebugInfo<T>
}

interface SignalDebugInfo<T> {
  name: string | undefined
  value: T
  subscriberCount: number
}
```

### Mutable values — `trigger()`

Signals decide whether to notify with `Object.is`, so `set(sameReference)` is a **no-op**. That's the right default (immutable updates are clear and cheap to compare) — but it means if you hold a **mutable** value and change it *in place*, nothing re-renders:

```ts
const items = signal(new Map<string, number>())
items.peek().set('a', 1) // mutate in place…
items.set(items.peek()) // …same reference → no-op, subscribers DON'T re-run
```

`trigger()` is the escape hatch — mutate, then force the notification:

```ts
items.peek().set('a', 1)
items.trigger() // subscribers re-run now
```

This is Vue's `triggerRef` semantic, and the signal-side counterpart to `computed(fn, { equals })`. **Prefer immutable updates** (`set(newObject)`) when you can — reach for `trigger()` only when you *deliberately* own a mutable value: an external-store adapter (a TanStack table/query instance), a large structure you mutate for performance, or a class instance. `wrapSignal` facades forward `trigger()` to their base, so persistence/validation wrappers keep it.

### Signal Options

```ts
const name = signal('Alice', { name: 'userName' })
console.log(name.debug())
// { name: "userName", value: "Alice", subscriberCount: 0 }

// You can also set the label after creation
name.label = 'currentUserName'
```

The `name` option sets a debug label that appears in devtools, `debug()` output, and signal tracing.

<PropTable title="SignalOptions" props={[
  { name: "name", type: "string", description: "Debug label for devtools and signal tracing" },
]} />

### Peeking Without Tracking

Use `peek()` to read a signal's value without creating a reactive dependency. This is essential inside effects when you need to read a value without re-running when it changes.

```ts
const count = signal(0)
const other = signal(100)

effect(() => {
  // This effect depends on `count`, but NOT on `other`
  console.log(count(), other.peek())
})

other.set(200) // effect does NOT re-run
count.set(1) // effect re-runs, reads other.peek() which is 200
```

### Direct Subscriptions

For cases where you need a fixed subscription without the overhead of an effect (no dependency tracking, no cleanup/re-tracking on each run), use `subscribe()`:

```ts
const count = signal(0)

const unsubscribe = count.subscribe(() => {
  console.log('count changed to:', count.peek())
})

count.set(1) // logs "count changed to: 1"
count.set(2) // logs "count changed to: 2"
unsubscribe() // removes the subscription
count.set(3) // nothing logged
```

### Signal Internals

Signals are implemented as function objects with state stored as properties. Only one closure is allocated per signal (the read function). Methods like `peek`, `set`, `update`, and `subscribe` are shared implementations assigned to every signal instance, not per-signal closures. This design keeps memory overhead minimal while maintaining a clean API.

### Derived Signal Patterns

#### Signal Arrays

```ts
const items = signal<string[]>([])

// Add an item
items.update((arr) => [...arr, 'new item'])

// Remove by index
items.update((arr) => arr.filter((_, i) => i !== 2))

// Sort
items.update((arr) => [...arr].sort())
```

#### Signal Maps

```ts
const users = signal(new Map<string, User>())

// Add a user
users.update((map) => {
  const next = new Map(map)
  next.set(user.id, user)
  return next
})

// Delete a user
users.update((map) => {
  const next = new Map(map)
  next.delete(userId)
  return next
})
```

#### Derived State Trees

```ts
const firstName = signal('Alice')
const lastName = signal('Smith')
const fullName = computed(() => `${firstName()} ${lastName()}`)
const greeting = computed(() => `Hello, ${fullName()}!`)
const uppercaseGreeting = computed(() => greeting().toUpperCase())

// Changing firstName propagates through the chain:
// firstName -> fullName -> greeting -> uppercaseGreeting
firstName.set('Bob')
console.log(uppercaseGreeting()) // "HELLO, BOB SMITH!"
```

## Computed

A computed value derives from other reactive sources. It is lazy by default -- it only recalculates when read, and only if its dependencies have changed.

```ts
import { signal, computed } from '@pyreon/reactivity'

const firstName = signal('Alice')
const lastName = signal('Smith')

const fullName = computed(() => `${firstName()} ${lastName()}`)

console.log(fullName()) // "Alice Smith"
firstName.set('Bob')
console.log(fullName()) // "Bob Smith"
```

<Example file="./examples/reactivity/computed-derived-values" title="Computed — derived values" />

### Computed Interface

```ts
interface Computed<T> {
  /** Read the computed value (tracked). Re-evaluates if dirty. */
  (): T
  /** Remove this computed from all its reactive dependencies. */
  dispose(): void
}
```

`computed(fn, { name: 'doubled' })` gives the node a dev-only debug name, shown in devtools instead of `derived#N`. `@pyreon/vite-plugin` injects it in dev for `const doubled = computed(…)`, as it does for signals; production builds never read it.

### Custom Equality

By default a computed gates on `Object.is`, like `signal.set`: when a dependency changes but the recomputed value is identical (the same primitive or the same object reference), downstream effects do not re-run. A derivation that builds a fresh array or object each time can never pass that check, so give it an `equals` that compares contents:

```ts
const items = signal([3, 1, 4, 1, 5])

const sorted = computed(
  () =>
    items()
      .slice()
      .sort((a, b) => a - b),
  {
    equals: (prev, next) => prev.length === next.length && prev.every((v, i) => v === next[i]),
  },
)

// Downstream effects only fire when the sorted result actually changes
effect(() => {
  console.log('Sorted:', sorted())
})

// This triggers the effect (sorted output changes)
items.set([5, 3, 1])

// This does NOT trigger the effect (sorted output is the same: [1, 3, 5])
items.set([1, 5, 3])
```

With `equals`, the computed eagerly re-evaluates when dependencies change, but only notifies downstream effects if the equality check returns `false`.

### Disposing

Computeds are automatically disposed when their parent `EffectScope` stops. You can also dispose them manually:

```ts
const doubled = computed(() => count() * 2)
// Later:
doubled.dispose()
```

After disposal, the computed no longer reacts to dependency changes and is removed from all subscriber lists.

### Dynamic Dependency Tracking in Computed

Computed values support dynamic dependencies -- the set of dependencies can change between evaluations:

```ts
const showDetails = signal(false)
const summary = signal('Brief')
const details = signal('Full details here')

const display = computed(() => {
  if (showDetails()) {
    return details() // tracked only when showDetails is true
  }
  return summary() // tracked only when showDetails is false
})
```

### Computed Chains

Computeds can depend on other computeds, forming a chain:

```ts
const price = signal(100)
const quantity = signal(2)
const taxRate = signal(0.08)

const subtotal = computed(() => price() * quantity())
const tax = computed(() => subtotal() * taxRate())
const total = computed(() => subtotal() + tax())

console.log(total()) // 216

// Only quantity changed, but subtotal, tax, and total all update
quantity.set(3)
console.log(total()) // 324
```

## Linked Signals

`linked()` is a writable derived value, the equivalent of Angular's `linkedSignal`. It follows its source like a `computed`, can be overwritten with `.set()` / `.update()` like a signal, and resets when the source changes. The typical case is a selection that must reset when the list it selects from changes, while the user can still change it.

```ts
import { linked, signal } from '@pyreon/reactivity'

const options = signal(['small', 'medium', 'large'])
const size = linked(() => options()[0])

size() // 'small'
size.set('large') // the user's choice
size() // 'large'
options.set(['s', 'm']) // the source changed: the override is dropped
size() // 's'
```

The two-argument form separates what resets the value from how it is computed. `source` is tracked; `compute` runs untracked with the new source value and the previous `{ source, value }` (`undefined` the first time, and including a local override), so it can keep a choice that is still valid:

```ts
const size = linked(options, (opts, prev): string =>
  prev && opts.includes(prev.value) ? prev.value : opts[0],
)
```

Annotate the return type when the body reads `prev.value`: TypeScript cannot infer `T` from a body that depends on it, and falls back to `unknown`.

Rules:

- The source is compared with `Object.is`. A recomputation that yields the same source value keeps a local override. A source that builds a new array or object each time never yields the same one, so `.set()` has no effect. Put such a source in a `computed()`, which keeps its array until something it reads changes:

  ```ts
  import { computed, linked, signal } from '@pyreon/reactivity'

  const items = signal([1, 2, 3, 4])

  // Not linked(() => items().filter(…), …): the new array would drop every override.
  const large = computed(() => items().filter((n) => n > 1))
  const picked = linked(large, (list) => list[0])

  picked.set(4)
  picked() // 4
  ```

- A write made after a pending source change (in the same `batch`) wins: `set` settles the source first.
- It is lazy like `computed`: nothing is computed until something reads it.
- `options.equals` gates downstream notifications, as in `computed`.
- `dispose()` stops it following the source. A `linked` created in a component or effect scope is disposed with it.
- The methods are shared and use `this`, as with `signal`: call `size.set(v)`, do not destructure `set`.
- Compared with the hand-written `signal` + `watch(source, …)` pattern, it is one lazy node with no separate reset effect, and it retains slightly less heap (about 970–1010 B against about 1040 B per instance in Node).
- It has no native (PMTC) lowering yet; the native compiler warns on the call.

## Effects

An effect runs a function and automatically re-runs it whenever any signal or computed it reads changes. Effects run synchronously on creation and re-run synchronously on each dependency change.

```ts
import { signal, effect } from '@pyreon/reactivity'

const count = signal(0)

const e = effect(() => {
  console.log('Count is:', count())
})
// Immediately logs "Count is: 0"

count.set(1) // logs "Count is: 1"
count.set(2) // logs "Count is: 2"

e.dispose() // stops the effect
count.set(3) // nothing logged
```

<Example file="./examples/reactivity/effects-side-effects-on-signal-change" title="Effects — side effects on signal change" />

### Effect Interface

```ts
interface Effect {
  dispose(): void
}
```

`effect(fn, { name: 'logCount' })` gives the effect a dev-only debug name in devtools (instead of `effect#N`); `@pyreon/vite-plugin` injects it in dev for `const x = effect(…)`.

### Dynamic Dependencies

Effects support dynamic dependency tracking. Dependencies are re-evaluated on each run, so conditional reads work correctly:

```ts
const showDetails = signal(false)
const details = signal('hidden content')

effect(() => {
  if (showDetails()) {
    console.log(details()) // only tracked when showDetails is true
  } else {
    console.log('Details hidden')
  }
})

details.set('new content') // effect does NOT re-run (not currently tracked)
showDetails.set(true) // effect re-runs, now tracks details
details.set('updated') // effect re-runs (now tracked)
```

### Nested Effect Patterns

Effects can create other effects. The inner effect is independent and must be disposed separately:

```ts
const enabled = signal(true)
const count = signal(0)

const outer = effect(() => {
  if (enabled()) {
    // This inner effect is created fresh each time enabled() changes to true
    const inner = effect(() => {
      console.log('Count:', count())
    })
    // Important: clean up the inner effect when the outer re-runs
    // In practice, use EffectScope for automatic cleanup
  }
})
```

### Effect Cleanup

`onCleanup` (from `@pyreon/reactivity`) registers a cleanup with whatever currently **owns** the code you are in. Inside an effect, the cleanup runs before each re-execution and on final disposal:

```ts
import { onCleanup } from '@pyreon/reactivity'

effect(() => {
  const q = query()
  const controller = new AbortController()
  fetch(`/search?q=${q}`, { signal: controller.signal })

  onCleanup(() => controller.abort()) // runs before next re-execution
})
```

`onCleanup` is not limited to effects. Who runs the cleanup depends on where you call it:

| Called in | Runs when |
| --- | --- |
| an `effect()` body | before the effect re-runs, and when it is disposed |
| a component body (setup) | when **that** component unmounts |
| `onMount(() => …)` or `scope.runInScope(…)` | when the owning scope stops (i.e. on unmount) |
| a `renderEffect()` body | `renderEffect` has no collector — the cleanup goes to the enclosing owner, usually the component |
| plain module code (no owner) | never — there is nothing to attach it to |

So a component can clean up a timer without wrapping it in an effect:

```tsx
import { onCleanup, signal } from '@pyreon/reactivity'

function Clock() {
  const now = signal(Date.now())
  const id = setInterval(() => now.set(Date.now()), 1000)
  onCleanup(() => clearInterval(id)) // runs when <Clock> unmounts
  return <time>{() => new Date(now()).toLocaleTimeString()}</time>
}
```

A component's cleanup belongs to the component, not to the `<For>` or `<Show>` that rendered it: re-rendering a list does not run the cleanups of rows that are still on screen.

Alternatively, use `watch` when you need old/new values along with cleanup:

```ts
watch(
  () => query(),
  (q) => {
    const controller = new AbortController()
    fetch(`/search?q=${q}`, { signal: controller.signal })
    return () => controller.abort() // cleanup runs before next invocation
  },
)
```

### Conditional Tracking Patterns

```ts
const logLevel = signal<'debug' | 'info' | 'error'>('info')
const debugData = signal({ calls: 0, lastArgs: null })
const errorCount = signal(0)

effect(() => {
  const level = logLevel()
  if (level === 'debug') {
    // Only tracks debugData when in debug mode
    console.log('Debug:', debugData())
  } else if (level === 'error') {
    // Only tracks errorCount when in error mode
    console.log('Errors:', errorCount())
  }
})
```

### Error Handling

Errors in effects, computeds, bindings and `subscribe()` listeners go to one error handler, which you can set:

```ts
import { setErrorHandler } from '@pyreon/reactivity'

setErrorHandler((err) => {
  myErrorReporter.capture(err)
})
```

On a page, since 0.62, the nearest [`<ErrorBoundary>`](/docs/core#errorboundary) around the failing part comes first: it shows its `fallback`, and the handler does not get the error. This holds for effects that a component made, for bindings, and for a `computed()` that something in the boundary reads. A `subscribe()` listener has no boundary, and neither has anything that an `effectScope()` or a store made, whichever part of the page used it first.

Without a handler of yours, an error is reported like any uncaught error of the page: the browser prints it and calls `window.onerror`, so error monitoring sees it. On a server, and in a browser without `reportError()`, it goes to `console.error`. An error is never silently swallowed.

Your handler also gets a `redirect()` or a `notFound()` from `@pyreon/router` that nothing took, although it is not an error: without a handler it is only printed.

One failing reader does not stop the others: every reader of an update runs. No error is lost, and none reaches the code that wrote the signal, so `count.set(1)` returns:

- An error inside `effect()` goes to the error handler at once. On a page with an `<ErrorBoundary>` it is told when the update is over.
- An error inside `computed()`, a DOM binding, a `renderEffect()` or a `subscribe()` listener goes to the error handler when the update is over. Code that reads the failed `computed()` gets its last value. After a [`resetScope()`](#signing-out-resetscope) that value could be the old user's, so the first time it is `undefined`.
- The code inside a `batch()` is not a reader. If it throws, the caller of `batch()` gets that error, after the readers have run.
- An error in the first run of a binding is thrown where the binding is made, so a component that cannot render fails in its mount.

To look at the errors in a test, collect them: `setErrorHandler((err) => errors.push(err))`.

Only an error of something that the same update removed is dropped: of a DOM binding that is not on the page any more, or of a `computed()` that nothing reads any more, directly or through other computeds. Such a `computed()` runs again when it is next read, and reports what it throws then. That holds for one with an `equals` option too, which runs at the write: while nothing reads it, its error comes with the next read. An error of an `effect()` is always reported.

### Order: a condition runs before its content

**Nothing inside a `<Show>`, a `<Match>`, a `{a() ? … : …}`, a list row or an outer effect runs while that boundary still has to run.** The boundary goes first and either removes the content or keeps it. So content can rely on the condition around it:

```tsx
const signedIn = computed(() => user() !== null)

// Signing out never reads `null.name`: the text does not run again.
<Show when={() => signedIn()}>
  <p>{user().name}</p>
</Show>
```

This holds for content that is mounted later too: an async component, a `lazy()` one.

JSX that is made elsewhere (a `const` above the `<Show>`, an element passed as a prop) waits too when it shows only signals that its file makes with `signal()` from `@pyreon/reactivity`, read by a plain call such as `{name()}`. An element that shows anything else, such as `{user().name}`, is built where its JSX stands. It belongs to the page around it: it runs once more before the `<Show>` removes it, and when it is shown again it still has its old text. Write it as a function, and it is content like any other:

```tsx
const view = () => <p>{user().name}</p>

return <Show when={() => signedIn()}>{view}</Show>
```

It does not hold for a `subscribe()` listener, nor for an effect in an `effectScope()` of its own. Both belong to the code that made them, not to the page.

Content waits once. If effects write what the condition reads again after that, the content can run one time before the condition does. Derive such data with `computed()` instead of writing it from an effect.

The order of effects that do not contain one another is not something to rely on. Two consequences are worth knowing.

**An effect inside content that is being removed does not run one last time.** Its cleanup does, so put work that belongs to the end there:

```tsx
effect(() => {
  const id = user().id
  onCleanup(() => stopTracking(id))
})
```

**New content reads its data at the moment it is built.** If another effect prepares that data in the same update, a value captured once can be the one from before:

```tsx
const known = computed(() => id() in users)
const message = signal('')

const Missing = () => {
  const text = message() // captured once: may still be ''
  return <p>{text}</p> // write {message()} here instead, and it follows
}

const App = () => (
  <div>
    <Show when={() => known()} fallback={<Missing />}>
      <p>{users[id()]}</p>
    </Show>
    <Prepare /> {/* effect(() => message.set(id() in users ? '' : `No user ${id()}`)) */}
  </div>
)
```

Data that follows from other data is best a `computed()`. It is right at every moment it is read:

```tsx
const message = computed(() => (id() in users ? '' : `No user ${id()}`))
```

### renderEffect

A lightweight effect variant designed for DOM render bindings. It skips `EffectScope` registration and `onUpdate` notification. An error in a later run goes to the error handler, as in `effect()`. Returns a dispose function directly (not an Effect object, saving one allocation):

```ts
import { renderEffect } from '@pyreon/reactivity'

const dispose = renderEffect(() => {
  el.textContent = String(count())
})

// Later:
dispose()
```

`renderEffect` stores its dependencies in a local array instead of the global WeakMap, saving approximately 200ns per effect creation and disposal compared to `effect()`.

### \_bind

A compiler-internal static-dep binding. Tracks dependencies only on the first run and never re-tracks on subsequent runs. This makes re-runs faster because they skip cleanup, re-tracking, and tracking context save/restore entirely.

```ts
import { _bind } from '@pyreon/reactivity'

const dispose = _bind(() => {
  el.className = className()
})
```

This is used by the Pyreon compiler for template expressions where dependencies are known to be static (they never change between runs).

## Batch

Batch multiple signal updates into a single notification pass. Effects that depend on multiple updated signals only run once after the batch completes, not once per signal change.

```ts
import { signal, effect, batch } from '@pyreon/reactivity'

const first = signal('Alice')
const last = signal('Smith')

effect(() => {
  console.log(`${first()} ${last()}`)
})
// logs "Alice Smith"

// Without batch: would log twice ("Bob Smith" then "Bob Jones")
// With batch: logs once with final values
batch(() => {
  first.set('Bob')
  last.set('Jones')
})
// logs "Bob Jones" (once)
```

### Nested Batches

Batches can be nested. Notifications only flush after the outermost batch completes:

```ts
batch(() => {
  first.set('Alice')
  batch(() => {
    last.set('Johnson')
    // No flush yet -- inner batch completed but outer is still open
  })
  first.set('Bob')
  // No flush yet
})
// Now the outermost batch ends -- effects run once with final values
```

### Reading a value after a batch

`batch(fn)` returns nothing (`batch(fn: () => void): void`). Read what you need after it, or with `.peek()` inside it:

```ts
let result = 0
batch(() => {
  count.set(10)
  result = count.peek() // 10
})
```

### nextTick

Returns a Promise that resolves after all pending microtasks have flushed. Useful for reading the DOM after signal updates have settled:

```ts
import { nextTick } from '@pyreon/reactivity'

count.set(42)
await nextTick()
// DOM is now up-to-date
console.log(el.textContent) // "42"
```

`nextTick` is implemented as a simple `queueMicrotask` wrapper:

```ts
nextTick().then(() => {
  // All synchronous reactive updates from the current task are done
})
```

## Watch

Watch a reactive source and run a callback whenever it changes. To load data that follows a signal, use [`useQuery`](/docs/query) or [`createResource`](/docs/guides/data-fetching) instead. More explicit than `effect` -- you specify exactly what to watch and get both old and new values. The callback also supports returning a cleanup function.

Only `source` is tracked. The callback runs untracked, so a signal it reads does not make it fire again; put every trigger in `source`. Effects the callback creates and `onCleanup` calls it makes belong to that run and are disposed before the next change and when the watcher stops.

```ts
import { signal, watch } from '@pyreon/reactivity'

const userId = signal(1)

const stop = watch(
  () => userId(),
  (newId, oldId) => {
    console.log(`Changed from ${oldId} to ${newId}`)
    localStorage.setItem('last-user', String(newId))
  },
)

userId.set(2) // logs "Changed from 1 to 2"

// Later:
stop()
```

### Watch Interface

```ts
function watch<T>(
  source: () => T,
  callback: (newVal: T, oldVal: T | undefined) => void | (() => void),
  opts?: WatchOptions,
): () => void

interface WatchOptions {
  /** If true, call the callback immediately with the current value on setup. */
  immediate?: boolean
}
```

### Immediate Option

```ts
const count = signal(0)

const stop = watch(
  () => count(),
  (value, prev) => console.log(`${prev} -> ${value}`),
  { immediate: true },
)
// Immediately logs "undefined -> 0"

count.set(5) // logs "0 -> 5"
```

### Cleanup Function

The callback may return a cleanup function that runs before each re-invocation and when the watcher is stopped. This is the recommended pattern for cancellable async operations:

```ts
const stop = watch(
  () => searchQuery(),
  (query) => {
    const controller = new AbortController()

    fetch(`/api/search?q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data) => results.set(data))
      .catch(() => {}) // ignore abort errors

    return () => controller.abort() // cancel previous request
  },
)
```

### Watch vs Effect

Use `watch` when you need:

- Old and new values
- A cleanup function between runs
- Explicit control over what is watched (the source expression); signals read in the callback are not tracked

Use `effect` when you need:

- Simple reactive side effects
- Auto-tracked dependencies without specifying a source

```ts
// effect: auto-tracks everything read inside
effect(() => {
  document.title = `${count()} items`
})

// watch: explicit source, old/new values, cleanup
watch(
  () => userId(),
  (newId, oldId) => {
    console.log(`User changed from ${oldId} to ${newId}`)
    const cleanup = setupUserSubscription(newId)
    return cleanup
  },
)
```

## Cell

A lightweight reactive cell -- a class-based alternative to `signal()`. Cells use a single object allocation (one `new Cell()`) instead of signal's function-based approach, making them slightly cheaper to create. However, cells are **not** callable as getters, so they do not participate in automatic effect dependency tracking.

Use cells when you need reactive state with manual subscriptions rather than automatic tracking. They are ideal for keyed list reconcilers and internal framework plumbing.

```ts
import { cell } from '@pyreon/reactivity'

const count = cell(0)

count.peek() // read the value
count.set(5) // set a new value
count.update((n) => n + 1)

// Subscribe to changes (returns unsubscribe function)
const unsub = count.subscribe(() => {
  console.log('changed to:', count.peek())
})

// Fire-and-forget subscription (no unsubscribe returned, saves 1 allocation)
count.listen(() => {
  console.log('changed!')
})
```

### Cell Interface

```ts
class Cell<T> {
  peek(): T
  set(value: T): void
  update(fn: (current: T) => T): void
  listen(listener: () => void): void
  subscribe(listener: () => void): () => void
}

function cell<T>(value: T): Cell<T>
```

### Single-Listener Fast Path

Cells optimize for the common case of a single listener. When only one subscriber exists, the cell stores it directly (no `Set` allocation). When a second subscriber is added, the cell promotes to a `Set`:

```ts
const c = cell('hello')
c.listen(fn1) // stored as single listener -- no Set
c.listen(fn2) // promotes to Set({ fn1, fn2 })
```

### Cell vs Signal

| Feature            | Signal                                      | Cell                                       |
| ------------------ | ------------------------------------------- | ------------------------------------------ |
| Allocation         | 1 closure (function object with properties) | 1 object (class instance)                  |
| Automatic tracking | Yes -- `signal()` call registers dependency | No -- must use `subscribe()` or `listen()` |
| Use inside effects | Yes                                         | Not directly (use `subscribe`)             |
| Methods            | Shared via assignment                       | On prototype                               |
| Best for           | General reactive state                      | Internal framework state, list item labels |

## createStore

A deep reactive Proxy store. Wraps a plain object or array in a Proxy that creates a fine-grained signal for every property. Direct mutations trigger only the signals for the mutated properties -- not the entire tree. Web only. On iOS and Android, keep the object in a signal and set a new one: `user.set({ ...user(), age: 4 })`.

```ts
import { createStore, isStore } from '@pyreon/reactivity'

const state = createStore({
  count: 0,
  user: { name: 'Alice', age: 30 },
  items: [{ id: 1, text: 'hello' }],
})

effect(() => console.log(state.count)) // tracks state.count only
state.count++ // only the count effect re-runs
state.user.name = 'Bob' // only name-tracking effects re-run
state.items[0].text = 'world' // only text-tracking effects re-run

isStore(state) // true
isStore({}) // false
```

### Reading a store in JSX

A signal is read with a call, and the compiler keeps calls in JSX up to date. A store field is a plain property, so `{state.count}` is rendered once and does not change. Write a function, `{() => state.count}`, or read the field through a `computed`:

```tsx
import { computed, createStore } from '@pyreon/reactivity'

function Counter() {
  const state = createStore({ count: 0 })
  const label = computed(() => `${state.count} clicks`)
  return (
    <button onClick={() => state.count++}>
      {() => state.count} {/* live: the accessor re-reads the property */}
      {state.count} {/* rendered once: stays 0 */}
      {label()}
    </button>
  )
}
```

The same holds for a nested read (`{state.user.name}`) and for a component prop: `<Child value={state.count} />` passes the value once. A call in a component prop becomes a live getter, so pass `value={count()}` with `const count = computed(() => state.count)`. Effects and computeds track store reads as usual.

### Store Features

- **Fine-grained**: each property gets its own signal, so mutations only notify effects that read the specific changed property. A property that is added later reaches the effects that have read it while it was missing
- **Deep reactivity**: nested objects and arrays are transparently wrapped in proxies on access
- **Array support**: `push`, `pop`, `splice`, and direct index assignment all trigger reactive updates; array `length` changes are tracked via a dedicated signal
- **Proxy-based**: mutate properties directly with standard JavaScript syntax
- **Proxy caching**: each raw object gets at most one proxy (cached in a WeakMap)
- **Copies share what you did not replace**: after `const next = createStore({ ...state, count: 1 })`, `next.items === state.items`, as with plain objects in JavaScript, so a `push` into one is seen in both. Copy the list as well (`items: [...state.items]`) if they should part. The rows in it are still shared; `snapshot(state)` parts everything. A value that is a store already is never wrapped again

### Complex Nested Mutations

```ts
const state = createStore({
  user: {
    profile: {
      name: 'Alice',
      address: {
        city: 'Portland',
        state: 'OR',
      },
    },
    preferences: {
      theme: 'dark',
      notifications: true,
    },
  },
})

// Deep mutation -- only city-tracking effects re-run
state.user.profile.address.city = 'Seattle'

// Nested object replacement -- creates new proxy for the new object
state.user.preferences = { theme: 'light', notifications: false }
```

### Array Operations

```ts
const state = createStore({
  items: [
    { id: 1, name: 'Item 1' },
    { id: 2, name: 'Item 2' },
  ],
})

// Push -- triggers length signal and adds index signal
state.items.push({ id: 3, name: 'Item 3' })

// Pop -- triggers length signal
state.items.pop()

// Splice -- triggers length and affected index signals
state.items.splice(0, 1) // remove first item

// Direct index assignment
state.items[0].name = 'Updated'

// Sort in place (modifies indices)
state.items.sort((a, b) => a.name.localeCompare(b.name))

// Filter and replace
const filtered = state.items.filter((item) => item.id !== 2)
state.items.length = 0
filtered.forEach((item) => state.items.push(item))
```

### Delete Properties

```ts
const state = createStore({ temp: 'value', keep: 'this' })
delete state.temp // signal for "temp" fires with undefined, then is removed
```

### Getters and Setters

A getter in a store follows what it reads, like a function would, and a setter tells the readers of every field it writes. Both run with the store as `this`:

```ts
const cart = createStore({
  items: [{ price: 5, count: 1 }],
  get total() {
    return this.items.reduce((sum, item) => sum + item.price * item.count, 0)
  },
})

effect(() => console.log(cart.total)) // 5
cart.items[0].count = 3 // 15
```

A getter runs again with each read. When it does much work, or many places read it, keep the result in a `computed(() => cart.total)`.

The getters, setters and methods of a **class** work the same way, those of its parent class too:

```ts
class Counter {
  count = 0
  get double() {
    return this.count * 2
  }
  add() {
    this.count++
  }
}

const counter = createStore(new Counter())
effect(() => console.log(counter.double)) // 0
counter.add() // 2
```

A private field (`#count`) belongs to the instance itself, and no store can stand in for that. A getter that reads one runs on the instance and is not followed; a warning in development names it. Use an ordinary field, or keep the instance out of the store with [`markRaw`](#markraw). A method that uses a private field throws, as with any `Proxy`.

### Frozen Objects

A frozen object can be part of a store, an answer from an API client for example. What is nested in it is wrapped and followed as anywhere else. A write to the frozen object itself throws the `TypeError` that JavaScript throws; replace the object instead:

```ts
const state = createStore({ config: Object.freeze({ theme: 'dark' }) })
state.config.theme // 'dark'
state.config.theme = 'light' // TypeError
state.config = Object.freeze({ theme: 'light' }) // its readers run again
```

`Object.isFrozen(state.config)` is `false`: the store around the object is not frozen, the object in it is. `Object.freeze(state.config)` freezes the store too. From then on it gives you what is nested in it as it is, and nobody follows that.

### Store with Effects

```ts
const appState = createStore({
  todos: [] as Array<{ id: number; text: string; done: boolean }>,
  filter: 'all' as 'all' | 'active' | 'done',
})

// This effect only re-runs when filter changes
effect(() => {
  console.log('Filter is:', appState.filter)
})

// This effect only re-runs when todos array length changes
effect(() => {
  console.log('Todo count:', appState.todos.length)
})

// This effect only re-runs when the first todo's text changes
effect(() => {
  if (appState.todos.length > 0) {
    console.log('First todo:', appState.todos[0].text)
  }
})

// Mutate -- only the relevant effects fire
appState.todos.push({ id: 1, text: 'Buy milk', done: false })
appState.todos[0].done = true // none of the above effects fire (they don't read .done)
```

### shallowReactive

Vue 3 parity helper for store-shaped reactivity that does **not** recurse into nested objects. Top-level property writes (and replacements) notify subscribers; nested object mutations do not. Use this when a large object graph contains data that doesn't need deep tracking — e.g. caches, large records, externally-managed shapes.

```ts
import { shallowReactive, effect } from '@pyreon/reactivity'

const store = shallowReactive({ user: { name: 'Alice' }, count: 0 })

effect(() => {
  console.log(store.user.name, store.count)
})

store.count = 1 // ✓ effect re-runs (top-level write)
store.user.name = 'Bob' // ✗ effect does NOT re-run (nested mutation)
store.user = { name: 'Bob' } // ✓ effect re-runs (top-level reference replacement)
```

**Common pitfall**: mixing shallow + deep on the same raw object — `createStore(raw)` and `shallowReactive({ wrapper: raw })` produce DIFFERENT proxies (separate caches). Pick one shape per data flow.

### markRaw

Mark an object so `createStore` and `shallowReactive` will return it unwrapped (Vue 3 parity). Useful for class instances (Editor, Canvas, MapInstance), third-party objects, DOM nodes, or any shape that shouldn't be deeply proxied.

```ts
import { markRaw, createStore } from '@pyreon/reactivity'

class Editor {
  /* … */
}
const ed = markRaw(new Editor()) // skips proxy
const state = createStore({ editor: ed, count: 0 })
state.editor // returns the original Editor instance, not a proxy
```

Marking is **one-way** — there is no `unmarkRaw`. Mark BEFORE the object enters a store; marking after wrap doesn't unwrap an existing proxy. Note that `markRaw(obj)` mutates `obj` in place (attaches a non-enumerable marker symbol) and returns the SAME reference — don't expect a different object.

For plain data objects where you just want to skip deep tracking, use `shallowReactive` instead — `markRaw` is for class instances and externally-managed shapes.

### snapshot

`snapshot(value)` returns a plain, non-reactive deep copy of a store, or of any value that holds stores. Use it wherever a Proxy does not belong: `structuredClone`, `postMessage` to a worker, `JSON.stringify` for logging, an undo-history entry, or a form's initial values. It is the equivalent of Svelte's `$state.snapshot`.

```ts
import { createStore, snapshot } from '@pyreon/reactivity'

const store = createStore({ user: { name: 'Ann' }, tags: ['a'] })
const copy = snapshot(store) // { user: { name: 'Ann' }, tags: ['a'] }

structuredClone(store) // throws: a Proxy cannot be cloned
structuredClone(copy) // works
store.user.name = 'Bob' // copy.user.name is still 'Ann'
```

- It reads the raw targets, so it **tracks nothing**: calling it inside an effect does not subscribe, and it creates no per-property signals.
- Plain objects and arrays are copied at every depth, and every store proxy is unwrapped, including a store assigned into another store.
- Class instances, `Map`, `Set`, `Date` and `markRaw` objects are kept **by reference** (unwrapped). Copy them yourself if the snapshot must not share them.
- Shared references and cycles are preserved, as with `structuredClone`.

## reconcile

Surgically diff new state into an existing `createStore` proxy. Instead of replacing the store root (which would trigger all downstream effects), `reconcile` walks both the new value and the store in parallel and only updates signals whose values actually changed.

```ts
import { createStore, reconcile } from '@pyreon/reactivity'

const state = createStore({
  user: { name: 'Alice', age: 30 },
  items: [] as Array<{ id: number; text: string }>,
})

// API response arrives -- only changed properties trigger updates
reconcile({ user: { name: 'Alice', age: 31 }, items: [{ id: 1, text: 'Hello' }] }, state)
// Only state.user.age signal fires (name unchanged)
// state.items[0] is newly created
```

### How Reconcile Works

1. **Objects**: walks all keys in the source. For each key, if both source and target values are objects and the target is a store proxy, recurse. Otherwise, assign directly (the store proxy's set trap skips if `Object.is` equal). Keys present in the target but not in the source are deleted.

2. **Arrays**: reconciles by index. Elements at the same index are recursively diffed rather than replaced wholesale. Excess old elements are trimmed by setting `target.length`.

3. **Frozen answers**: plain objects and arrays that are frozen are copied into the store, so that the next answer can be compared with them field by field. Your frozen object stays as it is.

4. **Getters**: a property of the store that has only a getter is left alone. The store makes that value itself.

### reconcile with API Responses

```ts
const state = createStore({
  users: [] as User[],
  pagination: { page: 1, total: 0 },
})

async function fetchUsers(page: number) {
  const response = await fetch(`/api/users?page=${page}`)
  const data = await response.json()

  // Surgically update only what changed
  reconcile({ users: data.users, pagination: { page, total: data.total } }, state)
}
```

### Key-Based Reconciliation

For arrays where items have stable IDs and may be reordered, combine `reconcile` with manual key matching for best results:

```ts
// Simple index-based reconcile (default behavior)
reconcile({ items: newItems }, state)

// For reorderable lists, consider using For + mapArray instead
```

### reconcile Signature

```ts
function reconcile<T extends object>(source: T, target: T): void
```

Both `source` (the new data) and `target` (the store proxy) must be the same shape. `source` is a plain object; `target` is a `createStore` proxy.

## createResource

Async data primitive. Reactively fetches data whenever the source signal changes. Handles loading state, errors, and request cancellation (stale requests are ignored) automatically.

```ts
import { signal, createResource } from '@pyreon/reactivity'

const userId = signal(1)

const user = createResource(
  () => userId(),
  (id) => fetch(`/api/user/${id}`).then((r) => r.json()),
)

// Reactive signals:
user.data() // the fetched user (undefined while loading)
user.pending() // true while in flight
user.error() // last error, or undefined

// Manual refetch with current source value:
user.refetch()
```

### Resource Interface

```ts
interface Resource<T> {
  /** The latest resolved value (undefined while loading or on error). */
  data: Signal<T | undefined>
  /** True while a fetch is in flight. */
  pending: Signal<boolean>
  /** The last error thrown by the fetcher, or undefined. */
  error: Signal<unknown>
  /** Re-run the fetcher with the current source value. */
  refetch(): void
}

function createResource<T, P>(source: () => P, fetcher: (param: P) => Promise<T>): Resource<T>
```

### Resource with Components

```tsx
import { signal, createResource } from '@pyreon/reactivity'
import { Switch, Match } from '@pyreon/core'

function UserProfile() {
  const userId = signal(1)

  const user = createResource(
    () => userId(),
    async (id) => {
      const res = await fetch(`/api/users/${id}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    },
  )

  return (
    <div>
      <Switch>
        <Match when={user.pending}>
          <div class="skeleton">Loading...</div>
        </Match>
        <Match when={() => user.error() !== undefined}>
          <div class="error">
            Failed to load user: {() => String(user.error())}
            <button onClick={() => user.refetch()}>Retry</button>
          </div>
        </Match>
        <Match when={() => user.data() !== undefined}>
          <div class="profile">
            <h2>{user.data()!.name}</h2>
            <p>{user.data()!.email}</p>
          </div>
        </Match>
      </Switch>
    </div>
  )
}
```

### Stale Request Handling

`createResource` uses a request ID counter to discard stale responses. If `source()` changes while a previous fetch is in flight, the old response is ignored when it resolves:

```ts
const searchQuery = signal('react')
const results = createResource(
  () => searchQuery(),
  (q) => fetch(`/api/search?q=${q}`).then((r) => r.json()),
)

// User types quickly:
searchQuery.set('reac')
searchQuery.set('react')
searchQuery.set('reacti')
searchQuery.set('reactiv')
searchQuery.set('reactive')
// Only the "reactive" response is stored in data -- earlier responses are discarded
```

### Resource with Dependent Sources

```ts
const category = signal('electronics')
const page = signal(1)

const products = createResource(
  // Source reads both -- refetches when either changes
  () => ({ category: category(), page: page() }),
  ({ category, page }) => fetch(`/api/products?cat=${category}&page=${page}`).then((r) => r.json()),
)
```

## createSelector

Create an O(1) equality selector for efficient list selection. Unlike a plain `() => source() === value` comparison (which re-runs **all** subscribers on every change), `createSelector` only triggers the **two** affected subscribers -- the deselected and newly selected items.

```ts
import { signal, createSelector, effect } from '@pyreon/reactivity'

const selectedId = signal(1)
const isSelected = createSelector(() => selectedId())

// In each list row -- only 2 effects fire per selection change:
effect(() => {
  const active = isSelected(row.id)
  row.el.classList.toggle('selected', active)
})
```

### How createSelector Works

Internally, `createSelector` maintains a `Map<T, Set<listener>>`. Each call to `isSelected(value)` registers a subscription in the bucket for that value. When the source changes from `old` to `new`, only the `old` bucket and `new` bucket are notified -- O(1) regardless of list size.

### List Selection Example

```tsx
function SelectableList(props: { items: () => Item[] }) {
  const selectedId = signal<number | null>(null)
  const isSelected = createSelector(() => selectedId())

  return (
    <ul>
      <For each={props.items} by={(item) => item.id}>
        {(item) => (
          <li
            class={isSelected(item.id) ? 'item selected' : 'item'}
            onClick={() => selectedId.set(item.id)}
          >
            {item.name}
          </li>
        )}
      </For>
    </ul>
  )
}
```

### Multi-Select with createSelector

For multi-select, you can use a signal holding a Set and check membership:

```ts
const selectedIds = signal(new Set<number>())

// This is O(n) per change -- for large lists, consider multiple createSelector instances
const isSelected = (id: number) => selectedIds().has(id)

// Toggle selection
function toggleSelect(id: number) {
  selectedIds.update((set) => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
}
```

### `selector.subscribe(value, updater)` — effect-free fast path

For the canonical `<For>` + `createSelector` selection-bound pattern (className / textContent toggling per row), `Selector<T>` exposes a direct subscription that skips the `renderEffect` machinery entirely:

```ts
const isSelected = createSelector(() => selectedId())

// In each row's template:
const dispose = isSelected.subscribe(row.id, (matches) => {
  rowEl.className = matches ? 'selected' : ''
})
// dispose() unsubscribes when the row unmounts
```

Equivalent to `effect(() => updater(isSelected(row.id)))` but:

- **~2 allocations per row** (one `Set.add` + one dispose closure) vs **~5** with `effect(...)` (`deps[]` + `run` closure + `dispose` closure + scope wrapper + `trackedFn` closure)
- **No `renderEffect` setup** — the selector's source effect stores the updater directly in a per-key bound bucket and calls it with the resolved boolean on selection change
- **Direct call per fire** with pre-resolved boolean instead of `withTracking` + selector lookup + `Object.is` + ternary

The `@pyreon/compiler` auto-promotes the canonical JSX shapes to `.subscribe` — you don't need to call it directly:

```tsx
// Author writes the natural shape:
<For each={rows} by={(r) => r.id}>
  {(row) => (
    <tr class={isSelected(row.id) ? 'selected' : ''}>
      <td>{isSelected(row.id) ? '✓' : ''}</td>
      ...
    </tr>
  )}
</For>

// Compiler emits the effect-free path automatically. See docs/compiler.md
// "Auto-promoted Fast Paths" for the bail catalog.
```

Signature:

```ts
interface Selector<T> {
  (value: T): boolean
  subscribe(value: T, updater: (matches: boolean) => void): () => void
  dispose(): void
}
```

The updater fires synchronously with the initial state at subscription time, then once per selection change crossing this key. Post-`dispose()`, subsequent `.subscribe()` calls invoke the updater with the last-known state and return a no-op cleanup.

### createSelector Signature

```ts
function createSelector<T>(source: () => T): Selector<T>
```

## EffectScope

An `EffectScope` automatically tracks effects and computeds created within it and disposes them all at once. This is used internally by the component system (each component gets its own scope) but can also be used standalone for managing reactive subscriptions outside of components.

```ts
import { effectScope, signal, effect, computed, setCurrentScope } from '@pyreon/reactivity'

const scope = effectScope()

// Effects/computeds created while a scope is current are auto-tracked
setCurrentScope(scope)

const count = signal(0)
const doubled = computed(() => count() * 2)
effect(() => console.log(doubled()))

setCurrentScope(null)

// Dispose everything at once
scope.dispose()
// All effects and computeds are cleaned up
```

### Scope API

```ts
class EffectScope {
  /** Register an effect/computed to be disposed when this scope stops. */
  add(e: { dispose(): void }): void
  /** Run a function within this scope (effects auto-tracked). */
  runInScope<T>(fn: () => T): T
  /** Register a callback to run after any reactive update in this scope. */
  addUpdateHook(fn: () => void): void
  /** Called by effects after non-initial re-runs to schedule update hooks. */
  notifyEffectRan(): void
  /** Dispose all tracked effects and hooks. */
  dispose(): void
}
```

### runInScope

Use `runInScope` to create effects within a scope after the initial setup phase. This is essential for effects created in `onMount` callbacks:

```ts
const scope = effectScope()

// Later (e.g., in an onMount callback):
scope.runInScope(() => {
  // This effect belongs to the scope and will be disposed with it
  effect(() => console.log(count()))
})
```

### onScopeDispose

Vue 3 parity helper. Register a callback to run when the **current** scope stops:

```ts
import { effectScope, onScopeDispose } from '@pyreon/reactivity'

const scope = effectScope()
scope.runInScope(() => {
  const ws = new WebSocket('wss://api/feed')
  onScopeDispose(() => ws.close())
})

// Later — when the scope tears down, the WebSocket closes automatically:
scope.dispose()
```

Equivalent to `getCurrentScope()?.add({ dispose: fn })` but reads more naturally at the call site. Calling `onScopeDispose` outside an active scope emits a dev-mode warning and is a no-op in production.

### Component Lifecycle Integration

Internally, each Pyreon component gets its own `EffectScope`. When the component unmounts, `scope.dispose()` disposes all effects and computeds created during setup:

```tsx
function MyComponent() {
  // These are auto-tracked by the component's scope:
  const count = signal(0)
  const doubled = computed(() => count() * 2)
  effect(() => console.log(doubled()))

  // When MyComponent unmounts:
  // - The effect is disposed
  // - The computed is disposed
  // - All subscriptions are cleaned up
  return <div>{doubled()}</div>
}
```

### Standalone Scope for Non-Component Code

```ts
// Use a scope for reactive code outside of components
const scope = effectScope()

function startTracking() {
  scope.runInScope(() => {
    const position = signal({ x: 0, y: 0 })

    effect(() => {
      sendAnalytics('cursor', position())
    })

    const onMove = (e: MouseEvent) => {
      position.set({ x: e.clientX, y: e.clientY })
    }
    window.addEventListener('mousemove', onMove)
    // Register cleanup so `scope.dispose()` removes the listener too.
    // Without this, the listener leaks past `stopTracking()` even though
    // the effect inside the scope is disposed.
    onCleanup(() => window.removeEventListener('mousemove', onMove))
  })
}

function stopTracking() {
  scope.dispose() // all effects disposed + listeners removed via onCleanup
}
```

### Update Hooks

Scopes can notify registered update hooks after reactive effects re-run. The notification happens via microtask so all synchronous effects settle first:

```ts
const scope = effectScope()

scope.addUpdateHook(() => {
  console.log('A reactive update occurred in this scope')
})

scope.runInScope(() => {
  const count = signal(0)
  effect(() => void count()) // reads count

  count.set(1) // triggers the effect, which triggers notifyEffectRan,
  // which schedules the update hook via microtask
})
```

## runUntracked / untrack

Run a function without registering any reactive dependencies. Useful inside effects when you need to read a signal without subscribing to it. `untrack` is a shorter alias for `runUntracked` -- both are identical.

```ts
import { runUntracked, signal, effect } from '@pyreon/reactivity'

const a = signal(1)
const b = signal(2)

effect(() => {
  const aVal = a() // tracked
  const bVal = runUntracked(() => b()) // NOT tracked
  console.log(aVal + bVal)
})

b.set(10) // effect does NOT re-run
a.set(2) // effect re-runs, reads b's current value (10), logs 12
```

### Common Use Cases

```ts
// Read config without tracking
effect(() => {
  const data = fetchedData()
  const config = runUntracked(() => appConfig())
  process(data, config)
})

// One-time snapshot
effect(() => {
  const current = count()
  const snapshot = runUntracked(() => ({
    timestamp: Date.now(),
    otherState: otherSignal(),
  }))
  logChange(current, snapshot)
})
```

## Environment

`isServer` and `isClient` are plain constants evaluated once at module load: `isServer = typeof document === 'undefined'`, `isClient` is its inverse. Use them for small environment guards (module-level singletons, lazy globals). For DOM access inside a component, prefer `onMount`, which never runs during SSR. An `effect` does run there, once, and `onUnmount` does not: an effect that opens a connection, starts a timer or adds a listener starts with `if (isServer) return`. For heavy server-only code, prefer a `/server` subpath export. Both are re-exported from `@pyreon/core`.

```ts
import { isServer } from '@pyreon/reactivity'

const storage = isServer ? new Map<string, string>() : window.localStorage
```

`defineCrossModuleState(key, init)` returns one state object per JS heap: the first module instance to call it with a given key runs `init`, and every later caller (including a duplicated copy of the same package) gets the identical object via `Symbol.for(key)`. `init` must return a mutable object.

## Signing Out: `resetScope`

`resetScope('user')` clears everything that belongs to the signed-in user, in every loaded Pyreon package. `registerReset(fn)` adds state of your own, and `resetSignal()` is an `AbortSignal` that ends a request you make yourself.

```ts
// @check
import { registerReset, resetScope, resetSignal, signal } from '@pyreon/reactivity'

export const recentDocs = signal<string[]>([])
registerReset(() => recentDocs.set([]))

export const loadRecent = () => fetch('/api/recent', { signal: resetSignal() })

export async function signOut() {
  const res = await fetch('/api/session', { method: 'DELETE' })
  if (!res.ok) throw new Error('Signing out failed. Try again.')
  await resetScope('user')
  location.assign('/login')
}
```

Work in flight ends at the call, and everything is cleared one task later: await it before you store anything for the next user. When a reset fails, the others still run, the promise rejects, and the page is loaded again as a document, which leaves behind what could not be cleared. Whatever throws on the page because nobody is signed in counts as well: it goes on showing the old user.

An app that never calls it, and uses no package that holds state, carries none of its code. The whole story, with other tabs, the server and tests: [Signing out](/docs/guides/signing-out).

## Type Helpers

Type-only exports for working with accessors:

| Type | Result |
| --- | --- |
| `SignalValue<S>` | The value type of a signal (`SignalValue<typeof count>` → `number`); `never` for a non-accessor. |
| `ComputedValue<C>` | Same, for a computed. |
| `MaybeAccessor<T>` | `T \| (() => T)` — a parameter that accepts a value or an accessor. |
| `AccessorReturn<A>` | Unwraps `() => T` to `T`; passes plain values through. |

## Debug Utilities

Development-only tools for tracing signal updates and understanding reactive behavior. All utilities are tree-shakeable and compile away in production when unused.

### onSignalUpdate

Register a listener that fires on every signal write. Returns a dispose function.

```ts
import { onSignalUpdate } from '@pyreon/reactivity'

const dispose = onSignalUpdate((event) => {
  console.log(`${event.name ?? 'anonymous'}: ${event.prev} -> ${event.next}`)
  console.log('Stack:', event.stack)
  console.log('Time:', event.timestamp)
})

// Later: stop tracing
dispose()
```

### why()

Trace the next signal update. Logs which signals fire and what changed. Call before triggering a state change to see what updates and why:

```ts
import { why } from '@pyreon/reactivity'

why()
count.set(5)
// Console: [pyreon:why] "count": 3 -> 5 (2 subscribers)
```

`why()` auto-disposes after the current microtask, so it only captures the synchronous batch of updates.

### inspectSignal

Print a signal's current state to the console:

```ts
import { inspectSignal, signal } from '@pyreon/reactivity'

const count = signal(42, { name: 'count' })
inspectSignal(count)
// Console group:
//   Signal "count"
//     value: 42
//     subscribers: 3
```

### getReactiveTrace

`getReactiveTrace()` returns a copy of the recent signal writes (a bounded ring buffer of `{ name, prev, next, timestamp }` entries, values as bounded string previews). It is always `[]` in production. `@pyreon/core`'s `reportError` attaches it to the error context as `reactiveTrace`. `clearReactiveTrace()` empties the buffer (for test isolation).

```ts
import { getReactiveTrace } from '@pyreon/reactivity'

console.table(getReactiveTrace())
```

## Real-World Reactive Patterns

### Reactive Form State

```ts
import { signal, computed, effect } from '@pyreon/reactivity'

function createFormField<T>(initial: T, validate: (v: T) => string | null) {
  const value = signal(initial)
  const touched = signal(false)
  const error = computed(() => (touched() ? validate(value()) : null))
  const valid = computed(() => error() === null)

  return {
    value,
    touched,
    error,
    valid,
    set(v: T) {
      value.set(v)
      touched.set(true)
    },
    reset() {
      value.set(initial)
      touched.set(false)
    },
  }
}

// Usage
const email = createFormField('', (v) => (v.includes('@') ? null : 'Invalid email'))
const password = createFormField('', (v) =>
  v.length >= 8 ? null : 'Must be at least 8 characters',
)

const formValid = computed(() => email.valid() && password.valid())

effect(() => {
  console.log('Form valid:', formValid())
  console.log('Email error:', email.error())
  console.log('Password error:', password.error())
})
```

### Reactive API Layer

```ts
import { signal, batch } from '@pyreon/reactivity'

function createApi<T>(baseUrl: string) {
  const items = signal<T[]>([])
  const loading = signal(false)
  const error = signal<string | null>(null)

  async function fetchAll() {
    loading.set(true)
    error.set(null)
    try {
      const res = await fetch(baseUrl)
      const data = await res.json()
      batch(() => {
        items.set(data)
        loading.set(false)
      })
    } catch (e) {
      batch(() => {
        error.set(String(e))
        loading.set(false)
      })
    }
  }

  async function create(item: Partial<T>) {
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
    const created = await res.json()
    items.update((list) => [...list, created])
    return created
  }

  async function remove(id: string) {
    await fetch(`${baseUrl}/${id}`, { method: 'DELETE' })
    items.update((list) => list.filter((item: any) => item.id !== id))
  }

  return { items, loading, error, fetchAll, create, remove }
}

// Usage
const todosApi = createApi<Todo>('/api/todos')
todosApi.fetchAll()

effect(() => {
  if (todosApi.loading()) console.log('Loading todos...')
  else console.log('Todos:', todosApi.items().length)
})
```

### Reactive Computed Chains with Memoization

```ts
import { signal, computed } from '@pyreon/reactivity'

const rawProducts = signal<Product[]>([])
const searchQuery = signal('')
const sortBy = signal<'name' | 'price' | 'rating'>('name')
const sortDirection = signal<'asc' | 'desc'>('asc')

// Each computed only re-evaluates when its direct dependencies change
const filteredProducts = computed(() => {
  const query = searchQuery().toLowerCase()
  if (!query) return rawProducts()
  return rawProducts().filter(
    (p) => p.name.toLowerCase().includes(query) || p.description.toLowerCase().includes(query),
  )
})

const sortedProducts = computed(() => {
  const products = filteredProducts()
  const key = sortBy()
  const dir = sortDirection() === 'asc' ? 1 : -1
  return [...products].sort((a, b) => {
    if (a[key] < b[key]) return -1 * dir
    if (a[key] > b[key]) return 1 * dir
    return 0
  })
})

const paginatedProducts = computed(() => {
  const page = currentPage()
  const perPage = 20
  return sortedProducts().slice(page * perPage, (page + 1) * perPage)
})

const totalPages = computed(() => Math.ceil(sortedProducts().length / 20))
```

### Undo/Redo with Signals

```ts
import { signal } from '@pyreon/reactivity'

function createUndoable<T>(initial: T) {
  const current = signal(initial)
  const history = signal<T[]>([initial])
  const index = signal(0)

  const canUndo = () => index() > 0
  const canRedo = () => index() < history().length - 1

  function set(value: T) {
    const newHistory = history().slice(0, index() + 1)
    newHistory.push(value)
    history.set(newHistory)
    index.set(newHistory.length - 1)
    current.set(value)
  }

  function undo() {
    if (!canUndo()) return
    index.update((i) => i - 1)
    current.set(history()[index()])
  }

  function redo() {
    if (!canRedo()) return
    index.update((i) => i + 1)
    current.set(history()[index()])
  }

  return { current, set, undo, redo, canUndo, canRedo }
}

const editor = createUndoable('')
editor.set('Hello')
editor.set('Hello, World')
editor.undo() // current() === "Hello"
editor.redo() // current() === "Hello, World"
```

## Reactive Coverage

Code coverage tells you a _line_ ran. **Reactive Coverage** tells you a _reactive update fired_ — run your tests, then see every signal / computed / effect whose reactive behaviour was **never exercised**. A node that never fires is either dead reactivity (a signal nobody ever changes, an effect that only runs at mount) or an untested reactive path. No other framework has a name for this — Pyreon can measure it because the runtime holds a precise model of the reactive graph (the same always-on dev registry that powers Pyreon's live inlay hints).

Import from the `@pyreon/reactivity/coverage` subpath:

```ts
import {
  startReactiveCoverage,
  takeReactiveCoverage,
  stopReactiveCoverage,
  formatReactiveCoverage,
} from '@pyreon/reactivity/coverage'

startReactiveCoverage() // reset baseline + pin nodes + enable reads
// … create + exercise your reactive code (mount a component, run a scenario) …
const report = takeReactiveCoverage()
stopReactiveCoverage()

console.log(formatReactiveCoverage(report))
```

```text
Reactive Coverage — 42.9% (3 of 7 reactive nodes exercised)
  signals 1/3   derived 1/2   effects 1/2

Uncovered (4):
  ✗ never changed          unitPrice [signal]  src/Cart.tsx:23:19
  ✗ never changed          shippingFlat [signal]  src/Cart.tsx:24:22
  ✗ ran once, never re-ran discount [derived]  src/Cart.tsx:15:18
  ✗ ran once, never re-ran <effect> [effect]  src/Cart.tsx:22:3
```

### What "covered" means (kind-aware)

A "fire" is a value-changing signal write, a computed recompute, or an effect run — and the **initial** run of an effect / first computation of a derived counts:

| Kind        | Covered when          | Uncovered reasons                                                        |
| ----------- | --------------------- | ------------------------------------------------------------------------ |
| **signal**  | changed ≥ 1× (`fires ≥ 1`) | `never-changed` (the value never changed during the run)            |
| **effect**  | re-ran (`fires ≥ 2`)  | `ran-once` (mounted but never re-ran) · `never-ran` (created, never executed) |
| **derived** | recomputed (`fires ≥ 2`) | `ran-once` (computed once, never recomputed) · `never-ran` (never read) |

The most interesting bucket is **`ran-once`** — an effect or computed that mounted but whose reactive re-run was never triggered by any test. That's a reactive behaviour your suite never exercised, and a line-coverage tool would happily report the surrounding code as 100%.

### DOM bindings

Every live DOM binding is an `effect` node, so coverage measures the updates users actually see. That covers the compiled template's bindings (`_bindText`, `_bindDirect`, `_bind`, `renderEffect`, `bindPolymorphicText`), the `h()` path's reactive props and children, and the `<For>` / `<Show>` boundaries. A binding is `ran-once` after mount and `covered` once one of its sources changes. Each entry carries `binding` (what it writes: `text`, `attr`, `class`, `style`, `prop`, `child`, `list`, or `dom` for a compiled updater that assigns the DOM directly, such as `disabled={busy()}`), `target` (the element's tag) and `key` (the attribute or property) where known, so the uncovered list reads `aria-busy on <div>` or `text in <span>`. `report.bindings` totals them; it is a subset of `byKind.effect`.

Per-row bindings made through `createSelector(...).subscribe` (the `<For>` + selector class shape) are included too. A plain `signal.direct()` subscriber that is not a DOM binding (for example `@pyreon/table`'s) is an effect with no mount run, so it reads `never-ran` until it is notified once.

A **dead** binding, one whose first run read no signal (`<Field label="Name" />`), can never re-run. It is not a reactive edge and is not counted.

### The report

`takeReactiveCoverage()` returns a `ReactiveCoverageReport` — the machine-readable unit of record (`{ total, covered, uncovered, percent, byKind, bindings, entries, uncoveredEntries }`). Each entry carries `{ id, kind, name, fires, subscribers, covered, reason, loc }`, plus `binding` / `target` / `key` for a DOM binding. `computeReactiveCoverage(nodes)` is the pure function behind it (feed it `getReactiveGraph().nodes` from any snapshot), and `classifyReactiveNode(node)` is the single-node classifier.

### Notes

- **Dev/test only.** The reactive registry is always-on in `__DEV__` and tree-shaken in production, so coverage only measures when `NODE_ENV !== 'production'`. A production build's report is a vacuous 100% (empty registry).
- **Source locations are exact in `@pyreon/vite-plugin` builds** (the plugin injects `__sourceLocation` at build time). Running raw code without the plugin uses a best-effort runtime stack capture that resolves signal locations reliably but may miss some computed/effect frames.
- **Retention.** `startReactiveCoverage()` pins every node created during the session with a strong ref so a component unmounting mid-run doesn't GC-prune it out of the denominator; `stopReactiveCoverage()` releases the pins.
- Try it: `bun scripts/demo-reactive-coverage.ts`.

## Describe a Reactive Graph

No framework auto-generates *behavioral* (not API) docs from the reactive graph. Pyreon can — `describeReactiveGraph()` turns the live dependency graph into an English summary of what each change actually *does*, plus health insights only the graph shape can surface.

```ts
import { activateReactiveDevtools, describeReactiveGraph, formatGraphDescription } from '@pyreon/reactivity'

activateReactiveDevtools()
// … your reactive graph is built …
console.log(formatGraphDescription(describeReactiveGraph()))
```

```text
Reactive graph — 3 signals · 1 derived · 1 effect · 3 edges

Signals:
  qty            changing it re-derives 1 value and runs 1 effect  src/Cart.tsx:7:13
  unitPrice      changing it re-derives 1 value and runs 1 effect  src/Cart.tsx:8:19
  shippingFlat   nothing reacts to it (no dependents)              src/Cart.tsx:9:22
Derived:
  total          recomputes when qty, unitPrice change             src/Cart.tsx:11:9
Effects:
  effect#5       runs when total changes                           src/Cart.tsx:15:3

Insights (1):
  ⚠ orphan-signal nothing depends on `shippingFlat` — dead reactivity or an unused signal
```

`describeReactiveGraph(graph?)` returns a `GraphDescription` — `{ summary, nodes, insights }`. Each `nodes[]` entry carries an English `behavior` one-liner (a signal describes its downstream fan-out, such as "changing it runs 1 effect and updates 3 DOM bindings"; a computed/effect describes what it reacts to). `summary` counts `signals`, `derived`, `effects` and `bindings` (DOM bindings, which `effects` excludes). The **insights** surface behavioral smells:

- **`orphan-signal`** — a signal nothing depends on (dead reactivity, or an unused signal).
- **`high-fanout`** — changing one signal re-runs a large number of effects (a hot signal worth auditing). DOM bindings do not count toward it: a theme signal shown in forty places is not a smell.
- **`deep-chain`** — a node at the end of a long dependency chain.

Pure over the graph snapshot; dev/test only (the registry is tree-shaken in production, so an unactivated graph yields an empty summary). Pairs with `getUpdateCause` — `describe` explains the whole graph's behaviour, `getUpdateCause` explains one specific update.

## Why Did This Update?

React DevTools' "why did this render?" is whole-component, in a panel, and imprecise. Pyreon answers the question **per node, at the source line, along the exact causal chain** — because it holds both a precise dependency graph and a timestamped fire timeline. `getUpdateCause(nodeId)` reconstructs the chain that led to a node's most recent update:

```ts
import { activateReactiveDevtools, getReactiveGraph, getUpdateCause, formatUpdateCause } from '@pyreon/reactivity'

activateReactiveDevtools()
// … your app runs; the user clicks something …

const effectId = getReactiveGraph().nodes.find((n) => n.kind === 'effect')!.id
console.log(formatUpdateCause(getUpdateCause(effectId)!))
```

```text
Why did effect#4 (effect) update?
  qty (signal) changed  src/Cart.tsx:7:13
  → total (derived) recomputed  src/Cart.tsx:9:9
  → effect#4 (effect) ran   ← explained
```

`getUpdateCause` returns an `UpdateCause` — `{ target, chain, rootReached }`, where `chain` is **root-first** (`chain[0]` is the originating change, usually a signal write) and each `CauseLink` carries `{ id, kind, name, loc, ts }`. It's also on the devtools hook: `window.__PYREON_DEVTOOLS__.reactive.getUpdateCause(id)` / `.formatUpdateCause(cause)`.

### How it works (and its limits)

The **dependency graph** is the causal structure; the **fire timeline** only says which nodes participated. It has to be this way — a *lazy* computed recomputes DURING its subscriber's read, so an effect's fire precedes the fire of the dependency that caused it (temporal order ≠ causal order). So `getUpdateCause` walks the graph from the target through its dependencies, following only the deps that fired in the **same synchronous cascade** (clustered within ~one animation frame of the target's last fire).

- **Exact** for a synchronous update — the "I just interacted, why did this change?" case.
- **Best-effort** if unrelated updates interleave within the cluster window, and the chain is `rootReached: false` (truncated) when earlier fires have aged out of the bounded ring buffer.
- **Dev/test only** (the registry is tree-shaken in production); source locations are exact under `@pyreon/vite-plugin`, best-effort otherwise.

## Exports Summary

### Core Primitives

<APICard name="signal" type="function" signature={"signal<T>(value: T, options?: { name?: string }): Signal<T>"} description="Creates a reactive signal — the fundamental unit of reactivity in Pyreon." />

<APICard name="computed" type="function" signature={"computed<T>(fn: () => T, options?: { equals?: (a: T, b: T) => boolean }): Computed<T>"} description="Creates a lazy derived value that re-evaluates when its dependencies change." />

<APICard name="effect" type="function" signature={"effect(fn: () => void): Effect"} description="Runs a function and re-runs it whenever its reactive dependencies change." />

<APICard name="watch" type="function" signature={"watch<T>(source: () => T, cb: (value: T, prev: T) => (() => void) | void): () => void"} description="Watches a reactive source with old/new values and optional cleanup." />

### Batching & Scheduling

<APICard name="batch" type="function" signature={"batch(fn: () => void): void"} description="Batches multiple signal updates into a single reactive flush." />

<APICard name="nextTick" type="function" signature={"nextTick(): Promise<void>"} description="Returns a promise that resolves after the current microtask flush." />

### Signing out and tests

<APICard name="resetScope" type="function" signature={"resetScope(scope: 'user' | 'test', options?: { tabs?: boolean }): Promise<void>"} description="Clears everything that belongs to the signed-in user, in every loaded Pyreon package; 'test' clears it all between tests." />

<APICard name="registerReset" type="function" signature={"registerReset(fn: (scope) => void | Promise<void>, options?: { scope?: 'user' | 'test' }): () => void"} description="Adds state of your own to resetScope. Returns the function that unregisters it." />

<APICard name="resetSignal" type="function" signature={"resetSignal(): AbortSignal"} description="Aborted by the next resetScope. Pass it to a request you make yourself." />

### Stores

<APICard name="createStore" type="function" signature={"createStore<T extends object>(initial: T): T"} description="Creates a deep reactive proxy store with automatic nested tracking." />

<APICard name="shallowReactive" type="function" signature={"shallowReactive<T extends object>(initial: T): T"} description="Vue-3 parity. Creates a SHALLOWLY reactive store: top-level writes notify, nested mutations don't." />

<APICard name="markRaw" type="function" signature={"markRaw<T extends object>(value: T): T"} description="Vue-3 parity. Mark an object so createStore / shallowReactive return it unwrapped (class instances, third-party objects, DOM nodes)." />

<APICard name="isStore" type="function" signature="isStore(value: unknown): boolean" description="Type guard — returns true if the value is a Pyreon reactive store proxy." />

<APICard name="reconcile" type="function" signature={"reconcile<T>(store: T, data: T): void"} description="Surgically diffs new data into an existing store, minimizing reactive updates." />

### Resources

<APICard name="createResource" type="function" signature={"createResource<T>(fetcher: () => Promise<T>): Resource<T>"} description="Creates an async reactive resource with loading/error/data signals." />

### Scopes & Utilities

<APICard name="effectScope" type="function" signature="effectScope(): EffectScope" description="Creates a new EffectScope for grouping and disposing effects together." />

<APICard name="runUntracked" type="function" signature={"runUntracked<T>(fn: () => T): T"} description="Runs a function without tracking any reactive dependencies." />

<APICard name="untrack" type="function" signature={"untrack<T>(fn: () => T): T"} description="Alias for runUntracked. Shorter name, identical behavior." />

<APICard name="createSelector" type="function" signature={"createSelector<T>(source: () => T): (key: T) => boolean"} description="Creates an O(1) equality selector for efficient list item matching." />

### Debug Utilities

<APICard name="setErrorHandler" type="function" signature={"setErrorHandler(handler: (error: unknown) => void): void"} description="Sets the global error handler for uncaught errors in effects, computeds, bindings and `subscribe()` listeners." />

<APICard name="onSignalUpdate" type="function" signature={"onSignalUpdate(listener: (signal: Signal<unknown>) => void): () => void"} description="Registers a listener called on every signal write. Useful for devtools." />

<APICard name="why" type="function" signature="why(): void" description="Traces the next signal update to console, showing which signal triggered which effects." />

<APICard name="inspectSignal" type="function" signature={"inspectSignal(signal: Signal<unknown>): void"} description="Prints a signal's current state, subscribers, and debug info to console." />

## Signal Facades with `wrapSignal`

When you need a signal whose write performs a side effect—persisting to localStorage, emitting a patch to a server, validating input—use `wrapSignal()` to build a facade over a base signal.

```ts
import { signal, wrapSignal } from '@pyreon/reactivity'

const base = signal(0)
const wrapped = wrapSignal(base, {
  set: (v) => {
    base.set(v)                    // update the base
    localStorage.setItem('key', JSON.stringify(v))  // persist
  },
})

wrapped.set(5)
console.log(wrapped())  // 5 (reads from base)
console.log(localStorage.getItem('key'))  // "5"
```

### Why not hand-roll a facade?

The canonical foot-gun is building a facade by hand—wrapping the signal in an object shape:

```ts
// ❌ BROKEN — hand-rolled facade
const facade = {
  ...base,
  set: (v) => { base.set(v); persist() },
}
```

This LOOKS like a signal but silently breaks compiled templates. The Pyreon compiler emits `_bindText(facade, textNode)` for text bindings, which reads `facade._v` directly to skip the function call. A hand-rolled facade exposes `.direct()` from `base` but forgets `_v`—so the fast path sees `undefined` and renders the binding empty.

`wrapSignal()` guards against this by construction: it forwards BOTH `_v` (via `Object.defineProperty` getter) and `.direct()` together, so the mistake is structurally impossible.

```ts
// ✅ CORRECT — wrapSignal handles it
const wrapped = wrapSignal(base, {
  set: (v) => { base.set(v); persist() },
})
// The wrapped facade forwards _v, .direct(), .peek(), .subscribe()...
// compiled bindings work, hand-rolled ones don't.
```

### Per-consumer identity

`wrapSignal()` returns a distinct callable each time, so if you need independent subscription/refcount semantics over a SHARED base, you get it for free:

```ts
const base = signal(0)
const a = wrapSignal(base, { set: (v) => base.set(v) })
const b = wrapSignal(base, { set: (v) => base.set(v) })

expect(a).not.toBe(b)  // different identities
expect(a()).toBe(b())  // same value (shared base)

a.set(5)
expect(b()).toBe(5)  // both read the shared base
```

This is essential for subscription patterns where consumers track `.subscribe()` handles for independent cleanup.

### Custom `update` behavior

By default, `update(fn)` is sugar for `set(fn(peek()))`. Override it for custom coalescing or batch semantics:

```ts
const writes: number[] = []
const wrapped = wrapSignal(base, {
  set: (v) => {
    writes.push(v)
    base.set(v)
  },
  update: (fn) => {
    const next = fn(base.peek())
    // Custom update: maybe debounce, maybe validate before calling set
    if (next >= 0) {
      wrapped.set(next)  // routes through custom set
    }
  },
})

wrapped.update(n => n + 1)  // custom update runs
expect(writes).toContain(1)
```

### Real-world: persistence + reactivity

A common pattern is wrapping a persisted signal:

```ts
const baseCount = signal(JSON.parse(localStorage.getItem('count') ?? '0'))

const count = wrapSignal(baseCount, {
  set: (v) => {
    baseCount.set(v)
    localStorage.setItem('count', JSON.stringify(v))
  },
})

effect(() => {
  console.log('Count is now:', count())
})

count.set(5)  // persists + triggers effect
```

### Delegation chain

All reads delegate to `base`:

- `wrapped()` → `base()`
- `wrapped.peek()` → `base.peek()`
- `wrapped.subscribe(listener)` → `base.subscribe(listener)`
- `wrapped.direct(updater)` → `base.direct(updater)`
- `wrapped.debug()` → `base.debug()`
- `wrapped.label` (get/set) ↔ `base.label`

Writes are intercepted:

- `wrapped.set(v)` → custom `set` handler
- `wrapped.update(fn)` → custom `update` handler (or default `set(fn(peek()))`)

The internal `_v` field is forwarded live via property getter, so the compiler's fast path always sees the current value.

## iOS and Android

These work in an app for iOS and Android: `signal`, `computed`, `effect`, `batch` and `untrack`.

| Web only | On iOS and Android |
| --- | --- |
| `createStore`, `reconcile` | a signal with an object, and `user.set({ ...user(), age: 4 })` |
| `watch`, `renderEffect` | `effect` |
| `createResource` | [`useFetch`](/docs/hooks#usefetch) or [`useQuery`](/docs/query) |
| `cell`, `Cell` | `signal` |
| `runUntracked` | `untrack` |

Also web only: `EffectScope`, `clearReactiveTrace`, `createSelector`, `defineCrossModuleState`, `describeReactiveGraph`, `effectScope`, `getCurrentScope`, `getReactiveGraph`, `getReactiveTrace`, `getUpdateCause`, `inspectSignal`, `isClient`, `isServer`, `isStore`, `linked`, `markRaw`, `nextTick`, `onCleanup`, `onScopeDispose`, `onSignalUpdate`, `registerReset`, `resetScope`, `resetSignal`, `setErrorHandler`, `shallowReactive`, `snapshot`, `why`, `wrapSignal`.

Not listed: functions for developer tools, such as `activateReactiveDevtools`. They are web only too.

<BenchCallout id="reactivity" />

<ComingFrom id="reactivity" />

<InlineSell id="store" />

<CrossSell id="reactivity" />
