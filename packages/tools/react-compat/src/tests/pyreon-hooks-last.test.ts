/**
 * What a `use…` of Pyreon makes lasts over the runs of a body: a form keeps what was typed, a query asks once, a table keeps its
 * sort. Its options are those of the last run. One table for all packages whose hooks make something; a new hook of one of them
 * needs a row here (`scripts/check-lasting-hooks.ts` finds it).
 */
import type { VNodeChild } from '@pyreon/core'
import { useDraggable, useDragMonitor, useDroppable, useFileDrop, useSortable } from '@pyreon/dnd'
import { defineFeature } from '@pyreon/feature'
import { useFlow } from '@pyreon/flow'
import { useFieldArray, useForm } from '@pyreon/form'
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useIsFetching,
  useIsMutating,
  useMutation,
  useMutationState,
  useQueries,
  useQuery,
  useStream,
  useSubscription,
} from '@pyreon/query'
import { mount } from '@pyreon/runtime-dom'
import { createSortedRowModel, rowSortingFeature, tableFeatures, useTable } from '@pyreon/table'
import { useFileDrop as useUploadDrop, useFilePicker, useUploader } from '@pyreon/upload'
import { useVirtualizer, useWindowVirtualizer } from '@pyreon/virtual'
import { hookRow as row, runHookRow } from '@pyreon/test-utils/compat'
import { ErrorBoundary, useState } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild
const wait = (ms = 15): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const file = (): File => new File(['text'], 'a.txt', { type: 'text/plain' })
const features = tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel() })

interface Item extends Record<string, unknown> {
  id: string
  title: string
}

const tasks = defineFeature<Item>({ name: 'tasks', schema: { id: 'string', title: 'string' } as never, api: 'http://tasks.test/tasks' })

const rows = [
  row('useForm', {
    use: (n, log) =>
      useForm({
        initialValues: { title: '' },
        validators: { title: (text) => (text === 'bad' ? `no, ${n}` : undefined) },
        onSubmit: async ({ title }) => {
          await wait(1)
          log.push(`${title} ${n}`)
        },
      }),
    read: (form) => [form.fields.title.value(), form.pending(), form.fields.title.error()],
    act: async (form) => {
      form.setFieldValue('title', 'my text')
      await form.handleSubmit()
      form.setFieldValue('title', 'bad')
      await form.handleSubmit()
    },
    shown: ['bad', false, 'no, 2'],
    log: ['my text 2'],
  }),
  row('useFieldArray', {
    use: (n) => useFieldArray([`first ${n}`]),
    read: (list) => list.items().map((item) => item.value()),
    act: (list) => list.append('second'),
    shown: ['first 0', 'second'],
  }),
  row('useQuery', {
    use: (n, log) =>
      useQuery(() => ({
        queryKey: ['one', n > 0],
        queryFn: async () => {
          log.push(`asks ${n}`)
          await wait(1)

          return { n }
        },
      })),
    read: (query) => [query.isFetching(), query.data()],
    shown: [false, { n: 1 }],
    log: ['asks 0', 'asks 1'],
  }),
  row('useQuery with a `select` that makes something new each time', {
    use: (n) => useQuery(() => ({ queryKey: ['names'], queryFn: async () => ['a', 'b'], select: (names) => new Map(names.map((name) => [name, n])) })),
    read: (query) => [...(query.data() ?? [])],
    shown: [['a', 2], ['b', 2]],
  }),
  row('two useQuery, one with what the other has brought', {
    use: (n, log) => {
      const user = useQuery(() => ({ queryKey: ['user', n], initialData: n === 2 ? { id: 'from the cache' } : undefined, staleTime: Infinity, queryFn: async () => ({ id: `user ${n}` }) }))
      const id = user.data()?.id
      const posts = useQuery(() => ({ queryKey: ['posts', id], enabled: id !== undefined, queryFn: async () => (log.push(`posts of ${id}`), `posts of ${id}`) }))

      return { user, posts }
    },
    kept: ({ posts }) => posts,
    read: ({ posts }) => posts.data(),
    shown: 'posts of from the cache',
    log: ['posts of user 0', 'posts of user 1', 'posts of from the cache'],
  }),
  row('useInfiniteQuery', {
    use: (n, log) =>
      useInfiniteQuery(() => ({
        queryKey: ['pages'],
        queryFn: async ({ pageParam }) => {
          log.push(`page ${pageParam} ${n}`)

          return { n }
        },
        initialPageParam: 0,
        getNextPageParam: (_last: unknown, pages: unknown[]) => pages.length,
      })),
    read: (query) => [query.isFetching(), query.data()?.pages],
    act: (query) => query.fetchNextPage(),
    shown: [false, [{ n: 0 }, { n: 2 }]],
    log: ['page 0 0', 'page 1 2'],
  }),
  row('useQueries', {
    use: (_, log) =>
      useQueries(() =>
        ['a', 'b'].map((name) => ({
          queryKey: [name],
          queryFn: async () => {
            log.push(name)

            return { name }
          },
        })),
      ),
    read: (queries) => [queries.pending(), queries.data()],
    shown: [false, [{ name: 'a' }, { name: 'b' }]],
    log: ['a', 'b'],
  }),
  row('useMutation', {
    use: (n, log) =>
      useMutation({
        mutationFn: async (text: string) => {
          await wait(1)

          return { text, n }
        },
        onSuccess: ({ text }) => void log.push(`${text} ${n}`),
      }),
    read: (mutation) => [mutation.isPending(), mutation.data()],
    act: (mutation) => mutation.mutateAsync('saved'),
    shown: [false, { text: 'saved', n: 2 }],
    log: ['saved 2'],
  }),
  row('useMutationState', {
    use: (n) => {
      const mutation = useMutation({ mutationKey: ['save'], mutationFn: async (text: string) => text })

      return { mutation, all: useMutationState(() => ({ filters: { mutationKey: ['save'] }, select: (of) => `${String(of.state.variables)} ${n}` })) }
    },
    kept: ({ all }) => all,
    read: ({ all }) => all(),
    act: ({ mutation }) => mutation.mutateAsync('one'),
    shown: ['one 2'],
  }),
  row('useIsFetching', {
    use: (n) => {
      useQuery(() => ({ queryKey: ['never'], queryFn: () => new Promise<string>(() => {}) }))

      return useIsFetching({ queryKey: [n === 2 ? 'never' : 'other'] })
    },
    read: (count) => count(),
    shown: 1,
  }),
  row('useIsMutating', {
    use: (n) => {
      const mutation = useMutation({ mutationKey: ['long'], mutationFn: () => new Promise<string>(() => {}) })

      return { mutation, count: useIsMutating({ mutationKey: [n === 2 ? 'long' : 'other'] }) }
    },
    kept: ({ count }) => count,
    read: ({ count }) => count(),
    act: ({ mutation }) => mutation.mutate(),
    shown: 1,
  }),
  row('useStream', {
    use: (n, log) =>
      useStream(
        async function* () {
          log.push(`opens ${n}`)
          yield { from: n }
          await wait(1)
          yield { from: n }
        },
        { onEvent: () => void log.push(`event ${n}`) },
      ),
    read: (stream) => [stream.status(), stream.events()],
    shown: ['closed', [{ from: 0 }, { from: 0 }]],
    log: ['opens 0', 'event 0', 'event 0'],
  }),
  row('useSubscription', {
    use: () => useSubscription({ url: 'ws://tasks.test/feed', enabled: false, onMessage: () => {} }),
    read: (feed) => feed.status(),
    shown: 'disconnected',
  }),
  row('useTable', {
    use: (n) =>
      useTable(() => ({
        features,
        // All of it is new in every run, as in a component that does not think about it.
        data: [{ name: 'a' }, { name: 'b' }],
        columns: [{ accessorKey: 'name' as const, header: `Name ${n}` }],
      })),
    read: (table) => [table.getRowModel().rows.map((of) => of.original.name), table.getAllColumns()[0]?.columnDef.header],
    act: (table) => table.setSorting([{ id: 'name', desc: true }]),
    shown: [['b', 'a'], 'Name 2'],
  }),
  row('useFlow', {
    use: (n, log) =>
      useFlow({
        nodes: [{ id: '1', position: { x: 0, y: 0 }, data: {} }],
        edges: [],
        nodesDraggable: n < 2,
        isValidConnection: () => log.push(`asked ${n}`) > 0,
      }),
    read: (flow) => [flow.nodes().map((node) => node.id), flow.config.nodesDraggable],
    act: (flow) => {
      flow.addNode({ id: '2', position: { x: 0, y: 0 }, data: {} })
      flow.isValidConnection({ source: '1', target: '2' })
    },
    shown: [['1', '2'], false],
    log: ['asked 2'],
  }),
  row('useVirtualizer', {
    use: (n) => useVirtualizer(() => ({ count: 10 + n, getScrollElement: () => null, estimateSize: () => 10 })),
    read: (list) => [list.totalSize(), list.virtualItems().length],
    shown: [120, 0],
  }),
  row('useWindowVirtualizer', {
    use: (n) => useWindowVirtualizer(() => ({ count: 10 + n, estimateSize: () => 10 })),
    read: (list) => [list.totalSize(), list.isScrolling()],
    shown: [120, false],
  }),
  row('useUploader', {
    use: (n, log) =>
      useUploader({
        transport: { upload: async () => ({ n }) },
        onDone: (sent) => void log.push(`${sent.name} ${n}`),
      }),
    read: (uploader) => [uploader.status(), uploader.files().map((sent) => sent.result())],
    act: (uploader) => uploader.add([file()]),
    shown: ['done', [{ n: 2 }]],
    log: ['a.txt 2'],
  }),
  row('useFilePicker', {
    use: (n, log) => useFilePicker({ accept: [`image/${n}`], onPick: (files) => void log.push(`${files.length} ${n}`) }),
    read: (picker) => [picker.files().length, picker.inputProps.accept],
    act: (picker) => (picker.inputProps.onChange as (event: unknown) => void)({ target: { files: [file()], value: '' } }),
    shown: [1, 'image/2'],
    log: ['1 2'],
  }),
  row('useFileDrop of @pyreon/upload', {
    use: (n, log) => useUploadDrop({ accept: ['text/plain'], onDrop: (files) => void log.push(`${files.length} ${n}`) }),
    read: (drop) => drop.isOver(),
    act: async (drop) => {
      const event = { dataTransfer: { types: ['Files'], items: [], files: [file()] }, preventDefault() {}, target: null }
      ;(drop.dropProps.onDrop as (event: unknown) => void)(event)
      await wait(1)
    },
    shown: false,
    log: ['1 2'],
  }),
  row('useDraggable', { use: () => useDraggable({ data: { id: 1 } }), read: (drag) => drag.isDragging(), shown: false }),
  row('useDroppable', { use: () => useDroppable({ onDrop: () => {} }), read: (drop) => [drop.isOver(), drop.overEdge()], shown: [false, null] }),
  row('useFileDrop of @pyreon/dnd', { use: () => useFileDrop({ onDrop: () => {} }), read: (drop) => drop.isOver(), shown: false }),
  row('useDragMonitor', { use: () => useDragMonitor({ onDrop: () => {} }), read: (monitor) => monitor.isDragging(), shown: false }),
  row('useSortable', {
    use: () => useSortable({ items: () => [{ id: 'a' }], by: (item) => item.id, onReorder: () => {} }),
    read: (list) => list.activeId(),
    shown: null,
  }),
  row('useForm of a feature', {
    use: () => tasks.useForm(),
    read: (form) => [form.fields.title.value(), form.record.pending()],
    act: (form) => form.setFieldValue('title', 'my text'),
    shown: ['my text', false],
  }),
  row('useTable of a feature', {
    use: () => tasks.useTable([{ id: '1', title: 'a' }, { id: '2', title: 'b' }], { columns: ['title'] }),
    kept: ({ table }) => table,
    read: ({ table, sorting, columns }) => [table.getRowModel().rows.map((of) => of.original.title), sorting().length, columns.map((of) => of.name)],
    act: ({ sorting }) => sorting.set([{ id: 'title', desc: true }]),
    shown: [['b', 'a'], 1, ['title']],
  }),
]

describe('what a hook of Pyreon makes lasts over the runs of a body', () => {
  it.each(rows)('%s', (_name, of) => {
    const client = new QueryClient()

    return runHookRow({ useState, jsx }, of, (page) => jsx(QueryClientProvider, { client, children: page }))
  })
})

it('the edit form of a feature is that of its record: what was typed for one is never sent to another', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname
    asked.push(`${init?.method ?? 'GET'} ${path}${init?.body ? ` ${String(init.body)}` : ''}`)

    return Response.json({ id: path.at(-1), title: `title of ${path.at(-1)}` })
  })
  let form!: ReturnType<typeof tasks.useForm>
  let open = (_: string): void => {}
  const Page = (): VNodeChild => {
    const [id, setId] = useState('1')
    open = setId
    form = tasks.useForm({ mode: 'edit', id })

    return `${id} ${form.record.pending() ? 'loads' : form.fields.title.value()}`
  }
  const root = document.createElement('div')
  const stop = mount(jsx(QueryClientProvider, { client: new QueryClient(), children: jsx(Page, {}) }), root)
  await wait()
  form.setFieldValue('title', 'typed for 1')
  await wait()
  expect(root.textContent).toBe('1 typed for 1')
  open('2')
  await wait()
  expect(root.textContent).toBe('2 title of 2')
  form.setFieldValue('title', 'typed for 2')
  await form.handleSubmit()
  await wait()
  stop()
  vi.unstubAllGlobals()
  expect(asked.filter((ask) => ask.startsWith('GET'))).toEqual(['GET /tasks/1', 'GET /tasks/2'])
  expect(asked.filter((ask) => !ask.startsWith('GET'))).toEqual(['PUT /tasks/2 {"id":"2","title":"typed for 2"}'])
})

it.each(['a query', 'a mutation'])('the failure of %s goes to the boundary once, by the `throwOnError` of the last run', async (which) => {
  const fails = async (): Promise<string> => {
    throw new Error('offline')
  }
  const failures: string[] = []
  let again = (_: number): void => {}
  let send = (): void => {}
  const Page = (): VNodeChild => {
    const [run, setRun] = useState(0)
    again = setRun
    const throwOnError = (error: Error): boolean => {
      failures.push(`${error.message} ${run}`)

      return true
    }
    const query = useQuery(() => ({ queryKey: ['a'], queryFn: fails, enabled: which === 'a query' && run > 1, retry: false, throwOnError }))
    const mutation = useMutation({ mutationFn: fails, throwOnError })
    send = () => mutation.mutate()

    return `${run} ${query.isError() || mutation.isError()}`
  }
  const root = document.createElement('div')
  const boundary = jsx(ErrorBoundary, { fallback: (error: unknown) => `boundary: ${(error as Error).message}`, children: jsx(Page, {}) })
  const stop = mount(jsx(QueryClientProvider, { client: new QueryClient(), children: boundary }), root)
  for (const run of [1, 2, 3]) {
    again(run)
    await wait(0)
    if (run === 1) expect(root.textContent).toBe('1 false')
    if (which === 'a mutation' && run === 3) send()
  }
  await wait()
  expect(root.textContent).toBe('boundary: offline')
  expect(failures).toEqual([`offline ${which === 'a query' ? 2 : 3}`])
  stop()
})
