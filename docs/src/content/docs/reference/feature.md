---
title: "@pyreon/feature — API Reference"
description: "Schema-driven CRUD primitives — define once, get queries, mutations, forms, and tables"
---

> **Generated** from `feature`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [feature](/docs/feature).

Schema-driven feature factory for Pyreon. Define a validation schema (Zod / Valibot / ArkType) and an API base path once, and `defineFeature` auto-generates reactive hooks for listing, fetching, searching, creating, updating, deleting, form management, and table configuration. Composes `@pyreon/query`, `@pyreon/form`, `@pyreon/validation`, and `@pyreon/table` under the hood.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

CRUD composite over query/form/validation/table. Only part of it crosses: the declaration, its schema validator and the five request-shaped hooks (useList / useById / useCreate / useUpdate / useDelete) lower (see nativeFrontend); useSearch, useForm, useTable, queryKey and a custom fetcher stay web, because their form / table / query-client dependencies have no native counterpart. The mutations refresh the queries natively as on the web

**What crosses natively:** `defineFeature({ name, schema })` with the LITERAL field-type map (`schema: { id: 'string', done: 'boolean' }`) — emits a Codable struct plus a module-scope const carrying `name` + `initialValues` on both targets, reachable under the SOURCE binding name (`Todo.name`). With an ABSOLUTE literal `api` (`'https://…'`), the CRUD hooks lower onto `@pyreon/query`'s native containers with the web's wire format: `useList()` (optionally `{ staleTime: <literal> }`) → a `PyreonQuery` of the schema struct, GET `api`; `useById(id)` / `useById(() => id)` → a runtime-keyed `PyreonQuery`, GET `api/<id>` with the id path-encoded; `useCreate()` → a `PyreonMutation`, `.mutate(vars)` / `await .mutateAsync(vars)` POST `vars` as JSON; `useUpdate()` → `.mutate({ id, data })` PUTs `data` to `api/<id>`; `useDelete()` → `.mutate(id)` DELETEs `api/<id>`. Call-level `onSuccess` / `onError` / `onSettled` lower. Three web behaviours hold on both targets: a non-2xx rejects with the web helper's error (`PyreonHttpMessageError` — `error.message` is the body's non-empty string `message`, else `<METHOD> <url> failed: <status>`, plus `status` and the JSON text of a truthy `errors`; `q.error()?.message` / an `onError` param's `.message` lower to it); a 204 on create / update resolves with no data (`success`, `data` absent — natively the `onSuccess` data and an awaited `mutateAsync` result are optional, read them with `?.`; a 204 on `useList` / `useById` fails the query as TanStack fails the web's `undefined`, with `<queryHash> data is undefined` — `["todo","list",{}]`, `["todo",<id as JSON>]`); a record missing a schema field decodes it to its `initialValues` default ('' / 0 / false, where the web leaves it undefined), an unknown key is ignored, a present `null` / wrong-typed field is a decode error on both. Warned by name: a relative / non-literal / missing `api` or a custom `fetcher` (the hook is dropped — native has no origin), every other `useList` option (`params`, `page`, `pageSize`, `enabled`), `useUpdate` variables that are not a literal `{ id, data }`, a destructured mutation, `useSearch` / `useForm` / `useTable`, and a `useUpdate` `data` that is not an object literal of the schema's own fields (its optimistic write is skipped; the request and the invalidation still lower). As on the web, a successful create / update / delete invalidates every `<name>` query through `PyreonQueryCache` (the native query client): every cached `<name>` / `<name>:…` key is marked stale and every mounted `useList()` / `useById()` refetches, and a failure invalidates nothing; `useUpdate` also writes `data` into the cached `useById(id)` record before the request (an in-flight fetch of it is dropped) and rolls it back if the request fails. An object LITERAL of scalar validators (`schema: z.object({ id: z.string(), done: z.boolean() })`) lowers the same way AND to the validation schema struct, so `Todo.schema.safeParse(x)` enforces `.min()` / `.max()` / `.email()` / `.url()` / `.uuid()` / `.regex()` / `.int()` / `.optional()` on device and returns what THAT library returns on the web — zod's `{ success, data }`, or `@pyreon/validate`'s `{ ok, value | issues }` (where `.parse` is the same method); zod's throwing `.parse()`, a valibot schema (no `.safeParse` method on the web), `.refine()` / `.transform()` / `.default()` and the rest are reported by name. A schema held in a variable, `v.pipe(…)` and ArkType are not introspected and warn by name. One limit, warned by name: Swift and Kotlin share a single namespace for types and values, so a file declaring both `const Todo = defineFeature(...)` and a TYPE named `Todo` cannot emit both — rename one

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- defineFeature(&#123; name, schema, api &#125;) — single declaration generates 10 reactive members
- Validation works for Zod AND any Standard Schema — Valibot, ArkType (callable schema included), modern Zod, or @pyreon/validate’s `s`; errors surface on the right field
- Field introspection (auto form fields, table columns, create-form defaults) is Zod-only — a non-Zod schema needs explicit initialValues + columns; a one-time dev warning flags it
- Auto-generated useList, useById, useSearch with @pyreon/query
- Auto-generated useCreate, useUpdate, useDelete mutations — each invalidates the list query on success
- Auto-generated useForm (returns a @pyreon/form FormState) with schema validation
- Auto-generated useTable with column inference via @pyreon/table
- reference(&#123; name &#125;) helper for foreign-key relationships in schemas

## Complete example

A full, end-to-end usage of the package:

```tsx
import { defineFeature } from '@pyreon/feature'
import { computed, signal } from '@pyreon/reactivity'
import { z } from 'zod'

// 1. Define a feature from a validation schema + an API base path.
//    `schema` is a real Zod / Valibot / ArkType validator (TValues is
//    inferred from it); `api` is the string base path.
const Posts = defineFeature({
  name: 'posts',
  schema: z.object({
    id: z.string(),
    title: z.string().min(1),
    body: z.string(),
    published: z.boolean(),
  }),
  api: '/api/posts',
})

// 2. Use auto-generated hooks in components:

// Paginated list query — data() is a Post[] array.
const ListPage = () => {
  const { data, isLoading } = Posts.useList({ page: 1, pageSize: 20 })
  return <For each={() => data() ?? []} by={(p) => p.id}>
    {(post) => <div>{post.title}</div>}
  </For>
}

// Single item query
const DetailPage = (props: { id: string }) => {
  const { data } = Posts.useById(props.id)
  return <div>{data()?.title}</div>
}

// Search with a reactive signal term (pass the Signal directly)
const SearchPage = () => {
  const term = signal('')
  const { data } = Posts.useSearch(term)
  // term.set('hello') refetches automatically
}

// Create mutation
const CreateForm = () => {
  const create = Posts.useCreate()
  return <button onClick={() => create.mutate({ title: 'New', body: '...', published: false })}>
    {create.isPending() ? 'Creating...' : 'Create'}
  </button>
}

// Edit form — useForm takes an OPTIONS object; returns a @pyreon/form FormState
const EditForm = (props: { id: string }) => {
  const form = Posts.useForm({ mode: 'edit', id: props.id })
  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <input {...form.register('title')} />
      <textarea {...form.register('body')} />
      <button disabled={form.pending()}>Save</button>
    </form>
  )
}

// Table — useTable takes DATA first (array or accessor), then options
const TableView = () => {
  const list = Posts.useList()
  const { table } = Posts.useTable(() => list.data() ?? [], {
    columns: ['title', 'published'],
  })
  // table is a Table — read it directly (no table() call), render with flexRender
}

// Selection — the rows are in list.data(); hold only the selected id
const View = () => {
  const list = Posts.useList()
  const selectedId = signal<string | null>(null)
  const selected = computed(() => list.data()?.find((p) => p.id === selectedId()))
  // The full record: Posts.useById(selectedId) — its own GET, idle while null
  // onClick={() => selectedId.set(post.id)}
}
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`defineFeature`](#definefeature-function) | function | Define a schema-driven CRUD feature. |
| [`reference`](#reference-function) | function | Mark a schema field as a foreign-key reference to another feature. |
| [`isReference`](#isreference-function) | function | Type-guard that returns true if a value is a ReferenceSchema produced by `reference()`. |
| [`Table`](#table-component) | component | Render the table `useTable()` already computes — thead, tbody, sorting handlers and the sort indicator. |
| [`Field`](#field-component) | component | Render ONE schema field — label, typed control and error — from the feature's own `fields`. |
| [`createFieldComponent / createTableComponent`](#createfieldcomponent-createtablecomponent-function) | function | The factories `defineFeature` calls internally to build the bound `feature.Field` and `feature.Table` components — every… |
| [`extractFields`](#extractfields-function) | function | Introspect a schema object and return an array of `FieldInfo` describing each field (name, type, optional, label, plus… |
| [`defaultInitialValues`](#defaultinitialvalues-function) | function | Generate sensible default initial values from extracted field info. |

## API

### `defineFeature` `function`

```ts
<T>(config: FeatureConfig<T>) => Feature<T>
```

Define a schema-driven CRUD feature. `config` is `{ name, schema, api, validate?, initialValues?, fetcher?, updateMethod?, mapError?, unwrapList?, keyScope? }`. The last four adapt an existing REST API: `updateMethod: 'PATCH'`, `mapError({ status, body, method, url, headers })` returning the error to throw, `unwrapList(body)` for list envelopes, and `keyScope` (a key or an accessor; an accessor re-keys the queries) put before every query key. An error a custom `fetcher` throws that the app typed (a custom class, or an error with its own fields: `code`, `statusCode`, `status`, `response`) reaches the caller unchanged and is never retried; a transport failure (`TypeError`, `FetchError`, a Node network `code`, a bare `Error(message)`) is a `NetworkError` with it as `cause`. Every write (`useCreate`, `useUpdate`, `useDelete`, a `useForm` submit) resolves its keys when it starts, so a rollback or invalidation never touches a scope that changed mid-request. `schema` does TWO independent jobs: VALIDATION works for Zod OR any Standard Schema (Valibot / ArkType — its callable schema included — / modern Zod / @pyreon/validate’s `s`), routed through @pyreon/validation so errors surface on the right field; FIELD INTROSPECTION (auto form fields, table columns, create-form defaults via `fields`) is Zod-ONLY, so a Valibot/ArkType feature must pass `initialValues` explicitly (a one-time dev warning flags it). `api` is the string base path (e.g. `/api/posts`); Zod carries `_output` so TValues is inferred. Returns a Feature object with auto-generated reactive members: `useList`, `useById`, `useSearch`, `useCreate`, `useUpdate`, `useDelete`, `useForm`, `useTable`, `queryKey`, plus `name` / `api` / `schema` / `fields`. The query hooks are schema-agnostic (they only touch `api`). Composes @pyreon/query (data fetching), @pyreon/form (FormState), @pyreon/validation (schema validation), and @pyreon/table (table configuration). REST endpoints are derived from `api`: `GET /` (list), `GET /:id` (item), `POST /` (create), `PUT /:id` (update), `DELETE /:id` (delete); each mutation invalidates the list query on success.

**Example**

```tsx
const Posts = defineFeature({
  name: 'posts',
  schema: z.object({
    title: z.string().min(1),
    body: z.string(),
  }),
  api: '/api/posts',
})

Posts.useList({ page: 1, pageSize: 20 }) // data() is Post[]
Posts.useById('123')
Posts.useCreate().mutate({ title: 'Hi', body: '…' })
Posts.useForm({ mode: 'edit', id: '123' })   // returns a FormState
Posts.useTable(() => items() ?? [], { columns: ['title'] })
```

**Common mistakes**

- Forgetting to install peer dependencies — defineFeature composes @pyreon/query, @pyreon/form, @pyreon/validation, @pyreon/table internally
- Using defineFeature without a QueryClient provider — useList/useById/useSearch/useCreate/useUpdate/useDelete all depend on @pyreon/query which requires a QueryClient in context
- Passing a plain string-map (`{ title: "string" }`) as the schema — `schema` must be a real validator (a Zod object such as `z.object({ title: z.string() })`, or any Standard Schema); a non-validator yields no fields and no validation
- Expecting auto form fields / table columns from a Valibot or ArkType schema — field INTROSPECTION is Zod-only (validation works for all of them). With a non-Zod schema, `useForm()` has no fields (setFieldValue throws) and `useTable()` has no columns until you supply `initialValues` + build the table via @pyreon/table directly. defineFeature dev-warns when this happens.
- Passing `api` as an object (`{ baseUrl: "…" }`) — `api` is a plain string base path; there are no per-endpoint override fields (the REST routes are derived from it)
- Passing a bare id to useForm — useForm takes an OPTIONS object: `useForm({ mode: "edit", id })` for edit, `useForm()` (or `useForm({ initialValues })`) for create
- Passing options as useTable’s first argument — useTable takes the DATA first (`useTable(data, { columns })`), not `useTable({ columns })`
- Calling `table()` on useTable’s result — `table` is a TanStack Table v9 instance, NOT a `Computed<Table>`. Read it directly (`table.getRowModel()`); v9 owns its reactivity, so reading it in a reactive scope already subscribes

**See also:** `reference` · `extractFields` · `defaultInitialValues`

---

### `reference` `function`

```ts
reference(target: { name: string }) => ReferenceSchema
```

Mark a schema field as a foreign-key reference to another feature. Pass a Feature object (it has a `name`) or a plain `{ name: "…" }` — NOT a string. Returns a `ReferenceSchema` that accepts a string or a number and goes into an object schema of Zod (3 and 4), Valibot or ArkType; the field has the type `string | number`. It carries a `Symbol.for(...)` tag that `isReference()` and `extractFields()` detect, so with Zod `feature.fields` lists the field as `type: "reference"` with `referenceTo`. Wrap it with the library to make it optional: `z.optional(reference(Users))`.

**Example**

```tsx
const Users = defineFeature({
  name: 'users',
  schema: z.object({ name: z.string() }),
  api: '/api/users',
})

const Posts = defineFeature({
  name: 'posts',
  schema: z.object({
    title: z.string(),
    authorId: reference(Users),                     // string | number
    categoryId: z.optional(reference({ name: 'categories' })), // or a plain { name }
  }),
  api: '/api/posts',
})
Posts.fields[1] // { name: 'authorId', type: 'reference', referenceTo: 'users', … }
```

**Common mistakes**

- Relying on it to make a choice required: it accepts an empty text too. For a required choice write `z.string().min(1, "Please choose")`.
- Passing a plain string instead of a Feature ref — `reference("users")` will not typecheck; pass the Feature object or `{ name: "users" }`.
- Forgetting that the referenced Feature must ALSO be defined via defineFeature — the FK only works end-to-end when both sides are real Features sharing the same QueryClient.
- Expecting reference() to enforce schema validation at the foreign side — it only marks the field. Cascade behaviour (deleting a user → orphaning posts) is the consumer's concern.

**See also:** `defineFeature` · `isReference`

---

### `isReference` `function`

```ts
isReference(value: unknown) => value is ReferenceSchema
```

Type-guard that returns true if a value is a ReferenceSchema produced by `reference()`. Used internally by `extractFields` to recognise FK fields, and exposed for consumers building custom form/table renderers that need to special-case reference fields (e.g. render a select dropdown instead of a text input).

**Example**

```tsx
import { isReference, reference } from '@pyreon/feature'

isReference(reference({ name: 'users' })) // true
isReference(z.string())                    // false — a plain Zod schema
isReference('users')                       // false — a bare string is not a reference
```

**Common mistakes**

- Trying to detect references via `instanceof` — references are symbol-tagged plain objects, not class instances. Always use isReference().
- Confusing isReference() with Zod's own type guards — isReference checks ONLY for the Pyreon reference marker, not for arbitrary Zod schemas.

**See also:** `reference` · `extractFields`

---

### `Table` `component`

```ts
<Feature.Table of={t} cell={{ status: (ctx) => … }} />
```

Render the table `useTable()` already computes — thead, tbody, sorting handlers and the sort indicator. Owns two traps an app author should never have to meet: a `<th>` carries a `key`, so the keyed reconciler REUSES the node on a state change and never re-runs its body, which freezes a sort indicator read bare (it must sit inside an accessor); and `getVisibleCells()` comes from `columnVisibilityFeature`, which `featureTableFeatures` does not register, so `getAllCells()` is the correct call and reaching for the other silently renders nothing. Per-COLUMN cell overrides keyed by column id, for the same reason `Field` is per-field — a generated table is excellent until one column needs a badge, a link or a formatted date. Each override receives `{ value, row }`, so it can render from the whole record rather than just the cell.

**Example**

```tsx
const t = Posts.useTable(rows)

<Posts.Table
  of={t}
  empty="No posts yet."
  cell={{ status: ({ value }) => <Badge tone={value}>{value}</Badge> }}
/>
```

**Common mistakes**

- Reading a sort indicator OUTSIDE an accessor when hand-rolling this — the `<th>` is reused by key and the arrow freezes at its first value. `Table` handles it; the trap is why it exists.
- Expecting `getVisibleCells()` to work — `featureTableFeatures` does not register `columnVisibilityFeature`, so it is unavailable and `getAllCells()` is correct.
- Passing `useTable({ data })` — data is the FIRST positional argument (`useTable(rows, options?)`), options are second.
- Expecting `empty` to render when rows exist but are filtered away to nothing — it renders whenever the row model is empty, filtered or not, which is usually what you want but is not "no data on the server".

**See also:** `useTable` · `Field` · `createTableComponent`

---

### `Field` `component`

```ts
<Feature.Field form={form} name="title" />
```

Render ONE schema field — label, typed control and error — from the feature's own `fields`. The control type is derived from the schema (string → text, number → number, boolean → checkbox, enum → select with its values), the required marker from the field's optionality, and the wiring from the form's `register` / `labelProps` / `errorProps`, so the label↔control association and the error's `role="alert"` come for free. Deliberately PER-FIELD rather than a whole-form renderer: a generated form is excellent until a designer wants one field different, at which point an all-or-nothing component is worse than the markup it replaced. Every derived value has an override prop (`label`, `type`, `options`, `placeholder`, `class`, `inputClass`), and a field you do not want generated is simply written by hand next to the ones you do.

**Example**

```tsx
const form = Posts.useForm()

<form method="post" onSubmit={(e) => form.handleSubmit(e)}>
  <Posts.Field form={form} name="title" />
  <Posts.Field form={form} name="status" />
  <Posts.Field form={form} name="views" label="View count" />
  <button type="submit">Save</button>
</form>
```

**Common mistakes**

- Expecting an email/url input from a `z.string().email()` — duck-typed introspection cannot see the refinement, so it renders `type="text"`. Pass `type="email"` explicitly; the component will NOT guess from the field NAME (which would mistype a field called `emailVerified`).
- Typo in `name` — it THROWS naming the unknown field and listing the real ones, rather than rendering an empty row that reads as a styling problem. Pyreon routes a setup throw to the error handler, so look in the console rather than expecting `mount` to reject.
- Reaching for it to render a whole form — there is no `<AutoForm>` yet, and per-field is the point. Map over `feature.fields` yourself if you want every field.
- Passing a plain `useForm()` from `@pyreon/form` — `Field` is bound to the FEATURE's schema fields, so it must receive the form from `feature.useForm()`.

**See also:** `useForm` · `extractFields` · `createFieldComponent`

---

### `createFieldComponent / createTableComponent` `function`

```ts
createFieldComponent<TValues>(fields: FieldInfo[]) => (props: FieldProps<TValues>) => VNodeChild · createTableComponent<TValues>() => (props: TableProps<TValues>) => VNodeChild
```

The factories `defineFeature` calls internally to build the bound `feature.Field` and `feature.Table` components — every consumer uses those bound components, not these factories directly. `createFieldComponent(fields)` closes over the schema's `FieldInfo[]` (what makes `<Feature.Field name="title">` know the control type without a prop) and `createTableComponent()` builds the generic table renderer `featureTableFeatures` wires up. Exported standalone for building your OWN bound component outside `defineFeature` — e.g. a table/field renderer bound to a schema assembled some other way.

**Example**

```tsx
// What defineFeature does internally:
import { createFieldComponent, createTableComponent } from '@pyreon/feature'

const Field = createFieldComponent<MyValues>(fields)
const Table = createTableComponent<MyValues>()
```

**Common mistakes**

- Calling these directly when `defineFeature(...)` already gives you bound `Field`/`Table` — reach for these only when building a schema-driven component OUTSIDE the standard `defineFeature` flow

**See also:** `Field` · `Table` · `defineFeature`

---

### `extractFields` `function`

```ts
extractFields(schema: unknown) => FieldInfo[]
```

Introspect a schema object and return an array of `FieldInfo` describing each field (name, type, optional, label, plus enumValues for enums and referenceTo for references). Duck-types both Zod v3 (`._def.shape` callable) and Zod v4 (`._zod.def.shape` direct) without importing Zod. Used internally by `defineFeature` to build the generated form/table; exposed for consumers building custom UI that needs to enumerate schema fields.

**Example**

```tsx
import { extractFields } from '@pyreon/feature'
import { z } from 'zod'

const schema = z.object({
  title: z.string(),
  views: z.number().optional(),
  status: z.enum(['draft', 'published']),
})

const fields = extractFields(schema)
// [
//   { name: 'title',  type: 'string', optional: false, label: 'Title' },
//   { name: 'views',  type: 'number', optional: true,  label: 'Views' },
//   { name: 'status', type: 'enum',   optional: false, label: 'Status', enumValues: ['draft', 'published'] },
// ]
```

**Common mistakes**

- Calling extractFields on a value that is not a real validator (e.g. a plain `{ title: "string" }` map) — it expects a Zod / Valibot / ArkType shape; a non-validator yields an empty field list.
- Expecting field order to match declaration order in ALL JS engines — relies on Object.keys() insertion order, which V8 / SpiderMonkey / JSC all preserve for string keys but is technically engine-specific.
- Assuming `label` is derived from a docs comment — labels are derived from the field name via humanize-case (`firstName` → `First Name`). Override by passing a label via your own `FieldInfo`.

**See also:** `defaultInitialValues` · `defineFeature`

---

### `defaultInitialValues` `function`

```ts
defaultInitialValues(fields: FieldInfo[]) => Record<string, unknown>
```

Generate sensible default initial values from extracted field info. Returns `{ stringField: "", numberField: 0, booleanField: false, enumField: <first enumValue>, dateField: undefined, arrayField: [], referenceField: "" }`; a `.default(…)` of the schema wins. `Posts.useForm()` starts a create form with them, but without an `id`: the server makes that one. Exposed for consumers building their own form initial-value seeding logic.

**Example**

```tsx
import { extractFields, defaultInitialValues } from '@pyreon/feature'

const fields = extractFields(zodSchema)
const initial = defaultInitialValues(fields)
// { title: '', views: 0, status: 'draft' }

const form = useForm({ initialValues: initial, ... })
```

**Common mistakes**

- Expecting every blank value to pass the schema: a required e-mail address starts as `""`, which the schema refuses until the user fills it in.
- Using these defaults for create-or-update forms — these are CREATE-mode seeds. For edit mode, fetch the existing record and use those values.

**See also:** `extractFields` · `defineFeature`

---

## Package-level notes

> **Note:** defineFeature composes 4 packages internally (@pyreon/query, @pyreon/form, @pyreon/validation, @pyreon/table). All must be installed, and a QueryClient provider must be mounted in the component tree for the query hooks to work.

> **Schema is a validator — two jobs, different coverage:** The schema is a real validator, not a string map. It drives (1) VALIDATION — works for Zod OR any Standard Schema (Valibot / ArkType / modern Zod / `s`), errors routed to the right field; and (2) FIELD INTROSPECTION (auto form fields, table columns, create-form defaults) — Zod-ONLY. With a non-Zod schema, supply `initialValues` explicitly (useForm) and build tables via @pyreon/table directly; a one-time dev warning flags the empty-fields case. TValues is inferred from Zod’s `_output` / ArkType’s `infer`. Add a `reference({ name })` field for a foreign key.

> **A create form leaves out `id`:** The server makes the id, so a form in create mode neither asks for it nor sends it, whatever rule the schema has. To send your own, set it with `initialValues` or `setFieldValue`, or put an input for it on the page; then the rule applies. Any other field without an input is sent with its start value, and when the schema refuses it, `form.error()` is set. Only an `id` with a pattern of its own, in a schema of Valibot, ArkType or Zod 3, keeps a rule over several fields waiting: give such a feature a schema with an optional `id`.

> **API base path:** The `api` field is a plain string base path (e.g. `/api/posts`). REST endpoints are derived from it — `GET /` (list), `GET /:id` (item), `POST /` (create), `PUT /:id` (update), `DELETE /:id` (delete). There are no per-endpoint override fields; supply a custom `fetcher` for non-conventional transport.

> **Hook return shapes:** `useList` / `useById` / `useSearch` return @pyreon/query results (`data` is a Signal — `useList`’s is `T[]`). `useCreate` / `useUpdate` / `useDelete` return mutations (`mutate(vars)` + `isPending()`). `useForm(options?)` returns a @pyreon/form `FormState` (`register` / `handleSubmit` / `pending`). `useTable(data, options?)` returns `{ table, sorting, globalFilter, columns }`.
