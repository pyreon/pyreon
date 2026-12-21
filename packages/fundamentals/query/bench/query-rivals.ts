/**
 * @pyreon/query vs TanStack solid-query, vue-query and react-query, SWR and
 * Apollo Client — ⚠ happy-dom.
 *
 * Run: `bun run bench:rivals` (from packages/fundamentals/query). Harness and
 * measurement contract: `scripts/bench/rivals-harness.ts` (one process per
 * op × arm × round, cluster-bootstrap CI95 over processes, gate before timing).
 *
 * WHAT IS COMPARED — the full stack a user ships to put CACHED server data on
 * screen, because that is the only layer where Pyreon has its own code. Pyreon
 * query wraps `@tanstack/query-core`, so a bare cache read/write race
 * (`getQueryData` vs SWR's cache vs Apollo's `readQuery`) would time TanStack's
 * engine, not Pyreon. Each arm therefore goes cache → component → DOM text:
 *  - `cache write → DOM`: write new data for a key that one mounted component
 *    displays, and surface it in the DOM synchronously.
 *  - `mount+unmount (cache hit)`: mount a component that reads an already
 *    cached key (no fetch), render it to the DOM, unmount.
 * Every arm displays the same JSON text for the data, read back by the gate.
 *
 * Idiomatic per library (one component reading `data`):
 *  - Pyreon: `useQuery(() => ({ queryKey, queryFn, staleTime: Infinity }))`
 *    under `QueryClientProvider`; write with `client.setQueryData`.
 *  - solid-query: `useQuery(() => ({ ... }))` from `@tanstack/solid-query` under
 *    its `QueryClientProvider`, the text a reactive child. The SAME engine
 *    (query-core) on a fine-grained framework: with vue-query, the like-for-like
 *    peer of Pyreon here. Written with Solid's NON-JSX API (`solid-js/h` +
 *    `createComponent`), because this bench has no Solid JSX compile step; the
 *    hyperscript path does the same reactive work per update (one text effect)
 *    but is not what Solid's compiler emits. Solid is loaded from its BROWSER
 *    build (a bun `onLoad` plugin below): its `node` export condition is the
 *    SSR build, which has no reactivity.
 *  - vue-query: `useQuery({ ... })` from `@tanstack/vue-query` in a
 *    `defineComponent` render function (`h`, no SFC compile), the client
 *    provided by a parent component, mounted with Vue's `render()`.
 *  - react-query: the same options through `@tanstack/react-query`; write with
 *    `setQueryData`. https://tanstack.com/query/latest/docs/reference/QueryClient#queryclientsetquerydata
 *  - SWR: `useSWRImmutable(key, fetcher)` (SWR's documented equivalent of
 *    `staleTime: Infinity`), cache seeded and written with the global
 *    `mutate(key, data, { revalidate: false })`.
 *    https://swr.vercel.app/docs/revalidation#disable-automatic-revalidations ·
 *    https://swr.vercel.app/docs/mutation#mutate
 *  - Apollo Client: `InMemoryCache` + `client.writeQuery`, read with
 *    `useQuery(QUERY, { fetchPolicy: 'cache-only' })` from
 *    `@apollo/client/react`; no network link is reached
 *    (`ApolloLink.empty()`). Apollo NORMALIZES writes into its entity store
 *    (`__typename` + `id`) and re-reads the query from it — more work per
 *    write than a key→value cache, which is its documented design.
 *    https://www.apollographql.com/docs/react/caching/cache-interaction#writequery
 *
 * Apollo delivers a cache write to `useQuery` one microtask later, so the write
 * op awaits ONE microtask in every arm before committing (equal overhead).
 *
 * How each arm commits a write — through its library's OWN notify path:
 *  - The TanStack adapters (react-, solid-, vue-query) deliver observer updates
 *    through query-core's `notifyManager`, which by default schedules them on a
 *    `setTimeout(0)`. Every TanStack-engine arm (Pyreon's included) sets
 *    `notifyManager.setScheduler((cb) => cb())` (documented API), so the update
 *    reaches the framework inside the timed window instead of after a
 *    macrotask. Pyreon's `useQuery` subscribes to the observer directly and does
 *    not go through the scheduler, so the setting changes nothing for it.
 *  - React: the subscription (`useSyncExternalStore` in react-query, SWR and
 *    Apollo) schedules a SyncLane re-render of the reading COMPONENT, which
 *    React flushes in a microtask; the op's one-microtask yield lets it run,
 *    then `flushSync(() => {})` flushes anything still pending (Apollo, which
 *    delivers one microtask later). Until the 2026-12 fairness audit every
 *    React arm committed with `flushSync(() => root.render(Tree()))`, a ROOT
 *    re-render that no app performs on a cache write; the gate now asserts the
 *    shell above the provider does not re-render on a write.
 *  - Vue re-renders the reading component from its scheduler (a microtask),
 *    which the same one-microtask yield lets run. Solid and Pyreon update the
 *    text node synchronously.
 * React arms mount into ONE warm root (createRoot is per app, not per widget).
 *
 * ENGINE VERSIONS: each arm runs the query-core its adapter resolves, printed
 * in the footnote. With the current lockfile all four resolve the same
 * query-core build; if a future install splits them, the footnote shows it.
 *
 * BUNDLED: every arm runs from the production bundle (`ensureFolded`), so
 * Pyreon's `process.env.NODE_ENV` dev gates are constants as in a shipped app.
 * The exception is the Solid arm's modules, loaded at run time (`atRuntime`)
 * so the browser-build hook applies. Solid's browser build reads no
 * `NODE_ENV`; the TanStack modules the Solid arm loads (solid-query and its
 * query-core) get `process.env.NODE_ENV` replaced with "production" by the same
 * hook, which is what the bundler does for every other arm.
 *
 * NOT DONE: a Chromium run. happy-dom has no layout or paint, so this compares
 * JavaScript work per update only.
 *
 * Skipped: urql. `@urql/core`'s default document cache has no imperative write
 * (data enters only as an operation result through the exchange pipeline), and
 * Graphcache exposes writes only inside exchange `updates` callbacks, so there
 * is no idiomatic "write this key, show it" path to set against
 * `setQueryData`. A fetch-driven comparison would time the exchange pipeline
 * and promise scheduling, not cache → DOM.
 *
 * ⚠ happy-dom is a JavaScript DOM, not a browser: relative work is meaningful,
 * absolute times are not.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { ensureFolded } from '../../../../scripts/bench/ensure-folded'
import { runRivalBench, type Arm, type ArmFn } from '../../../../scripts/bench/rivals-harness'

// Run from the production bundle (NODE_ENV folded, as an app bundler does), not from source. See ensure-folded.ts.
// The Solid arm's modules are NOT in that bundle: `atRuntime` below loads them by a specifier the bundler cannot see,
// so they resolve at run time and pass through the `onLoad` hook that swaps in Solid's browser build.
ensureFolded(import.meta.path)

GlobalRegistrator.register()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false

// Solid's `node` export condition (which bun matches) is its SSR build: no reactivity, so solid-query would never
// update. Every module that resolves to a Solid SSR build (`dist/server.js` of solid-js, solid-js/web, solid-js/store),
// solid-query's own imports included, is LOADED from the matching BROWSER build instead, as a client bundler would
// resolve it. (A runtime `onResolve` is not consulted for these bare specifiers under bun; `onLoad` is.)
declare const Bun: {
  plugin(p: {
    name: string
    setup(build: {
      onLoad(o: { filter: RegExp }, cb: (args: { path: string }) => { contents: string; loader: 'js' }): void
    }): void
  }): void
}
const requireHere = createRequire(import.meta.url)
Bun.plugin({
  name: 'solid-browser-build',
  setup(build) {
    build.onLoad({ filter: /[\\/]solid-js[\\/](web[\\/]|store[\\/])?dist[\\/]server\.js$/ }, (args) => {
      const sub = /[\\/]web[\\/]dist/.test(args.path) ? 'web.js' : /[\\/]store[\\/]dist/.test(args.path) ? 'store.js' : 'solid.js'
      return { contents: readFileSync(args.path.replace(/server\.js$/, sub), 'utf8'), loader: 'js' }
    })
    // The Solid arm's TanStack modules load at run time (`atRuntime`), outside the folded bundle, and query-core
    // gates dev checks on `process.env.NODE_ENV` (on the `setQueryData` path among others). Fold it here exactly as
    // the bundler folds it for every other arm, so the Solid arm does not pay a per-call env read the others do not.
    build.onLoad({ filter: /[\\/]@tanstack[\\/](query-core|solid-query)[\\/].*\.js$/ }, (args) => ({
      contents: readFileSync(args.path, 'utf8').replace(/process\.env\.NODE_ENV/g, '"production"'),
      loader: 'js',
    }))
  },
})

/**
 * Import a module by a specifier only known at run time, so `bun build` (the folded bundle) leaves it out and the
 * runtime resolves it, through the Solid `onLoad` hook above. Used for the Solid arm only.
 */
function atRuntime<T>(specifier: string): Promise<T> {
  return import(specifier) as Promise<T>
}

/** The query-core version a package resolves (printed: the adapters do not all share one build). */
function queryCoreOf(pkg: string | null): string {
  try {
    // `null`: the query-core this package (@pyreon/query) itself resolves.
    const from = pkg === null ? requireHere : createRequire(requireHere.resolve(`${pkg}/package.json`))
    const core = from.resolve('@tanstack/query-core/package.json')
    return (JSON.parse(readFileSync(core, 'utf8')) as { version: string }).version
  } catch {
    return '?'
  }
}

type Id = 'pyreon' | 'solid-query' | 'vue-query' | 'react-query' | 'swr' | 'apollo'
const ARMS: readonly Arm<Id>[] = [
  { id: 'pyreon', label: 'Pyreon (@pyreon/query)' },
  { id: 'solid-query', label: 'TanStack solid-query (h)', pkg: '@tanstack/solid-query' },
  { id: 'vue-query', label: 'TanStack vue-query', pkg: '@tanstack/vue-query' },
  { id: 'react-query', label: 'TanStack react-query', pkg: '@tanstack/react-query' },
  { id: 'swr', label: 'SWR', pkg: 'swr' },
  { id: 'apollo', label: 'Apollo Client', pkg: '@apollo/client' },
]

/** Synchronous scheduler for query-core's notifyManager: see the header. */
const syncScheduler = (cb: () => void): void => cb()

let sink = 0
const KEY = 'bench-item'
type Item = { __typename: 'Item'; id: string; v: number }
const item = (v: number): Item => ({ __typename: 'Item', id: '1', v })
const text = (d: Item | undefined | null) => (d ? `v=${d.v}` : 'none')

/** One mounted component showing KEY; `write(v)` updates it and commits to the DOM. */
interface Harness {
  read(): string
  /** Write, yield ONE microtask (every arm), then commit. */
  write(v: number): Promise<void>
  /** Mount a fresh reader of the cached key, commit, unmount. Returns the text it rendered. */
  mountOnce(): string
  /** React arms: renders of the shell ABOVE the provider. A write must not re-render it. */
  shellRenders?: () => number
}

async function harness(id: Id): Promise<Harness> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const scratch = document.createElement('div')
  document.body.appendChild(scratch)

  if (id === 'pyreon') {
    const { h } = await import('@pyreon/core')
    const { mount } = await import('@pyreon/runtime-dom')
    const { QueryClient } = await import('@tanstack/query-core')
    const { QueryClientProvider, useQuery, notifyManager } = await import('../src/index')
    notifyManager.setScheduler(syncScheduler)
    const client = new QueryClient()
    client.setQueryData([KEY], item(0))
    const Comp = () => {
      const q = useQuery<Item>(() => ({
        queryKey: [KEY],
        queryFn: () => Promise.resolve(item(0)),
        staleTime: Number.POSITIVE_INFINITY,
      }))
      return h('span', null, () => text(q.data()))
    }
    mount(h(QueryClientProvider, { client }, h(Comp, {})), container)
    return {
      read: () => container.textContent ?? '',
      write: async (v) => {
        client.setQueryData([KEY], item(v))
        await Promise.resolve()
      },
      mountOnce: () => {
        const dispose = mount(h(QueryClientProvider, { client }, h(Comp, {})), scratch)
        const t = scratch.textContent ?? ''
        if (typeof dispose === 'function') dispose()
        return t
      },
    }
  }

  if (id === 'solid-query') {
    const { createComponent } = await atRuntime<typeof import('solid-js')>('solid-js')
    const { render } = await atRuntime<typeof import('solid-js/web')>('solid-js/web')
    const sh = (await atRuntime<typeof import('solid-js/h')>('solid-js/h')).default
    const { QueryClient, QueryClientProvider, useQuery, notifyManager } =
      await atRuntime<typeof import('@tanstack/solid-query')>('@tanstack/solid-query')
    notifyManager.setScheduler(syncScheduler)
    const client = new QueryClient()
    client.setQueryData([KEY], item(0))
    const Comp = () => {
      const q = useQuery<Item>(() => ({
        queryKey: [KEY],
        queryFn: () => Promise.resolve(item(0)),
        staleTime: Number.POSITIVE_INFINITY,
      }))
      return sh('span', null, () => text(q.data))
    }
    const tree = () =>
      createComponent(QueryClientProvider, {
        client,
        get children() {
          return createComponent(Comp, {})
        },
      })
    render(tree, container)
    return {
      read: () => container.textContent ?? '',
      write: async (v) => {
        client.setQueryData([KEY], item(v))
        await Promise.resolve()
      },
      mountOnce: () => {
        const dispose = render(tree, scratch)
        const t = scratch.textContent ?? ''
        dispose()
        return t
      },
    }
  }

  if (id === 'vue-query') {
    const { defineComponent, h: vh, provide, render } = await import('vue')
    const { QueryClient, VUE_QUERY_CLIENT, useQuery, notifyManager } = await import('@tanstack/vue-query')
    notifyManager.setScheduler(syncScheduler)
    const client = new QueryClient()
    client.setQueryData([KEY], item(0))
    const Provider = defineComponent({
      setup(_, { slots }) {
        provide(VUE_QUERY_CLIENT, client)
        return () => slots.default?.()
      },
    })
    const Comp = defineComponent({
      setup() {
        const q = useQuery({
          queryKey: [KEY],
          queryFn: () => Promise.resolve(item(0)),
          staleTime: Number.POSITIVE_INFINITY,
        })
        return () => vh('span', text(q.data.value as Item | undefined))
      },
    })
    const tree = () => vh(Provider, null, { default: () => vh(Comp) })
    render(tree(), container)
    return {
      read: () => container.textContent ?? '',
      write: async (v) => {
        client.setQueryData([KEY], item(v))
        await Promise.resolve()
      },
      mountOnce: () => {
        render(tree(), scratch)
        const t = scratch.textContent ?? ''
        render(null, scratch)
        return t
      },
    }
  }

  const React = (await import('react')).default
  const { createElement: h } = React
  const { createRoot } = await import('react-dom/client')
  const { flushSync } = await import('react-dom')
  const root = createRoot(container)
  const scratchRoot = createRoot(scratch)
  let Tree: () => React.ReactElement
  let write: (v: number) => void

  if (id === 'react-query') {
    const { QueryClient, QueryClientProvider, useQuery, notifyManager } = await import('@tanstack/react-query')
    notifyManager.setScheduler(syncScheduler)
    const client = new QueryClient()
    client.setQueryData([KEY], item(0))
    const Comp = () => {
      const q = useQuery({
        queryKey: [KEY],
        queryFn: () => Promise.resolve(item(0)),
        staleTime: Number.POSITIVE_INFINITY,
      })
      return h('span', null, text(q.data))
    }
    Tree = () => h(QueryClientProvider, { client }, h(Comp))
    write = (v) => client.setQueryData([KEY], item(v))
  } else if (id === 'swr') {
    const { mutate } = await import('swr')
    const useSWRImmutable = (await import('swr/immutable')).default
    await mutate(KEY, item(0), { revalidate: false })
    const fetcher = () => Promise.resolve(item(0))
    const Comp = () => {
      const { data } = useSWRImmutable<Item>(KEY, fetcher)
      return h('span', null, text(data))
    }
    Tree = () => h(Comp)
    write = (v) => {
      void mutate(KEY, item(v), { revalidate: false })
    }
  } else {
    const { ApolloClient, ApolloLink, InMemoryCache, gql } = await import('@apollo/client')
    const { ApolloProvider, useQuery } = await import('@apollo/client/react')
    const QUERY = gql`
      query Item {
        item {
          id
          v
        }
      }
    `
    const client = new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.empty() })
    client.writeQuery({ query: QUERY, data: { item: item(0) } })
    const Comp = () => {
      const { data } = useQuery<{ item: Item }>(QUERY, { fetchPolicy: 'cache-only' })
      return h('span', null, text(data?.item))
    }
    Tree = () => h(ApolloProvider, { client }, h(Comp))
    write = (v) => client.writeQuery({ query: QUERY, data: { item: item(v) } })
  }

  // The shell sits above the provider and is rendered ONCE. A cache write must re-render the reading component through
  // its subscription, never the shell: the gate checks `shellRenders`.
  let shells = 0
  const Shell = () => {
    shells++
    return Tree()
  }
  flushSync(() => root.render(h(Shell)))
  // Subscriptions attach in passive effects — let the mount settle.
  await new Promise((r) => setTimeout(r, 0))
  return {
    read: () => container.textContent ?? '',
    write: async (v) => {
      write(v)
      // The library's notify path schedules a SyncLane re-render of the reader, which React flushes in a microtask;
      // `flushSync(() => {})` then flushes anything still pending (Apollo delivers one microtask later). No root render.
      await Promise.resolve()
      flushSync(() => {})
    },
    shellRenders: () => shells,
    mountOnce: () => {
      flushSync(() => scratchRoot.render(Tree()))
      const t = scratch.textContent ?? ''
      flushSync(() => scratchRoot.render(null))
      return t
    },
  }
}

await runRivalBench<Id>({
  title: '@pyreon/query vs solid-query / vue-query / react-query / SWR / Apollo Client — ⚠ happy-dom',
  pyreon: 'pyreon',
  arms: ARMS,
  sink: () => sink,
  ops: {
    'cache write → DOM': {
      note: "one mounted reader; write new data for its key, yield one microtask (Apollo delivers on one); each framework commits through its own notify path (React: the reader's subscription re-render, then flushSync(() => {}) for what is still pending; no root re-render)",
      async: true,
      iters: 300,
      runs: 15,
      warmup: 1_000,
      make: async (id): Promise<ArmFn> => {
        const hn = await harness(id)
        let i = 0
        return async () => {
          await hn.write(++i)
          sink += hn.read().length
        }
      },
    },
    'mount+unmount (cache hit)': {
      note: 'mount a reader of an already-cached key, render, unmount (React arms reuse one warm root)',
      iters: 100,
      runs: 15,
      warmup: 500,
      make: async (id): Promise<ArmFn> => {
        const hn = await harness(id)
        return () => {
          sink += hn.mountOnce().length
        }
      },
    },
  },
  gate: async () => {
    for (const arm of ARMS) {
      const hn = await harness(arm.id)
      const fail = (what: string, got: string) => {
        throw new Error(`[correctness] ${arm.label}: ${what} — DOM reads "${got}"`)
      }
      if (hn.read() !== 'v=0') fail('initial cached data', hn.read())
      const shellsBefore = hn.shellRenders?.()
      await hn.write(7)
      if (hn.read() !== 'v=7') fail('write(7) committed', hn.read())
      await hn.write(8)
      if (hn.read() !== 'v=8') fail('write(8) committed', hn.read())
      if (hn.shellRenders && hn.shellRenders() !== shellsBefore) {
        throw new Error(
          `[correctness] ${arm.label}: a cache write re-rendered the shell above the provider (${shellsBefore} → ${hn.shellRenders()}); the arm must commit through the reader's subscription, not a root render`,
        )
      }
      const m = hn.mountOnce()
      if (m !== 'v=8') fail('fresh mount reads the cached value', m)
    }
  },
  footnotes: [
    '⚠ happy-dom. React and Vue arms include a component re-render + reconcile (that is how they surface a cache change); Pyreon and Solid update a text node. Apollo additionally normalizes each write. urql skipped: no imperative cache write in its documented API (see header).',
    `query-core per arm: Pyreon ${queryCoreOf(null)} · react-query ${queryCoreOf('@tanstack/react-query')} · solid-query ${queryCoreOf('@tanstack/solid-query')} · vue-query ${queryCoreOf('@tanstack/vue-query')}. TanStack-engine arms run notifyManager with a synchronous scheduler (see header). The Solid arm uses solid-js/h (no JSX compile step in this bench).`,
  ],
})
