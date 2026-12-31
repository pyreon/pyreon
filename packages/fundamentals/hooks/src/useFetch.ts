import { batch, isClient, signal, type Signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { onHookCleanup } from './lifecycle'

/**
 * The request options `useFetch` accepts.
 *
 * A deliberately SMALL subset of the web `RequestInit`, because every field
 * here must lower to both native targets. PMTC reads `method` / `headers` /
 * `body` off this object literal and builds a `PyreonHttpRequest`, and stops
 * the build at one it cannot send. Anything else has no native analogue and is
 * named in a warning. `body` is a STRING (serialize before calling) — a `FormData` or
 * `Blob` body has no shared-source meaning across three targets.
 */
export interface UseFetchInit {
  /** HTTP verb. Defaults to GET. */
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  /**
   * Request headers, as an object literal. A value may be a runtime string
   * (`` `Bearer ${token}` ``); it is read ONCE, when the request is built at
   * setup — on every target — so a value that changes later (a token after
   * sign-in) belongs in `useQuery`, whose `queryFn` builds the request on
   * each run. A value that may be `null` is refused natively with the fix
   * (`?? ''`), since the web would send the text `null`.
   */
  headers?: Record<string, string>
  /** Request body, already serialized. */
  body?: string
}

export interface UseFetchResult<T> {
  /** Decoded JSON result — `undefined` until the first successful fetch. */
  data: Signal<T | undefined>
  /**
   * The most recent failure — `undefined` on success / before first settle. A
   * promise that rejects without a reason is an `Error` here too.
   */
  error: Signal<unknown>
  /** True while a request is in flight. */
  pending: Signal<boolean>
  /** Re-run the fetch. Aborts any request still in flight. */
  refetch: () => void
}

/**
 * Thin reactive JSON fetch — `{ data, error, pending, refetch }`.
 *
 * The web half of Pyreon's multiplatform `useFetch<T>(url)` contract:
 * the SAME call in a shared `.tsx` source compiles to a `PyreonFetch<T>`
 * container on iOS (URLSession `.task {}` harness) and Android
 * (`LaunchedEffect` + kotlinx-serialization) via PMTC, while this
 * implementation runs on web. Deliberately thinner than
 * `@pyreon/query` — no cache, no dedup, no retries; reach for the
 * TanStack adapter when you need those.
 *
 * Fires once at component setup (client only — SSR renders the
 * not-yet-loaded state and the client fetch runs after hydration).
 * Each `refetch()` aborts the previous in-flight request, so a slow
 * stale response can never clobber a fresh one; unmount aborts too.
 *
 * Pass `init` for a non-GET request. On native it lowers to `PyreonHttp`
 * (URLSession on iOS, OkHttp on Android) — the layer that carries verbs,
 * headers and a body. The method must be a literal or a constant of the file
 * (PMTC bakes it into the emitted request), and so must an object that is
 * spread into `init` or its headers; the body and a header value may be any string expression
 * (`JSON.stringify(draft)`), evaluated as the request is built — once, at
 * mount, the moment this hook reads `init`. A method, a header or a body that
 * cannot cross stops the native build: a `POST` that goes out as a `GET` is
 * worse than a build that stops.
 *
 * @example
 * ```tsx
 * type Quote = { id: number; text: string }
 * const quotes = useFetch<Quote[]>('/api/quotes.json')
 * <Show when={quotes.pending}><Text>Loading…</Text></Show>
 * <For each={() => quotes.data() ?? []} by={(q) => q.id}>
 *   {(q) => <Text>{q.text}</Text>}
 * </For>
 * ```
 */
export function useFetch<T>(
  source: string | PromiseLike<T>,
  init?: UseFetchInit,
): UseFetchResult<T> {
  // A promise belongs to the run that asked for it. A request lasts, and another one is another request.
  return typeof source === 'string'
    ? _lasting(`useFetch ${init?.method} ${source} ${init?.body}`, null, () => makeFetch<T>(source, init))
    : makeFetch<T>(source, init)
}

function makeFetch<T>(source: string | PromiseLike<T>, init: UseFetchInit | undefined): UseFetchResult<T> {
  const data = signal<T | undefined>(undefined)
  const error = signal<unknown>(undefined)
  // Starts TRUE on every target — including the server, where the request
  // never fires. The client's first render is pending (it fires the request
  // during setup), so the SSR HTML must be the pending branch too; starting
  // false rendered "loaded, no data" on the server and "loading" on the
  // client, a hydration mismatch on every page that used the hook.
  const pending = signal(true)
  let controller: AbortController | null = null

  // An `@pyreon/http` endpoint CALL is the shape `@pyreon/native-compiler`
  // documents as the crossing surface — `useFetch<T>(getUser({ params }))`
  // lowers to a native fetch of the templated URL. On the web that call has
  // already fired the request and returns a promise, so the string path here
  // did `fetch(String(promise))` — a request for the literal `[object
  // Promise]` — while the endpoint's own rejection went unhandled and surfaced
  // as an uncaught page error. Adopting the promise is what makes the
  // documented shape mean the same thing on all three targets.
  if (typeof source !== 'string') {
    let disposed = false
    onHookCleanup(() => {
      disposed = true
    })
    Promise.resolve(source).then(
      (json) => {
        if (disposed) return
        batch(() => {
          data.set(json)
          error.set(undefined)
          pending.set(false)
        })
      },
      (err: unknown) => {
        if (disposed) return
        batch(() => {
          error.set(err ?? new Error('[Pyreon] useFetch: the promise rejected without a reason. Reject with an Error.'))
          pending.set(false)
        })
      },
    )
    // A settled promise cannot be re-issued, and this hook never held the URL
    // that produced it. Say so instead of silently doing nothing: the caller
    // wanted a new request and did not get one.
    const refetchPromise = (): void => {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[Pyreon] useFetch(): refetch() does nothing when the source is a promise — ' +
            'the request was already issued by whatever produced it. Pass a URL string, ' +
            'or drive the endpoint through useQuery, which owns its own refetch.',
        )
      }
    }
    return { data, error, pending, refetch: refetchPromise }
  }
  const url = source

  const refetch = (): void => {
    if (!isClient) return
    controller?.abort()
    const current = (controller = new AbortController())
    pending.set(true)
    fetch(url, {
      signal: current.signal,
      ...(init?.method ? { method: init.method } : {}),
      ...(init?.headers ? { headers: init.headers } : {}),
      ...(init?.body !== undefined ? { body: init.body } : {}),
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`[Pyreon] useFetch ${url}: HTTP ${res.status}`)
        }
        return res.json() as Promise<T>
      })
      .then((json) => {
        if (current.signal.aborted) return
        // Batched: three writes land in one flush, so a consumer reading
        // `data()` and `pending()` in the same effect sees the settled pair
        // instead of an intermediate "data arrived but still pending" state.
        batch(() => {
          data.set(json)
          error.set(undefined)
          pending.set(false)
        })
      })
      .catch((err: unknown) => {
        if (current.signal.aborted) return
        batch(() => {
          error.set(err ?? new Error(`[Pyreon] useFetch ${url}: the request failed without a reason.`))
          pending.set(false)
        })
      })
  }

  refetch()
  onHookCleanup(() => controller?.abort())

  return { data, error, pending, refetch }
}
