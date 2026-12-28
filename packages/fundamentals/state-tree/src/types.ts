import type { Signal } from '@pyreon/reactivity'
import type { InferSchema } from '@pyreon/validation'
import type { ContainerMarker, ElementDefOf } from './containers'
import type { ReferenceField } from './references'

// ─── Model brand ──────────────────────────────────────────────────────────────

/** Property key stamped on every ModelDefinition to distinguish it from plain objects. */
export const MODEL_BRAND = '__pyreonMod' as const

// ─── State type helpers ───────────────────────────────────────────────────────

export type StateShape = Record<string, unknown>

// ─── Schema → state-type inference ─────────────────────────────────────────────

/**
 * Resolve a schema-mode model's state type from the `schema` config field —
 * the spine of "the model is strictly typed from its schema." Delegates to
 * `@pyreon/validation`'s canonical `InferSchema`, which resolves the Pyreon
 * adapter (`_infer`), a raw Standard Schema's `~standard.types` phantom, AND
 * (for `@pyreon/validate`'s `s`, which omits that phantom) the `validate`
 * return — so every schema library infers, with `Record<string, unknown>`
 * (= `StateShape`) as the safe fallback. This is the single source of truth;
 * the previous hand-rolled copy lived here only because validation's older
 * `InferSchema` matched a required `types` and missed raw schemas.
 */
export type InferSchemaState<S> = InferSchema<S>

/**
 * Resolve a state field type:
 * - ModelDefinition → the instance type it produces
 * - Anything else → as-is
 */
export type ResolveField<T> = T extends {
  readonly __pyreonMod: true
  create(initial?: any): infer I
}
  ? I
  : T

/**
 * Map state shape to per-field instance members. Most fields become a
 * `Signal<T>`; a `reference()` field stays a `ReferenceField` accessor (it
 * resolves to the target node on read — NOT a signal-of-reference).
 */
export type StateSignals<TState extends StateShape> = {
  readonly [K in keyof TState]: TState[K] extends ReferenceField<infer R>
    ? ReferenceField<R>
    : Signal<ResolveField<TState[K]>>
}

// ─── Schema-mode mutation helpers ────────────────────────────────────────────

/**
 * Recursive partial — every property optional at every depth. Arrays
 * and class instances replace (not merge), only plain objects deep-merge.
 * Parallel to `@pyreon/store`'s `DeepPartial`.
 */
export type DeepPartial<T> = T extends ReadonlyArray<unknown>
  ? T
  : T extends object
    ? { readonly [K in keyof T]?: DeepPartial<T[K]> }
    : T

/**
 * Validated mutation helpers exposed on schema-mode model instances and on
 * `self` inside schema-mode action / view factories. Bare names (matching
 * `@pyreon/store`'s `SchemaStoreApi`). Schema field names CANNOT collide
 * with these reserved names — `model({ schema })` throws at `.create()`
 * time if your schema declares a field named `set` / `patch` /
 * `deepPatch` / `update` / `reset`.
 *
 * Five helpers covering the canonical mutation shapes:
 *
 * - **`set(full)`** — replace the whole state atomically. Requires the
 *   full schema shape; throws on shape mismatch.
 * - **`patch(partial)`** — shallow merge of top-level fields. Sibling
 *   keys at depth ≥ 2 inside an object are NOT preserved (the whole
 *   object is replaced).
 * - **`deepPatch(partial)`** — recursive merge of nested plain objects.
 *   Arrays and class instances (Date, Map, Set) REPLACE; only plain
 *   objects recurse.
 * - **`update(key, fn)`** — transform a single top-level field via
 *   callback. Covers add / remove / filter / map / object-key-delete
 *   patterns in one method.
 * - **`reset()`** — restore every signal to the parsed-initial value
 *   captured at `.create()` time.
 *
 * All five validate the merged result via schema before writing to
 * signals (or invoke `onValidationError` if configured). Direct signal
 * writes (`self.field.set(v)`) bypass validation — the documented
 * escape hatch.
 */
export interface SchemaModelHelpers<TState extends StateShape> {
  /** Replace the whole state. Validates via schema; throws on failure. */
  readonly set: (next: TState) => void
  /** Shallow partial merge. Validates merged result via schema; throws on failure. */
  readonly patch: (partial: Partial<TState>) => void
  /**
   * Recursively merge a partial state. Plain objects recurse; arrays /
   * class instances REPLACE. Validates merged result via schema.
   */
  readonly deepPatch: (partial: DeepPartial<TState>) => void
  /**
   * Transform a single top-level field via callback. Validates the
   * resulting merged state via schema. Key is constrained to `keyof
   * TState & string`; transformer is `(current: unknown) => unknown`
   * (cast at call site — schema-inferred narrowing is a future
   * refinement, parallel to `@pyreon/store`'s `update`).
   */
  readonly update: <K extends keyof TState & string>(
    key: K,
    transformer: (current: unknown) => unknown,
  ) => void
  /** Reset every signal to the parsed-initial value captured at `.create()` time. */
  readonly reset: () => void
}

/**
 * Reserved key names in schema mode — schema field names cannot collide
 * with these mutation helper names. Exposed for downstream consumers
 * that want to validate field names at design time (e.g. linting).
 */
export const RESERVED_SCHEMA_HELPER_KEYS = [
  'set',
  'patch',
  'deepPatch',
  'update',
  'reset',
] as const

/**
 * `self` type inside actions / views. Includes state signals + all previously-
 * accumulated views/actions (from prior `.views()` / `.actions()` chain calls)
 * + schema helpers when schema mode is active. The `Record<string, any>` tail
 * keeps factories able to forward-reference each other without circular type
 * errors.
 */
export type ModelSelf<
  TState extends StateShape,
  TViews extends Record<string, unknown>,
  TActions extends Record<string, (...args: any[]) => any>,
  HasSchema extends boolean,
  TVolatile extends StateShape = Record<never, never>,
> = StateSignals<TState> &
  StateSignals<TVolatile> &
  TViews &
  TActions &
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  (HasSchema extends true ? SchemaModelHelpers<TState> : {}) &
  Record<string, any>

/**
 * The public instance type returned by `.create()` and hooks. Includes
 * state signals + volatile signals + every chained `.views()` + every chained
 * `.actions()` + schema mutation helpers (when applicable).
 */
export type ModelInstance<
  TState extends StateShape,
  TViews extends Record<string, unknown> = Record<never, never>,
  TActions extends Record<string, (...args: any[]) => any> = Record<never, never>,
  HasSchema extends boolean = false,
  TVolatile extends StateShape = Record<never, never>,
> = StateSignals<TState> &
  StateSignals<TVolatile> &
  TViews &
  TActions &
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  (HasSchema extends true ? SchemaModelHelpers<TState> : {})

/**
 * Extract the state type from a ModelDefinition.
 * Used by Snapshot to recursively resolve nested model types.
 *
 * `_typeState` is a phantom type-slot stamped on every ModelDefinition by
 * the model() factory — it carries the inferred `TState` type parameter
 * without runtime cost. Reading via `_config.state` no longer works
 * because `state` is optional (schema mode has no `state` field).
 */
type ExtractModelState<T> = T extends {
  readonly __pyreonMod: true
  readonly _typeState?: infer S
}
  ? S extends StateShape
    ? S
    : never
  : never

/**
 * Snapshot type: plain JS values (no signals, no model instances).
 * Nested model fields recursively produce their own typed snapshot; an
 * `arrayOf(Model)` / `mapOf(Model)` field an array / record of `Model`
 * snapshots; a `reference()` field serializes as its identifier
 * (`string | number`).
 */
export type Snapshot<TState extends StateShape> = {
  [K in keyof TState]: TState[K] extends ReferenceField<unknown>
    ? string | number
    : TState[K] extends { readonly __pyreonMod: true }
      ? Snapshot<ExtractModelState<TState[K]>>
      : [ElementDefOf<TState[K]>] extends [never]
        ? TState[K]
        : TState[K] extends readonly unknown[]
          ? Snapshot<ExtractModelState<ElementDefOf<TState[K]>>>[]
          : Record<string, Snapshot<ExtractModelState<ElementDefOf<TState[K]>>>>
}

/** The instance type an `arrayOf` / `mapOf` field holds. */
type ElementInstanceOf<T> = T extends readonly (infer I)[]
  ? I
  : T extends Record<string, infer I>
    ? I
    : never

/**
 * What `.create(initial)` accepts per field: the field's {@link Snapshot}, except
 * that an `arrayOf(Model)` / `mapOf(Model)` element may also be a live `Model`
 * instance (kept as-is; snapshots are turned into instances).
 */
export type SnapshotIn<TState extends StateShape> = {
  [K in keyof TState]: [ElementDefOf<TState[K]>] extends [never]
    ? Snapshot<TState>[K]
    : TState[K] extends readonly unknown[]
      ? Array<Snapshot<ExtractModelState<ElementDefOf<TState[K]>>> | ElementInstanceOf<TState[K]>>
      : Record<
          string,
          Snapshot<ExtractModelState<ElementDefOf<TState[K]>>> | ElementInstanceOf<TState[K]>
        >
}

// ─── Patch ────────────────────────────────────────────────────────────────────

export interface Patch {
  op: 'replace'
  path: string
  value: unknown
}

export type PatchListener = (patch: Patch) => void

// ─── Snapshot subscription ─────────────────────────────────────────────────────

/** Fired (microtask-coalesced) with the new snapshot after any STATE change. */
export type SnapshotListener<TState extends StateShape = StateShape> = (
  snapshot: Snapshot<TState>,
) => void

// ─── Middleware ───────────────────────────────────────────────────────────────

export interface ActionCall {
  /** Action name. */
  name: string
  /** Arguments passed to the action. */
  args: unknown[]
  /** JSON-pointer-style path, e.g. `"/inc"`. */
  path: string
}

export type MiddlewareFn = (call: ActionCall, next: (nextCall: ActionCall) => unknown) => unknown

// ─── Lifecycle ─────────────────────────────────────────────────────────────────

/**
 * Lifecycle handlers returned by a `.lifecycle(self => ({ … }))` factory.
 *
 * - `afterCreate` runs ONCE at the end of `.create()`, after every `.views()` /
 *   `.actions()` layer is merged — so `self` is the fully-built instance.
 *   (Nested field-models run their own `afterCreate` when their subtree
 *   finishes building, i.e. before the parent's — bottom-up, MST-style.)
 * - `beforeDestroy` runs when `destroy(instance)` is called, before the
 *   instance is marked dead.
 *
 * Only these two keys are honored — `.lifecycle()` throws on any other key
 * (typo guard).
 */
export interface LifecycleHandlers {
  readonly afterCreate?: () => void
  readonly beforeDestroy?: () => void
}

// ─── Instance metadata ────────────────────────────────────────────────────────

export interface InstanceMeta {
  stateKeys: string[]
  /**
   * Volatile field keys — signal-backed transient state added via `.volatile()`.
   * Reactive (read `self.x()` / write `self.x.set()`) but EXCLUDED from
   * snapshots, patches, and `onSnapshot` (not serialized; a volatile-only change
   * produces the same snapshot, so it never fires snapshot listeners).
   */
  volatileKeys?: string[]
  /** What the volatile fields started with, by key. */
  volatileInitial?: Record<string, unknown>
  /** The snapshot this instance started with (a nested model that got none: `{}`). */
  initial?: Record<string, unknown>
  /** `false`: an `asHook` singleton that does not belong to the signed-in user. */
  perUser?: boolean | undefined
  patchListeners: Set<PatchListener>
  /** `onSnapshot` listeners — fired microtask-coalesced after any state change. */
  snapshotListeners: Set<SnapshotListener>
  /** Schedules a coalesced snapshot notify (set in `createInstance`). */
  scheduleSnapshotNotify?: () => void
  /**
   * Cached `getSnapshot` result (MST-aligned). Populated on first getSnapshot,
   * returned verbatim while valid, and invalidated to `undefined` on every
   * write: leaf writes via the always-on `afterSet` hook, nested-child writes
   * via `emitPatch` (reached unconditionally through the parent's `onPatch`
   * registration), and reference-id writes via the reference field's write hook.
   */
  snapshotCache?: Record<string, unknown> | undefined
  middlewares: MiddlewareFn[]
  emitPatch(patch: Patch): void
  /**
   * Whether this instance was built in schema mode (`model({ schema })`).
   * Drives `applySnapshot`'s validated path — in schema mode a snapshot is
   * routed through the schema-validated `patch` helper so an invalid shape is
   * rejected (the schema is the source of truth), rather than written raw.
   */
  isSchema: boolean
  /**
   * Liveness flag. `true` from creation until `destroy(instance)` runs. Actions
   * schema-mutation helpers and field writes (`self.field.set`) dev-warn and
   * do nothing on a dead instance.
   */
  alive: boolean
  /** True while `destroy()` runs the handlers, which may call `destroy()` again. */
  destroying?: boolean
  /** Collected from `.lifecycle()` factories; invoked by `destroy()`. */
  beforeDestroy?: () => void
  /**
   * Field-nested child model instances (plain-mode only). `destroy()` recurses
   * into these so a whole subtree tears down with the root.
   */
  children: Set<object>
  /**
   * The model instance this node is attached UNDER (its tree parent), set by the
   * parent-tracking scan when a model instance is written into another model's
   * state — as a field value, an array element, or a plain-object value.
   * `undefined` for a root node. Read by `getParent` / `getRoot` / `getPath`.
   */
  parent?: object
  /** The parent's state key this node is attached under (the `getPath` segment). */
  parentKey?: string
  /**
   * Reference fields (from `reference()`) → their backing id-signal. A reference
   * field stores the target's identifier and resolves to the live node on read;
   * `getSnapshot` / `applySnapshot` use this to serialize / restore the raw id
   * rather than the resolved node, and the tree-walk skips these keys (a
   * reference points at a node it does not own).
   */
  referenceKeys?: Map<string, Signal<unknown>>
  /**
   * `arrayOf(Model)` / `mapOf(Model)` fields → their marker (element model +
   * kind). `create` / `applySnapshot` / `applyPatch` use it to turn element
   * snapshots back into instances.
   */
  containerKeys?: Map<string, ContainerMarker>
  /**
   * Back-reference to the `ModelDefinition` that produced this instance —
   * powers `clone(instance)` (= `def.create(getSnapshot(instance))`) and
   * `getType(instance)`. Untyped here to avoid a `model.ts` ↔ `types.ts` cycle.
   */
  definition?: unknown
}
