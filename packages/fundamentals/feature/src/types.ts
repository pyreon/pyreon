import type { FormState, SchemaValidateFn } from '@pyreon/form'
import type { QueryKey, UseMutationResult, UseQueryResult } from '@pyreon/query'
import type { Signal } from '@pyreon/reactivity'
import type { ColumnDef, SortingState, Table } from '@pyreon/table'
import type { VNodeChild } from '@pyreon/core'
import type { FieldProps } from './field'
import type { FieldInfo, FieldType } from './schema'
import type { TableProps } from './table-render'
import type { FeatureTableFeatures } from './table-features'

/**
 * Duck-typed schema inference. Matches Zod (`_output`), Valibot, ArkType
 * without importing their types. Allows TypeScript to infer TValues from schema.
 */
export type InferSchemaValues<TSchema> = TSchema extends {
  _output: infer T extends object
}
  ? T // Zod v3/v4: z.ZodType has _output
  : TSchema extends { infer: infer T extends object }
    ? T // ArkType
    : Record<string, unknown>

/**
 * Configuration for defining a feature.
 */
/**
 * A literal field-type map — the schema form that crosses to native.
 *
 * `@pyreon/native-compiler` introspects these values to emit a Codable struct;
 * a runtime schema is not introspected there and warns by name.
 */
export type FieldTypeMap = Record<string, FieldType>

export interface FeatureConfig<TValues extends object> {
  /** Unique feature name — used for store ID and query key namespace. */
  name: string
  /**
   * Validation schema, in either of two forms.
   *
   * - A runtime schema (Zod, Valibot, ArkType). Detected through the Standard
   *   Schema `~standard` entrypoint, so any compliant validator auto-validates;
   *   Zod schemas carry `_output` so `TValues` infers automatically.
   * - A LITERAL field-type map, `{ id: 'string', done: 'boolean' }`. This is the
   *   only form `@pyreon/native-compiler` can introspect, so it is what a
   *   feature written for all three targets declares. It carries no validator,
   *   on either target.
   */
  schema: ({ _output?: TValues } & Record<never, never>) | FieldTypeMap
  /** Custom schema-level validation function. If provided, overrides auto-detection from schema. */
  validate?: SchemaValidateFn<TValues>
  /** API base path (e.g., '/api/users'). */
  api: string
  /** Default initial values for create forms. If not provided, auto-generated from schema field types. */
  initialValues?: Partial<TValues>
  /**
   * Custom fetch function. Defaults to global fetch. An error it throws
   * reaches the caller unchanged and is never retried, unless it is a
   * transport failure (`@pyreon/http`'s `isTransportFailure`: a `TypeError`,
   * a Node network code, `Error('Failed to fetch')`, …), which becomes a
   * `NetworkError` with the original as `cause`. To turn error bodies into
   * app errors, prefer returning the response and using `mapError`.
   */
  fetcher?: typeof fetch
  /**
   * The method `useUpdate()` and an edit-mode `useForm()` submit send to
   * `<api>/<id>`. Default `'PUT'`.
   */
  updateMethod?: 'PUT' | 'PATCH'
  /**
   * Builds the error a non-2xx answer throws, from the status and the parsed
   * body (`undefined` when the body is empty or not JSON). Without it the error
   * is `Error(body.message ?? '<METHOD> <url> failed: <status>')` with `status`,
   * plus `errors` when the body has them.
   *
   * @example
   * mapError: ({ status, body }) => new ApiError(status, (body as ApiBody)?.error?.code)
   */
  mapError?: (response: FeatureErrorResponse) => Error
  /**
   * Reads the records out of a list answer that is not a bare array, for
   * `useList()` and `useSearch()`: `(body) => (body as { items: Item[] }).items`.
   */
  unwrapList?: (body: unknown) => TValues[]
  /**
   * Put in front of every query key the feature reads, writes or invalidates:
   * `[...keyScope, name, …]` (`@pyreon/http`'s client and endpoints call their
   * key namespace `keyScope` too). An accessor is read each time a key is built, so a
   * reactive part (the current tenant) re-keys the feature's queries. It is not
   * sent to the server: add request headers or parameters through `fetcher`.
   * Every write (`useCreate()`, `useUpdate()`, `useDelete()`, a `useForm()`
   * submit) resolves its keys when it starts, so a rollback or invalidation
   * after the scope changed still touches the scope it wrote.
   */
  keyScope?: QueryKey | (() => QueryKey)
}

/** What `FeatureConfig.mapError` receives for a non-2xx answer. */
export interface FeatureErrorResponse {
  readonly status: number
  /** The parsed JSON body, or `undefined` when it is empty or not JSON. */
  readonly body: unknown
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /** The request URL as the default message writes it (path and query). */
  readonly url: string
  readonly headers: Headers
}

/** Query parameters of a list request. */
export type ListParams = Record<string, string | number | boolean>

/**
 * Query options for useList and useSearch.
 */
export interface ListOptions {
  /** Additional query parameters appended to the URL. A function is read again when a signal in it changes. */
  params?: ListParams | (() => ListParams)
  /** Reactive page number. When provided, `page` and `pageSize` are appended to query params. */
  page?: number | (() => number)
  /** Items per page. Defaults to 20 when `page` is provided. */
  pageSize?: number
  /** Override stale time for this query. */
  staleTime?: number
  /** Enable/disable the query. */
  enabled?: boolean
}

/**
 * The form `feature.useForm()` returns — a `FormState` plus the edit-mode
 * record-load state.
 */
export type FeatureFormState<TValues extends object> = FormState<TValues> & {
  /** The record that edit mode loads. `pending` and `error` of the form itself are about submitting. */
  record: {
    /** `true` while the record is on its way. */
    pending: Signal<boolean>
    /**
     * What the load failed with (else `undefined`). While set, the form stays
     * disabled and submitting is refused — so a blank form can never be PUT
     * over the real record.
     */
    error: Signal<unknown>
    /** The record as the server sent it, or `undefined` until it is there. */
    data: Signal<TValues | undefined>
  }
}

/**
 * Form options for useForm.
 */
export interface FeatureFormOptions<TValues extends object> {
  /** 'create' (default) or 'edit'. Edit mode uses PUT instead of POST. */
  mode?: 'create' | 'edit'
  /** Item ID — required when mode is 'edit'. Used to PUT to api/:id and auto-fetch data. */
  id?: string | number
  /** Override initial values (merged with feature defaults). */
  initialValues?: Partial<TValues>
  /** When to validate: 'blur' (default), 'change', or 'submit'. */
  validateOn?: 'blur' | 'change' | 'submit'
  /** Callback after successful create/update. */
  onSuccess?: (result: unknown) => void
  /** Callback on submit error. */
  onError?: (error: unknown) => void
}

/**
 * Table options for useTable.
 */
export interface FeatureTableOptions<TValues extends object> {
  /** Subset of schema fields to show as columns. If not provided, all fields are shown. */
  columns?: (keyof TValues & string)[]
  /** Options of a column over the ones from the schema: header, cell, sorting, filtering. */
  columnOverrides?: { [K in keyof TValues & string]?: Partial<ColumnDef<FeatureTableFeatures, TValues, TValues[K]>> }
  /**
   * Rows per page. When omitted, pagination is disabled and the row model
   * carries every row.
   */
  pageSize?: number
}

/**
 * Return type of feature.useTable().
 */
export interface FeatureTableResult<TValues extends object> {
  /**
   * The reactive TanStack Table instance.
   *
   * A `Table` DIRECTLY — not a `Computed<Table>`. v9 owns its own reactivity
   * (state slices are atoms bound to Pyreon signals), so reading the table
   * inside any reactive scope subscribes natively; there is no `table()` call.
   */
  table: Table<FeatureTableFeatures, TValues>
  /** Sorting state signal — bind to UI controls. */
  sorting: Signal<SortingState>
  /** Global filter signal — bind to search input. */
  globalFilter: Signal<string>
  /** Column metadata from schema introspection. */
  columns: FieldInfo[]
}

/**
 * The feature object returned by defineFeature().
 */
export interface Feature<TValues extends object> {
  /** Feature name. */
  name: string
  /** API base path. */
  api: string
  /** The schema passed to defineFeature. */
  schema: unknown
  /** Introspected field information from the schema. */
  fields: FieldInfo[]

  /**
   * Render the table `useTable()` computes — thead, tbody, sorting handlers and
   * the sort indicator. Per-COLUMN cell overrides keyed by column id.
   */
  Table: (props: TableProps<TValues>) => VNodeChild

  /**
   * Render one schema field — label, typed control, and error — using the
   * form's own `register`/`labelProps`/`errorProps`. Per-field on purpose: the
   * author keeps their layout and can replace a single field with hand-written
   * markup without abandoning the abstraction.
   */
  Field: (props: FieldProps<TValues>) => VNodeChild

  /** Fetch a paginated/filtered list. */
  useList: (options?: ListOptions) => UseQueryResult<TValues[], unknown>

  /**
   * Fetch a single item by ID. Accepts a static id OR an accessor
   * (`() => props.id` / a signal) — the query re-keys and refetches when it
   * changes, and stays idle while it is `undefined` / `null`.
   */
  useById: (
    id: string | number | (() => string | number | undefined | null),
  ) => UseQueryResult<TValues, unknown>

  /** Search with a term that changes: a signal, or any function that reads one. */
  useSearch: (
    searchTerm: () => string,
    options?: ListOptions,
  ) => UseQueryResult<TValues[], unknown>

  /** Create mutation — POST to api. */
  useCreate: () => UseMutationResult<TValues, unknown, Partial<TValues>>

  /** Update mutation — PUT to api/:id with optimistic updates. */
  useUpdate: () => UseMutationResult<
    TValues,
    unknown,
    { id: string | number; data: Partial<TValues> }
  >

  /** Delete mutation — DELETE to api/:id. */
  useDelete: () => UseMutationResult<void, unknown, string | number>

  /** Create a form pre-wired with schema validation and API submit. In edit mode with an ID, auto-fetches data. */
  useForm: (options?: FeatureFormOptions<TValues>) => FeatureFormState<TValues>

  /** Create a reactive table with columns inferred from schema. */
  useTable: (
    data: TValues[] | (() => TValues[]),
    options?: FeatureTableOptions<TValues>,
  ) => FeatureTableResult<TValues>

  /** Generate namespaced query keys. */
  queryKey: (suffix?: string | number) => QueryKey
}
