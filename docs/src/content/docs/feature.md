---
title: Feature
description: Schema-driven CRUD primitives with auto-generated hooks for lists, mutations, forms, and tables.
---

<ProductPitch id="feature" />

<LiveDemo id="feature" />

`@pyreon/feature` eliminates CRUD boilerplate by deriving an entire feature's data layer from a single schema definition. Define your entity once with `defineFeature`, and get reactive hooks for listing, fetching, searching, creating, updating, and deleting records — all composed from `@pyreon/query` (server state), `@pyreon/form` (forms + validation), and `@pyreon/table` (tables).

<PackageBadge name="@pyreon/feature" href="/docs/feature" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/feature
```

```bash [bun]
bun add @pyreon/feature
```

```bash [pnpm]
pnpm add @pyreon/feature
```

```bash [yarn]
yarn add @pyreon/feature
```

:::

`@pyreon/feature` composes four Pyreon packages under the hood — `@pyreon/query`, `@pyreon/form`, `@pyreon/validation`, and `@pyreon/table`. They are declared as dependencies, so a single install pulls them in. You also need a validation library for your schema (`zod`, `valibot`, or `arktype`).

:::warning
The query hooks (`useList`, `useById`, `useSearch`, `useCreate`, `useUpdate`, `useDelete`, and `useForm` in edit mode) all run on `@pyreon/query`, which requires a `QueryClient` mounted in the component tree. Wrap your app in `<QueryClientProvider client={...}>` or every query hook throws.
:::

## Quick Start

Define a feature with a validation schema and an API base path, then use the auto-generated hooks in your components:

```ts
// @check
import { defineFeature } from '@pyreon/feature'
import { z } from 'zod'

const tasks = defineFeature({
  name: 'tasks',
  schema: z.object({
    title: z.string().min(1),
    status: z.enum(['todo', 'in-progress', 'done']),
    assignee: z.string().optional(),
    dueDate: z.string().optional(),
  }),
  api: '/api/tasks',
})
```

:::note
`schema` is a real validation schema (Zod, Valibot, or ArkType) — **not** a map of string type names. `api` is a **string** (the REST base path), not a config object. Endpoint URLs follow RESTful conventions automatically (see [API Conventions](#api-conventions)).
:::

Use the generated query hook in a component. `useList` returns `@pyreon/query`'s `UseQueryResult` — `data`, `isLoading`, `error`, etc. are all reactive signals you call:

```tsx
function TaskList() {
  const { data, isLoading, error } = tasks.useList()

  return () => (
    <div>
      {isLoading() && <p>Loading tasks…</p>}
      {error() && <p>Error: {error()?.message}</p>}
      <For each={() => data() ?? []} by={(t) => t.id}>
        {(task) => <li>{task.title} — {task.status}</li>}
      </For>
    </div>
  )
}
```

Add a creation form with a single hook. `useForm` returns `@pyreon/form`'s `FormState` directly — `register`, `handleSubmit`, and `isSubmitting` live on it:

```tsx
function CreateTask() {
  const form = tasks.useForm()

  return () => (
    <form onSubmit={form.handleSubmit}>
      <input {...form.register('title')} placeholder="Task title" />
      <button type="submit" disabled={form.isSubmitting()}>Create</button>
    </form>
  )
}
```

<Example file="./examples/feature/definefeature-crud-from-a-schema" title="defineFeature — CRUD from a schema" />

## `defineFeature` Configuration

`defineFeature(config)` accepts a `FeatureConfig` object and returns a `Feature` with the generated hooks and metadata:

```ts
const tasks = defineFeature({
  // Required: unique name — used as the query-key namespace
  name: 'tasks',

  // Required: a validation schema. Validation works for Zod AND any Standard
  // Schema (Valibot / ArkType / modern Zod / `@pyreon/validate`'s `s`).
  // NOTE: field INTROSPECTION (auto form fields, table columns, create-form
  // defaults) is Zod-only — with a Valibot/ArkType schema you must supply
  // `initialValues` + table `columns` explicitly. Zod's `_output` drives
  // TypeScript inference of the entity type.
  schema: z.object({
    title: z.string().min(1),
    status: z.enum(['todo', 'in-progress', 'done']),
  }),

  // Required: REST base path (a STRING, not a config object)
  api: '/api/tasks',

  // Optional: override schema-derived create-form defaults
  initialValues: { status: 'todo' },

  // Optional: custom schema-level validation (overrides auto-detection)
  validate: myValidateFn,

  // Optional: custom fetch implementation (defaults to global fetch)
  fetcher: myAuthedFetch,
})
```

### `FeatureConfig`

| Property        | Type                              | Required | Description                                                                                                |
| --------------- | --------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `name`          | `string`                          | Yes      | Unique feature name. Used as the query-key namespace.                                                      |
| `schema`        | validation schema or field-type map | Yes    | Zod, or any Standard Schema (Valibot / ArkType / `s`) — see [Validators & introspection](#validators-introspection). Zod's `_output` infers the entity type. Alternatively a literal field-type map (`{ id: 'string', done: 'boolean' }`) — no validator, but the only form the native compiler can introspect (see [Multiplatform](#multiplatform)). |
| `api`           | `string`                          | Yes      | REST base path, e.g. `'/api/tasks'`. Endpoint URLs derive from RESTful conventions.                        |
| `initialValues` | `Partial<TValues>`                | No       | Override the schema-derived defaults used to seed `useForm` create-mode.                                   |
| `validate`      | `SchemaValidateFn<TValues>`       | No       | Custom validation function. When provided, replaces auto-detection from the schema.                        |
| `fetcher`       | `typeof fetch`                    | No       | Custom fetch (auth headers, base URL rewriting, mocking). Defaults to global `fetch`. Requests go through an [`@pyreon/http`](/docs/http) client built on it. An error it throws reaches the caller unchanged. |
| `updateMethod`  | `'PUT' \| 'PATCH'`                | No       | The method `useUpdate()` and an edit-mode `useForm()` submit send to `<api>/<id>`. Default `'PUT'`.         |
| `mapError`      | `(response) => Error`             | No       | Builds the error a non-2xx answer throws from `{ status, body, method, url, headers }` (`body` is the parsed JSON, or `undefined`). |
| `unwrapList`    | `(body: unknown) => TValues[]`    | No       | Reads the records out of a list answer that is not a bare array (`{ items: [...] }`), for `useList` and `useSearch`. |
| `keyScope`| `QueryKey \| (() => QueryKey)`    | No       | Put in front of every query key the feature builds: `[...keyScope, name, …]`. An accessor re-keys the queries when it changes (a tenant). |

### Return Value

`defineFeature` returns a `Feature<TValues>` object:

| Property      | Type                                                                | Description                                                |
| ------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| `name`        | `string`                                                            | The feature name passed in.                                |
| `api`         | `string`                                                            | The API base path passed in.                               |
| `schema`      | `unknown`                                                           | The original schema (untyped — passed through verbatim).   |
| `fields`      | `FieldInfo[]`                                                       | Schema fields introspected at definition time.             |
| `queryKey`    | `(suffix?: string \| number) => QueryKey`                           | Namespaced query-key factory: `['tasks']` / `['tasks', 5]`. |
| `useList`     | `(opts?: ListOptions) => UseQueryResult<TValues[]>`                 | Fetch a list (optionally paginated / filtered).            |
| `useById`     | `(id: string \| number \| (() => string \| number \| null \| undefined)) => UseQueryResult<TValues>` | Fetch one entity by ID. An accessor re-keys and refetches when it changes, and stays idle while nullish. |
| `useSearch`   | `(term: Signal<string>, opts?: ListOptions) => UseQueryResult<TValues[]>` | Reactive search keyed on a signal.                  |
| `useCreate`   | `() => UseMutationResult<TValues, unknown, Partial<TValues>>`       | Create mutation (`POST`).                                  |
| `useUpdate`   | `() => UseMutationResult<TValues, unknown, { id; data }>`           | Update mutation (`PUT`) with optimistic cache updates.     |
| `useDelete`   | `() => UseMutationResult<void, unknown, string \| number>`          | Delete mutation (`DELETE`).                                |
| `useForm`     | `(opts?: FeatureFormOptions) => FeatureFormState<TValues>`          | Form with create / edit modes + schema validation. Adds `isLoading` / `loadError` to `FormState`. |
| `useTable`    | `(data, opts?: FeatureTableOptions) => FeatureTableResult<TValues>` | Table with schema-inferred columns.                        |
| `Table`       | `(props: TableProps<TValues>) => VNodeChild`                        | Renders a `useTable()` result: `<feature.Table of={table} sortable? cell? empty? class? />`. `cell` overrides cells per column id with `({ value, row }) => VNodeChild`. |
| `Field`       | `(props: FieldProps<TValues>) => VNodeChild`                        | Renders one schema field (label, typed control, error) from the form: `<feature.Field form={form} name="title" />`; `label` / `type` / `options` / `placeholder` / `class` / `inputClass` override the derived values. |

### Validators & introspection

`defineFeature` uses the schema for **two independent jobs**, and they have different validator coverage:

| Job | What it powers | Validator support |
| --- | --- | --- |
| **Validation** | `useForm` submit/blur validation | **Zod AND any Standard Schema** — Valibot, ArkType (its callable schema included), modern Zod, `@pyreon/validate`'s `s`. A raw schema is routed through `standardSchemaToValidator`; errors land on the right field. |
| **Field introspection** | `feature.fields`, auto create-form `initialValues`, auto `useTable` columns | **Zod only.** `extractFields` reads Zod's `_def.shape` / `_zod.def.shape`. There is no cross-library shape-introspection standard, so a Valibot / ArkType schema yields **no** fields. |

The query hooks (`useList`, `useById`, `useSearch`, `useCreate`, `useUpdate`, `useDelete`) are **schema-agnostic** — they only touch `api` and the row type, so every validator works with them.

:::note
**Using Valibot / ArkType?** Validation works out of the box, but because field introspection is Zod-only you must supply what would otherwise be derived:

```ts
const users = defineFeature({
  name: 'users',
  schema: v.object({ name: v.pipe(v.string(), v.minLength(2)), email: v.pipe(v.string(), v.email()) }),
  api: '/api/users',
  initialValues: { name: '', email: '' }, // required — useForm() has no auto fields
})

users.useForm()      // validates via Valibot; fields come from initialValues
users.useList()      // works — schema-agnostic
```

Because `useTable` derives its columns from Zod introspection, a non-Zod-schema table has no auto columns — build it with `@pyreon/table`'s `useTable` directly (declaring your own `tableFeatures({ … })` set and passing an explicit `ColumnDef<typeof features, T>[]`).

`defineFeature` emits a one-time dev warning if a non-Zod schema yields no fields and no `initialValues` was provided, so the confusing downstream `Field … does not exist` error never surprises you.
:::

## API Conventions

`api` is a base path. Each hook derives its endpoint URL from RESTful conventions:

| Hook        | Method   | URL              |
| ----------- | -------- | ---------------- |
| `useList`   | `GET`    | `/api/tasks`     |
| `useById`   | `GET`    | `/api/tasks/:id` |
| `useSearch` | `GET`    | `/api/tasks?q=…` |
| `useCreate` | `POST`   | `/api/tasks`     |
| `useUpdate` | `PUT`    | `/api/tasks/:id` |
| `useDelete` | `DELETE` | `/api/tasks/:id` |

`useForm` submits via `POST /api/tasks` in create mode and `PUT /api/tasks/:id` in edit mode. Responses are parsed as JSON; a `204 No Content` resolves to `undefined`. A non-2xx response throws an `Error` carrying `status` and (when the body has an `errors` field) an `errors` property.

The built-in fetcher sends `Content-Type: application/json` and JSON-stringifies the body for `POST` / `PUT`. To add auth headers or rewrite URLs, pass a custom `fetcher`:

```ts
const tasks = defineFeature({
  name: 'tasks',
  schema: taskSchema,
  api: '/api/tasks',
  fetcher: (url, init) =>
    fetch(url, {
      ...init,
      headers: { ...init?.headers, Authorization: `Bearer ${getToken()}` },
    }),
})
```

### Adapting an existing REST API

Four optional settings cover an API that does not follow the conventions above exactly:

```ts
const items = defineFeature({
  name: 'items',
  schema: itemSchema,
  api: '/v1/items',
  fetcher: tenantFetch, // adds the tenant header
  updateMethod: 'PATCH',
  // `{ error: { code } }` bodies become typed errors.
  mapError: ({ status, body }) => new ApiError(status, (body as ApiBody | undefined)?.error?.code),
  // `{ items: [...], total }` list answers.
  unwrapList: (body) => (body as { items: Item[] }).items,
  // Keys become ['tenant', id, 'items', …]: switching tenant re-keys every query.
  keyScope: () => ['tenant', currentTenant()],
})
```

An error your `fetcher` throws reaches the caller as it is and is never retried, unless it is a transport failure: a `TypeError` whose constructor is exactly `TypeError` (what `fetch` rejects with), an error named `FetchError` or `NetworkError`, a Node network `code` (`ECONNRESET`, `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `EAI_AGAIN`, `EPIPE`, `UND_ERR_*`), a `DOMException` named `NetworkError` or `TimeoutError`, a plain `Error` whose message is a platform transport message (case-insensitive: "network connection lost", "fetch failed", "failed to fetch", "load failed", "NetworkError…", "socket hang up", "terminated"), `status: 0`, or a thrown non-object. That one becomes `@pyreon/http`'s `NetworkError`, with your error as `cause`. The rule never reads other own properties, so it decides the same on every engine. To decide yourself, return the response and build the error in `mapError` (it is never treated as a transport failure), or throw `new NetworkError(cause)` for one that is. `unwrapList` keeps only the records: read envelope fields such as a total count through your own query if you need them. `keyScope` (the same name `@pyreon/http` uses for its key namespace) scopes and invalidates the feature's cache; every write (`useCreate()`, `useUpdate()`, `useDelete()`, a `useForm()` submit) resolves its keys when it starts, so an optimistic rollback or an invalidation touches the scope it started in even if the scope changed while the request was in flight. It is not sent to the server; add tenant headers or parameters in `fetcher`.

## Query Hooks

### `useList`

Fetches a list of entities. Returns `@pyreon/query`'s [`UseQueryResult`](/docs/query) — every field is a reactive signal you call:

```tsx
function TaskList() {
  const { data, isLoading, isError, error, refetch } = tasks.useList()

  return () => (
    <div>
      {isLoading() && <p>Loading…</p>}
      {isError() && <p>Error: {error()?.message}</p>}
      <ul>
        <For each={() => data() ?? []} by={(t) => t.id}>
          {(task) => <li>{task.title}</li>}
        </For>
      </ul>
      <button onClick={() => refetch()}>Reload</button>
    </div>
  )
}
```

`UseQueryResult` exposes `result`, `data`, `error`, `status`, `isPending`, `isLoading`, `isFetching`, `isError`, `isSuccess`, and `refetch()`.

#### `ListOptions`

`useList` (and `useSearch`) accept a `ListOptions` object:

| Option      | Type                                              | Description                                                                       |
| ----------- | ------------------------------------------------- | --------------------------------------------------------------------------------- |
| `params`    | `Record<string, string \| number \| boolean>`     | Extra query params appended to the URL.                                           |
| `page`      | `number \| Signal<number>`                        | Page number. When set, `page` + `pageSize` are appended to the query params.      |
| `pageSize`  | `number`                                          | Items per page. Defaults to `20` when `page` is provided.                         |
| `staleTime` | `number`                                          | Override the query's stale time.                                                  |
| `enabled`   | `boolean`                                         | Enable / disable the query.                                                       |

:::note
Pagination is **server-driven**. `useList` appends `page` and `pageSize` to the request URL and returns whatever the server sends as `data()` — there are no client-side `nextPage()` / `totalPages()` helpers. Pass a `Signal<number>` as `page` to refetch reactively when the page changes; the query key includes the params, so changing the page automatically refetches.
:::

```tsx
function PaginatedTasks() {
  const page = signal(1)
  const { data, isFetching } = tasks.useList({ page, pageSize: 25 })

  return () => (
    <div>
      <For each={() => data() ?? []} by={(t) => t.id}>
        {(task) => <li>{task.title}</li>}
      </For>
      <button onClick={() => page.update((p) => Math.max(1, p - 1))} disabled={page() <= 1}>
        Previous
      </button>
      <span>Page {page()}{isFetching() && ' …'}</span>
      <button onClick={() => page.update((p) => p + 1)}>Next</button>
    </div>
  )
}
```

Filter by passing `params`:

```tsx
const { data } = tasks.useList({ params: { status: 'todo', sort: 'dueDate' } })
// → GET /api/tasks?status=todo&sort=dueDate
```

### `useById`

Fetches a single entity by ID. The query is disabled when the id is `null` / `undefined`:

```tsx
function TaskDetail(props: { id: string }) {
  const { data, isLoading, error } = tasks.useById(props.id)

  return () => (
    <div>
      {isLoading() ? (
        <p>Loading…</p>
      ) : error() ? (
        <p>Error: {error()?.message}</p>
      ) : (
        <div>
          <h2>{data()?.title}</h2>
          <p>Status: {data()?.status}</p>
        </div>
      )}
    </div>
  )
}
```

:::warning
Pass an accessor (`tasks.useById(() => props.id)`, or a signal) when the id can change: the query re-keys and refetches when it does, and stays idle while it is `null` / `undefined`. A plain `string | number` is read once.
:::

### `useSearch`

Reactive search keyed on a `Signal<string>`. The query is disabled while the term is empty, and the term is sent as the `q` query param:

```tsx
function TaskSearch() {
  const term = signal('')
  const { data, isFetching } = tasks.useSearch(term)

  return () => (
    <div>
      <input value={term()} onInput={(e) => term.set(e.currentTarget.value)} placeholder="Search…" />
      {isFetching() && <p>Searching…</p>}
      <For each={() => data() ?? []} by={(t) => t.id}>
        {(task) => <li>{task.title}</li>}
      </For>
    </div>
  )
}
```

`useSearch` reads the signal inside the query key, so every keystroke that mutates `term` refetches. It accepts a second `ListOptions` argument for extra `params` / `staleTime`.

:::tip
To debounce, derive a debounced signal with `useDebouncedValue` from `@pyreon/hooks` and pass it to `useSearch` — keep the input bound to the raw signal and feed the debounced one to the hook.
:::

## Mutations

The three mutation hooks return `@pyreon/query`'s [`UseMutationResult`](/docs/query): `mutate` (fire-and-forget), `mutateAsync` (promise), `isPending`, `isSuccess`, `isError`, `error`, `data`, and `reset`.

### `useCreate`

`POST`s to the API. On success it invalidates the list query so any `useList` / `useSearch` view refetches:

```tsx
function CreateButton() {
  const { mutate, isPending, error } = tasks.useCreate()

  return () => (
    <div>
      <button
        disabled={isPending()}
        onClick={() => mutate({ title: 'New task', status: 'todo' })}
      >
        {isPending() ? 'Creating…' : 'Create'}
      </button>
      {error() && <p>Failed: {error()?.message}</p>}
    </div>
  )
}
```

For try/catch, use `mutateAsync`:

```ts
const { mutateAsync } = tasks.useCreate()
try {
  const created = await mutateAsync({ title: 'New task', status: 'todo' })
} catch (err) {
  // handle failure
}
```

### `useUpdate`

`PUT`s to `/:id` with **optimistic cache updates**. The mutation variable is `{ id, data }`:

```tsx
function ToggleStatus(props: { task: Task }) {
  const { mutate } = tasks.useUpdate()

  const toggle = () =>
    mutate({
      id: props.task.id,
      data: { status: props.task.status === 'done' ? 'todo' : 'done' },
    })

  return () => <button onClick={toggle}>Toggle</button>
}
```

#### How the optimistic update works

Optimism is built in — there is no opt-out flag. On `mutate({ id, data })`:

1. `onMutate` cancels any in-flight `useById(id)` query and snapshots the current cached entity.
2. The cached entity at `[name, id]` is merged with `data` immediately, so the UI updates before the server responds.
3. If the request **fails**, `onError` restores the snapshot — the optimistic change is rolled back.
4. On **success**, both the list query and the `[name, id]` query are invalidated, so they refetch the server's authoritative value (including any server-computed fields).

### `useDelete`

`DELETE`s `/:id`. The mutation variable is the id directly. Invalidates the list on success:

```tsx
function DeleteButton(props: { id: string }) {
  const { mutate, isPending } = tasks.useDelete()
  return () => (
    <button disabled={isPending()} onClick={() => mutate(props.id)}>
      Delete
    </button>
  )
}
```

## Forms

`useForm` returns `@pyreon/form`'s [`FormState`](/docs/form) directly, pre-wired with schema validation (via `@pyreon/validation`), schema-derived initial values, and an API-submitting `onSubmit`. Spread `form.register(field)` onto inputs and bind `form.handleSubmit` to the `<form>`.

### Create mode (default)

```tsx
function CreateTask() {
  const form = tasks.useForm()

  return () => (
    <form onSubmit={form.handleSubmit}>
      <input {...form.register('title')} placeholder="Title" />

      <select {...form.register('status')}>
        <option value="todo">To Do</option>
        <option value="in-progress">In Progress</option>
        <option value="done">Done</option>
      </select>

      <span {...form.errorProps('title')}>{form.errors().title?.message}</span>

      <button type="submit" disabled={form.isSubmitting()}>Create</button>
    </form>
  )
}
```

On submit, create mode `POST`s the values to the API and invalidates the list query so a `useList` view shows the new item without a manual reload.

### Edit mode

Pass `mode: 'edit'` and an `id`. The form auto-fetches the entity by id (toggling `isSubmitting` while loading), populates the fields, and `PUT`s on submit:

```tsx
function EditTask(props: { id: string }) {
  const form = tasks.useForm({ mode: 'edit', id: props.id })

  return () => {
    if (form.isSubmitting()) return <p>Loading…</p>
    return (
      <form onSubmit={form.handleSubmit}>
        <input {...form.register('title')} />
        <select {...form.register('status')}>
          <option value="todo">To Do</option>
          <option value="in-progress">In Progress</option>
          <option value="done">Done</option>
        </select>
        <button type="submit">Save</button>
      </form>
    )
  }
}
```

:::note
In edit mode `form.isLoading()` is `true` while the record is fetched (and `isSubmitting` is also held `true`, so `<Submit>` stays disabled). If the load fails, `form.loadError()` holds the error and submitting is refused, so a blank form is never `PUT` over the real record.
:::

The auto-fetch is unmount-safe: if the component unmounts before the `getById` promise settles (route nav, list re-render), the late resolution is dropped — no write to a disposed form.

### `FeatureFormOptions`

| Option          | Type                                | Description                                                              |
| --------------- | ----------------------------------- | ------------------------------------------------------------------------ |
| `mode`          | `'create' \| 'edit'`                | `'create'` (default) `POST`s; `'edit'` auto-fetches by `id` and `PUT`s.  |
| `id`            | `string \| number`                  | Required in edit mode — drives the auto-fetch and the `PUT /:id` URL.    |
| `initialValues` | `Partial<TValues>`                  | Merged on top of the schema-derived + feature-level defaults.            |
| `validateOn`    | `'blur' \| 'change' \| 'submit'`    | When to validate. Defaults to `'blur'`.                                  |
| `onSuccess`     | `(result: unknown) => void`         | Called after a successful create / update.                              |
| `onError`       | `(error: unknown) => void`          | Called when the submit throws (the error is re-thrown after).            |

### Create vs Edit

| Behavior          | `mode: 'create'`          | `mode: 'edit'`                          |
| ----------------- | ------------------------- | --------------------------------------- |
| Initial values    | Schema defaults + config  | Auto-fetched via `GET /:id`             |
| Submit method     | `POST /api/…`             | `PUT /api/…/:id`                        |
| Auto-fetch        | No                        | Yes (uses the built-in fetcher)         |
| Loading signal    | `isSubmitting` → `false`  | `isSubmitting` → `true` until fetched   |
| Invalidates       | list query                | list query + `[name, id]` query         |

## Tables

`useTable(data, options?)` infers columns from the schema and returns a configured `@pyreon/table` instance plus reactive sorting / filtering signals. **The data is the first argument** — an array or an accessor; the table does not fetch on its own. Pair it with `useList`:

```tsx
import { flexRender, flexRenderCell } from '@pyreon/table'

function TaskTable() {
  const { data } = tasks.useList()
  const { table, sorting, globalFilter } = tasks.useTable(() => data() ?? [], {
    columns: ['title', 'status', 'assignee'],
  })

  return () => (
    <div>
      <input
        value={globalFilter()}
        onInput={(e) => globalFilter.set(e.currentTarget.value)}
        placeholder="Filter…"
      />
      <table>
        <thead>
          <For each={() => table.getHeaderGroups()} by={(g) => g.id}>
            {(headerGroup) => (
              <tr>
                <For each={() => headerGroup.headers} by={(h) => h.id}>
                  {(header) => (
                    <th onClick={header.column.getToggleSortingHandler()}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  )}
                </For>
              </tr>
            )}
          </For>
        </thead>
        <tbody>
          <For each={() => table.getRowModel().rows} by={(r) => r.id}>
            {(row) => (
              <tr>
                {/* `getAllCells()` — the feature table does not register
                    `columnVisibilityFeature`, so `getVisibleCells()` is absent.
                    `flexRenderCell` in an accessor keeps cells fine-grained. */}
                <For each={() => row.getAllCells()} by={(c) => c.id}>
                  {(cell) => <td>{() => flexRenderCell(table, row.id, cell.column.id)}</td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  )
}
```

`table` is a `Table<FeatureTableFeatures, TValues>` — the TanStack Table **instance**, not a
`Computed`, so there is no `table()` call. Its state lives in Pyreon signals, so reading it
inside a reactive scope (`each={() => table.getRowModel().rows}`) subscribes; a bare read
outside one captures a snapshot.

Every feature table is built with one static feature set, `featureTableFeatures` — sorting,
column filtering, global filtering, and pagination, plus their row models and the `sortFns` /
`filterFns` registries. TanStack Table v9 makes the feature set a compile-time type
parameter, so it cannot vary per call; `pageSize` therefore controls pagination *behaviour*
(omitting it passes `manualPagination: true`, so the row model carries every row) rather than
registration. Column visibility, ordering, pinning, sizing, grouping, expanding, faceting,
and row selection are **not** registered — a table needing those (or a minimal bundle) should
be built with `@pyreon/table`'s `useTable` directly.

Use `FeatureTableFeatures` when you need to name the type outside the hook — e.g.
`Table<FeatureTableFeatures, Task>` or `ColumnDef<FeatureTableFeatures, Task>` for a
`columnOverrides` entry.

### `FeatureTableOptions`

| Option            | Type                                                       | Description                                                                 |
| ----------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| `columns`         | `(keyof TValues & string)[]`                               | Subset of schema fields to show. Omit to show all fields.                   |
| `columnOverrides` | `Partial<Record<keyof TValues & string, Record<string, unknown>>>` | Per-column overrides (custom `header`, `cell` renderer, `size`, etc.). |
| `pageSize`        | `number`                                                   | Enables client-side pagination. Omitted → no pagination row model.          |

```ts
const { table } = tasks.useTable(() => data() ?? [], {
  columns: ['title', 'status'],
  columnOverrides: {
    status: { header: 'State', cell: (info) => <Badge value={info.getValue()} /> },
  },
  pageSize: 20,
})
```

### `FeatureTableResult`

| Property       | Type                                       | Description                                                     |
| -------------- | ------------------------------------------ | --------------------------------------------------------------- |
| `table`        | `Table<FeatureTableFeatures, TValues>`     | The reactive TanStack Table instance — read it, don't call it.   |
| `sorting`      | `Signal<SortingState>`                     | Sorting state. Bind to header click handlers.                   |
| `globalFilter` | `Signal<string>`                           | Global filter term. Bind to a search input.                     |
| `columns`      | `FieldInfo[]`                              | The introspected metadata for the visible columns.               |

`sorting` and `globalFilter` are real two-way bindings, not mirrors: `useTable` supplies
`onSortingChange` / `onGlobalFilterChange`, which under v9 puts those slices in **controlled**
mode (core stops self-updating them). The callback writes the signal, the options function
re-reads it, and the new `state` is pushed back into the table. So writing
`sorting.set([{ id: 'title', desc: false }])` re-sorts the table, and a header click updates
the signal.

## Selection

The rows are already in `useList().data()`, so a selection is just the selected **id** in a signal, and the selected row is a `computed` over the list — no request:

```tsx
function TaskBrowser() {
  const list = tasks.useList()
  const selectedId = signal<number | null>(null)
  const selected = computed(() => list.data()?.find((t) => t.id === selectedId()))

  return () => (
    <div>
      <For each={() => list.data() ?? []} by={(t) => t.id}>
        {(t) => <button onClick={() => selectedId.set(t.id)}>{t.title}</button>}
      </For>
      <Show when={selected}>
        <h3>Selected: {selected()?.title}</h3>
        <button onClick={() => selectedId.set(null)}>Deselect</button>
      </Show>
    </div>
  )
}
```

For the full record — a detail endpoint that returns more than the list row — use `tasks.useById(selectedId)`. It takes the id signal as an accessor and stays idle while it is `null`, but it is its own query: it sends `GET /api/tasks/:id` for each id; it does not read the row `useList` loaded.

:::note
`useStore()` was removed in 0.58. Its `items` and `loading` signals were never filled by the feature, so `select(id)` found nothing unless you copied the rows in by hand. Before → after: `store.items()` → `tasks.useList().data()`, `store.loading()` → `tasks.useList().isPending()`, `store.select(id)` / `store.selected()` → `selectedId.set(id)` + `computed(() => list.data()?.find((t) => t.id === selectedId()))` (or `tasks.useById(selectedId).data()` for the full record, which sends its own GET), `store.clear()` → `selectedId.set(null)`. Share the id across components with a store of your own (`defineStore` from `@pyreon/store`) or a context.
:::

## Schema Introspection

`defineFeature` introspects the schema at definition time (the result is on `feature.fields`). The same helpers are exported so you can build custom form / table renderers.

### `extractFields`

Returns a `FieldInfo[]` describing each field. Duck-types Zod v3 (`._def.shape`), Zod v4 (`._zod.def.shape`), and a direct `.shape` — without importing Zod:

```ts
import { extractFields } from '@pyreon/feature'
import { z } from 'zod'

const fields = extractFields(
  z.object({
    title: z.string(),
    views: z.number().optional(),
    status: z.enum(['draft', 'published']),
  }),
)
// [
//   { name: 'title',  type: 'string', optional: false, label: 'Title' },
//   { name: 'views',  type: 'number', optional: true,  label: 'Views' },
//   { name: 'status', type: 'enum',   optional: false, label: 'Status', enumValues: ['draft', 'published'] },
// ]
```

### `FieldInfo`

| Property      | Type                          | Description                                                                                             |
| ------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| `name`        | `string`                      | Field key from the schema.                                                                              |
| `type`        | `FieldType`                   | `'string'`, `'number'`, `'boolean'`, `'date'`, `'enum'`, `'array'`, `'object'`, `'reference'`, `'unknown'`. |
| `optional`    | `boolean`                     | Whether the field is wrapped in `.optional()` / `.nullable()`.                                          |
| `label`       | `string`                      | Human-readable label from the field name (`firstName` → `First Name`, `created_at` → `Created At`).     |
| `enumValues`  | `(string \| number)[]` *(opt)*| Allowed values for `enum` fields.                                                                       |
| `referenceTo` | `string` *(opt)*              | Name of the referenced feature, for `reference()` fields.                                               |

:::warning
The field is named `optional` (not `required`), and references carry `referenceTo` (a feature-name string), not a `reference` object. There is no `defaultValue` on `FieldInfo` — Zod-level `.default()` modifiers flow through Zod's own parse, not through introspection. Labels come from the field name via humanize-case, never from a docs comment.
:::

### `defaultInitialValues`

Generates create-mode seed values from extracted `FieldInfo[]` — **takes the fields, not a schema**:

```ts
import { extractFields, defaultInitialValues } from '@pyreon/feature'

const fields = extractFields(taskSchema)
const initial = defaultInitialValues(fields)
// strings → '', numbers → 0, booleans → false,
// enums → first value (or ''), dates → '', anything else → ''
```

This is what `useForm()` uses internally to seed an empty create form. For edit mode the existing record (auto-fetched by id) supplies the values.

## References

`reference(feature)` marks a schema field as a foreign key to another feature. It returns a Zod-compatible validator (validates as `string | number`) carrying a `_featureName` so introspection can surface it. Use it **inside** your validation schema:

```ts
import { defineFeature, reference } from '@pyreon/feature'
import { z } from 'zod'

const users = defineFeature({
  name: 'users',
  schema: z.object({ name: z.string(), email: z.string().email() }),
  api: '/api/users',
})

const tasks = defineFeature({
  name: 'tasks',
  schema: z.object({
    title: z.string(),
    status: z.enum(['todo', 'in-progress', 'done']),
    assigneeId: reference(users),       // FK to the users feature
    categoryId: reference({ name: 'categories' }), // or a bare { name }
  }),
  api: '/api/tasks',
})
```

A `reference()` field shows up in `extractFields` as `{ type: 'reference', referenceTo: 'users' }`, letting custom form / table renderers special-case it (e.g. a select dropdown populated from the related feature's `useList`). Resolve the related entity with the other feature's `useById`:

```tsx
function TaskWithAssignee(props: { task: Task }) {
  const { data: assignee } = users.useById(props.task.assigneeId)
  return () => <p>Assigned to: {assignee()?.name ?? '…'}</p>
}
```

:::warning
- Pass the **Feature object** or a `{ name }` object — `reference('users')` (a bare string) does not typecheck.
- The referenced feature must **also** be defined via `defineFeature`, and both sides share the same `QueryClient` for the FK to resolve end-to-end.
- `reference()` only **marks** the field. It does not enforce existence at the foreign side or cascade deletes — that's your server's / consumer's concern.
:::

### `isReference`

Type-guard for a value produced by `reference()`. References are symbol-tagged plain objects, so use this — never `instanceof`:

```ts
import { isReference } from '@pyreon/feature'

for (const [key, value] of Object.entries(rawSchemaShape)) {
  if (isReference(value)) {
    console.log(`${key} → ${value._featureName}`)
  }
}
```

## Composed Packages

`@pyreon/feature` is a composition layer. Reach for the underlying packages directly when you need more control:

### `@pyreon/query`

Every data hook is a thin `@pyreon/query` wrapper. Use the feature's `queryKey` factory for custom queries that share the cache namespace:

```ts
import { useQuery } from '@pyreon/query'

const overdue = useQuery(() => ({
  queryKey: [...tasks.queryKey(), 'overdue'],
  queryFn: () => fetch('/api/tasks/overdue').then((r) => r.json()),
}))
```

### `@pyreon/form`

`useForm` wraps `@pyreon/form`'s `useForm` with schema-derived validation + initial values. The returned object IS a `FormState` — `register`, `handleSubmit`, `values`, `errors`, `setFieldValue`, `reset`, `trigger`, `errorProps`, `labelProps`, and friends are all available.

### `@pyreon/validation`

A Zod schema (it exposes `safeParseAsync`) is wrapped with `@pyreon/validation`'s `zodSchema()` adapter. Any other **Standard Schema** — Valibot, ArkType, `@pyreon/validate`'s `s`, or modern Zod — is routed through `standardSchemaToValidator` (detecting the `~standard` contract, callable schemas like ArkType included). Either way, submit/blur validation produces a per-field error record the form surfaces on the right field. Pass `validate` in the config to override with a custom validator.

### `@pyreon/table`

`useTable` wraps `@pyreon/table`'s `useTable` with schema-inferred `ColumnDef`s, built on the
static `featureTableFeatures` set (sorting, column filtering, global filtering, pagination —
each with its row model, plus the `sortFns` / `filterFns` registries). It returns the TanStack
Table **instance** directly. Use `flexRender` for headers and `flexRenderCell` for cells;
`row.getAllCells()` is the cell list (`columnVisibilityFeature` is not registered).

## API Reference

### `defineFeature(config)`

`<TValues>(config: FeatureConfig<TValues>) => Feature<TValues>` — see [`FeatureConfig`](#featureconfig) and [Return Value](#return-value).

### Generated hooks

| Hook                                     | Returns                                                  | Notes                                                  |
| ---------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------ |
| `useList(opts?)`                         | `UseQueryResult<TValues[]>`                              | `GET /api`. `opts`: `ListOptions`.                     |
| `useById(id)`                            | `UseQueryResult<TValues>`                                | `GET /api/:id`. `id` may be a value or an accessor; disabled while nullish. |
| `useSearch(term, opts?)`                 | `UseQueryResult<TValues[]>`                              | `GET /api?q=…`. `term` is a `Signal<string>`.          |
| `useCreate()`                            | `UseMutationResult<TValues, _, Partial<TValues>>`        | `POST /api`. Invalidates list on success.              |
| `useUpdate()`                            | `UseMutationResult<TValues, _, { id, data }>`            | `PUT /api/:id`. Optimistic; rolls back on error.       |
| `useDelete()`                            | `UseMutationResult<void, _, string \| number>`           | `DELETE /api/:id`. Invalidates list on success.        |
| `useForm(opts?)`                         | `FeatureFormState<TValues>`                              | Create / edit form. `opts`: `FeatureFormOptions`.      |
| `useTable(data, opts?)`                  | `FeatureTableResult<TValues>`                            | `data` is an array or accessor. `opts`: `FeatureTableOptions`. |

### Standalone exports

| Export                       | Signature                                                | Description                                           |
| ---------------------------- | -------------------------------------------------------- | ----------------------------------------------------- |
| `reference(feature)`         | `(feature: { name: string }) => ReferenceSchema`         | Mark a schema field as a foreign key.                 |
| `isReference(value)`         | `(value: unknown) => value is ReferenceSchema`           | Type-guard for `reference()` results.                 |
| `extractFields(schema)`      | `(schema: unknown) => FieldInfo[]`                       | Introspect a schema's fields.                         |
| `defaultInitialValues(fields)` | `(fields: FieldInfo[]) => Record<string, unknown>`     | Seed create-mode values from extracted fields.        |
| `featureTableFeatures`       | `TableFeatures`                                          | The static v9 feature set every `useTable` builds with. |
| `createFieldComponent(fields)` | `(fields: FieldInfo[]) => (props: FieldProps) => VNodeChild` | Build a `Field` component for any field list (what `feature.Field` is). |
| `createTableComponent()`     | `() => (props: TableProps) => VNodeChild`                | Build a `Table` component (what `feature.Table` is).   |

### Exported types

`Feature`, `FeatureConfig`, `FeatureFormOptions`, `FeatureFormState`, `FeatureTableOptions`, `FeatureTableResult`, `FeatureTableFeatures`, `InferSchemaValues`, `ListOptions`, `FieldInfo`, `FieldType`, `ReferenceSchema`, `FieldProps`, `TableProps`, `CellContext`.

## Multiplatform

The runtime half — the generated hooks, the network fetcher, and form / validator integration — runs on the web. On iOS and Android (PMTC), the declaration half crosses: `defineFeature({ name, schema })` with a **literal field-type map** (`schema: { id: 'string', done: 'boolean' }`) emits a Codable struct plus a module-scope constant carrying `name` and `initialValues`, reachable under the source binding name (`Todo.name`). An object literal of scalar validators (`z.object({ id: z.string(), done: z.boolean() })`) lowers the same way; a schema held in a variable, `v.pipe(…)` and ArkType are not introspected and warn by name. Swift and Kotlin share one namespace for types and values, so a file cannot declare both `const Todo = defineFeature(...)` and a type named `Todo`.

With an absolute literal `api` (`'https://api.example.com/todos'`), the CRUD hooks lower too: `useList()` and `useById(id)` become `@pyreon/query` native queries, and `useCreate()`, `useUpdate()` and `useDelete()` send the web's POST / PUT / DELETE requests. The mutations refresh the queries the way the web does, through the native query client (`PyreonQueryCache`):

- A successful create, update or delete marks every `todo` query stale and refetches every mounted `useList()` / `useById()`. A failure refreshes nothing.
- `useUpdate().mutate({ id, data })` writes `data` into the cached `useById(id)` record before the request is sent, and rolls it back if the request fails. Natively the record is a typed struct, so `data` must be an object literal of the schema's own fields (`data: { done: true }`); any other `data` skips only the optimistic write, with a warning naming why.

How the lowered hooks match the web helper (`createFetcher`), identically on both targets:

- **Errors.** A non-2xx answer rejects with the web's error: `error.message` is the body's `message` when the server sends a non-empty string one, otherwise `<METHOD> <url> failed: <status>`. Natively that is `PyreonHttpMessageError`, which also carries `status` and, when the body has a truthy `errors`, its JSON text. `q.error()?.message`, an `onError` parameter's `.message` and a caught error's `.message` all read that string. A non-string `message` is not read; the default message stands.
- **No content.** A `204` on `useCreate` / `useUpdate` resolves with no data: the status is `success` and `data` is absent, as the web's `undefined`. Natively the `onSuccess` data and an awaited `mutateAsync` result are therefore optional, so read them with `?.` (`t?.id ?? ''`), which is valid on the web too. A `204` on `useList` / `useById` fails the query on all three targets: the web's fetcher resolves `undefined`, which TanStack rejects as `["todo","list",{}] data is undefined` (`["todo",5] data is undefined` for `useById(5)`), and the native query throws that same error.
- **Missing fields.** A record that lacks a schema field decodes that field to its `initialValues` default (`''` / `0` / `false`) on both targets, where the web leaves it `undefined`. An unknown extra key is ignored. A field that is present but `null` or of the wrong type is a decode error on both.

A relative or computed `api`, a custom `fetcher`, `updateMethod`, `mapError`, `unwrapList`, `keyScope`, `useSearch`, `useForm`, `useTable` and every `useList` option except a literal `staleTime` stay web and are warned by name.

## Why

A typical CRUD feature needs list queries, detail queries, search, create / update / delete mutations, optimistic updates, a validated form for both create and edit, table columns, and a client cache — easily ~200 lines of repetitive wiring per entity.

`defineFeature` replaces that with roughly ten lines. You declare the schema and the API base path; the package generates every hook, infers form fields and table columns from the schema, applies optimistic updates, and keeps the client cache in sync.

This is especially valuable in AI-assisted workflows: instead of reviewing 200 lines of boilerplate line by line, an agent produces a single `defineFeature` call — declarative, auditable at a glance, and consistent across every feature in the app.

<BenchCallout id="feature" />

<ComingFrom id="feature" />

<InlineSell id="form" />

<CrossSell id="feature" />
