import {
  type CompilerPlugin,
  type DeclEmitter,
  type ElementLowering,
  type ExtDecl,
  type ReceiverLowering,
  type ReceiverSite,
  type TypeIR,
} from '@pyreon/native-compiler/plugin-api'
import { queryDeclKotlin, queryLifecycleKotlin, streamDeclKotlin, streamLifecycleKotlin } from './kotlin'
import {
  MUTATE_ASYNC_TYPE,
  MUTATE_TYPE,
  MUTATION_FIELDS,
  mutateAsyncExpr,
  mutateExpr,
  mutationDeclKotlin,
  mutationDeclSwift,
  mutationFieldType,
  recognizeMutateCall,
  recognizeMutation,
  scanMutations,
} from './mutation'
import { infiniteDecl, infiniteReceiver, recognizeInfiniteQuery } from './infinite'
import { containerField, INFINITE_QUERY_TYPE, MUTATION_TYPE, QUERY_CLIENT_TYPE, QUERY_PLUGIN_NAME, QUERY_TYPE, STREAM_TYPE } from './names'
import { recognizeQuery, recognizeStream, scanQuery } from './recognize'
import {
  CLEAR_TYPE,
  clearExpr,
  INVALIDATE_TYPE,
  invalidateQueriesExpr,
  recognizeClear,
  recognizeInvalidateQueries,
  recognizeQueryClient,
  recognizeUnloweredClientMethod,
  recognizeUseQueryClient,
  scanQueryClient,
  UNLOWERED_CLIENT_METHODS,
} from './client'
import { queryStubs } from './stubs'
import { queryDeclSwift, queryLifecycleSwift, streamDeclSwift, streamLifecycleSwift } from './swift'
import type { QueryPayload, StreamPayload } from './types'

export { QUERY_PLUGIN_NAME }

/** A native `Error` — what the containers' `error` field holds on both runtimes. */
const ERROR_OBJECT: TypeIR = { kind: 'typeRef', name: 'Error', args: [] }

/** The fields a query container exposes as plain reads (the web reads them as signals). */
const QUERY_FIELDS: ReadonlySet<string> = new Set(['data', 'pending', 'isPending', 'isFetching', 'error'])
const STREAM_FIELDS: ReadonlySet<string> = new Set(['events', 'latest', 'status', 'error'])

/**
 * The property of an exact `<binding>.<prop>()` call or `<binding>.<prop>` read on the receiver
 * (the web's signal-read shape), or `undefined` for anything longer or not a plain field.
 */
function fieldOf(site: ReceiverSite, fields: ReadonlySet<string>): string | undefined {
  if (site.kind === 'call') {
    const callee = site.expr.callee
    if (site.expr.args.length !== 0 || callee.kind !== 'member' || callee.object.kind !== 'identifier') return undefined
    return fields.has(callee.property) ? callee.property : undefined
  }
  const read = site.expr
  if (read.object.kind !== 'identifier') return undefined
  return fields.has(read.property) ? read.property : undefined
}

/**
 * The `PyreonQuery` container and its harness, keyed by nothing but the payload (a {@link QueryPayload}). Exported so a
 * package whose hook IS a keyed query (`@pyreon/feature`'s `useList()`) declares the same container with the same
 * harness instead of a second copy of the runtime's driver.
 */
export const queryContainerDecl: DeclEmitter = {
  swift: queryDeclSwift,
  kotlin: queryDeclKotlin,
  lifecycle: {
    // A `.task` on a transparent conditional would restart forever (see `DeclLifecycle.stableHost`).
    stableHost: true,
    // After the compiler's own modifiers, in the order the fetch → query → stream harnesses always had.
    tailOrder: 20,
    swift: queryLifecycleSwift,
    kotlin: queryLifecycleKotlin,
  },
  // `<Suspense>` shows its fallback while ANY source is pending, `<ErrorBoundary>` while ANY failed.
  asyncState: {
    swift: (d, ctx) => ({ pending: `${ctx.ident(d.name)}.isPending`, error: `${ctx.ident(d.name)}.error != nil` }),
    kotlin: (d, ctx) => ({ pending: `${ctx.ident(d.name)}.isPending.value`, error: `${ctx.ident(d.name)}.error.value != null` }),
  },
  // `q.error()` is the optional error OBJECT on every layer, so `q.error()?.message` reads the error's message (the
  // web's `HttpError` / TanStack text) instead of a `message` member a native `Error` does not have. It is `null` while
  // there is none, as on the web, so `q.error() === null` asks what it says. `q.data()` is the
  // declared `useQuery<T>` type, optional (the web signal is `T | undefined`, Swift `T?`, Kotlin `MutableState<T?>`):
  // untyped, every computed over it (`computed(() => q.data()?.items ?? [])`) was Swift `Any` (#5212).
  typing: {
    callRead: (d, property) => {
      if (property === 'data') return optionalData((d.payload as unknown as QueryPayload).type)
      if (property === 'pending' || property === 'isPending' || property === 'isFetching') return { kind: 'boolean' }
      return property === 'error' ? { kind: 'union', branches: [ERROR_OBJECT, { kind: 'null' }] } : undefined
    },
    member: (d, property) => {
      // The property form is the native field itself, `T?` on both runtimes: a bare `T` here dropped the optional text
      // unwrap of `{q.data}` (Swift printed `Optional(…)`).
      if (property === 'data') return optionalData((d.payload as unknown as QueryPayload).type)
      if (property === 'pending' || property === 'isPending' || property === 'isFetching') return { kind: 'boolean' }
      return property === 'error' ? { kind: 'union', branches: [ERROR_OBJECT, { kind: 'null' }] } : undefined
    },
  },
}

/** `T | undefined`, without nesting a second optional layer on a `T` that already carries one. */
function optionalData(t: TypeIR): TypeIR {
  if (t.kind === 'union' && t.branches.some((b) => b.kind === 'null' || b.kind === 'undefined')) return t

  return { kind: 'union', branches: [t, { kind: 'undefined' }] }
}

const queryDecl: DeclEmitter = {
  // The declaration was a closed `query` compiler kind before it moved here; the struct names the
  // compiler derives from a declaration's shape hash it under that name, so emitted names did not move.
  legacyKind: 'query',
  ...queryContainerDecl,
}

const streamDecl: DeclEmitter = {
  legacyKind: 'stream',
  swift: streamDeclSwift,
  kotlin: streamDeclKotlin,
  lifecycle: { stableHost: true, tailOrder: 30, swift: streamLifecycleSwift, kotlin: streamLifecycleKotlin },
  typing: {
    // `s.events()` is an array of the item, `s.latest()` an optional one, `s.status()` a string;
    // `latest` and `error` are optional on every layer.
    callRead(decl: ExtDecl, property: string): TypeIR | undefined {
      const item = (decl.payload as unknown as StreamPayload).itemType
      switch (property) {
        case 'events':
          return { kind: 'array', element: item }
        case 'latest':
          return { kind: 'union', branches: [item, { kind: 'undefined' }] }
        case 'status':
          return { kind: 'string' }
        case 'error':
          return { kind: 'union', branches: [ERROR_OBJECT, { kind: 'undefined' }] }
        default:
          return undefined
      }
    },
  },
}

/**
 * `const m = useMutation<T>(ep.mutation())` → a `PyreonMutation<T>` container. Nothing runs at mount: each
 * `m.mutate(…)` / `m.mutateAsync(…)` call site builds and sends its own request (see `mutation.ts`). A call goes on when
 * the page has left, and has to know that it has: Compose tells the container it remembers, SwiftUI by a modifier.
 */
export const mutationDecl: DeclEmitter = {
  swift: mutationDeclSwift,
  kotlin: mutationDeclKotlin,
  lifecycle: { stableHost: true, tailOrder: 40, swift: (d, ctx) => [`.pyreonShows(${ctx.ident(d.name)})`] },
  typing: {
    callRead: (d, property) => mutationFieldType(d, property, true),
    member: (d, property) => mutationFieldType(d, property, false),
  },
}

export const mutationReceiver: ReceiverLowering = {
  swift: {
    expr(site, ctx) {
      const field = fieldOf(site, MUTATION_FIELDS)
      // A plain read is a property on both sides already; only `pending` has another name here.
      if (field === undefined || (site.kind !== 'call' && field !== 'pending')) return undefined
      return `${ctx.ident(site.receiver.name)}.${ctx.ident(containerField(field))}`
    },
  },
  kotlin: {
    expr(site, ctx) {
      const field = fieldOf(site, MUTATION_FIELDS)
      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${containerField(field)}.value`
    },
  },
}

/** The query client binding emits nothing: natively the client is the process-wide `PyreonQueryCache` its calls name. */
const queryClientDecl: DeclEmitter = { legacyKind: 'query-client', swift: () => '', kotlin: () => '' }

export const queryReceiver: ReceiverLowering = {
  swift: {
    // `q.data()` / `q.isPending()` → a plain @Observable property read. `refetch` is a real method
    // (parens preserved by the generic call emit), so it is not a field here.
    expr(site, ctx) {
      const field = fieldOf(site, QUERY_FIELDS)
      // A plain read is a property on both sides already; only `pending` has another name here.
      if (field === undefined || (site.kind !== 'call' && field !== 'pending')) return undefined
      return `${ctx.ident(site.receiver.name)}.${ctx.ident(containerField(field))}`
    },
  },
  kotlin: {
    // Compose `MutableState` fields: both the call form and the property form read `.value`.
    expr(site, ctx) {
      const field = fieldOf(site, QUERY_FIELDS)
      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${containerField(field)}.value`
    },
  },
}

const streamReceiver: ReceiverLowering = {
  swift: {
    expr(site, ctx) {
      if (site.kind !== 'call') return undefined
      const field = fieldOf(site, STREAM_FIELDS)
      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${field}`
    },
  },
  kotlin: {
    expr(site, ctx) {
      const field = fieldOf(site, STREAM_FIELDS)
      return field === undefined ? undefined : `${ctx.ident(site.receiver.name)}.${ctx.ident(field)}.value`
    },
  },
}

/** `<QueryClientProvider client={…}>` is TRANSPARENT on native: the web needs it to inject the client `useQuery` reads, the native `useQuery` is self-contained, so its children are the whole emit. */
const queryElements: readonly ElementLowering[] = [
  {
    module: '@pyreon/query',
    tags: ['QueryClientProvider'],
    emit: {
      swift(el, ctx) {
        if (el.children.length === 0) return 'EmptyView()'
        const pad = ctx.pad(ctx.indent + 2)
        const content = el.children.map((c) => pad + ctx.child(c, ctx.indent + 2)).join('\n')
        return `Group {\n${content}\n${ctx.pad(ctx.indent)}}`
      },
      kotlin(el, ctx) {
        if (el.children.length === 0) return ''
        const pad = ctx.pad(ctx.indent + 2)
        const content = el.children.map((c) => pad + ctx.child(c, ctx.indent + 2)).join('\n')
        return `Column {\n${content}\n${ctx.pad(ctx.indent)}}`
      },
    },
  },
]

/**
 * The `@pyreon/query` native plugin: `useQuery` (a keyed cache with stale-while-revalidate),
 * `useStream` (SSE / NDJSON over the native stream runtime), the client binding and its provider.
 * Shipped by `@pyreon/query` itself and discovered from its manifest (`pyreon.native.plugin`) when a
 * source file imports the package. Requests that name an `@pyreon/http` endpoint are resolved by that
 * plugin (`requires`), through `ParseContext.requests`.
 */
export const queryPlugin: CompilerPlugin = {
  name: QUERY_PLUGIN_NAME,
  apiVersion: 2,
  modules: ['@pyreon/query'],
  exportRoles: { useMutation: 'later', useQuery: 'later-options', useQueries: 'later-options', useInfiniteQuery: 'later-options' },
  scanModule: (scan) => {
    scanQuery(scan)
    scanMutations(scan)
    scanQueryClient(scan)
  },
  calls: {
    useQuery: recognizeQuery,
    useStream: recognizeStream,
    useMutation: recognizeMutation,
    useInfiniteQuery: recognizeInfiniteQuery,
    QueryClient: recognizeQueryClient,
    useQueryClient: recognizeUseQueryClient,
  },
  // A container is view state (`@State` / `remember`), which has no meaning at file scope.
  componentOnlyCalls: ['useMutation'],
  methodCalls: {
    mutate: recognizeMutateCall,
    mutateAsync: recognizeMutateCall,
    invalidateQueries: recognizeInvalidateQueries,
    clear: recognizeClear,
    ...Object.fromEntries(UNLOWERED_CLIENT_METHODS.map((m) => [m, recognizeUnloweredClientMethod])),
  },
  exprs: { [MUTATE_TYPE]: mutateExpr, [MUTATE_ASYNC_TYPE]: mutateAsyncExpr, [INVALIDATE_TYPE]: invalidateQueriesExpr, [CLEAR_TYPE]: clearExpr },
  destructureCalls: ['useQuery'],
  decls: {
    [QUERY_TYPE]: queryDecl,
    [STREAM_TYPE]: streamDecl,
    [QUERY_CLIENT_TYPE]: queryClientDecl,
    [MUTATION_TYPE]: mutationDecl,
    [INFINITE_QUERY_TYPE]: infiniteDecl,
  },
  receivers: { [QUERY_TYPE]: queryReceiver, [STREAM_TYPE]: streamReceiver, [MUTATION_TYPE]: mutationReceiver, [INFINITE_QUERY_TYPE]: infiniteReceiver },
  elements: queryElements,
  stubs: queryStubs,
}

export type { QueryPayload }
