---
title: Feature
description: Describe a record once with a schema and get lists, forms, tables and changes for it from a REST API.
---

<ProductPitch id="feature" />

<LiveDemo id="feature" />

Many screens do the same work: show a list, open one record, create, change and delete it. With `@pyreon/feature` you describe the record once with a schema, name the address of your REST API, and get the parts for these screens:

- **Hooks that load data**: `useList`, `useById`, `useSearch`
- **Hooks that change data**: `useCreate`, `useUpdate`, `useDelete`. The lists on the page load again after a change.
- **A form** that checks the input with your schema, for new records and for existing ones: `useForm` and `Field`
- **A table** with sorting and a text filter: `useTable` and `Table`

The hooks use [`@pyreon/query`](/docs/query), [`@pyreon/form`](/docs/form) and [`@pyreon/table`](/docs/table), and return what these packages return. You can use them directly wherever you need more.

<PackageBadge name="@pyreon/feature" href="/docs/feature" />

## Installation

You also install `@pyreon/query`, because your app creates its client, and a schema library. The examples use [Zod](https://zod.dev).

:::code-group

```bash [npm]
npm install @pyreon/feature @pyreon/query zod
```

```bash [bun]
bun add @pyreon/feature @pyreon/query zod
```

```bash [pnpm]
pnpm add @pyreon/feature @pyreon/query zod
```

```bash [yarn]
yarn add @pyreon/feature @pyreon/query zod
```

:::

## Quick Start

A list of tasks, and a form that adds one:

```tsx title="src/TaskApp.tsx"
// @check
import { Async, For, Show } from '@pyreon/core'
import { defineFeature } from '@pyreon/feature'
import { defineQueryClient, QueryClient, QueryClientProvider } from '@pyreon/query'
import { z } from 'zod'

const taskSchema = z.object({
  id: z.string(),
  title: z.string().min(1, 'Please enter a title'),
  status: z.enum(['todo', 'in-progress', 'done']),
})

type Task = z.infer<typeof taskSchema>

const tasks = defineFeature({
  name: 'tasks',
  schema: taskSchema,
  api: '/api/tasks',
})

const getQueryClient = defineQueryClient(() => new QueryClient())

export function TaskApp() {
  return (
    <QueryClientProvider client={getQueryClient()}>
      <NewTask />
      <TaskList />
    </QueryClientProvider>
  )
}

function NewTask() {
  const form = tasks.useForm({ onSuccess: () => form.reset() })

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <tasks.Field form={form} name="title" />
      <tasks.Field form={form} name="status" />
      <button type="submit" disabled={form.pending()}>
        Add
      </button>
      <Show when={form.error()}>
        <p role="alert">The task could not be saved.</p>
      </Show>
    </form>
  )
}

function TaskList() {
  const list = tasks.useList()

  return (
    <section>
      <Async
        of={list}
        pending={<p>Loading…</p>}
        error={() => (
          <p role="alert">
            The tasks could not be loaded.{' '}
            <button type="button" onClick={() => list.refetch()}>
              Try again
            </button>
          </p>
        )}
        empty={<p>No tasks yet.</p>}
      >
        {(rows) => <TaskItems tasks={rows()} />}
      </Async>
    </section>
  )
}

function TaskItems(props: { tasks: Task[] }) {
  const find = (id: string) => props.tasks.find((task) => task.id === id)

  return (
    <ul>
      <For each={props.tasks} by={(task) => task.id}>
        {(task) => (
          <li>
            {find(task.id)?.title}: {find(task.id)?.status}
          </li>
        )}
      </For>
    </ul>
  )
}
```

What happens here:

- **`defineFeature`** describes the feature. Call it once, outside your components. The type of a task comes from the schema.
- **`QueryClientProvider`** holds the loaded data. All hooks of a feature must run in a component below it, otherwise they throw `No QueryClient found`.
- **`tasks.useList()`** sends `GET /api/tasks`. The answer must be a JSON array of tasks. For other answers see [Adapting an existing REST API](#adapting-an-existing-rest-api).
- **`tasks.useForm()`** checks the input with the schema. If the title is empty, `Field` shows "Please enter a title" and nothing is sent. Otherwise the form sends `POST /api/tasks`, and the list loads again.
- **`data`, `isPending` and the others are functions.** Call them in the JSX, and the text stays up to date. See [Reactivity rules](/docs/reactivity-rules).
- **`find(task.id)`** reads the current task. A row is built once for each `id`, so `task` in the row keeps the first values after a change on the server. See [Keyed lists](/docs/patterns/keyed-lists).

If the list cannot be loaded, the request is sent three more times, with a pause before each. So the error text appears after about seven seconds. You can change this with the [`retry` option](/docs/query#per-query-retry) in the `defaultOptions` of the `QueryClient`.

### Without a server

To try the example before you have an API, answer the requests from memory:

```ts title="src/fake-server.ts"
// @check
let tasks = [{ id: '1', title: 'Water the plants', status: 'todo' }]

export const fakeServer: typeof fetch = async (_url, init) => {
  if (init?.method === 'POST') {
    const task = { ...JSON.parse(String(init.body)), id: crypto.randomUUID() }
    tasks = [...tasks, task]
    return Response.json(task, { status: 201 })
  }
  return Response.json(tasks)
}
```

Import it in `src/TaskApp.tsx` and add `fetcher: fakeServer` to `defineFeature`.

<Example file="./examples/feature/definefeature-crud-from-a-schema" title="defineFeature — CRUD from a schema" />

The examples below use `tasks`, `Task` and `TaskItems` from the quick start.

## Loading Data

The three hooks return the result of [`useQuery`](/docs/query):

| Read | Meaning |
| --- | --- |
| `data()` | The answer, or `undefined` before the first answer |
| `isPending()`, `pending()` | There is no answer yet, neither data nor an error. Both are the same signal |
| `isLoading()` | The first request is running |
| `isFetching()` | A request is running, the first one or a later one |
| `isError()`, `error()` | The last request failed, and why. `error()` has the type `unknown` |
| `isSuccess()`, `status()` | The state as a boolean and as a word: `'pending'`, `'error'`, `'success'` |
| `refetch()` | Sends the request again |

### `useList`

`tasks.useList()` loads the list. The options become part of the address:

```tsx
const list = tasks.useList({ params: { status: 'todo', sort: 'title' } })
// GET /api/tasks?status=todo&sort=title
```

| Option      | Type                                          | Description                                                       |
| ----------- | --------------------------------------------- | ----------------------------------------------------------------- |
| `params`    | `Record<string, string \| number \| boolean>` | Added to the address                                              |
| `page`      | `number \| Signal<number>`                    | Adds `page` and `pageSize` to the address                         |
| `pageSize`  | `number`                                      | Records on a page. `20` if you give only `page`                   |
| `staleTime` | `number`                                      | How long loaded data counts as fresh, in milliseconds             |
| `enabled`   | `boolean`                                     | With `false` nothing is loaded                                    |

#### Pages

Your server does the paging. Give `page` as a signal, and a new page is loaded when it changes:

```tsx
function PagedTasks() {
  const pageSize = 25
  const page = signal(1)
  const list = tasks.useList({ page, pageSize })

  return (
    <div>
      <Async of={list} pending={<p>Loading…</p>} error={() => <p role="alert">This page could not be loaded.</p>}>
        {(rows) => <TaskItems tasks={rows()} />}
      </Async>
      <button type="button" disabled={page() === 1} onClick={() => page.update((n) => n - 1)}>
        Previous
      </button>
      <span>Page {page()}</span>
      <button
        type="button"
        disabled={(list.data()?.length ?? 0) < pageSize}
        onClick={() => page.update((n) => n + 1)}
      >
        Next
      </button>
    </div>
  )
}
```

Each page is stored on its own. `data()` is `undefined` while a page loads for the first time, and a page that the reader has seen shortly before is shown at once.

#### Filters

`params` is an object, not a signal. Write it as a getter, and the list follows the signals that you read in it:

```tsx
function FilteredTasks() {
  const status = signal<Task['status']>('todo')

  const list = tasks.useList({
    get params() {
      return { status: status() }
    },
  })

  return (
    <div>
      <button type="button" onClick={() => status.set('todo')}>
        Open
      </button>
      <button type="button" onClick={() => status.set('done')}>
        Done
      </button>
      <TaskItems tasks={list.data() ?? []} />
    </div>
  )
}
```

### `useById`

`tasks.useById(id)` loads one record:

```tsx
function TaskDetail(props: { id: string }) {
  const task = tasks.useById(() => props.id)

  return (
    <article>
      <Async of={task} pending={<p>Loading…</p>} error={() => <p role="alert">The task could not be loaded.</p>}>
        {(data) => (
          <>
            <h2>{data().title}</h2>
            <p>Status: {data().status}</p>
          </>
        )}
      </Async>
    </article>
  )
}
```

Pass a function or a signal, as here, and another record is loaded when the id changes. With `tasks.useById(props.id)` the id is read once. While the id is `null` or `undefined`, nothing is loaded and `isPending()` is `true`; put a `<Show>` around the `<Async>` to say what is missing.

### `useSearch`

`tasks.useSearch(term)` takes a signal with the search text and sends it as `q`:

```tsx
function TaskSearch() {
  const term = signal('')
  const found = tasks.useSearch(term)

  return (
    <div>
      <input
        type="search"
        aria-label="Search tasks"
        value={term()}
        onInput={(e) => term.set(e.currentTarget.value)}
      />
      <Show when={found.isLoading()}>
        <p>Searching…</p>
      </Show>
      <TaskItems tasks={found.data() ?? []} />
    </div>
  )
}
```

With an empty text nothing is sent. `isPending()` is `true` then, because there is no data, so use `isLoading()` for the "Searching…" text. The second argument takes the same options as `useList`: `params`, `page`, `pageSize`, `staleTime` and `enabled` (in 0.61 only `params` and `staleTime`).

Each key press sends a request. To wait until the reader stops typing, keep the text of the input in a signal of its own and copy it to `term` with a delay:

```tsx
import { useDebouncedValue } from '@pyreon/hooks'

const text = signal('') // bind the input to this one
const term = signal('')
const settled = useDebouncedValue(text, 300)
effect(() => term.set(settled()))

const found = tasks.useSearch(term)
```

### Selecting a record from a list

The records are already in the list, so store only the id of the selected one:

```tsx
function TaskBrowser() {
  const list = tasks.useList()
  const selectedId = signal<string | null>(null)
  const find = (id: string | null) => list.data()?.find((task) => task.id === id)

  return (
    <div>
      <For each={list.data() ?? []} by={(task) => task.id}>
        {(task) => (
          <button
            type="button"
            aria-pressed={selectedId() === task.id}
            onClick={() => selectedId.set(task.id)}
          >
            {find(task.id)?.title}
          </button>
        )}
      </For>
      <Show when={find(selectedId())}>
        <p>Selected: {find(selectedId())?.title}</p>
        <button type="button" onClick={() => selectedId.set(null)}>
          Close
        </button>
      </Show>
    </div>
  )
}
```

If your server has more fields in the single record than in the list, load it with `tasks.useById(selectedId)`. This is a request of its own; it does not read the list. To use the selected id in several components, put it in a [store](/docs/store).

## Changing Data

The three hooks return the result of [`useMutation`](/docs/query#usemutation): `mutate`, `mutateAsync`, `isPending`, `isSuccess`, `isError`, `error`, `data` and `reset`. After a success, all data of the feature that is on the page is loaded again: lists, search results and single records.

### `useCreate`

`useCreate` sends `POST`:

```tsx
function AddExample() {
  const create = tasks.useCreate()

  return (
    <div>
      <button
        type="button"
        disabled={create.isPending()}
        onClick={() => create.mutate({ title: 'New task', status: 'todo' })}
      >
        {create.isPending() ? 'Saving…' : 'Add an example'}
      </button>
      <Show when={create.isError()}>
        <p role="alert">{String(create.error())}</p>
      </Show>
    </div>
  )
}
```

`mutate` does not throw. If you want to wait for the answer, use `mutateAsync`:

```ts
const create = tasks.useCreate()

const addTask = async () => {
  try {
    const task = await create.mutateAsync({ title: 'New task', status: 'todo' })
    console.log('The server saved', task.id)
  } catch (error) {
    console.error('Not saved', error)
  }
}
```

These hooks do not check the data with the schema. Only the form does.

### `useUpdate`

`useUpdate` sends `PUT` to the address of the record. It takes the `id` and the `data` to send:

```tsx
function ToggleDone(props: { task: Task }) {
  const update = tasks.useUpdate()
  const isDone = () => props.task.status === 'done'

  const toggle = () =>
    update.mutate({
      id: props.task.id,
      data: { ...props.task, status: isDone() ? 'todo' : 'done' },
    })

  return (
    <button type="button" disabled={update.isPending()} onClick={toggle}>
      {isDone() ? 'Open again' : 'Done'}
    </button>
  )
}
```

`data` is sent as you give it. With `PUT`, servers usually replace the whole record, so the example sends all fields. If your server takes only the changed fields, set [`updateMethod: 'PATCH'`](#adapting-an-existing-rest-api) and send only these.

In a row of `TaskItems`, write `<ToggleDone task={find(task.id) ?? task} />`.

#### How the optimistic update works

A record that you show with `useById(id)` changes at once, before the server has answered:

1. `data` is written into the stored record, and a running request for this record is cancelled.
2. If the request fails, the old record comes back.
3. If it succeeds, the record and the lists are loaded again, so you see what the server saved.

A list does not change before the server has answered.

### `useDelete`

`useDelete` sends `DELETE`. It takes the id:

```tsx
function DeleteTask(props: { id: string }) {
  const remove = tasks.useDelete()

  return (
    <button type="button" disabled={remove.isPending()} onClick={() => remove.mutate(props.id)}>
      Delete
    </button>
  )
}
```

## Forms

`tasks.useForm()` returns a form of [`@pyreon/form`](/docs/form). It has a field for each field of the schema, checks the input with the schema, and sends the values.

### Create mode (default)

`Field` in the quick start draws a label, the input and the error text. If you want your own markup, connect the parts yourself:

```tsx
function CreateTask() {
  const form = tasks.useForm({ onSuccess: () => form.reset() })

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <label {...form.labelProps('title')}>Title</label>
      <input {...form.register('title')} />
      <span {...form.errorProps('title')}>{form.errors().title}</span>

      <label {...form.labelProps('status')}>Status</label>
      <select {...form.register('status')}>
        <option value="todo">To do</option>
        <option value="in-progress">In progress</option>
        <option value="done">Done</option>
      </select>

      <button type="submit" disabled={form.pending()}>
        Create
      </button>
    </form>
  )
}
```

`form.errors().title` is the error text, a string, or `undefined`. An input is checked when the reader leaves it, and all of them are checked when the form is submitted.

Know what the form sends:

- **Every field of the schema, also those without an input.** Give a field that is not on the page its value with `initialValues`. If the schema refuses that value, the form is not sent, `form.error()` is set, and the console names the field in development.
- **No `id` for a new record.** The server makes the id. A create form leaves it out and does not ask for it, whatever rule the schema has for it. To send an id of your own, set it with `initialValues` or `form.setFieldValue('id', …)`, or put an input for it on the page. Then the rule applies. An edit form sends the `id` that the record came with.
- **Empty inputs.** An empty text input has the value `''`, not `undefined`. An optional e-mail address needs a rule that allows this: `z.email().or(z.literal(''))`. `Field` draws a text input for such a rule, so add `type="email"`.
- **Start values.** Text starts with `''`, a number with `0`, a boolean with `false`, an array with `[]`, an enum with its first value, a date and the `id` with `undefined`. A `.default(…)` in the schema wins. Change the start values with `initialValues`, in `defineFeature` or in `useForm`.

### `Field`

```tsx
<tasks.Field form={form} name="title" label="What is to do?" placeholder="Water the plants" />
```

The kind of input comes from the schema: a checkbox for `z.boolean()`, a select for `z.enum()`, a number or a date input, `type="email"` for `z.email()`, `type="url"` for `z.url()`, and a text input for everything else. The label comes from the name of the field, so `firstName` becomes "First Name". A field that is not optional has a `*` after the label and `aria-required`. An error is shown after the reader has left the input or submitted the form.

| Prop          | Description                                                   |
| ------------- | ------------------------------------------------------------- |
| `form`        | The form from `useForm()`, required                           |
| `name`        | The field of the schema, required                             |
| `label`       | Another label                                                 |
| `type`        | Another `type` for the input                                  |
| `options`     | Other values for a select                                     |
| `placeholder` | Text in an empty input                                        |
| `class`       | Class of the `<div>` around the field. Without it, `field`    |
| `inputClass`  | Class of the input                                            |

### Edit mode

With `mode: 'edit'` and an `id`, the form loads the record first and sends `PUT` to its address:

```tsx
function EditTask(props: { id: string; onSaved: () => void }) {
  const form = tasks.useForm({
    mode: 'edit',
    id: props.id,
    onSuccess: () => props.onSaved(),
  })

  return (
    <Show when={!form.record.pending()} fallback={<p>Loading…</p>}>
      <Show when={!form.record.error()} fallback={<p role="alert">The task could not be loaded.</p>}>
        <form method="post" onSubmit={form.handleSubmit}>
          <tasks.Field form={form} name="title" />
          <tasks.Field form={form} name="status" />
          <button type="submit" disabled={form.pending()}>
            Save
          </button>
          <Show when={form.error()}>
            <p role="alert">The task could not be saved.</p>
          </Show>
        </form>
      </Show>
    </Show>
  )
}
```

- `record.pending()` is `true` while the record is loaded, and `pending()` is `true` at that time too. Use `record.pending()` to choose what to show, so the form stays on the page while it saves.
- If the record cannot be loaded, `record.error()` holds the error and the form refuses to submit. Empty values never replace the real record. The same holds after a [sign-out](/docs/guides/signing-out) for a form that stays on the page: it is empty, `record.error()` says why, and it loads the record again when it is built again.
- The `id` is read once. To edit another record in the same place, build a new form for each id:

```tsx
<For each={[selectedId()]} by={(id) => id}>
  {(id) => <EditTask id={id} onSaved={closeEditor} />}
</For>
```

### Errors from the server

If the request fails, `form.error()` holds the error, and `onError` is called with it. To show errors next to the inputs, give them to the form. This example expects an answer such as `{ "errors": { "title": "This title is already used" } }`:

```tsx
class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly errors: Record<string, string>,
  ) {
    super(`The server answered with ${status}`)
  }
}

const tasks = defineFeature({
  name: 'tasks',
  schema: taskSchema,
  api: '/api/tasks',
  mapError: ({ status, body }) =>
    new ApiError(status, (body as { errors?: Record<string, string> } | undefined)?.errors ?? {}),
})

function CreateTask() {
  const form = tasks.useForm({
    onError: (error) => {
      if (error instanceof ApiError) form.setErrors(error.errors)
    },
  })

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <tasks.Field form={form} name="title" />
      <button type="submit">Create</button>
    </form>
  )
}
```

### `FeatureFormOptions`

| Option          | Type                             | Description                                                                 |
| --------------- | -------------------------------- | --------------------------------------------------------------------------- |
| `mode`          | `'create' \| 'edit'`             | `'create'` sends `POST`. `'edit'` loads the record and sends `PUT`. Default `'create'` |
| `id`            | `string \| number`               | The record to edit                                                          |
| `initialValues` | `Partial<TValues>`               | Start values. They win over the values from the schema and from `defineFeature` |
| `validateOn`    | `'blur' \| 'change' \| 'submit'` | When to check the input. Default `'blur'`                                   |
| `onSuccess`     | `(result: unknown) => void`      | Called with the answer after the record is saved                            |
| `onError`       | `(error: unknown) => void`       | Called when the record cannot be saved or, in edit mode, cannot be loaded   |

## Tables

`tasks.useTable(rows)` makes a table with one column for each field of the schema. `tasks.Table` draws it, with a sort button in each header and `aria-sort`:

```tsx
function TaskTable() {
  const list = tasks.useList()
  const view = tasks.useTable(() => list.data() ?? [], { columns: ['title', 'status'] })

  return (
    <div>
      <input
        type="search"
        aria-label="Filter tasks"
        value={view.globalFilter()}
        onInput={(e) => view.globalFilter.set(e.currentTarget.value)}
      />
      <tasks.Table
        of={view}
        empty={list.isPending() ? 'Loading…' : 'No tasks'}
        cell={{ status: ({ row }) => <strong>{row.status}</strong> }}
      />
    </div>
  )
}
```

The first argument is an array, or a function that returns one. The table does not load data itself. Sorting and filtering work on the rows that are in the page, not on the server.

| Prop of `Table` | Description                                                                              |
| --------------- | ---------------------------------------------------------------------------------------- |
| `of`            | The result of `useTable()`, required                                                     |
| `cell`          | For each column a function that draws the cell. It gets the `value` and the `row`        |
| `empty`         | Shown when there are no rows                                                             |
| `sortable`      | `false` draws headers without sort buttons                                               |
| `class`         | Class of the `<table>`                                                                   |

### Pages in the browser

With `pageSize` the table shows one page at a time. The methods are on `view.table`:

```tsx
function PagedTable() {
  const list = tasks.useList()
  const view = tasks.useTable(() => list.data() ?? [], { pageSize: 20 })

  return (
    <div>
      <tasks.Table of={view} />
      <button
        type="button"
        disabled={!view.table.getCanPreviousPage()}
        onClick={() => view.table.previousPage()}
      >
        Previous
      </button>
      <button
        type="button"
        disabled={!view.table.getCanNextPage()}
        onClick={() => view.table.nextPage()}
      >
        Next
      </button>
    </div>
  )
}
```

### `FeatureTableOptions`

| Option            | Type                          | Description                                                                    |
| ----------------- | ----------------------------- | ------------------------------------------------------------------------------ |
| `columns`         | `(keyof TValues & string)[]`  | The fields to show. Without it, all fields                                     |
| `columnOverrides` | one object for each field     | Options for a column, for example `{ status: { header: 'State', enableSorting: false } }`. See [Column Definitions](/docs/table#column-definitions) |
| `pageSize`        | `number`                      | Rows on a page. Without it, all rows are shown                                 |

### `FeatureTableResult`

| Property       | Type                                   | Description                                                                  |
| -------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| `table`        | `Table<FeatureTableFeatures, TValues>` | The TanStack Table object. It is an object, not a function                   |
| `sorting`      | `Signal<SortingState>`                 | The sorting. `view.sorting.set([{ id: 'title', desc: false }])` sorts by title |
| `globalFilter` | `Signal<string>`                       | The filter text                                                              |
| `columns`      | `FieldInfo[]`                          | The fields that are shown                                                    |

### Your own table markup

Install `@pyreon/table` and draw the table yourself. The parts are explained on the [Table](/docs/table) page:

```tsx
import { flexRender, flexRenderCell, visibleCells } from '@pyreon/table'

const ariaSort = { asc: 'ascending', desc: 'descending', none: 'none' } as const

function PlainTable() {
  const list = tasks.useList()
  const { table } = tasks.useTable(() => list.data() ?? [], { columns: ['title', 'status'] })

  return (
    <table>
      <thead>
        <tr>
          <For each={table.getFlatHeaders()} by={(header) => header.id}>
            {(header) => (
              <th scope="col" aria-sort={ariaSort[header.column.getIsSorted() || 'none']}>
                <button type="button" onClick={() => header.column.toggleSorting()}>
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </button>
              </th>
            )}
          </For>
        </tr>
      </thead>
      <tbody>
        <For each={table.getRowModel().rows} by={(row) => row.id}>
          {(row) => (
            <tr>
              <For each={visibleCells(table, row.id)} by={(cell) => cell.id}>
                {(cell) => <td>{flexRenderCell(table, row.id, cell.column.id)}</td>}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  )
}
```

A feature table can sort, filter and show pages. It cannot hide, order, pin, resize or group columns, expand rows or select them. For these, build the table with [`useTable`](/docs/table#registering-features) of `@pyreon/table`. `featureTableFeatures` is the feature set of a feature table, and `FeatureTableFeatures` is its type, for example for `ColumnDef<FeatureTableFeatures, Task>`.

## Your API

### API Conventions

`api` is the address of the list. The other addresses follow from it:

| Hook        | Method   | Address                                      |
| ----------- | -------- | -------------------------------------------- |
| `useList`   | `GET`    | `/api/tasks`                                 |
| `useById`   | `GET`    | `/api/tasks/:id`                             |
| `useSearch` | `GET`    | `/api/tasks?q=…`                             |
| `useCreate` | `POST`   | `/api/tasks`                                 |
| `useUpdate` | `PUT`    | `/api/tasks/:id`                             |
| `useDelete` | `DELETE` | `/api/tasks/:id`                             |
| `useForm`   | `POST` or `PUT` | `/api/tasks`, in edit mode `/api/tasks/:id` |

Data is sent and read as JSON. An answer with the status `204` has no data. A request without an answer fails after 30 seconds.

A status outside 200 to 299 is an error. The error has the `status`, the `message` from the JSON answer (or `GET /api/tasks failed: 500` if there is none), and `errors` if the answer contains them.

### Sending a token

Give your own `fetcher` to change the requests, for example to add a header:

```ts
const tasks = defineFeature({
  name: 'tasks',
  schema: taskSchema,
  api: '/api/tasks',
  fetcher: (url, init) => {
    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${getToken()}`)
    return fetch(url, { ...init, headers })
  },
})
```

`init.headers` is a `Headers` object. Copy it with `new Headers(…)`: `{ ...init.headers }` is empty, and the server would not know that the body is JSON.

### Adapting an existing REST API

Four options help with an API that works in another way:

```ts
const items = defineFeature({
  name: 'items',
  schema: itemSchema,
  api: '/v1/items',

  // Send PATCH instead of PUT.
  updateMethod: 'PATCH',

  // The list is inside an object: { items: [...], total: 3 }
  unwrapList: (body) => (body as { items: Item[] }).items,

  // Errors look like { error: { code: 'locked' } }
  mapError: ({ status, body }) =>
    new ApiError(status, (body as { error?: { code?: string } } | undefined)?.error?.code),

  // Each tenant has its own data.
  keyScope: () => ['tenant', currentTenant()],
})
```

- **`unwrapList`** is used by `useList` and `useSearch` and returns only the records. If you need other parts of the answer, such as the total number, write [your own query](#your-own-queries).
- **`mapError`** builds the error for a failed answer. It gets `status`, `body`, `method`, `url` and `headers`. `body` is `undefined` if the answer is not JSON.
- **`keyScope`** keeps the loaded data of different tenants or users apart. When `currentTenant()` changes, the data is loaded again. The value is not sent to the server: add it to the request in `fetcher`. A change that is still on its way belongs to the tenant for which it started.

An error that your `fetcher` throws arrives in `error()` as it is. Only an error that says that there was no connection, such as the `TypeError` of `fetch`, becomes a `NetworkError` with your error as its `cause`. See [Errors](/docs/http#errors) of `@pyreon/http` for the rules.

### Your own queries

For an address that the feature does not know, use `@pyreon/query` with a key from `tasks.queryKey()`. Then your query is loaded again after each change, like the others:

```ts
import { useQuery } from '@pyreon/query'

async function fetchOverdue(): Promise<Task[]> {
  const response = await fetch('/api/tasks/overdue')
  if (!response.ok) throw new Error(`The server answered with ${response.status}`)
  return response.json()
}

const overdue = useQuery<Task[]>(() => ({
  queryKey: [...tasks.queryKey(), 'overdue'],
  queryFn: fetchOverdue,
}))
```

`tasks.queryKey()` is `['tasks']`, and `tasks.queryKey('5')` is `['tasks', '5']`, the key of the record with the id `'5'`.

## Records that belong together

A task can hold the id of a user. Load the user with the hooks of the other feature, and fill a select from its list:

```tsx
const userSchema = z.object({ id: z.string(), name: z.string() })
const users = defineFeature({ name: 'users', schema: userSchema, api: '/api/users' })

const ticketSchema = z.object({
  id: z.string(),
  title: z.string().min(1, 'Please enter a title'),
  assigneeId: z.string().min(1, 'Please choose a person'),
})
type Ticket = z.infer<typeof ticketSchema>
const tickets = defineFeature({ name: 'tickets', schema: ticketSchema, api: '/api/tickets' })

function Assignee(props: { ticket: Ticket }) {
  const user = users.useById(() => props.ticket.assigneeId)

  return <p>Assigned to: {user.data()?.name ?? '…'}</p>
}

function NewTicket() {
  const people = users.useList()
  const form = tickets.useForm()

  return (
    <form method="post" onSubmit={form.handleSubmit}>
      <tickets.Field form={form} name="title" />

      <label {...form.labelProps('assigneeId')}>Assigned to</label>
      <select {...form.register('assigneeId')}>
        <option value="">Choose a person</option>
        <For each={people.data() ?? []} by={(user) => user.id}>
          {(user) => <option value={user.id}>{user.name}</option>}
        </For>
      </select>
      <span {...form.errorProps('assigneeId')}>{form.errors().assigneeId}</span>

      <button type="submit">Create</button>
    </form>
  )
}
```

Several components that ask for the same user share one request.

If your own components need to know which feature a field belongs to, write `assigneeId: reference(users)` in the schema. `reference()` accepts a string or a number, also an empty text, and `tickets.fields` then lists the field with `type: 'reference'` and `referenceTo: 'users'`. It works in an object schema of Zod, Valibot and ArkType. For a field that can be empty, wrap it as you wrap any other: `z.optional(reference(users))`.

## Schemas

### Validators & introspection

A schema does two jobs: it checks the input of a form, and it tells the feature which fields exist. Not every library can do both:

| Schema | Checks the form | Start values, `Field` and table columns | Type of a record |
| --- | --- | --- | --- |
| Zod | yes | yes | from the schema |
| Valibot, ArkType, [`s`](/docs/validate) and other [Standard Schema](https://standardschema.dev) libraries | yes | give `initialValues`, write inputs and tables yourself | `defineFeature<User>({ … })` |
| A field-type map: `{ id: 'string', done: 'boolean' }` | no | yes | `defineFeature<Todo>({ … })` |

The hooks that load and change data work with all of them. An example with Valibot:

```ts
import * as v from 'valibot'

type User = {
  id: string
  name: string
}

const users = defineFeature<User>({
  name: 'users',
  schema: v.object({ id: v.string(), name: v.pipe(v.string(), v.minLength(2)) }),
  api: '/api/users',
  initialValues: { id: '', name: '' }, // the fields of the form
})
```

Write the type with `type`, not with `interface`. For a table, use [`useTable`](/docs/table#basic-usage) of `@pyreon/table` with your own columns.

### `extractFields`

`tasks.fields` describes the fields of the schema. Use it for your own form or table components. `extractFields` does the same for a schema without a feature:

```ts
import { extractFields } from '@pyreon/feature'

const fields = extractFields(
  z.object({
    title: z.string(),
    views: z.number().optional(),
    status: z.enum(['draft', 'published']),
  }),
)
// [
//   { name: 'title', type: 'string', optional: false, label: 'Title' },
//   { name: 'views', type: 'number', optional: true, label: 'Views' },
//   { name: 'status', type: 'enum', optional: false, label: 'Status', enumValues: ['draft', 'published'] },
// ]
```

### `FieldInfo`

| Property       | Type                     | Description                                                                 |
| -------------- | ------------------------ | --------------------------------------------------------------------------- |
| `name`         | `string`                 | The name in the schema                                                      |
| `type`         | `FieldType`              | `'string'`, `'number'`, `'boolean'`, `'date'`, `'enum'`, `'array'`, `'object'`, `'reference'` or `'unknown'` |
| `optional`     | `boolean`                | Whether the field has `.optional()` or `.nullable()`                        |
| `label`        | `string`                 | The name as text: `firstName` becomes `First Name`, `created_at` becomes `Created At` |
| `enumValues`   | `(string \| number)[]`   | The values of an enum                                                       |
| `defaultValue` | `unknown`                | The value of `.default(…)`                                                  |
| `format`       | `'email' \| 'url'`       | For `z.email()` and `z.url()`                                               |
| `referenceTo`  | `string`                 | The name of the other feature, for a [`reference()`](#standalone-exports)   |

The last four are there only if the schema has them.

### `defaultInitialValues`

Makes the start values of a form from a list of fields:

```ts
import { defaultInitialValues } from '@pyreon/feature'

const values = defaultInitialValues(tasks.fields)
// { id: '', title: '', status: 'todo' }
```

## API Reference

### `defineFeature(config)`

Takes a [`FeatureConfig`](#featureconfig) and returns a [`Feature`](#return-value). Call it outside your components.

### `FeatureConfig`

| Option          | Type                             | Description                                                                    |
| --------------- | -------------------------------- | ------------------------------------------------------------------------------ |
| `name`          | `string`                         | Required. The first part of all query keys, so it must be unique in your app   |
| `schema`        | a schema or a field-type map     | Required. See [Validators & introspection](#validators-introspection)          |
| `api`           | `string`                         | Required. The address of the list, for example `'/api/tasks'`                  |
| `initialValues` | `Partial<TValues>`               | Start values for new records                                                   |
| `validate`      | `SchemaValidateFn<TValues>`      | Your own function that checks the whole form, in place of the schema           |
| `fetcher`       | `typeof fetch`                   | Sends the requests. Default: `fetch`                                           |
| `updateMethod`  | `'PUT' \| 'PATCH'`               | The method for changes. Default `'PUT'`                                        |
| `mapError`      | `(response) => Error`            | Builds the error for a failed answer                                           |
| `unwrapList`    | `(body: unknown) => TValues[]`   | Takes the records out of the answer                                            |
| `keyScope`      | `QueryKey \| (() => QueryKey)`   | Put before `name` in all query keys                                            |

### Return Value

`defineFeature` returns a `Feature<TValues>`:

| Property    | Type                                                                | Description                                   |
| ----------- | ------------------------------------------------------------------- | --------------------------------------------- |
| `useList`   | `(options?: ListOptions) => UseQueryResult<TValues[]>`              | [Loads the list](#uselist)                    |
| `useById`   | `(id) => UseQueryResult<TValues>`                                   | [Loads one record](#usebyid). `id` is a string, a number, or a function that returns one, `null` or `undefined` |
| `useSearch` | `(term: Signal<string>, options?: ListOptions) => UseQueryResult<TValues[]>` | [Searches](#usesearch)               |
| `useCreate` | `() => UseMutationResult<TValues, unknown, Partial<TValues>>`       | [Creates a record](#usecreate)                |
| `useUpdate` | `() => UseMutationResult<TValues, unknown, { id, data }>`           | [Changes a record](#useupdate)                |
| `useDelete` | `() => UseMutationResult<void, unknown, string \| number>`          | [Deletes a record](#usedelete)                |
| `useForm`   | `(options?: FeatureFormOptions) => FeatureFormState<TValues>`       | [A form](#forms): the `FormState` of `@pyreon/form` with `record.pending` and `record.error` |
| `useTable`  | `(rows, options?: FeatureTableOptions) => FeatureTableResult<TValues>` | [A table](#tables)                         |
| `Field`     | `(props: FieldProps<TValues>) => VNodeChild`                        | [Draws a field of a form](#field)             |
| `Table`     | `(props: TableProps<TValues>) => VNodeChild`                        | [Draws a table](#tables)                      |
| `queryKey`  | `(suffix?: string \| number) => QueryKey`                           | [The key for your own queries](#your-own-queries) |
| `fields`    | `FieldInfo[]`                                                       | [The fields of the schema](#extractfields)    |
| `name`, `api`, `schema` | `string`, `string`, `unknown`                           | What you passed in                            |

### Standalone exports

| Export                         | Description                                                                      |
| ------------------------------ | -------------------------------------------------------------------------------- |
| `extractFields(schema)`        | [Describes the fields of a schema](#extractfields)                               |
| `defaultInitialValues(fields)` | [Makes start values](#defaultinitialvalues)                                      |
| `createFieldComponent(fields)` | Makes a component like `tasks.Field` for any list of fields                      |
| `createTableComponent()`       | Makes a component like `tasks.Table`                                             |
| `featureTableFeatures`         | The feature set of `useTable`                                                    |
| `reference(feature)`           | [A field that holds the id of a record of another feature](#records-that-belong-together), for an object schema of Zod, Valibot or ArkType. `extractFields` reports it as `type: 'reference'` with `referenceTo` |
| `isReference(value)`           | Whether a value comes from `reference()`                                         |

### Exported types

`Feature`, `FeatureConfig`, `FeatureErrorResponse`, `FeatureFormOptions`, `FeatureFormState`, `FeatureTableOptions`, `FeatureTableResult`, `FeatureTableFeatures`, `InferSchemaValues`, `ListOptions`, `FieldInfo`, `FieldType`, `ReferenceSchema`, `FieldProps`, `TableProps`, `CellContext`.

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

<BenchCallout id="feature" />

<ComingFrom id="feature" />

<InlineSell id="form" />

<CrossSell id="feature" />
