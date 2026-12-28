import { onMount, onUnmount } from '@pyreon/core'
import type { FormState, SchemaValidateFn } from '@pyreon/form'
import { useForm as _useForm } from '@pyreon/form'
import { _isOnPage } from '@pyreon/form/internal'
import { createFieldComponent } from './field'
import type { QueryKey } from '@pyreon/query'
import { useMutation as _useMutation, useQuery as _useQuery, useQueryClient } from '@pyreon/query'
import {
  createFetchTransport,
  createHttp,
  pathPartEnd,
  type RequestOptions,
} from '@pyreon/http'
import { batch, registerReset, signal, type Signal } from '@pyreon/reactivity'
import type { ColumnDef, SortingState } from '@pyreon/table'
import { useTable as _useTable } from '@pyreon/table'
import { createTableComponent } from './table-render'
import { isStandardSchema, standardSchemaToValidator, zodSchema } from '@pyreon/validation'
import { defaultInitialValues, extractFields } from './schema'
import { type FeatureTableFeatures, featureTableFeatures } from './table-features'
import type {
  Feature,
  FeatureConfig,
  FeatureErrorResponse,
  FeatureFormOptions,
  FeatureFormState,
  FeatureTableOptions,
  ListOptions,
  ListParams,
} from './types'

/**
 * A sign-out empties an edit form that stays on the page, so it does not hold
 * the record any more: refused like one that could not be loaded.
 */
function forgetRecord<T>(
  name: string,
  form: { disabled: Signal<boolean> },
  record: { pending: Signal<boolean>; error: Signal<unknown>; data: Signal<T | undefined> },
): void {
  batch(() => {
    record.pending.set(false)
    record.data.set(undefined)
    record.error.set(
      new Error(`[Pyreon] ${name}.useForm: signed out, so the record is gone from the form. Render it inside <UserScope>: it loads again.`),
    )
    form.disabled.set(true)
  })
}

// ─── Fetch wrapper ────────────────────────────────────────────────────────────

/**
 * The REST layer, on `@pyreon/http`.
 *
 * ## Why this migrated
 *
 * The hand-rolled version took no `AbortSignal`, and every read hook called
 * it as `queryFn: () => http.getById(api, id)`. TanStack always passes
 * `{ signal }` and aborts it on unmount or supersede, so dropping it meant
 * cancellation was silently dead for EVERY feature-driven query since the
 * package shipped: an unmounted component kept fetching, and a retyped
 * search raced its own stale responses into the cache.
 *
 * Routing through the client also fixes un-encoded path interpolation
 * (`${url}/${id}` let an id containing "/" escape its segment) and gives
 * the requests a deadline, which raw `fetch` has none of.
 *
 * ## What is deliberately UNCHANGED
 *
 * The thrown error shape is feature's public contract — `message` from the
 * body when present else `<METHOD> <url> failed: <status>`, plus `status`,
 * plus `errors` ONLY when the body carries them. `@pyreon/http`'s own
 * `HttpError` has a different message and no `errors`, so the client runs
 * with `throwHttpErrors: false` and the existing extraction is preserved
 * verbatim. Migrating the transport must not silently re-shape what
 * consumers catch.
 */
/** A write's query keys, resolved once when it starts (see `writeKeys`). */
interface WriteKeys {
  root: QueryKey
  item: QueryKey
}

/** The parts of `FeatureConfig` the REST layer reads. */
type RestOptions<TValues extends object> = Pick<
  FeatureConfig<TValues>,
  'fetcher' | 'updateMethod' | 'mapError' | 'unwrapList'
>

function createFetcher<TValues extends object>(rest: RestOptions<TValues>) {
  const { fetcher: baseFetcher, mapError, unwrapList, updateMethod = 'PUT' } = rest
  const client = createHttp({
    // Feature owns its error contract — see above.
    throwHttpErrors: false,
    // `config.fetcher` stays a plain `typeof fetch` for back-compat.
    ...(baseFetcher ? { transport: createFetchTransport(baseFetcher) } : {}),
  })

  async function request<T>(
    method: FeatureErrorResponse['method'],
    path: string,
    options: RequestOptions & { displayUrl: string },
  ): Promise<T> {
    const { displayUrl: url, ...requestOptions } = options
    const res = await client.request(method, path, requestOptions)
    const { status } = res

    if (!res.ok) {
      // An unreadable body is `undefined`, never an error of its own.
      const body: unknown = await res.raw.json().catch(() => {})
      if (mapError) throw mapError({ status, body, method, url, headers: res.headers })
      const { message, errors } = (body ?? {}) as { message?: unknown; errors?: unknown }
      throw Object.assign(
        new Error(message ? String(message) : `${method} ${url} failed: ${status}`),
        errors ? { status, errors } : { status },
      )
    }

    if (status === 204) return undefined as T

    return res.raw.json() as Promise<T>
  }

  return {
    list<T>(
      url: string,
      params: Record<string, string | number | boolean> | undefined,
      // Required: every caller is a TanStack queryFn, which always has one.
      abortSignal: AbortSignal,
    ): Promise<T[]> {
      const query = params
        ? `?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString()}`
        : ''
      const answer = request<unknown>('GET', url, {
        ...(params ? { query: params } : {}),
        signal: abortSignal,
        displayUrl: `${url}${query}`,
      })

      return (unwrapList ? answer.then(unwrapList) : answer) as Promise<T[]>
    },
    getById<T>(url: string, id: string | number, abortSignal: AbortSignal): Promise<T> {
      return request<T>('GET', itemUrl(url, ':id'), {
        params: { id },
        signal: abortSignal,
        displayUrl: itemUrl(url, String(id)),
      })
    },
    create<T>(url: string, data: unknown): Promise<T> {
      return request<T>('POST', url, { json: data, displayUrl: url })
    },
    update<T>(url: string, id: string | number, data: unknown): Promise<T> {
      return request<T>(updateMethod, itemUrl(url, ':id'), {
        params: { id },
        json: data,
        displayUrl: itemUrl(url, String(id)),
      })
    },
    delete(url: string, id: string | number): Promise<void> {
      return request<void>('DELETE', itemUrl(url, ':id'), {
        params: { id },
        displayUrl: itemUrl(url, String(id)),
      })
    },
  }
}

// ─── Schema validation ────────────────────────────────────────────────────────

function createValidator<TValues extends object>(
  schema: unknown,
  customValidate?: SchemaValidateFn<TValues>,
): SchemaValidateFn<TValues> | undefined {
  if (customValidate) return customValidate

  // Zod (v3/v4): the schema object exposes `safeParseAsync` — route it through
  // @pyreon/validation's typed zod adapter (the original path, kept first so
  // Zod behaviour is byte-identical).
  if (
    schema &&
    typeof schema === 'object' &&
    typeof (schema as Record<string, unknown>).safeParseAsync === 'function'
  ) {
    return zodSchema(schema as Parameters<typeof zodSchema>[0])
      .validator as SchemaValidateFn<TValues>
  }

  // Valibot / ArkType / any other Standard Schema (`~standard`) validator.
  // These carry NO `safeParseAsync`, so the Zod branch above skips them.
  // Without this branch a Valibot/ArkType feature silently received NO form
  // validation despite the documented "Zod / Valibot / ArkType" support — the
  // silent-schema-drop class (see anti-patterns "a whole-form schema error
  // keyed by a path that doesn't match…"). `standardSchemaToValidator`
  // produces the same field-keyed error record the form consumes, mirroring
  // @pyreon/form's own `resolveSchemaValidator`.
  //
  // `isStandardSchema` detects BOTH object-shaped AND callable `~standard`
  // schemas (Valibot / ArkType / Zod v4 / `@pyreon/validate`'s `s`) — ArkType's
  // `type(...)` is a FUNCTION carrying `~standard`. (feature used to duck-type
  // this locally because validation's guard was over-narrow; #2243 fixed the
  // guard to accept callables, so the local workaround is gone.)
  if (isStandardSchema(schema)) {
    return standardSchemaToValidator<TValues>(schema)
  }

  return undefined
}

/** The key that identifies an item: the address of an item ends with it. */
const ID = 'id'

/**
 * The schema of a feature for an item whose id nobody can give. The other rules stay, those over several fields too: a schema
 * asks them only when each key is fine, so an error for the id must not come up in the first place.
 * For an object of Zod only. The others have no method for it: they are asked with a stand-in.
 */
function schemaWithoutId(schema: unknown): unknown {
  type Extend = (shape: object) => unknown
  const zod = (schema ?? {}) as {
    shape?: Record<string, { optional?: () => unknown } | undefined>
    /** Zod 4: `extend` refuses a schema that has rules over several fields. */
    safeExtend?: Extend
    extend?: Extend
  }
  const id = zod.shape?.[ID]
  const extend = zod.safeExtend ?? zod.extend
  if (typeof id?.optional !== 'function' || typeof extend !== 'function') return schema

  return extend.call(schema, { [ID]: id.optional() })
}

/** Errors or values without the key of the item, and without what lies below it. */
function withoutId<TKeyed extends object>(keyed: TKeyed): TKeyed {
  return Object.fromEntries(Object.entries(keyed).filter(([key]) => key !== ID && !key.startsWith(`${ID}.`))) as TKeyed
}

/** Ids that the usual rules accept: a text, a UUID, a number. The schema is asked with them, the server never sees one. */
const STAND_INS = ['', '00000000-0000-4000-8000-000000000000', 1]

/**
 * The validator for an item without an id. A schema asks its rules over several fields only when each field is fine, so an
 * answer that is about the id alone does not count: the schema is asked again, with an id that it may accept.
 */
function createValidatorWithoutId<TValues extends object>(
  schema: unknown,
  customValidate?: SchemaValidateFn<TValues>,
): SchemaValidateFn<TValues> {
  // Made for the first form that has no id: not every feature needs a second schema.
  let validate: SchemaValidateFn<TValues> | undefined

  return async (values) => {
    // The app's own function says everything at once.
    if (customValidate) return withoutId(await customValidate(values))
    validate ??= createValidator<TValues>(schemaWithoutId(schema))
    const given = withoutId(values)
    for (const asked of [given, ...STAND_INS.map((id) => ({ ...given, [ID]: id }))]) {
      const errors = (await validate?.(asked)) ?? {}
      const others = withoutId(errors)
      if (!Object.values(errors).some(Boolean) || Object.values(others).some(Boolean)) return others
    }

    return {}
  }
}

/** No user can give an id that has no field on the page, so a missing one is not asked for and not sent. */
function isIdMissing(form: object, values: { readonly [ID]?: unknown }): boolean {
  return (values[ID] === undefined || values[ID] === '') && !_isOnPage(form, ID)
}

// ─── Resolve page value ───────────────────────────────────────────────────────

function resolvePageValue(page: number | (() => number) | undefined): number | undefined {
  if (page === undefined) return undefined
  if (typeof page === 'function') return page()
  return page
}

/** What `params` is now. Read inside the options of a query, so that the query follows the signals in it. */
function currentParams(options: ListOptions | undefined): ListParams | undefined {
  const params = options?.params

  return typeof params === 'function' ? params() : params
}

// ─── defineFeature ────────────────────────────────────────────────────────────

/**
 * Define a schema-driven feature with auto-generated CRUD hooks.
 *
 * @example
 * ```ts
 * import { defineFeature } from '@pyreon/feature'
 * import { z } from 'zod'
 *
 * const users = defineFeature({
 *   name: 'users',
 *   schema: z.object({
 *     name: z.string().min(2),
 *     email: z.string().email(),
 *     role: z.enum(['admin', 'editor', 'viewer']),
 *   }),
 *   api: '/api/users',
 * })
 * ```
 */
export function defineFeature<TValues extends object>(
  config: FeatureConfig<TValues>,
): Feature<TValues> {
  const { name, schema, api } = config
  const http = createFetcher<TValues>(config)

  // Introspect schema fields
  const fields = extractFields(schema)
  const initialValues = {
    ...defaultInitialValues(fields),
    // The server makes the id of an item, so a form starts without one, unless the schema or the app names it.
    ...(fields.some((f) => f.name === ID && !('defaultValue' in f)) && { [ID]: undefined }),
    ...config.initialValues,
  }

  const validate = createValidator<TValues>(schema, config.validate)
  const validateWithoutId = createValidatorWithoutId<TValues>(schema, config.validate)
  const dateFields = new Set(fields.filter((f) => f.type === 'date').map((f) => f.name))

  // Field introspection (`extractFields`) only understands Zod's shape. A real
  // NON-Zod Standard Schema validator (Valibot, ArkType, …) yields ZERO fields,
  // so the auto-derived form registers no fields and the first `setFieldValue`
  // throws a confusing "[Pyreon] Field … does not exist". Validation and
  // the query hooks are schema-agnostic and still work — but the user must
  // supply `initialValues` (for useForm) + `columns` (for useTable) explicitly.
  // Warn ONCE (per defineFeature call) with the actionable fix instead of
  // leaving the downstream error to be traced. Gated on a REAL Standard Schema
  // (never a plain type-only `{ _output }` map) that is NOT Zod, and only when
  // no explicit `initialValues` was given (the case that actually breaks).
  const looksLikeZod =
    schema != null &&
    typeof (schema as unknown as Record<string, unknown>).safeParseAsync === 'function'
  if (
    process.env.NODE_ENV !== 'production' &&
    fields.length === 0 &&
    !config.initialValues &&
    !looksLikeZod &&
    isStandardSchema(schema)
  ) {
    console.warn(
      `[Pyreon] defineFeature("${name}"): schema field introspection only ` +
        `supports Zod, so no fields were derived from this schema. Validation ` +
        `and the query hooks still work, but useForm() will have no fields ` +
        `(setFieldValue throws) and useTable() will have no columns. Pass ` +
        `initialValues (and columns for useTable) explicitly, e.g. ` +
        `defineFeature({ name: "${name}", schema, api, initialValues: { … } }).`,
    )
  }

  // Every key starts `[...keyScope, name]`. The scope is read each time a key
  // is built: inside a query's options function an accessor scope is tracked,
  // so a change re-keys the query.
  const { keyScope = [] } = config
  const featureKey = (...rest: unknown[]): QueryKey => {
    const scope = typeof keyScope === 'function' ? keyScope() : keyScope

    return [...scope, name, ...rest] as QueryKey
  }
  const queryKey = (suffix?: string | number): QueryKey => (suffix !== undefined ? featureKey(suffix) : featureKey())
  // Every write (useCreate, useUpdate, useDelete, a useForm submit) resolves
  // its keys HERE, once, when it starts, and uses only these afterwards: an
  // accessor `keyScope` (the current tenant) may change while the request is
  // in flight, and the optimistic write, the rollback and the invalidation
  // must all touch the scope the write started in. `root` is the feature's
  // root; invalidation matches by prefix, so it refetches the list, the
  // search and every item.
  const writeKeys = (id?: string | number): WriteKeys => {
    const root = featureKey()

    return { root, item: id === undefined ? root : [...root, id] }
  }

  return {
    name,
    api,
    schema,
    fields,
    queryKey,

    // ─── Table renderer ──────────────────────────────────────────────

    Table: createTableComponent<TValues>(),

    // ─── Queries ────────────────────────────────────────────────────

    useList(options?: ListOptions) {
      return _useQuery(() => {
        const pageValue = resolvePageValue(options?.page)
        const pageSize = options?.pageSize ?? 20

        const params: ListParams = { ...currentParams(options) }

        if (pageValue !== undefined) {
          params.page = pageValue
          params.pageSize = pageSize
        }

        return {
          queryKey: featureKey('list', params),
          // `{ signal }` is TanStack's per-fetch AbortSignal. Forwarding it
          // is what makes cancellation work at all; dropping it (as this
          // did until now) leaves an unmounted component fetching.
          queryFn: ({ signal: abortSignal }) =>
            http.list<TValues>(
              api,
              Object.keys(params).length > 0 ? params : undefined,
              abortSignal,
            ),
          ...(options?.staleTime != null ? { staleTime: options.staleTime } : {}),
          ...(options?.enabled != null ? { enabled: options.enabled } : {}),
        }
      })
    },

    useById(id) {
      // The id is read INSIDE the options function, so an accessor id
      // (`() => props.id`) re-keys the query when it changes. A static id was
      // the only form before: the options closure captured it once, and a
      // route param change kept showing the first record.
      return _useQuery(() => {
        const current = typeof id === 'function' ? id() : id
        return {
          queryKey: featureKey(current),
          queryFn: ({ signal: abortSignal }) =>
            http.getById<TValues>(api, current as string | number, abortSignal),
          enabled: current !== undefined && current !== null,
        }
      })
    },

    useSearch(searchTerm, options?: ListOptions) {
      return _useQuery(() => {
        const term = searchTerm()
        const params = currentParams(options)

        return {
          // The params are part of the answer, so they are part of its key.
          queryKey: params ? featureKey('search', term, params) : featureKey('search', term),
          queryFn: ({ signal: abortSignal }) => http.list<TValues>(api, { ...params, q: term }, abortSignal),
          enabled: term.length > 0,
          ...(options?.staleTime != null ? { staleTime: options.staleTime } : {}),
        }
      })
    },

    // ─── Mutations ──────────────────────────────────────────────────

    useCreate() {
      const client = useQueryClient()
      return _useMutation<TValues, unknown, Partial<TValues>, WriteKeys>({
        mutationFn: (data: Partial<TValues>) => http.create<TValues>(api, data),
        onMutate: () => writeKeys(),
        onSuccess: (_data, _variables, keys) => {
          client.invalidateQueries({ queryKey: keys.root })
        },
      }) as ReturnType<Feature<TValues>['useCreate']>
    },

    useUpdate() {
      type TVariables = { id: string | number; data: Partial<TValues> }
      const client = useQueryClient()
      // The keys travel in the mutation's context (see `writeKeys`).
      return _useMutation<TValues, unknown, TVariables, { previous?: unknown; keys: WriteKeys }>({
        mutationFn: ({ id, data }: TVariables) => http.update<TValues>(api, id, data),
        onMutate: async (variables) => {
          const keys = writeKeys(variables.id)
          const key = keys.item
          await client.cancelQueries({ queryKey: key })
          const previous = client.getQueryData(key)
          client.setQueryData(key, (old: unknown) =>
            old && typeof old === 'object' ? { ...old, ...variables.data } : variables.data,
          )

          return { previous, keys }
        },
        onError: (_err, _variables, context) => {
          /* v8 ignore next — context is undefined only when onMutate itself threw,
             i.e. before the optimistic write; there is nothing to undo then. */
          if (!context) return
          if (context.previous !== undefined) {
            client.setQueryData(context.keys.item, context.previous)
          } else {
            // Nothing was cached before the optimistic write, so there is no
            // snapshot to restore — the optimistic PARTIAL object (just the
            // changed fields) must go, or every `useById(id)` reader sees a
            // half-record that the server rejected.
            client.removeQueries({ queryKey: context.keys.item, exact: true })
          }
        },
        onSuccess: (_data, _variables, context) => {
          client.invalidateQueries({ queryKey: context.keys.root })
        },
      }) as ReturnType<Feature<TValues>['useUpdate']>
    },

    useDelete() {
      const client = useQueryClient()
      return _useMutation<void, unknown, string | number, WriteKeys>({
        mutationFn: (id: string | number) => http.delete(api, id),
        onMutate: () => writeKeys(),
        onSuccess: (_data, _id, keys) => {
          client.invalidateQueries({ queryKey: keys.root })
        },
      }) as ReturnType<Feature<TValues>['useDelete']>
    },

    // ─── Field (schema-driven per-field renderer) ───────────────────

    Field: createFieldComponent<TValues>(fields),

    // ─── Form ───────────────────────────────────────────────────────

    useForm(options?: FeatureFormOptions<TValues>) {
      const mode = options?.mode ?? 'create'
      const client = useQueryClient()
      const isEdit = mode === 'edit' && options?.id !== undefined
      const mergedInitial = { ...initialValues, ...options?.initialValues } as TValues
      const record = {
        pending: signal(isEdit),
        error: signal<unknown>(undefined),
        data: signal<TValues | undefined>(undefined),
      }

      const form: FormState<TValues> = _useForm<TValues>({
        initialValues: mergedInitial,
        ...(validate && { schema: (values: TValues) => (isIdMissing(form, values) ? validateWithoutId : validate)(values) }),
        validateOn: options?.validateOn ?? 'blur',
        onSubmit: async (submitted) => {
          // Never write a form that does not hold the record. Pre-fix a failed
          // edit-mode load left the form enabled with its BLANK defaults, and
          // submitting PUT those blanks over the real record (data loss). The
          // same holds while the load is still in flight.
          if (record.pending.peek()) {
            throw new Error(
              `[Pyreon] ${name}.useForm: the record is still loading — submit refused so the ` +
                `defaults are not written over it.`,
            )
          }
          if (record.error.peek() !== undefined) {
            throw new Error(
              `[Pyreon] ${name}.useForm: the record could not be loaded — submit refused so ` +
                `blank values are not written over it. See form.record.error().`,
            )
          }
          const keys = writeKeys()
          const values = isIdMissing(form, submitted) ? withoutId(submitted) : submitted
          try {
            let result: unknown
            if (mode === 'edit' && options?.id !== undefined) {
              result = await http.update<TValues>(api, options.id, values)
              // Invalidate the list AND the per-id query — mirrors
              // useUpdate()'s mutation behaviour so any list/detail
              // view auto-refetches after the form's submit succeeds.
              // The feature root matches the item's key by prefix too.
              client.invalidateQueries({ queryKey: keys.root })
            } else {
              result = await http.create<TValues>(api, values)
              // Invalidate the list query — without this, the list view
              // doesn't refetch after the form creates a new item and
              // the UI silently doesn't show the new entry until reload.
              // Mirrors useCreate()'s mutation onSuccess behaviour so
              // feature.useForm has parity with feature.useCreate.
              client.invalidateQueries({ queryKey: keys.root })
            }
            options?.onSuccess?.(result)
          } catch (err) {
            options?.onError?.(err)
            throw err
          }
        },
      })

      // Auto-fetch in edit mode. The getById promise resolves
      // asynchronously, so the component can unmount before it settles
      // (route nav away, list re-render). Without a guard, the late
      // .then would call setFieldValue / pending.set on a form
      // whose scope is gone — the stale-promise class (see
      // .agents/rules/anti-patterns.md "Memory Leak Classes" → F, and
      // the storage/charts/createResource precedents). onUnmount fires
      // on the owning component's disposal; the cancelled flag skips
      // both settle branches after unmount.
      if (isEdit) {
        const id = options.id as string | number
        let cancelled = false
        onUnmount(() => {
          cancelled = true
        })
        onMount(() =>
          registerReset(() => {
            cancelled = true
            forgetRecord(name, form, record)
          }),
        )
        // `pending` keeps `<Submit>` disabled during the load (the
        // pre-existing contract); `record.pending` names what is actually happening.
        form.pending.set(true)
        // Through the query cache under the SAME key `useById(id)` uses, so a
        // detail view and its edit form share one fetch (in-flight dedup) and
        // one cache entry. `fetchQuery` does not retry by default, so a failed
        // load surfaces promptly instead of after three silent retries.
        client
          .fetchQuery({
            queryKey: featureKey(id),
            queryFn: ({ signal: abortSignal }) => http.getById<TValues>(api, id, abortSignal),
          })
          .then(
            (data) => {
              if (cancelled) return
              // Only REGISTERED form fields: a real backend returns server-only
              // keys (`id`, `createdAt`, relations) that are not schema fields.
              const loaded: Record<string, unknown> = {}
              // (`fetchQuery` rejects an undefined result, so `data` is set.)
              for (const key of Object.keys(data as object)) {
                if (!(key in mergedInitial)) continue
                let value = (data as Record<string, unknown>)[key]
                // JSON has no Date: a `z.date()` field arrives as an ISO string
                // the schema would reject on the first submit.
                if (typeof value === 'string' && dateFields.has(key)) {
                  const d = new Date(value)
                  if (!Number.isNaN(d.getTime())) value = d
                }
                loaded[key] = value
              }
              batch(() => {
                // RE-BASE, not setFieldValue: the loaded record is the new
                // baseline. setFieldValue marked every field DIRTY (so "unsaved
                // changes" fired on an untouched form) and, in change mode,
                // validated every field before the user did anything.
                form.setInitialValues(loaded as Partial<TValues>)
                record.data.set(data)
                record.pending.set(false)
                form.pending.set(false)
              })
            },
            (err: unknown) => {
              if (cancelled) return
              batch(() => {
                record.pending.set(false)
                record.error.set(err)
                form.error.set(err)
                // Keep the form disabled: it holds blank defaults, not the
                // record. The submit guard above is the hard stop; this is the
                // visible one (a `<Form disabled>` prop still takes over).
                form.disabled.set(true)
                form.pending.set(false)
              })
              options?.onError?.(err)
            },
          )
      }

      return Object.assign(form, { record }) as FeatureFormState<TValues>
    },

    // ─── Table ──────────────────────────────────────────────────────

    useTable(data: TValues[] | (() => TValues[]), options?: FeatureTableOptions<TValues>) {
      const visibleFields = options?.columns
        ? fields.filter((f) => options.columns!.includes(f.name as keyof TValues & string))
        : fields

      const columns: ColumnDef<FeatureTableFeatures, TValues, unknown>[] = visibleFields.map(
        (field) => ({
          accessorKey: field.name,
          header: field.label,
          ...options?.columnOverrides?.[field.name as keyof TValues & string],
        }),
      )

      const sorting = signal<SortingState>([])
      const globalFilter = signal('')

      // `sorting` and `globalFilter` are CONTROLLED: supplying
      // `onSortingChange` / `onGlobalFilterChange` replaces core's own state
      // updater for that slice, so the table no longer self-updates it — the
      // callback writes the signal, `options()` re-runs (it reads both
      // signals), and `useTable`'s effect pushes the new `state` back in. The
      // round trip is what makes `result.sorting` a real two-way binding
      // rather than a mirror.
      const table = _useTable<FeatureTableFeatures, TValues>(() => ({
        features: featureTableFeatures,
        data: typeof data === 'function' ? data() : data,
        columns,
        // Only pageSize needs a starting value; every other slice starts blank.
        // `initialState` is read once at construction (v9 keeps it out of later
        // option merges), which is correct — pageSize is a static option.
        ...(options?.pageSize
          ? { initialState: { pagination: { pageIndex: 0, pageSize: options.pageSize } } }
          : {}),
        // No pageSize → pagination off. `manualPagination` makes
        // `getPaginatedRowModel()` return the pre-paginated rows, i.e. all of
        // them, which is exactly what omitting the row model did under v8. The
        // feature stays registered so `TFeatures` is one static type (see
        // `table-features.ts`) and the pagination APIs remain available.
        manualPagination: !options?.pageSize,
        state: {
          sorting: sorting(),
          globalFilter: globalFilter(),
        },
        onSortingChange: (updater: unknown) => {
          sorting.set(
            typeof updater === 'function'
              ? (updater as (prev: SortingState) => SortingState)(sorting())
              : (updater as SortingState),
          )
        },
        onGlobalFilterChange: (updater: unknown) => {
          globalFilter.set(
            typeof updater === 'function'
              ? (updater as (prev: string) => string)(globalFilter())
              : (updater as string),
          )
        },
      }))

      return {
        table,
        sorting,
        globalFilter,
        columns: visibleFields,
      }
    },
  }
}

/**
 * `<url>/<segment>` with the segment added at the END OF THE PATH PART — before
 * a `?query` / `#fragment` the feature's `api` URL carries. Appending after the
 * whole string put `/:id` INSIDE the query (`/items?tenant=1/:id`), where
 * `@pyreon/http` reads no placeholder: the request went to the list URL.
 */
function itemUrl(url: string, segment: string): string {
  const end = pathPartEnd(url)

  return `${url.slice(0, end)}/${segment}${url.slice(end)}`
}
