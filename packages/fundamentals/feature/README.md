# @pyreon/feature

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Schema-driven CRUD primitives — define a Zod schema once, get queries / mutations / forms / tables.

`defineFeature({ name, schema, api })` takes a Zod schema and a REST endpoint and produces a complete set of auto-wired hooks: `useList` / `useById` / `useSearch` (queries), `useCreate` / `useUpdate` / `useDelete` (mutations with auto-invalidation + optimistic updates on update), `useForm` (with schema validation + auto-fetch in edit mode), and `useTable` (with schema-inferred columns). Composes `@pyreon/query` + `@pyreon/form` + `@pyreon/validation` + `@pyreon/table` under the hood — the feature definition is the single source of truth that lets an AI agent (or a human) write 10 lines of schema instead of 200 lines of wiring.

## Install

```bash
bun add @pyreon/feature @pyreon/core @pyreon/reactivity zod
```

Transitive workspace dependencies (`@pyreon/form` / `@pyreon/query` / `@pyreon/validation` / `@pyreon/table`) come with `@pyreon/feature`. **A `<QueryClientProvider>` must be mounted in the component tree** — every query / mutation hook depends on `@pyreon/query`'s context.

## Quick start

```tsx
import { defineFeature, reference } from '@pyreon/feature'
import { z } from 'zod'

const users = defineFeature({
  name: 'users',
  schema: z.object({
    name: z.string().min(2),
    email: z.string().email(),
    role: z.enum(['admin', 'editor', 'viewer']),
  }),
  api: '/api/users',
})

// List query
function UserList() {
  const { data, isPending } = users.useList()
  if (isPending()) return <p>Loading...</p>
  return (
    <ul>
      {data()!.map((u) => (
        <li>
          {u.name} ({u.email})
        </li>
      ))}
    </ul>
  )
}

// Create form — schema validation + POST /api/users
function CreateUser() {
  const form = users.useForm()
  return (
    <form method="post" onSubmit={(e) => form.handleSubmit(e)}>
      <input {...form.register('name')} />
      <input {...form.register('email')} />
      <select {...form.register('role')}>
        <option value="admin">Admin</option>
        <option value="editor">Editor</option>
        <option value="viewer">Viewer</option>
      </select>
      <button type="submit">Create</button>
    </form>
  )
}

// Edit form — auto-fetches existing data, PUT /api/users/:id on submit
function EditUser({ id }: { id: number }) {
  const form = users.useForm({ mode: 'edit', id })
  return (
    <form method="post" onSubmit={(e) => form.handleSubmit(e)}>
      <input {...form.register('name')} />
      <input {...form.register('email')} />
      <button type="submit">Save</button>
    </form>
  )
}
```

## `defineFeature(config)`

| Option           | Type                        | Description                                                              |
| ---------------- | --------------------------- | ------------------------------------------------------------------------ |
| `name`           | `string`                    | Unique feature name — used as the query-key namespace                    |
| `schema`         | validation schema           | Validation: Zod **or** any Standard Schema (Valibot / ArkType / `s`). Field introspection (auto fields / columns / defaults) is **Zod-only** — see [Validators & introspection](#validators--introspection) |
| `api`            | `string`                    | REST base path (e.g. `'/api/users'`)                                     |
| `initialValues?` | `Partial<TValues>`          | Default create-form values (auto-generated from schema field types if omitted; **required** for a non-Zod schema — introspection yields no fields) |
| `validate?`      | `SchemaValidateFn<TValues>` | Custom schema-level validation (overrides schema auto-detection)         |
| `fetcher?`       | `typeof fetch`              | Custom fetch (e.g. for auth headers); defaults to global `fetch`. An error it throws reaches the caller unchanged unless it is a transport failure (`TypeError`, `ECONNRESET`, `Error('Failed to fetch')`, see `@pyreon/http`), which is a `NetworkError`; build app errors in `mapError` |
| `updateMethod?`  | `'PUT' \| 'PATCH'`          | Method for `useUpdate()` and edit-mode `useForm()` (default `'PUT'`)     |
| `mapError?`      | `(response) => Error`       | Builds the thrown error from `{ status, body, method, url, headers }`    |
| `unwrapList?`    | `(body) => TValues[]`       | Reads records out of a list envelope (`{ items: [...] }`)                |
| `keyScope?`      | `QueryKey \| () => QueryKey`| Put before every query key: `[...keyScope, name, …]`; an accessor re-keys |

`TValues` is inferred from `schema._output` (Zod v3/v4 carry it) — all generated hooks are end-to-end typed.

## Returned `Feature<TValues>`

| Hook / Property          | Returns                       | Description                                                  |
| ------------------------ | ----------------------------- | ------------------------------------------------------------ |
| `name`                   | `string`                      | Feature name                                                 |
| `api`                    | `string`                      | API base path                                                |
| `schema`                 | `unknown`                     | The original schema reference                                |
| `fields`                 | `FieldInfo[]`                 | Schema-introspected field metadata                           |
| `queryKey(suffix?)`      | `QueryKey`                    | Namespaced query keys: `[name, ...]`                         |
| `useList(opts?)`         | `UseQueryResult<TValues[]>`   | `GET /api` — list with optional pagination + params          |
| `useById(id \| () => id)` | `UseQueryResult<TValues>`     | `GET /api/:id`                                               |
| `useSearch(term, opts?)` | `UseQueryResult<TValues[]>`   | `GET /api?q=…` — reactive signal term                        |
| `useCreate()`            | `UseMutationResult`           | `POST /api`, auto-invalidates list on success                |
| `useUpdate()`            | `UseMutationResult`           | `PUT /api/:id`, **optimistic update with rollback on error** |
| `useDelete()`            | `UseMutationResult`           | `DELETE /api/:id`, auto-invalidates list                     |
| `useForm(opts?)`         | `FormState<TValues>`          | Schema-validated form + API submit                           |
| `useTable(data, opts?)`  | `FeatureTableResult<TValues>` | Reactive TanStack Table with schema-inferred columns         |

## Pagination

Pass `page` (number or signal) and `pageSize` to `useList()` — each page is cached independently via the query key.

```tsx
const page = signal(1)
const { data, isPending } = users.useList({ page, pageSize: 10 })
```

`useList()` and `useSearch()` both take `ListOptions`:

| Field         | Type                                          | Description                                       |
| ------------- | --------------------------------------------- | ------------------------------------------------- |
| `params?`     | `Record<string, string \| number \| boolean>` | Additional query parameters                       |
| `page?`       | `number \| Signal<number>`                    | Reactive page number                              |
| `pageSize?`   | `number`                                      | Items per page (defaults to `20` if `page` is set) |
| `staleTime?`  | `number`                                      | Override stale time for this query                |
| `enabled?`    | `boolean`                                     | Enable/disable                                    |

## Edit form (auto-fetch)

`useForm({ mode: 'edit', id })` fetches the item by ID (through the same query-cache entry `useById(id)` uses) and makes it the form's BASELINE — the loaded values are not dirty and are not validated until the user edits them. `record.pending()` (and `pending()`, which keeps `<Submit>` disabled) is `true` until the data lands. If the load fails, `record.error()` / `error()` carry the error, `onError` is called, the form is disabled, and submitting is refused — a blank form can never be PUT over the real record.

```tsx
const form = users.useForm({
  mode: 'edit',
  id,
  onSuccess: () => console.log('Updated!'),
  onError: (err) => console.error(err),
})
```

`FeatureFormOptions`:

| Field            | Type                             | Description                            |
| ---------------- | -------------------------------- | -------------------------------------- |
| `mode?`          | `'create' \| 'edit'`             | Default: `'create'`                    |
| `id?`            | `string \| number`               | Required when `mode: 'edit'`           |
| `initialValues?` | `Partial<TValues>`               | Override defaults                      |
| `validateOn?`    | `'blur' \| 'change' \| 'submit'` | Default: `'blur'`                      |
| `onSuccess?`     | `(result: unknown) => void`      | After successful submit                |
| `onError?`       | `(error: unknown) => void`       | On submit error                        |

## Optimistic updates (useUpdate)

`useUpdate()` writes to the query cache immediately, then rolls back if the server returns an error.

```tsx
const { mutate: update } = users.useUpdate()
update({ id: user.id, data: { active: !user.active } })
// Cache updates immediately, rolls back on error
```

## `reference(feature)`

Foreign-key field for cross-feature relationships: a schema for a `string | number` that goes into an object schema of Zod (3 and 4), Valibot or ArkType. With Zod, `fields` names the other feature, for form dropdowns and table links. Wrap it with your library to make it optional: `z.optional(reference(users))`. Zod 3 accepts it too, but its types ask for the methods of its own class: write `reference(users) as unknown as z.ZodType<string | number>` there.

```tsx
const users = defineFeature({
  name: 'users',
  schema: z.object({ name: z.string(), email: z.string().email() }),
  api: '/api/users',
})

const posts = defineFeature({
  name: 'posts',
  schema: z.object({
    title: z.string(),
    body: z.string(),
    authorId: reference(users), // typed foreign key
  }),
  api: '/api/posts',
})

const authorField = posts.fields.find((f) => f.name === 'authorId')
// { name: 'authorId', type: 'reference', referenceTo: 'users', label: 'Author Id' }
```

## Validators & introspection

`schema` does two independent jobs with different validator coverage:

- **Validation** (`useForm` submit/blur) works for **Zod and any Standard Schema** — Valibot, ArkType (callable schema included), modern Zod, or `@pyreon/validate`'s `s`. A raw schema is routed through `@pyreon/validation`'s `standardSchemaToValidator`; errors surface on the right field.
- **Field introspection** (`feature.fields`, auto create-form `initialValues`, auto `useTable` columns) is **Zod-only** — `extractFields` reads Zod's shape, and there's no cross-library shape-introspection standard.
- The query hooks are **schema-agnostic** and work with every validator.

With a **Valibot / ArkType** schema, supply `initialValues` explicitly (so `useForm` has fields) and build tables with `@pyreon/table`'s `useTable` directly (feature's `useTable` derives columns from Zod introspection). `defineFeature` emits a one-time dev warning if a non-Zod schema yields no fields and no `initialValues` was given.

## Schema introspection

Every feature exposes `fields: FieldInfo[]` extracted from the schema at runtime (duck-typed against Zod v3 + v4 — **Zod-only**, see above). Powers auto-generated form fields, table columns, and reference detection.

```ts
function AutoForm({ feature }: { feature: Feature<any> }) {
  const form = feature.useForm()
  return (
    <form method="post" onSubmit={(e) => form.handleSubmit(e)}>
      {feature.fields.map((field) => {
        if (field.type === 'enum') {
          return (
            <select {...form.register(field.name)}>
              {field.enumValues!.map((v) => <option value={v}>{v}</option>)}
            </select>
          )
        }
        if (field.type === 'boolean') {
          return <input type="checkbox" {...form.register(field.name, { type: 'checkbox' })} />
        }
        if (field.type === 'reference') return <p>Reference to: {field.referenceTo}</p>
        return <input {...form.register(field.name)} placeholder={field.label} />
      })}
      <button type="submit">Submit</button>
    </form>
  )
}
```

`FieldInfo`:

| Property       | Type                   | Description                                                                                                   |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `name`         | `string`               | Schema key                                                                                                    |
| `type`         | `FieldType`            | `'string' \| 'number' \| 'boolean' \| 'date' \| 'enum' \| 'array' \| 'object' \| 'reference' \| 'unknown'`     |
| `optional`     | `boolean`              | Schema `.optional()` / `.nullable()`                                                                          |
| `enumValues?`  | `(string \| number)[]` | Enum-only                                                                                                     |
| `referenceTo?` | `string`               | Reference-only — name of the referenced feature                                                               |
| `label`        | `string`               | Auto-derived from name (`firstName` → `'First Name'`, `created_at` → `'Created At'`)                          |

Helpers: `extractFields(schema)` returns the `FieldInfo[]` for any Zod schema; `isReference(value)` checks for the `reference()` brand; `defaultInitialValues(fields)` generates default values from field types.

## Selection

The rows are already in `useList().data()`: hold only the selected id in a signal and derive the row:

```tsx
const list = users.useList()
const selectedId = signal<number | null>(null)
const selected = computed(() => list.data()?.find((u) => u.id === selectedId()))
// select: selectedId.set(user.id) · clear: selectedId.set(null) · read: selected()
```

For the full record, `users.useById(selectedId)` takes the signal as an accessor and stays idle while it is `null`; it is its own query and sends `GET /api/users/:id`, it does not read the list's rows.

`useStore()` was removed in 0.58: its `items` / `loading` signals were never filled, so `select(id)` found nothing. Use `useList()` / `useById()` for data and a signal for the selected id.

## Error handling

The built-in fetcher parses structured error responses — `{ message: string }` becomes `error().message`, and `{ errors: { field: string } }` is attached to the thrown error for field-level handling.

```tsx
const { mutate, error, isError } = users.useCreate()
mutate({ name: 'Alice', email: 'taken@example.com' })

isError() && (
  <div>
    <p>{(error() as Error).message}</p>
    {(error() as any).errors?.email && <p>Email: {(error() as any).errors.email}</p>}
  </div>
)
```

## Gotchas

- **Requires a `<QueryClientProvider>`** mounted above the feature's hooks. `useList` / `useById` / `useSearch` / `useCreate` / `useUpdate` / `useDelete` all depend on `@pyreon/query`'s context.
- **`schema` is a real Zod (or Zod-compatible) schema**, not a runtime-string map. `TValues` is inferred via the `_output` field that Zod v3 and v4 both expose.
- **`api` is a string base path**, not an object. RESTful URLs are derived: `GET /api`, `GET /api/:id`, `POST /api`, `PUT /api/:id`, `DELETE /api/:id`, `GET /api?q=…`.
- **`useUpdate` does optimistic updates with rollback** — the cache reflects the new value immediately and rolls back on error. Useful by default; if you don't want this, write the mutation manually via `useMutation`.
- **`useForm({ mode: 'edit', id })` triggers a fetch** — `record.pending` (and `pending`) is `true` while loading; submitting is refused until it lands. Skip the `id` (or pass `mode: 'create'`) to use the form for creation.
- **A create form leaves out `id`** — the server makes it, so the form neither asks for it nor sends it, whatever rule the schema has. Set it with `initialValues` or `setFieldValue`, or put an input for it on the page, to send your own; then the rule applies. Only an `id` with a pattern of its own, in a schema of Valibot, ArkType or Zod 3, keeps a rule over several fields waiting: give such a feature a schema with an optional `id`.
- **`reference(feature)` takes any `{ name: string }`** (a Feature is one). It checks for a string or a number, not whether the record exists.
- **Auto-generated `initialValues` use type defaults** — `string → ''`, `number → 0`, `boolean → false`, `enum → first value`, `date` and `id` → `undefined`. A `.default(…)` in the schema wins; `initialValues` wins over both.

## Documentation

Full docs: [pyreon.dev/docs/feature](https://pyreon.dev/docs/feature) (or `docs/src/content/docs/feature.md` in this repo).

## Native (iOS / Android)

A top-level `defineFeature({ name, schema })` lowers to a schema struct plus a binding exposing `name` and `initialValues` when the schema is a literal `{ field: 'string' | 'number' | 'boolean' }` map or an object literal of scalar validators (`z.object({ id: z.string(), done: z.boolean() })`). A chain method the declaration cannot carry (`.min()`, `.email()`, `.optional()`, …) is reported by name and is not enforced on device — validate natively with `@pyreon/validate` or in the handler. Every other shape (a schema in a variable, `v.pipe(…)`, ArkType) draws the Tier-2 diagnostic. With an absolute literal `api` (`'https://api.example.com/todos'`), the generated `useList()`, `useById(id)`, `useCreate()`, `useUpdate()` and `useDelete()` lower onto `@pyreon/query`'s native containers and send the web's requests (GET `api`, GET / PUT / DELETE `api/<id>` with the id path-encoded, POST / PUT a JSON body). A relative or computed `api`, a custom `fetcher`, the other generated hooks (`useSearch`, `useForm`, `useTable`) and every `useList` option but a literal `staleTime` are warned by name and do not lower. The mutations refresh the queries as on the web, through `@pyreon/query`'s native query client (`PyreonQueryCache`): a successful create / update / delete marks every `name` query stale and refetches every mounted `useList()` / `useById()`, and a failure refreshes nothing. `useUpdate` also writes `data` into the cached `useById(id)` record before the request and rolls it back if the request fails; that optimistic write needs `data` to be an object literal of the schema's own fields (`data: { done: true }`), and any other `data` skips only it, warned by name.

How the lowered hooks match the web helper (`createFetcher`), identically on both targets:

- **Errors.** A non-2xx answer rejects with the web's error: `error.message` is the body's `message` when the server sends a non-empty string one, otherwise `<METHOD> <url> failed: <status>`. Natively that is `PyreonHttpMessageError`, which also carries `status` and, when the body has a truthy `errors`, its JSON text. `q.error()?.message`, an `onError` parameter's `.message` and a caught error's `.message` all read that string. A non-string `message` is not read; the default message stands.
- **No content.** A `204` on `useCreate` / `useUpdate` resolves with no data: the status is `success` and `data` is absent, as the web's `undefined`. Natively the `onSuccess` data and an awaited `mutateAsync` result are therefore optional, so read them with `?.` (`t?.id ?? ''`), which is valid on the web too. A `204` on `useList` / `useById` fails the query on all three targets: the web's fetcher resolves `undefined`, which TanStack rejects as `["todo","list",{}] data is undefined` (`["todo",5] data is undefined` for `useById(5)`), and the native query throws that same error.
- **Missing fields.** A record that lacks a schema field decodes that field to its `initialValues` default (`''` / `0` / `false`) on both targets, where the web leaves it `undefined`. An unknown extra key is ignored. A field that is present but `null` or of the wrong type is a decode error on both.

The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`.

## License

MIT
