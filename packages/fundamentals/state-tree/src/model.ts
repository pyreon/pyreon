import { _holds, _ownRequestSource } from '@pyreon/reactivity/internal'
import type { FieldIssue, SchemaParseResult } from '@pyreon/validation'
import { extractParseFn, formatIssues } from '@pyreon/validation'
import { createInstance } from './instance'
import { destroy, retire } from './lifecycle'
import { isIdentifierMarker } from './references'
import { instanceMeta } from './registry'
import type {
  InferSchemaState,
  LifecycleHandlers,
  ModelInstance,
  ModelSelf,
  SnapshotIn,
  StateShape,
} from './types'
import { MODEL_BRAND } from './types'

// ─── Hook registry ────────────────────────────────────────────────────────────

// Default: module-level singleton registry for `asHook()` — correct for a
// browser, where one process serves one user, and the whole point of the API
// (Pinia / Zustand style).
//
// On a SERVER "singleton" is a cross-request bleed: one process serves
// everyone, so two concurrent requests calling `Cart.asHook('cart')()` share
// ONE instance — request B sees request A's cart. `resetHook` exists but
// nothing on the render path calls it, and nothing upstream could: neither
// `@pyreon/server` nor `@pyreon/zero` depends on `@pyreon/state-tree`.
//
// So this mirrors `@pyreon/store`'s registry: a `getHookRegistry()`
// indirection that asks @pyreon/runtime-server's `__PYREON_REQUEST_REGISTRY__`
// resolver for the active request's map on EVERY access (load order does not
// matter), and uses the process default outside a request. Neither package
// imports the other.
const _defaultHookRegistry = new Map<string, unknown>()

// Default: the active server request's map, from the resolver
// `@pyreon/runtime-server` publishes on `globalThis`, else (undefined) the
// process default. Called only when the slot holds a FUNCTION: in a browser,
// markup with `id="__PYREON_REQUEST_REGISTRY__"` makes that global resolve to
// the element (named access on Window), and calling it threw on every access
// (#5067 review M2; the #4765 class).
let _registryProvider: () => Map<string, unknown> | undefined = () => {
  const resolve: unknown = (globalThis as { __PYREON_REQUEST_REGISTRY__?: unknown }).__PYREON_REQUEST_REGISTRY__

  return typeof resolve === 'function' ? (resolve as (n: string) => Map<string, unknown> | undefined)('state-tree') : undefined
}

/**
 * Override the `asHook` registry provider (an explicit, custom per-request
 * registry). Not needed with @pyreon/runtime-server, which isolates the
 * registry per request by itself.
 *
 * Outside a render of @pyreon/runtime-server, a module-level `computed` over
 * such a registry is evaluated on every read; inside one it has one value per
 * request.
 *
 * A provider returns `undefined` to mean "no request scope here — use the
 * process default". That is load-bearing: the obvious spelling
 * (`() => als.getStore() ?? new Map()`) fabricates a THROWAWAY map outside a
 * request, so a hook instantiated there would be re-created on every read.
 */
export function setHookRegistryProvider(fn: () => Map<string, unknown> | undefined): void {
  _registryProvider = _ownRequestSource(fn)
}

function getHookRegistry(): Map<string, unknown> {
  return _registryProvider() ?? _defaultHookRegistry
}

/** Destroy a hook singleton by id so next call re-creates the instance. */
export function resetHook(id: string): void {
  const registry = getHookRegistry()
  const instance = registry.get(id) as object | undefined
  registry.delete(id)
  if (instance !== undefined) destroy(instance)
}

/** Destroy all hook singletons. */
export function resetAllHooks(): void {
  for (const id of [...getHookRegistry().keys()]) resetHook(id)
}

// `resetScope()` ends the singletons of the user; the next use makes new ones.
_holds((kit) => {
  if (kit.beforeStart) return
  const registry = getHookRegistry() as Map<string, object>
  for (const [id, instance] of [...registry]) {
    if (kit.keeps(instanceMeta.get(instance)!)) continue
    registry.delete(id)
    kit.attempt(() => retire(instance))
  }
})

/** Options of `ModelDefinition.asHook()`. */
export interface HookOptions {
  /**
   * Whether the singleton belongs to the signed-in user. Default `true`:
   * `resetScope('user')` (from `@pyreon/reactivity`) ends it at sign-out. Set
   * `false` for state every user of the browser shares, such as a theme.
   */
  readonly perUser?: boolean
}

// ─── Config shapes (state OR schema, mutually exclusive) ─────────────────────

/**
 * Plain-state model config. State defaults live in `state`; `.create(initial?)`
 * accepts partial overrides.
 */
export interface PlainStateConfig<TState extends StateShape> {
  readonly state: TState
}

/**
 * Schema-driven model config. `schema` is a `TypedSchemaAdapter` (from
 * `@pyreon/validation`) or a Standard Schema-compliant instance. `initial`
 * provides the default snapshot; `.create(initial?)` can override.
 * `onValidationError`, if provided, suppresses throw on validation failure.
 */
export interface SchemaConfig<S> {
  readonly schema: S
  readonly initial?: unknown
  readonly onValidationError?: (issues: FieldIssue[], op: string) => void
  /**
   * Name the schema field that is this model's IDENTIFIER, so it can be the
   * target of a `reference()`. Plain mode uses the `identifier()` field marker
   * instead; schema mode names it here (a schema can't carry the marker).
   */
  readonly identifier?: string
}

// ─── Internal config carried on `_config` ────────────────────────────────────

/**
 * @internal — the merged, normalized configuration stored on every
 * `ModelDefinition`. Schema mode populates `_parseFn` + `_parsedInitial`;
 * plain mode leaves them undefined.
 */
export interface NormalizedConfig<TState extends StateShape> {
  /** Plain-mode default state shape (undefined in schema mode). */
  readonly state?: TState
  /** Schema-mode parser (undefined in plain mode). */
  readonly _parseFn?: (value: unknown) => SchemaParseResult<TState>
  /** Schema-mode default initial value (undefined in plain mode). */
  readonly _parsedInitial?: TState
  /** Schema-mode validation error handler (undefined in plain mode). */
  readonly _onValidationError?: (issues: FieldIssue[], op: string) => void
  /** Ordered list of view factories (always an array, possibly empty). */
  readonly viewFactories: ReadonlyArray<(self: any) => Record<string, unknown>>
  /** Ordered list of action factories (always an array, possibly empty). */
  readonly actionFactories: ReadonlyArray<
    (self: any) => Record<string, (...args: any[]) => any>
  >
  /** Ordered list of lifecycle factories (always an array, possibly empty). */
  readonly lifecycleFactories: ReadonlyArray<(self: any) => LifecycleHandlers>
  /** Ordered list of volatile-state factories (always an array, possibly empty). */
  readonly volatileFactories: ReadonlyArray<(self: any) => Record<string, unknown>>
  /** Field name declared as the model's identifier (plain `identifier()` or schema `identifier`). */
  readonly _identifierKey?: string
}

// ─── ModelDefinition ──────────────────────────────────────────────────────────

/**
 * The chainable builder returned by `model()`. Use `.views(f)` / `.actions(f)`
 * to add layers (chainable, accumulating onto `self`); `.create(initial?)` to
 * instantiate; `.asHook(id)` for a singleton hook.
 *
 * Type parameters:
 * - `TState` — the underlying value shape (raw, not wrapped in signals)
 * - `TViews` — accumulated `.views(...)` returns (unioned across chain)
 * - `TActions` — accumulated `.actions(...)` returns (unioned across chain)
 * - `HasSchema` — whether schema mode is active (adds `set`/`patch`/`reset`)
 */
export class ModelDefinition<
  TState extends StateShape,
  TViews extends Record<string, unknown> = Record<never, never>,
  TActions extends Record<string, (...args: any[]) => any> = Record<never, never>,
  HasSchema extends boolean = false,
  TVolatile extends StateShape = Record<never, never>,
> {
  /** Brand used to identify ModelDefinition objects at runtime (without instanceof). */
  readonly [MODEL_BRAND] = true as const

  /**
   * Phantom type-slot carrying the inferred `TState` type parameter.
   * Read by `ExtractModelState<T>` in `types.ts`; never set at runtime.
   * `?: undefined` means the property is structurally optional and absent
   * at runtime, but TS still infers the type when this slot is checked
   * in a conditional.
   */
  readonly _typeState?: TState

  /** @internal — exposed so nested instance creation can read it. */
  readonly _config: NormalizedConfig<TState>

  /**
   * @internal — the field name declared as this model's identifier (via
   * `identifier()` in plain mode or `model({ schema, identifier })` in schema
   * mode), or `undefined`. Read by `resolveIdentifier` / `reference()` to know
   * which field carries a node's id.
   */
  readonly _identifierKey?: string

  /** @internal — only used by the static `model()` factory + chain methods. */
  constructor(config: NormalizedConfig<TState>) {
    this._config = config
    if (config._identifierKey !== undefined) this._identifierKey = config._identifierKey
  }

  /**
   * Add a layer of derived values. Chainable — each subsequent `.views(f)`
   * call sees the previously-accumulated views and actions on `self`. The
   * factory should return an object of `() => T` functions (often plain
   * arrow functions reading signals; wrap in `computed()` if you need
   * memoization across reads).
   *
   * @example
   * ```ts
   * model({ state: { count: 0 } })
   *   .views((self) => ({ doubled: () => self.count() * 2 }))
   *   .views((self) => ({ quadrupled: () => self.doubled() * 2 }))  // sees doubled
   * ```
   */
  views<V extends Record<string, unknown>>(
    factory: (self: ModelSelf<TState, TViews, TActions, HasSchema, TVolatile>) => V,
  ): ModelDefinition<TState, TViews & V, TActions, HasSchema, TVolatile> {
    return new ModelDefinition<TState, TViews & V, TActions, HasSchema, TVolatile>({
      ...this._config,
      viewFactories: [...this._config.viewFactories, factory as never],
    })
  }

  /**
   * Add a layer of action methods. Chainable — each subsequent `.actions(f)`
   * call sees the previously-accumulated views and actions on `self`.
   * Actions may be `async`; the returned `ModelInstance` method preserves
   * the Promise return type so `await u.fetchPosts()` works end-to-end.
   * Middleware is invoked around every action call (including async).
   *
   * @example
   * ```ts
   * model({ state: { count: 0 } })
   *   .actions((self) => ({ inc: () => self.count.update(n => n + 1) }))
   *   .actions((self) => ({ inc2: () => { self.inc(); self.inc() } }))  // sees inc
   * ```
   */
  actions<A extends Record<string, (...args: any[]) => any>>(
    factory: (self: ModelSelf<TState, TViews, TActions, HasSchema, TVolatile>) => A,
  ): ModelDefinition<TState, TViews, TActions & A, HasSchema, TVolatile> {
    return new ModelDefinition<TState, TViews, TActions & A, HasSchema, TVolatile>({
      ...this._config,
      actionFactories: [...this._config.actionFactories, factory as never],
    })
  }

  /**
   * Add a layer of VOLATILE state — signal-backed transient fields that are
   * reactive (read `self.x()`, write `self.x.set(v)`) but EXCLUDED from
   * snapshots, patches, and `onSnapshot`. Use for state that should not be
   * persisted or replayed: in-flight flags, drag/hover UI state, live object
   * references (websockets, timers, promises). Chainable; the factory returns
   * an object of INITIAL VALUES (each becomes a `Signal<T>` on `self` + the
   * instance). Volatile keys cannot collide with state / schema-helper / view /
   * action / other-volatile names (throws at `.create()`).
   *
   * @example
   * ```ts
   * model({ state: { items: [] as string[] } })
   *   .volatile(() => ({ loading: false, lastError: null as Error | null }))
   *   .actions((self) => ({
   *     async load() {
   *       self.loading.set(true)              // reactive, not persisted
   *       try { self.items.set(await fetchItems()) }
   *       finally { self.loading.set(false) }
   *     },
   *   }))
   * ```
   */
  volatile<V extends StateShape>(
    factory: (self: ModelSelf<TState, TViews, TActions, HasSchema, TVolatile>) => V,
  ): ModelDefinition<TState, TViews, TActions, HasSchema, TVolatile & V> {
    return new ModelDefinition<TState, TViews, TActions, HasSchema, TVolatile & V>({
      ...this._config,
      volatileFactories: [...this._config.volatileFactories, factory as never],
    })
  }

  /**
   * Register lifecycle handlers. Chainable (the factory sees the fully-typed
   * `self`). `afterCreate` runs once at the end of `.create()` (after all
   * views/actions are merged); `beforeDestroy` runs on `destroy(instance)`.
   * Only `afterCreate` / `beforeDestroy` keys are honored — any other key
   * throws at `.create()` time (typo guard).
   *
   * @example
   * ```ts
   * model({ state: { ms: 0 } })
   *   .actions((self) => ({ tick: () => self.ms.update(n => n + 1) }))
   *   .volatile(() => ({ timer: 0 as ReturnType<typeof setInterval> | 0 }))
   *   .lifecycle((self) => ({
   *     afterCreate: () => { self.timer = setInterval(() => self.tick(), 1000) },
   *     beforeDestroy: () => clearInterval(self.timer),
   *   }))
   * ```
   */
  lifecycle(
    factory: (self: ModelSelf<TState, TViews, TActions, HasSchema, TVolatile>) => LifecycleHandlers,
  ): ModelDefinition<TState, TViews, TActions, HasSchema, TVolatile> {
    return new ModelDefinition<TState, TViews, TActions, HasSchema, TVolatile>({
      ...this._config,
      lifecycleFactories: [...this._config.lifecycleFactories, factory as never],
    })
  }

  /**
   * Create a new independent model instance. Pass a partial snapshot to
   * override defaults (plain mode) or to provide / override the initial
   * value (schema mode).
   *
   * @example
   * ```ts
   * const counter = Counter.create({ count: 5 })
   * ```
   */
  create(
    initial?: Partial<SnapshotIn<TState>>,
  ): ModelInstance<TState, TViews, TActions, HasSchema, TVolatile> {
    // Pass `this` so the instance's meta carries a back-reference to the
    // definition (powers `clone` / `getType`).
    return createInstance(this._config, initial ?? {}, this) as never
  }

  /**
   * Returns a hook function that always returns the same singleton instance
   * for the given `id` — Pinia / Zustand style.
   *
   * "Singleton" means *per process* in a browser and *per REQUEST* on a server
   * under `@pyreon/runtime-server` (`renderToString` / `renderToStream` /
   * `runWithRequestContext`), which isolates this registry automatically — a
   * process-wide singleton would hand two concurrent requests one instance.
   *
   * @example
   * ```ts
   * const useCounter = Counter.asHook("app-counter")
   * const store = useCounter()
   * ```
   */
  asHook(
    id: string,
    options?: HookOptions,
  ): () => ModelInstance<TState, TViews, TActions, HasSchema, TVolatile> {
    return () => {
      const registry = getHookRegistry()
      if (!registry.has(id)) {
        const instance = this.create()
        instanceMeta.get(instance as object)!.perUser = options?.perUser
        registry.set(id, instance)
      }

      return registry.get(id) as ModelInstance<
        TState,
        TViews,
        TActions,
        HasSchema,
        TVolatile
      >
    }
  }
}

// ─── model() factory ──────────────────────────────────────────────────────────

/**
 * Define a reactive model. Returns a chainable {@link ModelDefinition} —
 * use `.views(f)` / `.actions(f)` to add derived values and methods, then
 * `.create(initial?)` to instantiate or `.asHook(id)` for a singleton.
 *
 * Two modes (mutually exclusive — pick one based on whether you have a
 * validation schema):
 *
 * **Schema mode** — types and runtime validation inferred from a schema:
 * ```ts
 * import { zodSchema } from '@pyreon/validation'
 * import { z } from 'zod'
 *
 * const User = model({
 *   schema: zodSchema(z.object({ name: z.string(), age: z.number() })),
 *   initial: { name: '', age: 0 },
 * })
 *   .views((self) => ({ greet: () => `Hi, ${self.name()}` }))
 *   .actions((self) => ({
 *     rename: (next: string) => self.patch({ name: next }),
 *     async fetchProfile() { /\* async out of the box \*\/ },
 *   }))
 * ```
 *
 * **Plain mode** — state shape from a literal object:
 * ```ts
 * const Counter = model({ state: { count: 0 } })
 *   .views((self) => ({ doubled: () => self.count() * 2 }))
 *   .actions((self) => ({ inc: () => self.count.update(n => n + 1) }))
 * ```
 */
export function model<TState extends StateShape>(
  config: PlainStateConfig<TState>,
): ModelDefinition<TState, Record<never, never>, Record<never, never>, false>
export function model<S>(
  config: SchemaConfig<S>,
): ModelDefinition<
  InferSchemaState<S>,
  Record<never, never>,
  Record<never, never>,
  true
>
export function model(
  config:
    | { state: StateShape }
    | {
        schema: unknown
        initial?: unknown
        onValidationError?: (issues: FieldIssue[], op: string) => void
        identifier?: string
      },
): ModelDefinition<StateShape, Record<never, never>, Record<never, never>, boolean> {
  if ('schema' in config && config.schema !== undefined) {
    const parseFn = extractParseFn<StateShape>(config.schema)

    // Validate `initial` once at model-definition time (if provided). This
    // catches bad-shape initials early and writes the PARSED value (with
    // schema defaults / transforms applied) into the captured initial.
    let parsedInitial: StateShape | undefined
    if (config.initial !== undefined) {
      const result = parseFn(config.initial)
      if (result instanceof Promise) {
        throw new Error(
          '[Pyreon] model({ schema }): schema returned a Promise from `parse`. ' +
            'Async schemas are unsupported — use a synchronous validator ' +
            '(zod.safeParse, valibot.safeParse, etc.). For async refinements, ' +
            'use @pyreon/form instead.',
        )
      }
      if (!result.ok) {
        const message = formatIssues(result.issues, 'init')
        if (config.onValidationError) {
          config.onValidationError(result.issues, 'init')
          // Fall through with no parsed initial — `.create()` must supply one.
        } else {
          throw new Error(message)
        }
      } else {
        parsedInitial = result.value
      }
    }

    // Use a builder pattern to avoid `undefined` assignment to optional
    // fields under `exactOptionalPropertyTypes: true`.
    const cfg: NormalizedConfig<StateShape> = {
      _parseFn: parseFn,
      viewFactories: [],
      actionFactories: [],
      lifecycleFactories: [],
      volatileFactories: [],
      ...(parsedInitial !== undefined ? { _parsedInitial: parsedInitial } : {}),
      ...(config.onValidationError
        ? { _onValidationError: config.onValidationError }
        : {}),
      ...(config.identifier !== undefined ? { _identifierKey: config.identifier } : {}),
    }

    return new ModelDefinition(cfg)
  }

  // Plain-state mode.
  if (!('state' in config)) {
    throw new Error(
      '[Pyreon] model({}): config must carry either `state` (plain mode) or ' +
        '`schema` (schema mode). Neither was provided.',
    )
  }

  // Detect an `identifier()` field marker: record which field is the id and
  // replace the marker with its plain default value so the rest of the
  // pipeline treats it as an ordinary signal-backed field. Last marker wins
  // (a model has one identifier).
  const rawState = (config as { state: StateShape }).state
  let identifierKey: string | undefined
  let state = rawState
  for (const [key, value] of Object.entries(rawState)) {
    if (isIdentifierMarker(value)) {
      if (state === rawState) state = { ...rawState }
      ;(state as Record<string, unknown>)[key] = value.default
      identifierKey = key
    }
  }

  return new ModelDefinition({
    state,
    viewFactories: [],
    actionFactories: [],
    lifecycleFactories: [],
    volatileFactories: [],
    ...(identifierKey !== undefined ? { _identifierKey: identifierKey } : {}),
  })
}
