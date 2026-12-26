import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — feature snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/feature](https://pyreon.dev/docs/reference/feature): Schema-driven CRUD primitives — define once, get queries, mutations, forms, and tables. defineFeature composes 4 packages internally (@pyreon/query, @pyreon/form, @pyreon/validation, @pyreon/table). All must be installed, and a QueryClient provider must be mounted in the component tree for the query hooks to work."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/feature — Schema-Driven CRUD

      Schema-driven feature factory for Pyreon. Define a validation schema (Zod / Valibot / ArkType) and an API base path once, and \`defineFeature\` auto-generates reactive hooks for listing, fetching, searching, creating, updating, deleting, form management, and table configuration. Composes \`@pyreon/query\`, \`@pyreon/form\`, \`@pyreon/validation\`, and \`@pyreon/table\` under the hood.

      \`\`\`typescript
      import { defineFeature } from '@pyreon/feature'
      import { computed, signal } from '@pyreon/reactivity'
      import { z } from 'zod'

      // 1. Define a feature from a validation schema + an API base path.
      //    \`schema\` is a real Zod / Valibot / ArkType validator (TValues is
      //    inferred from it); \`api\` is the string base path.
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
      \`\`\`

      > **Note**: defineFeature composes 4 packages internally (@pyreon/query, @pyreon/form, @pyreon/validation, @pyreon/table). All must be installed, and a QueryClient provider must be mounted in the component tree for the query hooks to work.
      >
      > **Schema is a validator — two jobs, different coverage**: The schema is a real validator, not a string map. It drives (1) VALIDATION — works for Zod OR any Standard Schema (Valibot / ArkType / modern Zod / \`s\`), errors routed to the right field; and (2) FIELD INTROSPECTION (auto form fields, table columns, create-form defaults) — Zod-ONLY. With a non-Zod schema, supply \`initialValues\` explicitly (useForm) and build tables via @pyreon/table directly; a one-time dev warning flags the empty-fields case. TValues is inferred from Zod’s \`_output\` / ArkType’s \`infer\`. Add a \`reference({ name })\` field for a foreign key.
      >
      > **A create form leaves out \`id\`**: The server makes the id, so a form in create mode neither asks for it nor sends it, whatever rule the schema has. To send your own, set it with \`initialValues\` or \`setFieldValue\`, or put an input for it on the page; then the rule applies. Any other field without an input is sent with its start value, and when the schema refuses it, \`form.error()\` is set. Only an \`id\` with a pattern of its own, in a schema of Valibot, ArkType or Zod 3, keeps a rule over several fields waiting: give such a feature a schema with an optional \`id\`.
      >
      > **API base path**: The \`api\` field is a plain string base path (e.g. \`/api/posts\`). REST endpoints are derived from it — \`GET /\` (list), \`GET /:id\` (item), \`POST /\` (create), \`PUT /:id\` (update), \`DELETE /:id\` (delete). There are no per-endpoint override fields; supply a custom \`fetcher\` for non-conventional transport.
      >
      > **Hook return shapes**: \`useList\` / \`useById\` / \`useSearch\` return @pyreon/query results (\`data\` is a Signal — \`useList\`’s is \`T[]\`). \`useCreate\` / \`useUpdate\` / \`useDelete\` return mutations (\`mutate(vars)\` + \`isPending()\`). \`useForm(options?)\` returns a @pyreon/form \`FormState\` (\`register\` / \`handleSubmit\` / \`pending\`). \`useTable(data, options?)\` returns \`{ table, sorting, globalFilter, columns }\`.
      "
    `)
  })

  it('renders to MCP api-reference entries', () => {
    const record = renderApiReferenceEntries(manifest)
    // defineFeature, reference, isReference, Table, Field, extractFields,
    // defaultInitialValues, createFieldComponent / createTableComponent
    expect(Object.keys(record).length).toBe(8)
  })
})
