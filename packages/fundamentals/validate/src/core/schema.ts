/**
 * `Schema<T>` — the base class every Pyreon-validate schema extends.
 *
 * Architecture:
 *   - Each schema has a `_kind` discriminator + an ordered `_ops` list.
 *   - Chainable methods (e.g. `.min(2)`) are COPY-ON-WRITE: they return a
 *     new schema whose ops list is the receiver's plus the new Op, and never
 *     touch the receiver — so a base schema shared by several derived ones
 *     can never be tightened by a sibling (`_cloneWith`).
 *   - The first call to `.parse()` / `~standard.validate` compiles the
 *     ops into a single closure — subsequent parses just invoke it.
 *     This is what makes chainable APIs cheap: we don't pay
 *     method-dispatch cost per parse.
 *
 * The `~standard` getter exposes the Standard Schema v1 contract
 * (https://standardschema.dev). Pyreon-validate schemas drop into any
 * StdSchema consumer (`@pyreon/form`, `@pyreon/feature`, `@pyreon/zero`
 * loader validators, etc.) without an adapter.
 */

import type { FieldMeta, StandardSchemaV1 } from '../types'
import { META_SLOT } from '../types'
import { type PyreonIssue, ValidationError, snapshotPath } from './issue'
import type { JitFastValidator, JitValidator } from './jit'
import { JIT_FAIL, tryCompileJit, tryCompileJitCheck, tryCompileJitFast } from './jit-hook'
import type { CatchOp, CheckOpts, Op, ParseCtx, PendingCheck } from './ops'
import { EMPTY_PATH, makeCtx } from './ops'
import { getServerCheck } from './registry'
// Type-only imports for the composition shorthand return types (`.array` /
// `.or` / `.and`). Erased at build time, so they create NO runtime dependency
// on the composition modules — the base class never imports them as values, so
// the schema↔composition load-order cycle is structurally impossible. The
// runtime factories are late-bound via the registry below.
import type { ArraySchema } from '../composition/array'
import type { IntersectionSchema } from '../composition/intersection'
import type { UnionSchema } from '../composition/union'

/**
 * Late-bound composition factories — populated by the composition modules
 * (`array` / `union` / `intersection`) at the moment their exports are first
 * evaluated (the factory is registered from each export's INITIALIZER via
 * `registerCompositionFactory`, so it is tree-shake-safe: rollup must run the
 * initializer to produce the used export, yet drops it entirely for consumers
 * that never import composition — e.g. the DX-helpers-only path). The base
 * class only ever READS these, so it never imports the composition modules as
 * values → no schema↔composition load-order cycle.
 */
type ArrayFactory = (element: Schema<unknown>) => unknown
type UnionFactory = (a: Schema<unknown>, b: Schema<unknown>) => unknown
type IntersectionFactory = (a: Schema<unknown>, b: Schema<unknown>) => unknown

let _arrayFactory: ArrayFactory | undefined
let _unionFactory: UnionFactory | undefined
let _intersectionFactory: IntersectionFactory | undefined

/**
 * Per-factory registrars. Each composition module calls its own from the
 * export's INITIALIZER (`export const array = registerArrayFactory(fn)`), which
 * makes registration tree-shake-safe — rollup must evaluate the initializer to
 * produce the used export, but drops it (and the whole module) for consumers
 * that never reference composition. `fn` is returned unchanged so the export is
 * still the bare factory function.
 */
export function registerArrayFactory<F extends ArrayFactory>(fn: F): F {
  _arrayFactory = fn
  return fn
}
export function registerUnionFactory<F extends UnionFactory>(fn: F): F {
  _unionFactory = fn
  return fn
}
export function registerIntersectionFactory<F extends IntersectionFactory>(fn: F): F {
  _intersectionFactory = fn
  return fn
}

const COMPOSITION_UNREGISTERED =
  "[Pyreon] .array()/.or()/.and() require the composition factories — import `s` (or `array`/`union`/`intersection`) from '@pyreon/validate' so they register. (A bare `import { string }` that never references composition skips registration.)"

function requireFactory<F>(fn: F | undefined): F {
  if (!fn) throw new Error(COMPOSITION_UNREGISTERED)
  return fn
}

/**
 * Shallow-readonly output type for `.readonly()` — arrays → `ReadonlyArray`,
 * objects → readonly-keyed, primitives/`unknown` unchanged. NOT the built-in
 * `Readonly<T>`: `Readonly<unknown>` resolves to `{}` (since `keyof unknown` is
 * `never`), which `undefined`/`null` aren't assignable to — breaking
 * `Schema<T>` → `Schema<unknown>` assignability the whole codebase relies on.
 * This variant maps primitives + `unknown` to themselves, preserving variance.
 */
export type ShallowReadonly<T> = T extends readonly (infer U)[]
  ? ReadonlyArray<U>
  : T extends object
    ? { readonly [K in keyof T]: T[K] }
    : T

/**
 * Result discriminated union. `parse()` returns this. On success, the
 * value is fully type-T (transforms applied). On failure, `issues` is
 * the ordered list of parse problems.
 */
export type Result<T> =
  | {
      readonly ok: true
      readonly value: T
      /**
       * Server-only checks (`.serverCheck`) deferred because their validator
       * wasn't installed — the "valid so far, pending server" contract. Present
       * only on the CLIENT (where server checks are no-ops); empty/absent on the
       * server (where `parseAsync` runs them). The form/UX layer uses this to
       * show a "checking…" affordance and defer the field's final verdict.
       */
      readonly pending?: ReadonlyArray<PendingCheck>
    }
  | { readonly ok: false; readonly issues: ReadonlyArray<PyreonIssue> }

/**
 * Sync validator function the parse compiler produces. Accepts the
 * raw input + parse context (for path-aware issue accumulation); writes
 * issues into ctx.issues; returns the (possibly-transformed) value.
 */
export type SyncValidator = (input: unknown, ctx: ParseCtx) => unknown

/**
 * Async validator — same shape, but returns a Promise. Used only when
 * the ops list contains `transform` or `refine` whose function returns
 * a Promise at runtime.
 */
export type AsyncValidator = (input: unknown, ctx: ParseCtx) => Promise<unknown>

/**
 * A standalone, tree-shakeable check/transform ACTION — returns a NEW schema
 * carrying one extra op (copy-on-write; the input is never mutated). Composed via `schema.check(...actions)` or
 * `pipe(schema, ...actions)`. The generic `S` is preserved so chaining after
 * a `.check()` (`.optional()`, `.default()`, …) still infers the concrete type.
 *
 * @example
 * import { string, email, minLength, type Action } from '@pyreon/validate/mini'
 * const trimmedEmail: Action<string> = email()
 * const schema = string().check(minLength(2), email())
 */
export type Action<T> = <S extends Schema<T>>(schema: S) => S

/**
 * Base class for every primitive / composition / modifier schema.
 *
 * Subclasses set `_kind` and provide a `_compileType` hook that
 * generates the type-check step (e.g. `typeof input === 'string'`).
 * Everything else — checks, transforms, refines, modifier handling —
 * is shared in the base.
 */
export abstract class Schema<T> {
  /** Subclass discriminator. Used by the compiler + StdSchema vendor. */
  abstract readonly _kind: string

  /**
   * Ordered list of operations applied at parse time. Never mutated after
   * construction by the public API — chainable methods clone (`_cloneWith`).
   */
  _ops: Op[] = []

  /** Cached parse closure — built on first parse, reused thereafter. */
  private _compiled?: SyncValidator | undefined

  /**
   * Per-schema REUSED parse context — present ⟺ `_compiled` is a
   * {@link JitValidator} branded `_jitPure` (a fully-inline JIT tree: no
   * `_runInto` fallback ⇒ no user code, no Promise return, no `pending`).
   * The public seams (`parse` / `~standard.validate` / `is`) then skip the
   * per-parse `makeCtx()` allocation entirely: the sync validation window
   * can never nest (nothing user-supplied runs) and nothing can retain the
   * ctx, so reuse is safe. On a FAILED parse the escaped `issues` array is
   * handed to the Result and replaced with a fresh one (never reused); the
   * (possibly materialized) `path` is reset to the shared EMPTY_PATH
   * sentinel. Cleared alongside `_compiled` by `_invalidateCompile`.
   */
  private _pureCtx?: ParseCtx | undefined

  /**
   * The own-property `parse` closure installed for a pure-JIT tree (see
   * `installOwnParse`), remembered so invalidation removes exactly that
   * closure and never a caller's own assignment.
   */
  private _ownParse?: ((input: unknown) => Result<T>) | undefined

  /**
   * The own-property `is` installed when the verdict JIT served this schema —
   * the verdict function itself (see `_getCompiled`). Remembered for the same
   * reason as {@link _ownParse}.
   */
  private _ownIs?: ((input: unknown) => boolean) | undefined

  /**
   * Build-attached specialized VERDICT function (`@pyreon/compiler`'s
   * `emitValidator` via `@pyreon/vite-plugin`). {@link is} uses it when the
   * runtime verdict JIT did not serve the schema — the JIT is off (CSP) or
   * refused the shape — where it is the eval-free compiled path. With the JIT
   * on, the runtime verdict wins: it is the faster of the two. Only EMITTABLE schemas (primitives + checks + object/array +
   * optional, no transform/default/coercion) get one, and the cross-runtime
   * equivalence gate proves its verdict matches the interpreter's. Cleared by
   * `_invalidateCompile` so a post-attach chain can never use a stale verdict.
   */
  private _compiledVerdict?: ((input: unknown) => boolean) | undefined

  // ─── Public parse API ─────────────────────────────────────────────────

  /**
   * Parse an unknown input through this schema. Never throws — returns
   * a `Result<T>` discriminated union. For async schemas (those with a
   * `refine(asyncFn)` or `transform(asyncFn)`) use {@link parseAsync}.
   *
   * @example
   * ```ts
   * const r = schema.parse(input)
   * if (r.ok) console.log(r.value)
   * else console.log(r.issues)
   * ```
   */
  parse(input: unknown): Result<T> {
    // HOT SEAM — deliberately tiny. The pure-JIT path (a fully-inline compiled
    // tree, see {@link _pureCtx}) runs no user code, never returns a Promise
    // and never writes `pending`, so it needs exactly: two field loads, one
    // call, one `issues.length` read and one Result literal. Measured on the
    // `number.int.range` cell (bun/JSC, load 2.6): that body costs 2.98ns as a
    // small method, while the SAME steps inside the previous one-big-method
    // `parse` — which also carried the general path, the async refusal and
    // its error literal — cost 10.2ns, with the emitted validator itself at
    // 2.63 and zod-c's whole `safeParse` at 2.61. The seam was 75% of the
    // cell and its size was the whole reason. Everything cold lives in
    // `parseGeneral` / `pureFail` so this body stays under the inliner's
    // threshold. `_pureCtx` is only ever set in the same pass that sets
    // `_compiled`, so its presence proves `_compiled` is built.
    const pure = this._pureCtx
    if (pure !== undefined) {
      const value = this._compiled!(input, pure)
      if (pure.issues.length === 0) return { ok: true, value: value as T }
      return pureFail(pure)
    }
    return parseGeneral(this, input)
  }

  /**
   * Async variant of {@link parse}. Always returns a Promise; the
   * resolved value is the same `Result<T>` shape. Use for schemas
   * whose `.refine` / `.transform` returns a Promise.
   */
  async parseAsync(input: unknown, options?: { context?: unknown }): Promise<Result<T>> {
    const compiled = this._getCompiled()
    const ctx = makeCtx()
    // Thread the opaque server context (DB handle, request, …) to
    // `.serverCheck` validators. Undefined on the client; the server passes it.
    if (options && 'context' in options) ctx.context = options.context
    let value: unknown
    try {
      value = await compiled(input, ctx)
    } catch (err) {
      return {
        ok: false,
        issues: [
          {
            message: `[Pyreon] parse threw: ${err instanceof Error ? err.message : String(err)}`,
            path: [],
          } satisfies StandardSchemaV1.Issue,
        ],
      }
    }
    if (ctx.issues.length > 0) return { ok: false, issues: ctx.issues }
    return ctx.pending && ctx.pending.length > 0
      ? { ok: true, value: value as T, pending: ctx.pending }
      : { ok: true, value: value as T }
  }

  /**
   * Parse and throw on failure. Returns the parsed value directly.
   * Use when you want Zod-style throwing semantics — the throw is a
   * `ValidationError` with the issues array attached.
   */
  parseOrThrow(input: unknown): T {
    const r = this.parse(input)
    if (!r.ok) throw new ValidationError(r.issues)
    return r.value
  }

  /**
   * Alias for {@link parse} — same `{ ok, value | issues }` result. The NAME
   * matches Zod's, the SHAPE does not: Zod returns `{ success, data | error }`,
   * so code ported from Zod must read `ok` / `value` / `issues`.
   */
  safeParse(input: unknown): Result<T> {
    return this.parse(input)
  }

  /**
   * Pure boolean validity check (typia's `is<T>` analogue) — `true` iff `input`
   * is valid. Cheaper than `.parse(...).ok` when you only need the verdict, and
   * the target of the compile-time fast path: when `@pyreon/vite-plugin` has
   * attached a specialized verdict (emittable schemas only), this skips the
   * runtime op-array entirely. Falls back to `.parse(input).ok` otherwise.
   *
   * SYNC only — an async schema (`.refine`/`.transform` returning a Promise)
   * can't be decided synchronously, so `.is()` returns `false` for it; use
   * `parseAsync` there.
   *
   * @example
   * if (Login.is(req.body)) handle(req.body)
   */
  is(input: unknown): boolean {
    // MEASURED SEAM COST: 1.27ns/op (12.51 via this method vs 11.24 calling the
    // compiled function directly, 8-field strict shape, 500k iterations).
    //
    // Removed for every schema the verdict JIT serves: `_getCompiled` installs
    // the verdict function as the instance's OWN `is` in the same pass that
    // builds `_compiled` / `_jitCheck`, and `_invalidateCompile` deletes it with
    // them — so it is exactly as fresh as `_jitCheck` was when this method read
    // it (the `is(x) === parse(x).ok` snapshot contract, locked by
    // `jit-check-differential`, is unchanged). This prototype body now runs only
    // for the FIRST call (it compiles) and for shapes the verdict JIT refuses.
    //
    // For scale: it is ~1/3 of the gap to typia on this shape. The other ~2/3
    // is the generated code itself, even though both emit the same
    // `Object.keys(x).length !== N` strict check — so the seam is not where the
    // remaining difference lives.
    //
    // Two candidate explanations for that remainder were MEASURED AND REFUTED,
    // recorded so they are not re-tried:
    //   - Extra validation on our side. We reject `NaN` for `s.number()` and
    //     typia does not, so we run 4 more checks on that shape. Median of 3
    //     runs each: 10.74ns with, 10.47ns without — ~0.3ns, inside the noise.
    //   - Emission SHAPE. typia emits one flat `&&` chain; we emit statements
    //     with early returns. Hand-written twins of both, same checks, median
    //     of 3: early-return 9.25ns, flat-chain 9.59ns. The flat form is not
    //     faster, and if anything is slightly slower.
    // So on the ASSERT cells typia is genuinely faster at near-identical work.
    // The parse cells are a different story — there it returns the input by
    // reference where `parseOrThrow` builds a stripped clone.
    // Verdict-only JIT: no ctx, no issue objects, no output value — the
    // whole reason `.is()` exists. Falls through to the seams below for any
    // shape the verdict emitter refuses.
    // Hot path is ONE field load. `_jitCheck` is only ever assigned inside
    // `_getCompiled()` — alongside `_compiled`, from the same snapshot — and
    // `_invalidateCompile()` clears both, so reading it directly cannot
    // observe a verdict built from a different tree than the parse validator.
    // `undefined` means "not built yet" (compile now); `null` means the
    // emitter refused this shape (use the seams below).
    let check = this._jitCheck
    if (check === undefined) {
      this._getCompiled()
      check = this._jitCheck
    }
    if (check !== undefined && check !== null) return check(input)
    // A build-attached verdict (`compileValidators`) is consulted only when
    // the runtime verdict JIT did NOT serve this schema — i.e. the JIT is off
    // (`configure({ jit: false })`, a CSP without 'unsafe-eval') or refused
    // the shape. There it is the eval-free compiled path; with the JIT on it
    // used to WIN precedence and measured ~2× slower than the runtime verdict.
    if (this._compiledVerdict) return this._compiledVerdict(input)
    // Pure-JIT fast seam (see {@link _pureCtx}): the verdict is just "did the
    // reused ctx accumulate issues?" — no Result object at all. The issues
    // never escape here, so truncating the array (not replacing it) is safe.
    const compiled = this._getCompiled()
    const pure = this._pureCtx
    if (pure !== undefined) {
      compiled(input, pure)
      if (pure.issues.length === 0) return true
      pure.issues.length = 0
      pure.path = EMPTY_PATH
      return false
    }
    return this.parse(input).ok
  }

  /**
   * Attach a build-emitted specialized verdict function (see
   * {@link _compiledVerdict}). Used by `@pyreon/vite-plugin`; not part of the
   * authoring surface. Returns `this` for chaining at the emit call site.
   * @internal
   */
  _attachCompiledVerdict(fn: (input: unknown) => boolean): this {
    this._compiledVerdict = fn
    return this
  }

  // ─── Standard Schema v1 contract ──────────────────────────────────────

  /** Memoized `~standard` object — see the getter below. */
  private _std?: StandardSchemaV1<unknown, T>['~standard'] | undefined

  /**
   * Standard Schema v1 protocol (https://standardschema.dev). Lets
   * Pyreon-validate schemas drop into any StdSchema-aware consumer —
   * `@pyreon/form` via `bindSchema()`, `@pyreon/feature`, third-party
   * libraries that adopted the spec, etc.
   *
   * MEMOIZED — repeated `schema['~standard']` reads return the SAME object
   * (the pre-memo getter allocated a fresh `{ version, vendor, validate }`
   * + closure per access, which consumers calling `~standard.validate` per
   * validation paid on every keystroke). Safe across chained mutations: the
   * closure resolves `this._getCompiled()` per invocation, so it always
   * runs the CURRENT compiled pipeline.
   */
  get ['~standard'](): StandardSchemaV1<unknown, T>['~standard'] {
    if (this._std) return this._std
    // HOT SEAM — tiny for the same reason `parse()` is (see its comment): the
    // pure-JIT path is two loads, one call, one length read and one literal;
    // everything cold is in `stdValidateGeneral`, so this closure stays
    // inlineable at a consumer's per-keystroke call site.
    const validate = (input: unknown) => {
      const pure = this._pureCtx
      if (pure !== undefined) {
        const value = this._compiled!(input, pure)
        if (pure.issues.length === 0) return { value: value as T }
        return stdFail(pure)
      }
      return stdValidateGeneral(this, input)
    }
    return (this._std = {
      version: 1 as const,
      vendor: 'pyreon-validate',
      validate,
    })
  }

  // ─── Chainable modifiers (every schema gets these) ────────────────────

  /**
   * Mark this schema as optional — input may be `undefined`. The
   * resulting type is `T | undefined`. (Modifier classes wrap the
   * schema and refine its output type.)
   */
  optional(): OptionalSchema<T> {
    return new OptionalSchema<T>(this)
  }

  /** Mark this schema as nullable — input may be `null`. Output: `T | null`. */
  nullable(): NullableSchema<T> {
    return new NullableSchema<T>(this)
  }

  /** Mark this schema as nullish — input may be `null` or `undefined`. */
  nullish(): NullishSchema<T> {
    return new NullishSchema<T>(this)
  }

  /**
   * Apply a default value when the input is `undefined`. The output
   * type stays `T` (default fills in for absent input).
   */
  default(value: T | (() => T)): DefaultSchema<T> {
    return new DefaultSchema<T>(this, value)
  }

  /**
   * Transform the parsed value to a new shape. The result schema's
   * output type is `U`; input remains the original `T`'s input.
   *
   * @example
   * ```ts
   * const trimmed = s.string().transform(s => s.trim())
   * const stringified = s.number().transform(n => String(n))
   * ```
   */
  transform<U>(fn: (value: T) => U | Promise<U>): TransformSchema<T, U> {
    return new TransformSchema<T, U>(this, fn)
  }

  /**
   * Add a custom constraint. The predicate runs after type-check + all
   * other checks. Receives the parsed value; returns `true` if valid.
   *
   * @example
   * ```ts
   * s.string().refine(s => s.length > 0, {
   *   message: 'Must not be empty',
   *   key: 'common.required',
   *   code: 'too_small',
   * })
   * s.string().refine(s => s !== 'admin') // message: 'Invalid value'
   * ```
   *
   * `opts` (and its `message`) are optional; the default message is
   * `'Invalid value'`, as for `s.custom()`. Normalised HERE, once: every
   * consumer of the op (sync and async parse, the JIT) reads `opts.message`,
   * and a missing `opts` made a synchronous `.parse()` THROW instead of
   * returning an issue, while `parseAsync` caught it (#4361).
   */
  refine(
    fn: (value: T) => boolean | Promise<boolean>,
    opts?: {
      message?: string | undefined
      code?: string
      key?: string
      params?: Record<string, unknown>
      /**
       * Send `params` to the client when a server action answers this issue
       * (zero sends only schema-declared bounds such as `min` / `max`
       * otherwise). Mark only params that hold no submitted data.
       */
      publicParams?: true
      fallback?: string
    },
  ): this {
    return this._cloneWith({
      kind: 'refine',
      fn: fn as (v: unknown) => boolean | Promise<boolean>,
      opts: { ...opts, message: opts?.message ?? 'Invalid value' },
    })
  }

  /**
   * Wrap this schema in an array — `s.string().array()` ≡ `s.array(s.string())`
   * (Zod's `.array()`). Sugar for the common "list of X" shape.
   *
   * @example s.string().array().parse(['a', 'b']) // → { ok: true, value: ['a','b'] }
   */
  array(): ArraySchema<T> {
    return requireFactory(_arrayFactory)(this) as ArraySchema<T>
  }

  /**
   * Union this schema with another — `a.or(b)` ≡ `s.union(a, b)` (Zod's `.or`).
   * Output type is `T | U`.
   *
   * @example s.string().or(s.number()) // Schema<string | number>
   */
  or<U>(other: Schema<U>): UnionSchema<readonly [Schema<T>, Schema<U>]> {
    return requireFactory(_unionFactory)(this, other) as UnionSchema<readonly [Schema<T>, Schema<U>]>
  }

  /**
   * Intersect this schema with another — `a.and(b)` ≡ `s.intersection(a, b)`
   * (Zod's `.and`). Output type is `T & U`.
   *
   * @example s.object({ a: s.string() }).and(s.object({ b: s.number() }))
   */
  and<U>(other: Schema<U>): IntersectionSchema<T, U> {
    return requireFactory(_intersectionFactory)(this, other) as IntersectionSchema<T, U>
  }

  /**
   * Validate with this schema, then feed the (validated, transformed) output
   * into `target` (Zod's `.pipe`). Useful for `coerce → validate` chains:
   * `s.coerce.number().pipe(s.number().int())`. Output type is `target`'s.
   *
   * @example s.string().transform(Number).pipe(s.number().positive())
   */
  pipe<U>(target: Schema<U>): Schema<U> {
    return new PipeSchema(this, target)
  }

  /**
   * Like {@link refine}, but the callback may add ANY number of issues via
   * `ctx.addIssue` (or none) — for cross-field validation that reports multiple
   * problems at once (Zod's `.superRefine`). Runs only if this schema passed.
   *
   * @example
   * s.object({ pw: s.string(), confirm: s.string() }).superRefine((v, ctx) => {
   *   if (v.pw !== v.confirm) ctx.addIssue({ message: 'Mismatch', path: ['confirm'] })
   * })
   */
  superRefine(fn: (value: T, ctx: SuperRefineCtx) => void): Schema<T> {
    return new SuperRefineSchema(this, fn)
  }

  /**
   * Apply standalone check/transform ACTIONS to this schema — the
   * tree-shakeable, function-composition counterpart to the per-type
   * chainable methods. `s.string().email()` pulls EVERY string-format
   * validator (they all live on the class prototype); `string().check(email())`
   * from `@pyreon/validate/mini` pulls ONLY the actions you import. Actions are
   * applied in order, each returning a NEW schema (copy-on-write, like the
   * chainable methods); the result still chains.
   *
   * @example
   * import { string, email, minLength } from '@pyreon/validate/mini'
   * const name = string().check(minLength(2))
   * const mail = string().check(email())
   */
  check(...actions: ReadonlyArray<(schema: Schema<T>) => Schema<T>>): this {
    let out: Schema<T> = this
    for (const action of actions) out = action(out)
    return out as this
  }

  /**
   * Reject `undefined` (Zod 4's `.nonoptional`) — re-requires a present value,
   * e.g. after an `.optional()` in a reused base schema.
   *
   * @example s.string().optional().nonoptional() // rejects undefined again
   */
  nonoptional(message?: string): Schema<Exclude<T, undefined>> {
    return new NonOptionalSchema(this, message) as unknown as Schema<Exclude<T, undefined>>
  }

  /**
   * A server-only check, resolved against a registry `key` installed behind
   * `@pyreon/validate/server` (via `registerServerCheck`). The shared schema
   * carries ONLY the `key` + the issue `opts` — never the (heavy / async /
   * privileged) implementation — so the check is:
   *
   *   - **client**: a no-op that records a `pending` entry on the result (the
   *     "valid so far, pending server" contract). Zero heavy code shipped.
   *   - **server**: the registered validator runs, receiving the parse context
   *     from `parseAsync(input, { context })`, producing an authoritative issue.
   *
   * Use for uniqueness, breach-checks, MX existence, DB cross-field rules.
   *
   * @example
   * // shared schema (client bundle carries only 'email-unique'):
   * const email = s.string().email().serverCheck('email-unique', { message: 'Email already registered' })
   * // server-only module:
   * registerServerCheck('email-unique', async (v, ctx) => !(await ctx.db.userExists(v as string)))
   */
  serverCheck(
    key: string,
    opts?: {
      message?: string
      code?: string
      /** i18n key for the issue (distinct from the registry `key`). */
      key?: string
      params?: Record<string, unknown>
      /**
       * Send `params` to the client when a server action answers this issue
       * (zero sends only schema-declared bounds such as `min` / `max`
       * otherwise). Mark only params that hold no submitted data.
       */
      publicParams?: true
      fallback?: string
    },
  ): this {
    // Spread first, then force a resolved string message (so an explicit
    // `message: undefined` can't override the default).
    return this._cloneWith({
      kind: 'serverCheck',
      key,
      opts: { ...opts, message: opts?.message ?? `Failed server check: ${key}` },
    })
  }

  /**
   * On parse FAILURE, discard the issues this schema produced and return a
   * fallback instead of erroring — resilient parsing (Zod's `.catch`). The
   * fallback is either a static value or a function of the raw input. Terminal
   * regardless of chain position: `s.string().min(3).catch('x')` and
   * `s.string().catch('x').min(3)` behave identically — `catch` always gates
   * the final result. Works on both `parse` and `parseAsync` (an async
   * transform/refine failure is caught after the Promise settles).
   *
   * @example
   * ```ts
   * s.number().catch(0).parse('nope')            // → { ok: true, value: 0 }
   * s.string().catch((input) => String(input))   // fallback derived from input
   * ```
   */
  catch(value: T | ((input: unknown) => T)): this {
    return this._cloneWith({ kind: 'catch', value: value as unknown })
  }

  /**
   * Freeze the parsed output and mark it `Readonly<T>` at the type level
   * (Zod's `.readonly`). Objects/arrays are `Object.freeze`d so accidental
   * downstream mutation throws in strict mode; primitives pass through. Apply
   * last in a chain.
   *
   * @example
   * ```ts
   * const cfg = s.object({ port: s.number() }).readonly()
   * const r = cfg.parse({ port: 80 })
   * // r.value is Readonly<{ port: number }> and frozen
   * ```
   */
  readonly(): Schema<ShallowReadonly<T>> {
    return this._cloneWith({
      kind: 'transform',
      fn: (v) => (v !== null && typeof v === 'object' ? Object.freeze(v) : v),
    }) as unknown as Schema<ShallowReadonly<T>>
  }

  /**
   * Brand the output type with a phantom marker. Doesn't affect parse;
   * is purely a type-level annotation to prevent mixing of structurally-
   * identical-but-semantically-distinct values (e.g. `UserId` vs
   * `PostId` both being `string`).
   */
  brand<TBrand extends string>(): Schema<T & { readonly __brand: TBrand }> {
    return this._cloneWith({ kind: 'brand' }) as unknown as Schema<T & { readonly __brand: TBrand }>
  }

  /**
   * Attach human-readable description metadata. Read via the
   * `getMeta(schema)` helper. Note: also accessible via `.field({
   * hint })` — `describe` is the Zod-compatible alias.
   */
  describe(text: string): this {
    const next = this._cloneWith({ kind: 'describe', text })
    // Also mirror to the Symbol-keyed meta slot so `getMeta` sees it as `hint`.
    const existing = (this as { [META_SLOT]?: FieldMeta })[META_SLOT]
    setMetaSlot(next, { ...existing, hint: text })
    return next
  }

  /**
   * Attach Pyreon field metadata (label / hint / placeholder / i18n
   * keys / autoFocus / autoComplete / defaultValue). Read via
   * `getMeta(schema)` or `useField` in `@pyreon/form`. Schema-aware
   * UI surfaces use this to drive labels + i18n.
   *
   * Mirrors the `withField(schema, meta)` standalone helper —
   * both produce identical output; the chainable method is sugar.
   */
  field(meta: FieldMeta): this {
    const existing = (this as { [META_SLOT]?: FieldMeta })[META_SLOT]
    const next = this._cloneWith()
    setMetaSlot(next, existing ? { ...existing, ...meta } : meta)
    return next
  }

  // ─── Copy-on-write ────────────────────────────────────────────────────

  /**
   * Shallow clone of this schema with its OWN ops list (plus `op`, when given)
   * and none of the receiver's compiled artifacts — the primitive every
   * chainable method returns through. Construction-time only: the parse hot
   * path never runs this, and the clone compiles lazily on its first parse
   * exactly like a freshly-constructed schema.
   *
   * Subclass state (object shape, union members, element schemas, …) is copied
   * by reference: it is immutable after construction, so sharing it is safe.
   * Field metadata (the non-enumerable META_SLOT) is carried over.
   * @internal
   */
  _cloneWith(op?: Op): this {
    const clone = Object.create(Object.getPrototypeOf(this) as object) as this
    // Copy own fields in their original insertion order (so the clone shares
    // the receiver's hidden class), EXCEPT the installed own-property `parse`
    // seam: it closes over the receiver's compiled artifact, and copying it
    // only to `delete` it again would push the clone to a slow dictionary-mode
    // shape on some engines.
    const ownParse = this._ownParse
    const ownIs = this._ownIs
    const src = this as unknown as Record<string, unknown>
    const dst = clone as unknown as Record<string, unknown>
    for (const key of Object.keys(src)) {
      if (key === 'parse' && src[key] === ownParse) continue
      if (key === 'is' && src[key] === ownIs) continue
      dst[key] = src[key]
    }
    clone._ops = op === undefined ? this._ops.slice() : [...this._ops, op]
    // The memoized `~standard` closes over the RECEIVER — drop it.
    clone._std = undefined
    // Drops `_compiled` / `_pureCtx` / `_jitCheck` / a build-attached verdict,
    // and deletes the own-property `parse` seam copied from the receiver.
    clone._invalidateCompile()
    const meta = (this as { [META_SLOT]?: FieldMeta })[META_SLOT]
    if (meta !== undefined) setMetaSlot(clone, meta)
    return clone
  }

  // ─── Subclass hook ────────────────────────────────────────────────────

  /**
   * Subclasses implement this to add their type-check step + any
   * subclass-specific logic to the compiled validator. Default: no-op
   * (passes through). Composition schemas (object, array, etc.)
   * override extensively.
   *
   * The hook runs AFTER modifier handling (optional/nullable/default)
   * and BEFORE generic check ops.
   */
  _compileType(_input: unknown, _ctx: ParseCtx): unknown {
    return _input
  }

  // ─── Compiler — the hot path ─────────────────────────────────────────

  /** Invalidate the cached closure (called when ops change). */
  _invalidateCompile(): void {
    this._compiled = undefined
    // The own-property parse seam closes over the artifact being dropped.
    // Delete ONLY the closure this class installed — an own `parse` a caller
    // assigned themselves (a subclass override on an instance) is theirs.
    if (this._ownParse !== undefined) {
      if (this.parse === this._ownParse) delete (this as { parse?: unknown }).parse
      this._ownParse = undefined
    }
    if (this._ownIs !== undefined) {
      if (this.is === this._ownIs) delete (this as { is?: unknown }).is
      this._ownIs = undefined
    }
    // The reused pure ctx is only valid for the compiled tree it was created
    // with — a post-compile chained op (`.refine()` on an already-parsed
    // schema) may make the recompiled tree impure.
    this._pureCtx = undefined
    this._jitCheck = undefined
    // A build-attached verdict reflects the op-list AT ATTACH TIME; any later
    // chained method invalidates it, so drop it and fall back to `.parse().ok`.
    this._compiledVerdict = undefined
  }

  /**
   * Verdict-only compiled validator (`tryCompileJitCheck`). `undefined` = not
   * built yet; `null` = the emitter refused this shape (a `_runInto`
   * fallback, or a closure-only check) and `.is()` keeps the parse path.
   * Built in the SAME pass as {@link _compiled} — deliberately not lazily;
   * see {@link _getCheck} for the snapshot-skew that laziness reintroduces.
   */
  private _jitCheck?: ((input: unknown) => boolean) | null | undefined



  /** Build (or fetch cached) compiled validator. */
  /** @internal Module-private accessor for the cold seam helpers below. */
  _getCompiledForSeam(): SyncValidator {
    return this._getCompiled()
  }

  private _getCompiled(): SyncValidator {
    if (!this._compiled) {
      // Try the JIT fast path first (pure object-of-primitives shapes);
      // fall back to the interpreted compiler for everything else.
      const jit = tryCompileJit(this)
      this._compiled = jit ?? compileSchema(this)
      // Built HERE, in the same pass, rather than lazily on first `.is()`.
      // Invalidating the two together is not sufficient: a direct mutation of
      // `_ops` (chained methods are copy-on-write, but the field is reachable)
      // does not invalidate its ancestors, so a
      // parent can hold a `_compiled` snapshot older than the tree — and a
      // verdict function compiled LATER would read the newer tree and answer
      // differently. Same pass ⇒ same snapshot ⇒ `is(x) === parse(x).ok`
      // holds whether or not either is stale. Costs one extra codegen per
      // schema actually used; the emitter refuses unsupported shapes early.
      this._jitCheck = tryCompileJitCheck(this)
      // A `_jitPure`-branded validator (no fallback ⇒ no user code / Promise /
      // pending) unlocks the reused-ctx fast seams — see {@link _pureCtx}.
      this._pureCtx = jit !== null && (jit as JitValidator)._jitPure === true ? makeCtx() : undefined
      // OWN-PROPERTY parse seam (pure trees only). The prototype `parse` is
      // already tiny (#3316) and still read 2.2ns over the emitted validator
      // alone: its two `this` loads go through a many-field instance and its
      // call target is monomorphic only per process. A closure that captures
      // `_compiled` + `_pureCtx` and is installed as the instance's OWN `parse`
      // has neither cost — measured on the `number.int.range` cell (bun, load
      // 2.9, in-process interleaved, CI95-disjoint): 4.98 → 3.40ns. It is
      // built in the SAME pass as the artifact it closes over, and
      // `_invalidateCompile` deletes it with that artifact, so the two can
      // never disagree. A subclass that overrides `parse` keeps its override
      // (the prototype identity check), and a non-pure tree keeps the
      // prototype method — nothing changes for either.
      //
      // PARSE-FAST (pure trees only): a third emission of the same snapshot
      // that builds the output value but takes no ctx and returns the
      // `JIT_FAIL` sentinel at the first failure site — compiled Zod's seam
      // shape. The installed `parse` runs it first and re-runs the full
      // validator only when it fails, to build the issues. Same pass, same
      // snapshot, deleted together — the staleness contract above holds.
      if (this._pureCtx !== undefined && this.parse === Schema.prototype.parse) {
        installOwnParse(this, this._compiled, this._pureCtx, tryCompileJitFast(this))
      }
      // OWN-PROPERTY `is`: the verdict function itself, no seam at all.
      const check = this._jitCheck
      if (check !== null && check !== undefined && this.is === Schema.prototype.is) {
        ;(this as { is: (input: unknown) => boolean }).is = check
        this._ownIs = check
      }
    }
    return this._compiled
  }

  /**
   * Composition fast path. Runs this schema's compiled validator against
   * the caller's SHARED `ctx` — issues accumulate directly (with the
   * caller's already-pushed path) and no per-field `ctx` / result object
   * is allocated. The return value is the (possibly transformed) value, or
   * a `Promise` if an async transform/refine fired (the caller treats that
   * as an async-in-sync error). Used by object / array / record / tuple
   * instead of the allocation-heavy `~standard.validate` per child.
   */
  _runInto(input: unknown, ctx: ParseCtx): unknown {
    return this._getCompiled()(input, ctx)
  }
}

/**
 * Cold half of {@link Schema.parse}'s pure seam: the issues array escapes into
 * the Result — hand it out and give the reused ctx a fresh one. `path` may have
 * been materialized by a failure wrapper / array flush; reset to the shared
 * sentinel so the next parse starts allocation-free again.
 */
/**
 * Install `schema.parse` as an OWN property closing over the pure-JIT artifact
 * and its reused ctx — see the note in `_getCompiled`. Same body as the
 * prototype method's pure branch, minus the `this` loads.
 */
function installOwnParse<T>(
  schema: Schema<T>,
  compiled: SyncValidator,
  pure: ParseCtx,
  fast: JitFastValidator | null,
): void {
  const full = (input: unknown): Result<T> => {
    const value = compiled(input, pure)
    if (pure.issues.length === 0) return { ok: true, value: value as T }
    return pureFail(pure)
  }
  // With a fast twin the hot seam is one call and one identity compare; the
  // full validator runs only on a failure (to build the issues) and then
  // decides the Result on its own, so a spurious FAIL could only cost time.
  // The other direction — fast accepting what the full validator rejects, or
  // building a different value — would be a wrong answer; it is locked by
  // `jit-fast-differential.test.ts` against the interpreter.
  // The sentinel is read from a closure slot, not the imported binding.
  const FAIL = JIT_FAIL
  const parse =
    fast === null
      ? full
      : (input: unknown): Result<T> => {
          const value = fast(input)
          if (value !== FAIL) return { ok: true, value: value as T }
          return full(input)
        }
  // Plain assignment, not `defineProperty` with custom attributes: JSC keeps a
  // plain-assigned own property on a cacheable structure, while a
  // non-enumerable define pushed the instance to a slow lookup and gave the
  // whole gain back (5.25ns, measured — same as no change at all).
  ;(schema as { parse: (input: unknown) => Result<T> }).parse = parse
  ;(schema as unknown as { _ownParse: typeof parse })._ownParse = parse
}

/** Attach field metadata as a non-enumerable, replaceable Symbol-keyed slot. */
function setMetaSlot(schema: object, meta: FieldMeta): void {
  Object.defineProperty(schema, META_SLOT, {
    value: meta,
    enumerable: false,
    configurable: true,
    writable: false,
  })
}

function pureFail<T>(pure: ParseCtx): Result<T> {
  const issues = pure.issues
  pure.issues = []
  pure.path = EMPTY_PATH
  return { ok: false, issues }
}

/** Cold failure half of the Standard Schema seam — see {@link pureFail}. */
function stdFail(pure: ParseCtx): { issues: ReadonlyArray<PyreonIssue> } {
  const issues = pure.issues
  pure.issues = []
  pure.path = EMPTY_PATH
  return { issues }
}

/** General seam of the Standard Schema `validate` — kept out of the hot closure. */
function stdValidateGeneral<T>(
  schema: Schema<T>,
  input: unknown,
): ReturnType<StandardSchemaV1<unknown, T>['~standard']['validate']> {
  const compiled = schema._getCompiledForSeam()
  const ctx = makeCtx()
  const value = compiled(input, ctx)
  if (value instanceof Promise) {
    return value.then((resolved) => {
      if (ctx.issues.length > 0) return { issues: ctx.issues }
      return { value: resolved as T }
    })
  }
  if (ctx.issues.length > 0) return { issues: ctx.issues }
  return { value: value as T }
}

/**
 * General seam of {@link Schema.parse}: per-parse ctx, runtime async
 * detection, `pending` propagation. Kept OUT of `parse` so the pure fast path
 * above stays small enough to inline (see the comment there).
 */
function parseGeneral<T>(schema: Schema<T>, input: unknown): Result<T> {
  const compiled = schema._getCompiledForSeam()
  const ctx = makeCtx()
  const value = compiled(input, ctx)
  // Runtime async detection: sync transforms/refines work normally;
  // only refuse `.parse` when a fn ACTUALLY returned a Promise.
  if (value instanceof Promise) {
    return {
      ok: false,
      issues: [
        {
          message: '[Pyreon] schema is async — use parseAsync(input) instead of parse()',
          path: [],
        } satisfies StandardSchemaV1.Issue,
      ],
    }
  }
  if (ctx.issues.length > 0) return { ok: false, issues: ctx.issues }
  return ctx.pending && ctx.pending.length > 0
    ? { ok: true, value: value as T, pending: ctx.pending }
    : { ok: true, value: value as T }
}

/**
 * Compile a schema's ops list into a single sync validator function.
 * Called once per schema (cached). The returned function runs:
 *
 *   1. Modifier prelude (optional/nullable/default/nullish handling)
 *   2. Subclass type-check (`_compileType` hook)
 *   3. Each check op in order
 *   4. Each transform op (in declaration order)
 *   5. Each refine op (after transforms, against the transformed value)
 *
 * Async functions returned by transform/refine are awaited downstream
 * by `parseAsync` / `~standard.validate`'s async wrapper.
 */
export function compileSchema<T>(schema: Schema<T>): SyncValidator {
  // Lazily resolve checks at compile time so the runtime hot path is
  // just sequential function calls.
  const modifiers = scanModifiers(schema._ops)
  const checks = scanChecks(schema._ops)
  const transforms = scanTransforms(schema._ops)
  const refines = scanRefines(schema._ops)
  const serverChecks = scanServerChecks(schema._ops)
  const catchSpec = scanCatch(schema._ops)

  // Bind the type-check hook to `schema` so subclass overrides fire.
  const typeCheck: SyncValidator = (input, ctx) =>
    (
      schema as unknown as {
        _compileType(input: unknown, ctx: ParseCtx): unknown
      }
    )._compileType(input, ctx)

  function compiled(input: unknown, ctx: ParseCtx): unknown {
    // 1. Modifier prelude.
    if (input === undefined) {
      if (modifiers.hasDefault) {
        const dv = modifiers.defaultValue
        input = typeof dv === 'function' ? (dv as () => unknown)() : dv
      } else if (modifiers.isOptional || modifiers.isNullish) {
        return undefined
      }
      // else: fall through — let the type-check emit a "required" issue.
    }
    if (input === null) {
      if (modifiers.isNullable || modifiers.isNullish) return null
      // else: fall through.
    }

    // 2. Type-check.
    const issuesBefore = ctx.issues.length
    const typed = typeCheck(input, ctx)
    if (ctx.issues.length > issuesBefore) {
      // Type-check failed — don't continue to checks/transforms/refines.
      return typed
    }

    // A composite type-check (object/array with an async field — async
    // `.serverCheck` / `.refine` under parseAsync) returns a Promise. Defer the
    // rest of the pipeline (checks/transforms/refines/serverChecks all run
    // against the RESOLVED value, never the Promise). The all-sync path never
    // allocates a Promise here.
    if (typed instanceof Promise) {
      return typed.then((resolved) => {
        // A field-level async check may have pushed issues during resolution —
        // skip the object's own pipeline in that case (parity with the sync
        // early-return above).
        return ctx.issues.length > issuesBefore ? resolved : runPostType(resolved, ctx)
      })
    }
    return runPostType(typed, ctx)
  }

  if (!catchSpec) return compiled

  // `.catch` — run the WHOLE pipeline against a PRIVATE child ctx so the
  // "did this schema fail?" question is answerable by `child.issues.length`
  // alone. The old form snapshotted the SHARED ctx's issue count and compared
  // after settle — under `parseAsync`, a SIBLING field's issue could land
  // inside that window, misfiring the fallback AND truncating the sibling's
  // legitimate issue (a silently-accepted invalid parse — fuzz-found).
  // The child shares the parent's `path` array (issue paths snapshot at push
  // time, so positions stay correct) and `context` (serverCheck threading);
  // `pending` entries merge up only when the schema did NOT fall back.
  return function compiledWithCatch(input: unknown, ctx: ParseCtx): unknown {
    const child: ParseCtx = { issues: [], path: ctx.path, context: ctx.context }
    const out = compiled(input, child)
    if (out instanceof Promise) {
      return out.then((resolved) => finishCatch(catchSpec, resolved, child, ctx, input))
    }
    return finishCatch(catchSpec, out, child, ctx, input)
  }

  // Steps 3-6 against an already-type-checked value (sync or post-await).
  function runPostType(value: unknown, ctx: ParseCtx): unknown {
    // 3. Checks (ordered).
    for (const check of checks) {
      check(value, ctx)
    }

    // 4. Transforms — apply in declaration order. Sync if all
    //    transforms returned non-Promise; otherwise the result is a
    //    Promise the async path will await.
    if (transforms.length > 0) {
      value = applyTransforms(value, transforms)
    }

    // 5. Refines — run last, against the transformed value.
    if (refines.length > 0) {
      value = applyRefines(value, refines, ctx)
    }

    // 6. Server-only checks — registered validator runs (server) or the check
    //    is deferred + recorded on `ctx.pending` (client / not installed).
    if (serverChecks.length > 0) {
      value = applyServerChecks(value, serverChecks, ctx)
    }

    return value
  }
}

// ─── `.catch` support ───────────────────────────────────────────────────────

/** Find the (terminal) catch op — last one wins; position-independent. */
function scanCatch(ops: ReadonlyArray<Op>): CatchOp | undefined {
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i]!
    if (op.kind === 'catch') return op
  }
  return undefined
}

/** Resolve the fallback value — a function is called with the raw input. */
function resolveCatchValue(value: unknown, input: unknown): unknown {
  return typeof value === 'function' ? (value as (i: unknown) => unknown)(input) : value
}

/**
 * Settle a `.catch`-wrapped run: the schema failed iff its PRIVATE child ctx
 * accumulated issues — sibling issues live in the parent ctx and can never
 * leak into (or be eaten by) the catch window. On success, deferred-server
 * `pending` entries merge up to the parent.
 */
function finishCatch(
  catchSpec: CatchOp,
  value: unknown,
  child: ParseCtx,
  parent: ParseCtx,
  originalInput: unknown,
): unknown {
  if (child.issues.length > 0) {
    return resolveCatchValue(catchSpec.value, originalInput)
  }
  if (child.pending && child.pending.length > 0) {
    ;(parent.pending ??= []).push(...child.pending)
  }
  return value
}

interface ModifierSet {
  isOptional: boolean
  isNullable: boolean
  isNullish: boolean
  hasDefault: boolean
  defaultValue: unknown
}

function scanModifiers(ops: ReadonlyArray<Op>): ModifierSet {
  const out: ModifierSet = {
    isOptional: false,
    isNullable: false,
    isNullish: false,
    hasDefault: false,
    defaultValue: undefined,
  }
  for (const op of ops) {
    switch (op.kind) {
      case 'optional':
        out.isOptional = true
        break
      case 'nullable':
        out.isNullable = true
        break
      case 'nullish':
        out.isNullish = true
        out.isOptional = true
        out.isNullable = true
        break
      case 'default':
        out.hasDefault = true
        out.defaultValue = op.value
        break
    }
  }
  return out
}

type CheckFn = (value: unknown, ctx: ParseCtx) => void

function scanChecks(ops: ReadonlyArray<Op>): ReadonlyArray<CheckFn> {
  // The actual check implementations live in `../checks/*` and are
  // resolved by the per-type schemas at instantiation. Here we just
  // collect the `_checkFn` payload the schema attached.
  const fns: CheckFn[] = []
  for (const op of ops) {
    if (op.kind.startsWith('check:')) {
      const fn = (op as { _checkFn?: CheckFn })._checkFn
      if (fn) fns.push(fn)
    }
  }
  return fns
}

function scanTransforms(
  ops: ReadonlyArray<Op>,
): ReadonlyArray<(v: unknown) => unknown | Promise<unknown>> {
  const fns: Array<(v: unknown) => unknown | Promise<unknown>> = []
  for (const op of ops) {
    if (op.kind === 'transform') fns.push(op.fn)
  }
  return fns
}

interface RefineSpec {
  fn: (value: unknown) => boolean | Promise<boolean>
  opts: {
    message: string
    code?: string
    key?: string
    params?: Readonly<Record<string, unknown>>
    publicParams?: true
    fallback?: string
  }
}

function scanRefines(ops: ReadonlyArray<Op>): ReadonlyArray<RefineSpec> {
  const fns: RefineSpec[] = []
  for (const op of ops) {
    if (op.kind === 'refine') fns.push({ fn: op.fn, opts: op.opts })
  }
  return fns
}

function applyTransforms(
  value: unknown,
  transforms: ReadonlyArray<(v: unknown) => unknown | Promise<unknown>>,
): unknown | Promise<unknown> {
  let current: unknown | Promise<unknown> = value
  for (const t of transforms) {
    current = current instanceof Promise ? current.then(t) : t(current)
  }
  return current
}

function applyRefines(
  value: unknown,
  refines: ReadonlyArray<RefineSpec>,
  ctx: ParseCtx,
): unknown | Promise<unknown> {
  if (value instanceof Promise) {
    // Snapshot the path NOW: an enclosing object/array pops its segment before
    // the Promise settles, so reading `ctx.path` later would file the issue at
    // the parent (the root, for a top-level object field).
    const path = snapshotPath(ctx.path)
    return value.then((resolved) => applyRefinesSync(resolved, refines, ctx, path))
  }
  return applyRefinesSync(value, refines, ctx, ctx.path)
}

function applyRefinesSync(
  value: unknown,
  refines: ReadonlyArray<RefineSpec>,
  ctx: ParseCtx,
  path: ParseCtx['path'],
): unknown {
  for (let i = 0; i < refines.length; i++) {
    const r = refines[i]!
    const ok = r.fn(value)
    if (ok instanceof Promise) {
      // Promote to async by returning the awaited check. Snapshot the path
      // before yielding (same reason as above — see `applyServerChecksSync`).
      const rest = refines.slice(i)
      const pathSnap = path.slice()
      return Promise.resolve().then(async () => {
        for (let j = 0; j < rest.length; j++) {
          // The first entry's Promise is already in flight — await it rather
          // than invoking the refine a second time.
          const passed = j === 0 ? await ok : await rest[j]!.fn(value)
          if (!passed) {
            ctx.issues.push(makeRefineIssue(rest[j]!.opts, pathSnap))
          }
        }
        return value
      })
    }
    if (!ok) {
      ctx.issues.push(makeRefineIssue(r.opts, path))
    }
  }
  return value
}

function makeRefineIssue(opts: RefineSpec['opts'], path: ParseCtx['path']): PyreonIssue {
  const issue: PyreonIssue = { message: opts.message, path: snapshotPath(path) }
  if (opts.code !== undefined) (issue as { code?: string }).code = opts.code
  if (opts.key !== undefined) (issue as { key?: string }).key = opts.key
  if (opts.params !== undefined)
    (issue as { params?: Readonly<Record<string, unknown>> }).params = opts.params
  if (opts.publicParams === true) (issue as { publicParams?: true }).publicParams = true
  if (opts.fallback !== undefined) (issue as { fallback?: string }).fallback = opts.fallback
  return issue
}

// ─── Server-only checks (`.serverCheck`) ────────────────────────────────────

interface ServerCheckSpec {
  key: string
  opts: RefineSpec['opts']
}

function scanServerChecks(ops: ReadonlyArray<Op>): ReadonlyArray<ServerCheckSpec> {
  const out: ServerCheckSpec[] = []
  for (const op of ops) {
    if (op.kind === 'serverCheck') out.push({ key: op.key, opts: op.opts })
  }
  return out
}

function applyServerChecks(
  value: unknown,
  specs: ReadonlyArray<ServerCheckSpec>,
  ctx: ParseCtx,
): unknown | Promise<unknown> {
  if (value instanceof Promise) {
    return value.then((resolved) => applyServerChecksSync(resolved, specs, ctx))
  }
  return applyServerChecksSync(value, specs, ctx)
}

function applyServerChecksSync(
  value: unknown,
  specs: ReadonlyArray<ServerCheckSpec>,
  ctx: ParseCtx,
): unknown | Promise<unknown> {
  for (let i = 0; i < specs.length; i++) {
    const sc = specs[i]!
    const fn = getServerCheck(sc.key)
    if (!fn) {
      // Not installed (the client, or a server that didn't register it): defer.
      // Record the pending check and let the value pass — the SERVER is the
      // authoritative re-validation. Path is snapshotted now (sync).
      ;(ctx.pending ??= []).push({ path: snapshotPath(ctx.path), key: sc.key })
      continue
    }
    const ok = fn(value, ctx.context)
    if (ok instanceof Promise) {
      // A registered async check — promote the remaining checks to async.
      // Snapshot the path NOW: it unwinds (object field pop) before resolve.
      const rest = specs.slice(i)
      const pathSnap = snapshotPath(ctx.path)
      return Promise.resolve().then(async () => {
        for (const r of rest) {
          const f = getServerCheck(r.key)
          if (!f) {
            ;(ctx.pending ??= []).push({ path: pathSnap, key: r.key })
            continue
          }
          const passed = await f(value, ctx.context)
          if (!passed) ctx.issues.push(makeRefineIssue(r.opts, pathSnap))
        }
        return value
      })
    }
    if (!ok) ctx.issues.push(makeRefineIssue(sc.opts, ctx.path))
  }
  return value
}

// ─── Modifier wrapper classes (kept minimal — they forward to base) ──

/**
 * Wraps an inner schema, adding `undefined` to its output type. Modifier
 * classes exist primarily for type inference — the runtime modifier
 * behaviour is handled by the inner schema's compiled validator (which
 * sees the `optional` op via the prelude).
 */
export class OptionalSchema<T> extends Schema<T | undefined> {
  readonly _kind = 'optional' as const
  /** The wrapped schema — exposed so `ObjectSchema.required()` can unwrap it. */
  readonly inner: Schema<T>

  constructor(inner: Schema<T>) {
    super()
    this.inner = inner
    this._ops = [{ kind: 'optional' }, ...inner._ops]
    // Hoist the inner's type-check.
    ;(this as unknown as { _compileType: typeof inner._compileType })._compileType = (
      inner as unknown as { _compileType: typeof inner._compileType }
    )._compileType.bind(inner)
  }
}

export class NullableSchema<T> extends Schema<T | null> {
  readonly _kind = 'nullable' as const
  /** The wrapped schema — exposed for structural walkers (`toJsonSchema`). */
  readonly inner: Schema<T>

  constructor(inner: Schema<T>) {
    super()
    this.inner = inner
    this._ops = [{ kind: 'nullable' }, ...inner._ops]
    ;(this as unknown as { _compileType: typeof inner._compileType })._compileType = (
      inner as unknown as { _compileType: typeof inner._compileType }
    )._compileType.bind(inner)
  }
}

export class NullishSchema<T> extends Schema<T | null | undefined> {
  readonly _kind = 'nullish' as const
  /** The wrapped schema — exposed so `ObjectSchema.required()` can unwrap it. */
  readonly inner: Schema<T>

  constructor(inner: Schema<T>) {
    super()
    this.inner = inner
    this._ops = [{ kind: 'nullish' }, ...inner._ops]
    ;(this as unknown as { _compileType: typeof inner._compileType })._compileType = (
      inner as unknown as { _compileType: typeof inner._compileType }
    )._compileType.bind(inner)
  }
}

export class DefaultSchema<T> extends Schema<T> {
  readonly _kind = 'default' as const
  /** The wrapped schema — exposed for structural walkers (`toJsonSchema`). */
  readonly inner: Schema<T>
  /** The default value (or thunk) — exposed for structural walkers. */
  readonly defaultValue: T | (() => T)

  constructor(inner: Schema<T>, value: T | (() => T)) {
    super()
    this.inner = inner
    this.defaultValue = value
    this._ops = [{ kind: 'default', value }, ...inner._ops]
    ;(this as unknown as { _compileType: typeof inner._compileType })._compileType = (
      inner as unknown as { _compileType: typeof inner._compileType }
    )._compileType.bind(inner)
  }
}

export class TransformSchema<TIn, TOut> extends Schema<TOut> {
  readonly _kind = 'transform' as const
  /** The wrapped schema — exposed for structural walkers (`toJsonSchema`). */
  readonly inner: Schema<TIn>

  constructor(inner: Schema<TIn>, fn: (value: TIn) => TOut | Promise<TOut>) {
    super()
    this.inner = inner
    this._ops = [
      ...inner._ops,
      { kind: 'transform', fn: fn as (v: unknown) => unknown | Promise<unknown> },
    ]
    ;(this as unknown as { _compileType: typeof inner._compileType })._compileType = (
      inner as unknown as { _compileType: typeof inner._compileType }
    )._compileType.bind(inner)
  }
}

/** The `ctx` passed to a `.superRefine` callback — lets it add 0+ issues. */
export interface SuperRefineCtx {
  /**
   * Add an issue. `path` (if given) is appended to the field's current path,
   * so nested issues land on the right sub-field.
   */
  addIssue(issue: {
    message: string
    path?: ReadonlyArray<string | number>
    code?: string
    key?: string
    params?: Readonly<Record<string, unknown>>
    fallback?: string
  }): void
}

/**
 * `.pipe(target)` — validate with `this`, then feed the (validated, transformed)
 * output into `target`. A wrapper schema: it runs `this` first, short-circuits if
 * `this` failed, otherwise runs `target`. Async-aware (an async `this` chains into
 * `target`). No changes to the shared compile pipeline.
 */
export class PipeSchema<TOut> extends Schema<TOut> {
  readonly _kind = 'pipe' as const
  /** Exposed for structural walkers (`toJsonSchema`). */
  readonly source: Schema<unknown>
  readonly target: Schema<unknown>

  constructor(source: Schema<unknown>, target: Schema<TOut>) {
    super()
    this.source = source
    this.target = target
  }

  override _compileType(input: unknown, ctx: ParseCtx): unknown {
    const before = ctx.issues.length
    const out = this.source._runInto(input, ctx)
    const cont = (v: unknown): unknown => (ctx.issues.length > before ? v : this.target._runInto(v, ctx))
    return out instanceof Promise ? out.then(cont) : cont(out)
  }
}

/**
 * `.superRefine(fn)` — like `.refine`, but the callback receives a ctx and may
 * push ANY number of issues (or none). Runs only if `this` produced no issues.
 * Wrapper schema; async-aware.
 */
export class SuperRefineSchema<T> extends Schema<T> {
  readonly _kind = 'super-refine' as const
  /** Exposed for structural walkers (`toJsonSchema`). */
  readonly source: Schema<T>
  private readonly fn: (value: T, ctx: SuperRefineCtx) => void

  constructor(source: Schema<T>, fn: (value: T, ctx: SuperRefineCtx) => void) {
    super()
    this.source = source
    this.fn = fn
  }

  override _compileType(input: unknown, ctx: ParseCtx): unknown {
    const before = ctx.issues.length
    const out = this.source._runInto(input, ctx)
    const cont = (v: unknown): unknown => {
      if (ctx.issues.length === before) {
        const refineCtx: SuperRefineCtx = {
          addIssue: (issue) => {
            const path = issue.path ? [...ctx.path, ...issue.path] : snapshotPath(ctx.path)
            const out2: PyreonIssue = { message: issue.message, path }
            if (issue.code !== undefined) (out2 as { code?: string }).code = issue.code
            if (issue.key !== undefined) (out2 as { key?: string }).key = issue.key
            if (issue.params !== undefined)
              (out2 as { params?: Readonly<Record<string, unknown>> }).params = issue.params
            if (issue.fallback !== undefined) (out2 as { fallback?: string }).fallback = issue.fallback
            ctx.issues.push(out2)
          },
        }
        this.fn(v as T, refineCtx)
      }
      return v
    }
    return out instanceof Promise ? out.then(cont) : cont(out)
  }
}

/**
 * `s.preprocess(fn, schema)` — transform the raw input BEFORE `schema` validates
 * it (Zod's `z.preprocess`). For coercion/normalization that must happen before
 * the type-check. Wrapper schema.
 */
export class PreprocessSchema<TOut> extends Schema<TOut> {
  readonly _kind = 'preprocess' as const
  private readonly fn: (input: unknown) => unknown
  /** Exposed for structural walkers (`toJsonSchema`). */
  readonly target: Schema<TOut>

  constructor(fn: (input: unknown) => unknown, target: Schema<TOut>) {
    super()
    this.fn = fn
    this.target = target
  }

  override _compileType(input: unknown, ctx: ParseCtx): unknown {
    return this.target._runInto(this.fn(input), ctx)
  }
}

/**
 * `.nonoptional(message?)` — reject `undefined` (Zod 4's `.nonoptional`). Wraps a
 * schema (e.g. an `.optional()` one) and re-requires a present value.
 */
export class NonOptionalSchema<T> extends Schema<T> {
  readonly _kind = 'nonoptional' as const
  /** Exposed for structural walkers (`toJsonSchema`). */
  readonly source: Schema<T>
  private readonly message: string

  constructor(source: Schema<T>, message?: string) {
    super()
    this.source = source
    this.message = message ?? 'Required'
  }

  override _compileType(input: unknown, ctx: ParseCtx): unknown {
    if (input === undefined) {
      ctx.issues.push({ message: this.message, path: snapshotPath(ctx.path) })
      return input
    }
    return this.source._runInto(input, ctx)
  }
}

/**
 * Transform the raw input BEFORE `schema` validates it (Zod's `z.preprocess`).
 *
 * @example s.preprocess((v) => String(v).trim(), s.string().min(1))
 */
export function preprocess<TOut>(fn: (input: unknown) => unknown, schema: Schema<TOut>): Schema<TOut> {
  return new PreprocessSchema(fn, schema)
}

/**
 * Internal helper — attach a check function to a check Op. Used by the
 * primitive subclasses' chainable methods so the compiler doesn't need
 * to know about every check kind.
 */
export function attachCheck(op: Op, fn: (value: unknown, ctx: ParseCtx) => void): Op {
  ;(op as { _checkFn?: typeof fn })._checkFn = fn
  return op
}

// ─── Helper: build a CheckOpts-aware issue for built-in checks ───────

export function makeCheckIssue(
  code: string,
  message: string,
  key: string,
  params: Readonly<Record<string, unknown>>,
  fallback: string,
  ctx: ParseCtx,
  opts?: CheckOpts,
): PyreonIssue {
  const issue: PyreonIssue = {
    message: opts?.message ?? message,
    path: snapshotPath(ctx.path), // snapshot — ctx.path is mutated during parse
  }
  ;(issue as { code?: string }).code = opts?.code ?? code
  ;(issue as { key?: string }).key = opts?.key ?? key
  ;(issue as { params?: Readonly<Record<string, unknown>> }).params = opts?.params ?? params
  ;(issue as { fallback?: string }).fallback = opts?.fallback ?? fallback
  return issue
}
