/** `<feature.Field>` and `<feature.Table>` follow a signal behind their props (`@pyreon/test-utils/follows`). */
import { h, mergeProps } from '@pyreon/core'
import type { Props, VNodeChild } from '@pyreon/core'
import { QueryClient, QueryClientProvider } from '@pyreon/query'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import { z } from 'zod'
import { defineFeature } from '../define-feature'
import type { FieldProps } from '../field'
import type { TableProps } from '../table-render'

const schema = z.object({ id: z.number(), title: z.string(), role: z.enum(['admin', 'editor', 'viewer']), done: z.boolean() })

type Row = z.infer<typeof schema>

const ROWS: Row[] = [{ id: 1, title: 'Water the plants', role: 'editor', done: false }]

const Tasks = defineFeature<Row>({
  name: 'tasks',
  api: '/api/tasks',
  schema,
  fetcher: (async () => new Response(JSON.stringify(ROWS), { headers: { 'content-type': 'application/json' } })) as typeof fetch,
  initialValues: ROWS[0]!,
})

const around = (page: VNodeChild): VNodeChild => h(QueryClientProvider, { client: new QueryClient() }, page)

const Field = (props: Props) => h(Tasks.Field, mergeProps(props, { form: Tasks.useForm() }) as unknown as FieldProps<Row> & Props)
const Table = (props: Props) => h(Tasks.Table, mergeProps(props, { of: Tasks.useTable(ROWS) }) as unknown as TableProps<Row> & Props)

it('Field', async () => {
  const text = await follows<FieldProps<Row>>(
    Field,
    { label: ['Title', 'Task'], type: ['password', 'search'], placeholder: ['Water the plants', 'Buy milk'], class: ['field', 'field wide'], inputClass: ['input', 'input wide'] },
    { around, props: { name: 'title' } },
  )
  expect(summary(text)).toEqual([])
  // The select keeps the value of the form (`editor`) when its options change around it.
  const select = await follows<FieldProps<Row>>(Field, { options: [['admin', 'editor'], ['owner', 'viewer', 'editor']], inputClass: ['input', 'input wide'] }, { around, props: { name: 'role' } })
  expect(summary(select)).toEqual([])
  const box = await follows<FieldProps<Row>>(Field, { label: ['Done', 'Finished'], inputClass: ['box', 'box wide'] }, { around, props: { name: 'done' } })
  expect(summary(box)).toEqual([])
})

it('Table', async () => {
  const found = await follows<TableProps<Row>>(Table, { class: ['rows', 'rows wide'], sortable: [true, false], cell: 'a row stays the element of its record, and draws a cell once' }, { around })
  expect(summary(found)).toEqual([])
})
