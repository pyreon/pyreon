import type { ExprIR, StatementIR, TypeIR } from '@pyreon/native-compiler/plugin-api'

/** The payload of a `query` declaration (see `recognizeQuery`). */
export interface QueryPayload {
  /** The decoded result type `T`. */
  type: TypeIR
  /** The literal fetch URL; absent when `urlExpr` or `valueExpr` took its place. */
  url?: string
  /** A RUNTIME fetch URL: a `template` the emit interpolates INSIDE the async harness. */
  urlExpr?: ExprIR
  /** A non-fetch `queryFn` returning the value directly. */
  valueExpr?: ExprIR
  /** The cache key — the `queryKey` array's literals colon-joined. */
  queryKey: string
  /** A RUNTIME cache key built from non-literal `queryKey` parts. */
  queryKeyExpr?: ExprIR
  /** `staleTime` in milliseconds (Swift converts to seconds). */
  staleMillis: number
  /**
   * `enabled` when it is not the literal `true`: the harness runs the request only while it holds, and re-evaluates
   * it when it changes (the web reads it tracked). Absent = always enabled.
   */
  enabled?: ExprIR
  method?: string
  headers?: Record<string, string>
  /**
   * Header values that are runtime expressions (an `Authorization` token), evaluated each time the harness BUILDS
   * the request. Literals stay in `headers`; header order carries no meaning in HTTP.
   */
  headerExprs?: Record<string, ExprIR>
  body?: string
  /** The endpoint client's lowered `use: [...]` middleware (an `@pyreon/http` expression), applied around the request. */
  middleware?: ExprIR
  /** The endpoint's request deadline in milliseconds (call → declaration → client → the web default). */
  timeoutMs?: number
  /** A body only known at runtime (a `json` value, `JSON.stringify(x)`), an expression of type `string` built per run. */
  bodyExpr?: ExprIR
  /** A streamed body (`multipart` / a raw `body`) from an endpoint `.query()`, built per run. */
  upload?: ExprIR
  /**
   * The answer the web's fetcher resolves as `undefined`, which TanStack fails as `<queryHash> data is undefined` rather
   * than decoding: `'empty'` is `@pyreon/http`'s `.json()` rule (a bodyless 204 / 205 / 304 or an empty body,
   * `PyreonHttpResponse.isNoContent`), `'204'` a helper that tests `res.status === 204` (`@pyreon/feature`). `queryHash`
   * is the web key's hash, a string expression. Only for a request sent through `PyreonHttp` (it reads the status).
   */
  undefinedData?: { readonly when: 'empty' | '204'; readonly queryHash: ExprIR }
}

/** The payload of a `stream` declaration (see `recognizeStream`). */
export interface StreamPayload {
  format: 'sse' | 'ndjson'
  /** `SseEvent<T>` (SSE) or the NDJSON line type. */
  itemType: TypeIR
  /** The decoded payload type `T`. */
  dataType: TypeIR
  sseText: boolean
  url: string
  urlExpr?: ExprIR
  method: string
  headers?: Record<string, string>
  accept?: string
  requestBody?: string
  requestBodyExpr?: ExprIR
  enabled?: ExprIR
  onEvent?: { param: string; body: StatementIR[] }
  events?: string[]
  lastEventId?: string
  reconnect: { attempts: number; delay: number; maxDelay: number; onEnd: boolean } | null
  maxEvents: number
}

/** The payload of an `infinite-query` declaration (see `recognizeInfiniteQuery`). */
export interface InfiniteQueryPayload {
  /** The decoded type of ONE page. */
  pageType: TypeIR
  /** The cache-key label — the `queryKey` array's literals colon-joined (the native runtime does not share a cache). */
  queryKey: string
  /** The literal fetch URL (a URL that never mentions the page parameter would fetch the same page forever). */
  url?: string
  /** The fetch URL as a template that interpolates the page parameter, built per request inside the harness. */
  urlExpr?: ExprIR
  /** The name the page parameter is bound to inside the URL template (`pageParam`, or the destructure's rename). */
  pageParamName: string
  /** `initialPageParam`, carried as a string. */
  initialParam: string
  /** The name `getNextPageParam`'s argument (the last page) is bound to. */
  lastPageName: string
  /** The field of the last page that holds the next parameter (`nextCursor`). */
  nextField: string
}
