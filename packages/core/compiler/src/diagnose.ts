/**
 * Browser-safe error-diagnosis catalog — extracted from `react-intercept.ts`
 * (PR: @pyreon/compiler/diagnose subpath) so it loads WITHOUT the TypeScript
 * compiler API.
 *
 * `react-intercept.ts` imports `typescript` (AST-based React-pattern
 * detection + code migration) — Node-only + heavy. `diagnoseError` and its
 * `ERROR_PATTERNS` are pure regex + strings with ZERO TS-API dependency, so
 * they live here and are re-exported from the browser-safe
 * `@pyreon/compiler/diagnose` subpath — enabling dev throw-time error
 * diagnosis in the browser (the vite-plugin dev error printer) without
 * dragging `typescript` into the client bundle.
 *
 * The `Diagnose Catalog` CI gate (scripts/check-diagnose-catalog.ts) counts
 * `ERROR_PATTERNS` entries in THIS file.
 */

export interface ErrorDiagnosis {
  cause: string
  fix: string
  fixCode?: string | undefined
  related?: string | undefined
}

export interface ErrorPattern {
  pattern: RegExp
  diagnose: (match: RegExpMatchArray) => ErrorDiagnosis
}

/**
 * The catalog itself.
 *
 * Exported so a test can hold the whole thing to a contract rather than
 * spot-checking the handful of entries someone happened to write an example
 * for. `diagnoseError` returns the FIRST match, so an entry that throws, that
 * renders an empty `fix`, or whose pattern is broad enough to swallow an
 * unrelated error is not a local defect — it changes what every entry below it
 * can ever answer. Adding a byte to the bundle is free: `diagnoseError`
 * already references it.
 */
/** Which new `@pyreon/compiler` subpath an export moved to (see the matching `ERROR_PATTERNS` entry). */
function compilerExportSubpath(name: string): 'analyze' | 'audits' | 'validate' {
  if (/^(?:analyzeValidate|emitSchemaSource|emitValidator|isEmittable)$/.test(name))
    return 'validate'
  if (/^(?:audit|formatTestAudit|formatIslandAudit|formatSsgAudit|generateContext)/.test(name))
    return 'audits'

  return 'analyze'
}

export const ERROR_PATTERNS: ErrorPattern[] = [
  {
    // #5425: `useColorMode()` in a handler, a timer or after an `await`.
    pattern: /useColorMode\(\) was called while no component was active/,
    diagnose: () => ({
      cause:
        '`useColorMode()` finds the provider through the component that is being set up. In an event handler, a timer or after an `await` there is none, so it follows the page and the system and ignores a `<ColorModeProvider>` or `<PyreonUI>` above the component.',
      fix: "Call `useColorMode()` in the component's setup, keep the accessor it returns, and call the accessor where you need the mode.",
      fixCode: `const Save = () => {
  const mode = useColorMode()   // in setup
  return <button onClick={() => save(mode())}>Save</button>
}`,
    }),
  },
  {
    // #5012: `@pyreon/runtime-server` (dev) when an effect / computed registers
    // with a server request scope that already ended.
    pattern: /effect\(\) or computed\(\) was created after its server request ended/,
    diagnose: () => ({
      cause:
        "An `effect()` or `computed()` was created after its server request ended: in a timer, an un-awaited promise, or a response body read after the handler returned. The request's reactive scope is already disposed, so it ran once and will never run again.",
      fix: 'Create it while the request is active. For a streamed response body, return `holdUntilBodyEnds(response, request)` (the server package): the request then stays open until the body has been sent, failed or been cancelled (a `text/event-stream` answer is held automatically). Long-lived reactivity belongs at module load. Work that outlives the response must not rely on request state: capture what it needs in a closure.',
      fixCode: `// API route: the effect lives as long as the body is open
GET: ({ request }) => holdUntilBodyEnds(new Response(new ReadableStream({
  start(c) { effect(() => c.enqueue(encode(price()))) },
}), { headers: { 'content-type': 'application/x-ndjson' } }), request)`,
    }),
  },
  {
    // Context ownership is LAZY: a component becomes its children's context
    // owner on its first provide(), so a provide() after children mounted is
    // invisible to them (dev warns from @pyreon/core's context.ts).
    pattern: /\b(?:provide|withContext)\(\) ran after this component had already mounted children/,
    diagnose: () => ({
      cause:
        "`provide()` ran after the component's children had already mounted: late in the setup body (after a child component was built or mounted), in `onMount`, or in an effect. A component becomes its children's context owner on its FIRST `provide()`, so those children resolve context through the parent's owner and never see the value.",
      fix: 'Call `provide()` at the top of the component body, before it builds or returns any children. For a value that changes later, provide a reactive context once (`createReactiveContext` + `provide(ctx, () => value())`) and update the signal instead of providing again.',
      fixCode: `const ThemeCtx = createReactiveContext('light')

function ThemeProvider(props) {
  const theme = signal('light')
  provide(ThemeCtx, () => theme())   // first, before children
  onMount(() => theme.set(readSavedTheme()))   // later changes go through the signal
  return props.children
}`,
    }),
  },
  {
    // #5084: the data-endpoint client is a separate value, `serverData()`; a
    // hand-written router with `hasServerLoader` routes and no client fails.
    pattern: /has (?:a server loader \(hasServerLoader\)|middleware on the server \(hasServerMiddleware\)), but this router has no server-data client/,
    diagnose: () => ({
      cause:
        "A route record carries `hasServerLoader` (its data comes from zero's data endpoint) or `hasServerMiddleware` (a server decides whether the page may be shown), but the router has no client to ask the server. The client is a separate value, the router's `serverData()`, so apps without such routes do not bundle it. zero's generated routes attach it to each such record; a hand-written router must pass it.",
      fix: 'Pass the client to the router: `createRouter({ routes, serverData: serverData() })`, or put `serverData: serverData()` on those records.',
      fixCode: `const router = createRouter({ routes, mode: 'history', serverData: serverData() })`,
    }),
  },
  {
    // #5084: something in front of zero's data endpoint answered a client
    // navigation's data request with a page (a gate redirect fetch followed,
    // a 401/403, a proxy or SPA fallback), and the router could not load it
    // as a document (the URL already on screen, a hash/memory router, a path
    // that is not a plain same-origin path). Older routers threw the raw
    // status instead.
    pattern:
      /server answered the data request for[^\n]*with a page instead of loader data|data endpoint returned HTTP 40[13]\b/i,
    diagnose: () => ({
      cause:
        "A client navigation to a route with a server loader fetches `/_pyreon/data?path=<page>`, and what answered was a page, not loader data: a middleware redirect, a 401/403 from a gate, or a proxy, CDN or SPA fallback in front of the data endpoint. The router loads such a page as a document so the visitor sees what a full page load shows — except when that would loop (the URL is already on screen: the app's first navigation or a revalidate), when the router is in hash or memory mode, or when the path is not a plain same-origin path. Then it fails the navigation with this message. Older routers threw `data endpoint returned HTTP 401` into the route error boundary.",
      fix: "Check what answers `/_pyreon/data` for that path (the browser network tab shows it). A gate on the page should answer data requests the way zero's `createServer` translates them (upgrade zero: a middleware redirect becomes a client redirect, a refusal a document load). In front of a static host or CDN, route `/_pyreon/data` to the server instead of the SPA fallback. Use `mode: 'history'` with server loaders.",
      fixCode: `// A gate that refuses: zero turns its 401 into a document load of the page,
// and a full page load still gets the gate's own response.
export const middleware = requireUser({ redirectTo: '/login' })

// netlify.toml / vercel.json: send the data endpoint to the server, not to index.html
// [[redirects]] from = "/_pyreon/data" to = "/.netlify/functions/server" status = 200`,
    }),
  },
  {
    // #5136: a zero server action's browser caller (direct call, <Form>,
    // the submission hook) got an answer that is not the action's own outcome.
    // Production keeps only this short form; development appends the case.
    pattern: /\[Pyreon\] Action failed: HTTP (\d{3})/,
    diagnose: (m) => {
      const status = Number(m[1])
      const foreign = status < 300
      return {
        cause: foreign
          ? `A zero server action was called from the browser and the answer (HTTP ${status}) did not come from the action endpoint: zero marks every answer it sends with the \`X-Zero-Action-Answer\` header, and this one has none. Something else answered \`<base>/_zero/actions/<id>\` or the page POST: a static host, a CDN or an SPA fallback serving index.html, or an API route on the same path.`
          : `A zero server action was called from the browser and the request ended with HTTP ${status} before the action answered: a proxy, load balancer, CDN or hosting rule in front of the zero server refused or failed it (a gate inside zero's own pipeline answers with a marked envelope and a message of its own). With the action endpoint's own mark but an unreadable body, the response was cut off or rewritten on the way.`,
        fix: "Open the browser network tab and look at the request to `<base>/_zero/actions/<id>` (direct call) or the page POST with `?_action=<id>` (a form submission): it must reach the zero server (its `createServer`). Route both to the server on your host instead of the static or SPA fallback, and let them through any proxy rule. A development build prints the case in full.",
        fixCode: `// netlify.toml / vercel.json: actions go to the server, never to index.html
// [[redirects]] from = "/_zero/actions/*" to = "/.netlify/functions/server" status = 200`,
      }
    },
  },
  {
    // #5136: a direct call of a server action with a File, Blob or FormData
    // anywhere in its argument (JSON would send it as {}).
    pattern: /Server action \S+ was called directly with (?:a binary argument|a File|a Blob|FormData)/,
    diagnose: () => ({
      cause:
        'A zero server action was called directly (`await action(input)`) with a File, Blob or FormData somewhere in `input`. A direct call sends its argument as JSON, which turns binary values into `{}`, so the call is refused before anything is sent.',
      fix: 'Submit files as a form instead: zero\'s `<Form action={action}>`, or its submission hook\'s `submit(formData)`. Both send multipart form data, and the handler reads the file from `ctx.formData`.',
      fixCode: `<Form action={uploadAvatar}>
  <input type="file" name="avatar" />   {/* the handler reads ctx.formData.get('avatar') */}
</Form>`,
    }),
  },
  {
    // #5136: a server action's redirect target that is neither an http(s)
    // URL nor a same-origin path (the router's classifyRedirectTarget warns
    // with the reason in development).
    pattern: /Action redirect to "[^"\n]*" is not navigable/,
    diagnose: () => ({
      cause:
        'A zero server action (or a gate in front of it) redirected to a target the browser must not navigate to: a `javascript:`/`data:` URL or another scheme, or a protocol-relative `//host` path. The caller did not navigate; a direct call rejects with this error and a form submission shows it as its error.',
      fix: 'Redirect to a root-relative path (`redirect(\'/dashboard\')`) for an in-app page, or to an absolute `https://` URL to leave the site.',
      fixCode: `throw redirect('/dashboard')                    // in-app
throw redirect('https://id.example.com/login')   // another site`,
    }),
  },
  {
    // A loader's notFound() answered HTTP 500: on router versions
    // before the loader-not-found fix, every path that ran loaders (SSR
    // preload, the /_pyreon/data endpoint) treated the branded error like any
    // other loader failure.
    pattern:
      /SSR render failed[^\n]*\bNot Found\b|data endpoint returned HTTP 500|notFound\(\)[^\n]*\b(?:500|Internal Server Error)\b/i,
    diagnose: () => ({
      cause:
        "A route `loader` / `serverLoader` threw `notFound()`. On router versions before the loader-not-found fix, SSR treated it like any loader failure (`[Pyreon] SSR render failed … Error: Not Found`, HTTP 500), the `/_pyreon/data` endpoint answered 500 (`[Pyreon Router] data endpoint returned HTTP 500` on client navigation), and an isomorphic loader's `notFound()` went to `onError` and rendered the page with `undefined` data.",
      fix: 'Upgrade the router package (and zero, for the data endpoint). A loader\'s `notFound()` now puts the route in the not-found state: it renders the nearest `notFoundComponent` / `_404.tsx` inside its layouts, SSR answers HTTP 404 (string and stream), the data endpoint answers `{ notFound: true }`, and the hydrating client resolves the same page. Add a `_404.tsx` (or `notFoundComponent`) for a styled page; without one the response is still a 404. Remove any middleware that worked around the 500.',
      fixCode: `// routes/_404.tsx — rendered inside _layout.tsx for unmatched URLs AND loader notFound()
export default function NotFound() { return <h1>Not found</h1> }

// routes/items/[id].server.ts — notFound is exported by the router package
export async function serverLoader({ params }) {
  const item = await db.items.find(params.id)
  if (!item) notFound()   // -> HTTP 404 with _404.tsx, not a 500
  return item
}`,
    }),
  },
  {
    // Router 0.54 moved its server-only loader passes off the router object
    // (client bundles stop carrying them): `router.preload` and
    // `router.runServerLoaders` are gone. Old call sites throw a TypeError.
    pattern: /router\.(preload|runServerLoaders) is not a function/i,
    diagnose: (m) =>
      m[1] === 'runServerLoaders'
        ? {
            cause:
              '`router.runServerLoaders` was removed in router 0.54: the single-fetch data endpoint\'s worker is a free function now, so client bundles do not carry it.',
            fix: 'Call `runServerLoaders(router, path, request)`, exported next to `createRouter`. `pyreon upgrade` rewrites it (codemod `router-server-loader-functions`).',
            fixCode: `const result = await runServerLoaders(router, path, request)`,
          }
        : {
            cause:
              '`router.preload` was removed in router 0.54. Its server half (running loaders) became the free function `preloadRoute`, and its components-only form became `router.preloadComponents`, so client bundles do not carry the loader pass.',
            fix: 'In an SSR/SSG host (components AND loaders, with the request): `await preloadRoute(router, path, request)`. To warm only the route\'s lazy components (hydration, link prefetch, the former `{ skipLoaders: true }`): `await router.preloadComponents(path)`. `pyreon upgrade` rewrites both (codemod `router-server-loader-functions`).',
            fixCode: `// server render
await preloadRoute(router, path, request)
// code only (client)
await router.preloadComponents(path)`,
          },
  },
  {
    // Dev-only warning: `preloadComponents` received the old `preload`
    // arguments (a request / `{ skipLoaders }`) — usually a mechanical rename.
    pattern: /\[Pyreon Router\] router\.preloadComponents\(path\) takes one argument and never runs loaders/,
    diagnose: () => ({
      cause:
        '`router.preloadComponents(path)` was called with extra arguments, typically the request from a renamed `router.preload(path, request)` call. It only loads the route\'s lazy components and never runs loaders, so a server render built on it would have no loader data.',
      fix: 'For a server render call `preloadRoute(router, path, request)` (components AND loaders). Keep `router.preloadComponents(path)`, with the path only, for code-only warming on the client.',
      fixCode: `await preloadRoute(router, path, request)`,
    }),
  },
  {
    pattern: /initialIndex\b[^\n]*\bis outside initialEntries/,
    diagnose: () => ({
      cause:
        "`createRouter({ mode: 'memory', initialEntries, initialIndex })` got an `initialIndex` that is not a position in `initialEntries` (negative, past the end, or not a whole number). The router clamps it into range and starts there, so the app opens on a different entry than the one asked for.",
      fix: 'Pass an index that exists in the list: `0` is the first entry and `initialEntries.length - 1` the last. Leave `initialIndex` out to start on the last entry, which is what a history that was navigated through looks like.',
      fixCode: `const entries = ['/', '/users', '/users/2']
const router = createRouter({
  routes,
  mode: 'memory',
  initialEntries: entries,
  initialIndex: entries.length - 1, // start on /users/2; router.back() goes to /users
})`,
    }),
  },
  {
    pattern: /mode: 'memory' does not follow the external redirect/,
    diagnose: () => ({
      cause:
        "A guard or a `redirect` in a memory-mode router pointed at an external URL (another origin, or a non-route scheme). A hash or history router follows that by navigating the page. A memory router is embedded in a page it does not own (a demo, a widget, a test), so it cancels the navigation instead of replacing the host page.",
      fix: 'Decide who owns the page. If leaving it is intended, do it yourself from the guard with `window.location.assign(url)` and return `false`. If the link should stay inside the embedded app, redirect to a route path of the memory router.',
      fixCode: `beforeEnter: (to) => {
  if (to.path === '/billing') {
    window.location.assign('https://billing.example.com') // leaving the host page on purpose
    return false
  }
}`,
    }),
  },
  {
    pattern: /An effect cleanup threw while a request ended/,
    diagnose: () => ({
      cause:
        "A cleanup registered during a server render threw when the request ended. The server stops every `effect()` and `computed()` a component created once the response is done, and runs their cleanups (`onCleanup`, the function an effect returns). The HTML was already produced, so the response is unaffected; the error is logged because a cleanup that throws may have left a listener, a timer or a connection behind.",
      fix: 'Find the cleanup from the stack that follows this line and make it safe to run on the server: guard browser-only teardown (`removeEventListener`, `observer.disconnect()`), and do not assume the setup half ran. Work that only makes sense in the browser belongs in `onMount`, which never runs during a server render.',
      fixCode: `effect(() => {
  const id = setInterval(tick, 1000)
  onCleanup(() => clearInterval(id)) // safe on the server and the client
})

onMount(() => {
  window.addEventListener('resize', onResize)
  return () => window.removeEventListener('resize', onResize) // browser only
})`,
    }),
  },
  {
    pattern: /A request-end callback threw/,
    diagnose: () => ({
      cause:
        "Something registered to run when a server request ends threw. Today that is the removal of an error handler that was registered during the request (`registerErrorHandler` called in middleware, a component or a loader is removed when the request's last part, the page render and any streamed body, has finished). The response was already produced, so it is unaffected; the error is logged because the handler may have stayed registered.",
      fix: 'Read the stack that follows this line. An error handler registered during a request is removed by the framework; do not wrap or replace the unregister function it returns. A handler that should receive every error belongs at startup, outside any request.',
      fixCode: `// startup (once): receives every error, stays registered
registerErrorHandler(reportToSentry)

// middleware: receives only this request's errors, removed when it ends
const tagRequest: Middleware = (ctx) => {
  registerErrorHandler((e) => log(ctx.req.headers.get('x-request-id'), e))
}`,
    }),
  },
  {
    // runtime-server (`request-callbacks.ts`): only the handler of
    // `setErrorHandler` can throw here; `reportError` catches the others.
    pattern: /\[Pyreon SSR\] An error handler threw/,
    diagnose: () => ({
      cause:
        'An effect or a listener that was created during a server request threw, and the handler given to `setErrorHandler` threw while it handled that error. This line shows the error of the handler. The code that wrote the signal or the store went on, and `registerErrorHandler` did not hear the first error.',
      fix: 'Read the stack that follows this line and correct the handler: it must not throw. Prefer `registerErrorHandler`: a throw in one of its handlers is caught, and the others still run.',
      fixCode: `// startup (once): receives every error
registerErrorHandler((ctx) => report(ctx.error))`,
    }),
  },
  {
    pattern: /Disposing the request registry \([^)]*\) threw/,
    diagnose: () => ({
      cause:
        "When a server render ends, each per-request registry (stores from `defineStore`, state-tree models, and other packages that keep per-request instances) is disposed so nothing created for one request outlives it. One instance's `dispose` threw. The response is unaffected, but the rest of that registry may not have been released.",
      fix: 'Look at the store or model named in the stack that follows this line. A `dispose` (or an effect cleanup inside the store setup) must not throw and must be safe when the setup only partly ran. Wrap teardown of external resources so one failure cannot stop the others.',
      fixCode: `defineStore('session', () => {
  const socket = isClient ? connect() : null
  onCleanup(() => {
    try { socket?.close() } catch { /* already closed */ }
  })
  return { socket }
})`,
    }),
  },
  {
    pattern: /\b([A-Za-z_$][\w$]*)\([^)\n]*\)\??\.(set|update|peek|trigger) is not a function/,
    diagnose: (m) => ({
      cause: `A signal method is called on its value: \`${m[1]}().${m[2]}\`.`,
      fix: `Use \`${m[1]}.${m[2]}(...)\`, or upgrade @pyreon/compiler and its native binary if source is correct.`,
    }),
  },
  {
    // Before #3815 the compiler's name-keyed registries (prop-derived aliases,
    // `props` names, signal variables) outlived the function that declared
    // them, so an alias in one component was inlined as `props.x` into a
    // sibling that has no `props` binding — a ReferenceError at mount — and a
    // function-local signal made a same-named import auto-call
    // (`x is not a function`). Placed before the generic `X is not defined`
    // entry so the specific teaching wins.
    pattern: /\bprops is not defined\b/,
    diagnose: () => ({
      cause:
        "On @pyreon/compiler versions before the lexical-scope fix (#3815), a prop-derived const (`const label = props.label`) in one component was substituted by NAME into every later `label` in the module — including a sibling component's own local, an import, or a module const — emitting `props.label` where no `props` exists. (The same leak made a function-local `signal()` auto-call a same-named import: `x is not a function`.)",
      fix: "Upgrade @pyreon/compiler (and @pyreon/vite-plugin) to a version with the fix; aliases now resolve by lexical binding. As a workaround on an older compiler, give the sibling's local a different name than the other function's prop-derived const, or declare the alias with `let`.",
    }),
  },
  {
    pattern:
      /useLoaderData(?:\(\))?.*(?:undefined|empty).*first.*loader.*(?:resolved|finished|completed)|first.*loader.*(?:resolved|finished|completed).*useLoaderData(?:\(\))?.*(?:undefined|empty)/i,
    diagnose: () => ({
      cause:
        'On older @pyreon/router versions, a leaf route without a pendingComponent ignored its first loader-data arrival. Its component kept the initial undefined LoaderDataContext snapshot even after the loader completed.',
      fix: 'Upgrade @pyreon/router to include the first-loader-arrival fix. RouterView now renders the resolved data when no pendingComponent is configured, while PendingLoader retains its minimum display interval when configured. Also check that your loader returns its data.',
    }),
  },
  {
    pattern: /function\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\(/,
    diagnose: (m) => ({
      cause: `The function binding \`${m[1]}\` was mistaken for an outer signal and auto-called.`,
      fix: 'Upgrade @pyreon/compiler and its native binary. Remove any extra call before the body.',
    }),
  },
  {
    // `analyzeValidate` marks a `@pyreon/validate` schema shape it cannot
    // compile FAITHFULLY as an `unsupported` node, and the emitters throw on
    // one. Some bails are option-dependent rather than method-dependent:
    // `.email({ precision })` and `.url({ protocol })` change what the check
    // ACCEPTS, and the compiled fast path enforces only the defaults, so a
    // compiled build would reject input the runtime validator accepts. The
    // vite-plugin checks `emittable` and leaves such a schema to the runtime;
    // a direct caller of the emitters that skips that check hits this throw.
    pattern:
      /\[Pyreon\] (?:emitValidator: cannot emit an unsupported node|emitSchemaSource: unsupported node) \(([^()]*)\)/,
    diagnose: (m) => ({
      cause: `The validate compiler cannot preserve \`${m[1]}\`. Options such as \`.email({ precision })\` and \`.url({ protocol })\` alter accepted inputs, so compiling only their defaults would change validation.`,
      fix: "Check `info.emittable` from `analyzeValidate` before calling `emitValidator` or `emitSchemaSource`. Leave unsupported schemas to the runtime validator, as @pyreon/vite-plugin does.",
      fixCode: `for (const info of analyzeValidate(code, id)) {
  if (!info.emittable) continue // runtime validator handles it
  const verdict = emitValidator(info.node)
}`,
    }),
  },
  {
    // 0.52 replaced `@pyreon/charts`'s ECharts wrapper with Pyreon's own
    // engine and removed the wrapper. An app still on 0.51's API hits one of
    // two errors, neither naming the change: the bundler's missing export
    // specifier (`/manual`, `/vite`, `/webview` no longer exist) or the type
    // checker's missing member (`useChart`, `EChartsOption`, … no longer
    // exist anywhere).
    pattern:
      // Quotes as \x22 / \x27 escapes: a regex literal holding raw quote
      // characters derails the lexical import scanners (loom's among them),
      // which have no notion of a regex literal.
      /(?:Missing \x22\.\/(manual|vite|webview)\x22 specifier in \x22@pyreon\/charts\x22 package|Module \x27\x22@pyreon\/charts\x22\x27 has no exported member \x27(useChart|UseChartConfig|UseChartResult|EChartsOption|ECharts|ComposeOption|SetOptionOpts|ChartEventParams|ChartEventHandler|getCore|connect|\w+SeriesOption|\w+ComponentOption)\x27)/,
    diagnose: (m) => ({
      cause:
        "`@pyreon/charts` 0.52 removed the ECharts wrapper: it is now Pyreon's own engine, where `<Chart>` takes your rows and marks as children instead of an ECharts `options` object. " +
        (m[1] !== undefined
          ? '`@pyreon/charts/' + m[1] + '` no longer exists.'
          : '`' + m[2] + '` belonged to the wrapper and no longer exists.'),
      fix: "Rewrite the chart with marks: each ECharts series becomes a mark (`type: 'bar'` → `<Bar y=\"field\" />`, `'line'` → `<Line>`, `'pie'` → `<Arc>`), `tooltip` becomes `<Tooltip />`, `legend` `<Legend />`, and the family charts (sankey, treemap, gauge, …) are components. Delete the `/vite` tslib alias — it is no longer needed. `pyreon check` lists every import still on the wrapper.",
      fixCode: `import { Bar, Chart, Tooltip } from '@pyreon/charts'

<Chart data={rows} x="month">
  <Bar y="revenue" />
  <Tooltip />
</Chart>`,
    }),
  },
  {
    // The second half of the 0.52 wrapper removal: an app that still renders
    // `<Chart options={…}>` (the 0.51 ECharts wrapper's grammar) typechecks
    // against the NEW `<Chart>`, whose props are rows + marks. The import
    // itself still resolves, so the entry above never fires — the type
    // checker reports an unknown `options` prop instead, naming neither the
    // removal nor the replacement.
    pattern:
      /Property \x27(options|notMerge|lazyUpdate|onEvents)\x27 does not exist on type \x27[^\x27]*ChartProps/,
    diagnose: (m) => ({
      cause:
        '`' +
        (m[1] ?? 'options') +
        "` is a prop of the 0.51 ECharts wrapper `<Chart options>`, which `@pyreon/charts` 0.52 removed. The new `<Chart>` is Pyreon's own engine: it takes your rows as `data` and draws the marks you give it as children, so it has no ECharts option object to accept.",
      fix: "Translate the option into marks: pass the rows as `data` and the category field as `x`, turn each series into a mark (`type: 'bar'` → `<Bar y=\"field\" />`, `'line'` → `<Line>`, `'pie'` → `<Arc>`), and replace `tooltip` / `legend` with `<Tooltip />` / `<Legend />`. `pyreon check` flags every remaining `<Chart options>` in the project.",
      fixCode: `import { Bar, Chart, Tooltip } from '@pyreon/charts'

<Chart data={rows} x="month">
  <Bar y="revenue" />
  <Tooltip />
</Chart>`,
    }),
  },
  {
    // The light/dark mode moved out of `@pyreon/charts` into ONE framework-wide
    // source (`useColorMode` / `<ColorModeProvider>` in @pyreon/core, which
    // `<PyreonUI mode>` provides). An app on the old API hits one of two
    // errors: `systemChartMode` is gone, or `mode` is no longer a
    // `<ChartThemeProvider>` prop. Quotes as \x27 escapes (see above).
    pattern:
      /(?:has no exported member(?: named)? \x27systemChartMode\x27|does not provide an export named \x27systemChartMode\x27|Property \x27mode\x27 does not exist on type \x27IntrinsicAttributes & ChartThemeProviderProps\x27)/,
    diagnose: () => ({
      cause:
        'The chart colour mode is now the framework-wide one: `useColorMode()` / `<ColorModeProvider mode>` from `@pyreon/core`, which `<PyreonUI mode>` provides. `systemChartMode()` moved there as `systemColorMode()`, and `<ChartThemeProvider>` no longer takes `mode` — charts, the UI system and every other component read the same mode.',
      fix: 'Drop `mode` from `<ChartThemeProvider>`. In a UI-system app `<PyreonUI mode>` already sets it; otherwise wrap the charts in `<ColorModeProvider mode="dark">` (or an accessor). Replace `systemChartMode()` with `systemColorMode()` from `@pyreon/core`.',
      fixCode: `import { ColorModeProvider } from '@pyreon/core'
import { ChartThemeProvider } from '@pyreon/charts'

<ColorModeProvider mode="dark">
  <ChartThemeProvider theme={{ radius: 4 }}>{/* charts */}</ChartThemeProvider>
</ColorModeProvider>`,
    }),
  },
  {
    // `globalThis.__PYREON_ROUTER_LOADERS__` = false compiles the router's
    // loader engine out. @pyreon/zero defines it from its scan of src/routes,
    // so a loader on a route defined elsewhere is invisible to that decision;
    // createApp refuses to start rather than render pages with missing data.
    pattern: /compiled route loaders out/,
    diagnose: () => ({
      cause:
        "This build defined globalThis.__PYREON_ROUTER_LOADERS__ as false, which removes the router's loader engine, but a route in the running app declares a loader. @pyreon/zero sets the flag from its scan of src/routes, and a route passed to startClient/createApp by hand is not part of that scan.",
      fix: 'Turn loaders back on for this app by defining the flag yourself in the Vite config — zero never overrides a value you set. Or move the route into src/routes so the scan sees it.',
      fixCode:
        "// vite.config.ts\nexport default defineConfig({\n  define: { 'globalThis.__PYREON_ROUTER_LOADERS__': 'true' },\n  plugins: [zero()],\n})",
    }),
  },
  {
    // The same for `globalThis.__PYREON_ROUTER_TITLES__`: createServer says it.
    pattern: /compiled route titles out/,
    diagnose: () => ({
      cause:
        'A production build of @pyreon/zero leaves out what hands the `meta.title` of a route to the head when no file in src/routes has a title. A route passed to createServer/startClient by hand is not part of that scan, so its title is missing from the HTML of the server and gets no `titleTemplate`.',
      fix: 'Define the flag yourself in the Vite config — zero never overrides a value you set. Or move the route into src/routes so the scan sees it.',
      fixCode:
        "// vite.config.ts\nexport default defineConfig({\n  define: { 'globalThis.__PYREON_ROUTER_TITLES__': 'true' },\n  plugins: [zero()],\n})",
    }),
  },
  {
    // The signal auto-call pass recognised three binding forms as shadows
    // (a plain param, a one-level destructured param, a top-level `const`),
    // so a `catch (error)` / `for (const item of …)` / nested-pattern binding
    // that shared a module signal's name was still auto-called — and the
    // throw landed INSIDE the error handler or loop that declared it. Fixed
    // in the compiler (every binding form shadows); a pinned app still sees
    // the JSC shape below, which names the non-function value it received.
    pattern:
      /\b(\w+) is not a function\. \(In '\1\(\)', '\1' is an instance of (?:Error|Object|Array|\w+)\)/,
    diagnose: (m) => ({
      cause: `The compiler auto-called \`${m[1]}\` as a module signal, but JSX resolves it to a local binding: a catch/loop binding, nested destructure or block-scoped variable. Compilers before 0.53 missed these shadows.`,
      fix: `Upgrade @pyreon/compiler — every binding form now shadows. If you are pinned, rename the local binding so it does not share a module signal's name.`,
      fixCode: `// pinned workaround — a distinct name for the local
try { load() } catch (err) { return <p>{err.message}</p> }`,
    }),
  },
  {
    // `<For>`'s row-mount path probed the render result for the NativeItem
    // marker before checking it was a value at all, so a row rendering `null`
    // — the ordinary way to hide one — threw before ANY row had been placed.
    // The list is not partially rendered, it is entirely absent, and the throw
    // surfaces only as an unhandled effect error, one layer away from the
    // `<For>` that caused it. Fixed in runtime-dom; what remains to teach is
    // the symptom, because a pinned app sees an empty list and a message that
    // names neither the list nor the row.
    pattern: /Cannot read propert(?:y|ies) of null \(reading '__isNative'\)/i,
    diagnose: () => ({
      cause:
        "A <For> row's render callback returned null or undefined, and the row-mount path read a property off it before checking. The throw escapes the <For> effect before the first row is placed, so the WHOLE list renders as its two markers and nothing else — not just the null row. SSR renders the same source correctly, so a hydrated page also diverges from its own server.",
      fix: 'Upgrade @pyreon/runtime-dom — a null row is now mounted as an empty placeholder that holds its position. If you are pinned, filter the list instead of returning null from the row, so every item the <For> receives renders something.',
      fixCode:
        "// pinned workaround — filter, don't return null from the row\n<For each={() => items().filter((i) => i.visible)} by={(i) => i.id}>\n  {(i) => <Row item={i} />}\n</For>",
    }),
  },
  {
    // The devtools element picker installs capture-phase, DOCUMENT-level
    // mousemove/click listeners on the user's own app. Every drag
    // implementation forwards pointer movement to `document` once the pointer
    // leaves the handle, and `document` has no box to measure — so the picker
    // threw inside the app's drag path, which reads as the app's own bug.
    pattern: /(?:el|target)\.getBoundingClientRect is not a function/i,
    diagnose: () => ({
      cause:
        "Something called getBoundingClientRect on an event target that is not an Element. The usual source is a listener reading `e.target` as an Element: a mousemove or click forwarded to `document` or `window` — which is what a drag implementation does once the pointer leaves its handle — makes the target a Document, which has no box. Pyreon's own devtools picker had this shape and threw inside the app it was inspecting.",
      fix: 'Upgrade @pyreon/runtime-dom if the frame names devtools.ts. In your own listeners, narrow the target before measuring it: `e.target instanceof Element` (or `(e.target as Node).nodeType === 1`) and bail otherwise.',
      fixCode:
        "document.addEventListener('mousemove', (e) => {\n  const el = e.target as Node | null\n  if (!el || el.nodeType !== 1) return // Document/Window — nothing to measure\n  measure(el as Element)\n}, true)",
    }),
  },
  {
    // A hydration walk that expected an ELEMENT and found a COMMENT (nodeType 8)
    // one step past a reactive range is the signature of a slot boundary read
    // wrongly: the walker consumed a nested accessor's markers as if they were
    // the slot's own, so the next sibling it meets is a marker, not the element,
    // and everything after it mounts a second time next to the server copy.
    // Fixed at the root (the compiler now emits the slot's soleness verdict to
    // `_mountSlot`); what remains to teach is how to read the symptom.
    pattern: /Hydration mismatch \(tag\): expected \w+, got 8 at .*> reactive/i,
    diagnose: () => ({
      cause:
        "While hydrating a compiled template slot, the walker expected an element but met a COMMENT node right after a reactive range. That means a range boundary was misread — typically a slot whose SSR markers were elided (it was its element's sole child) and whose value starts with a NESTED range (a <Show>, or a fragment beginning with an accessor). The nested consumer then found its markers already consumed, mounted its content fresh, and left the server nodes standing: the DOM shows the content twice.",
      fix: "Upgrade @pyreon/compiler and @pyreon/runtime-dom together — the compiler now emits the slot's soleness verdict and the runtime trusts it, so this shape adopts correctly. If you are pinned, wrap the slot's value in an element (<div>{…}</div>) so the nested range is not the slot's first node, or give the slot a static sibling so SSR marks it.",
      fixCode:
        '// pinned workaround — give the nested range a parent of its own\n<section>{() => (ready() ? <div><Show when={…}>…</Show></div> : null)}</section>',
    }),
  },
  {
    // TEXT FUSION (compiler) — `<p>Hello {name}!</p>` now compiles to ONE
    // accessor child, `() => _fuse("Hello ", name(), "!")`, and the emit
    // injects `import { _fuse } from "@pyreon/core"`. A project whose
    // `@pyreon/core` is OLDER than its `@pyreon/compiler` (a partial upgrade,
    // a stale workspace `lib/`, two copies of core in the tree) has a compiler
    // that emits the helper and a core that does not export it — the build
    // fails at the bundler's import check, naming the app's own file, not the
    // framework. Seen exactly this way in-repo: a rebuilt compiler against a
    // pre-fusion `core/lib`.
    pattern:
      /"?_fuse"? is not exported by|_fuse is not defined|does not provide an export named ['"]_fuse['"]/i,
    diagnose: () => ({
      cause:
        'The Pyreon compiler emitted `_fuse` (text fusion: a static-text run around an interpolation such as `<p>Hello {name}!</p>` is lowered to ONE accessor child so it renders and hydrates without `<!--$-->` range markers), but the `@pyreon/core` your build resolved is older than the compiler and does not export it. The two packages are released as a fixed group, so this is a version skew: a partial upgrade, a second copy of `@pyreon/core` in the dependency tree, or — inside the Pyreon monorepo — a stale `packages/core/core/lib` that Vite reads through the `node` condition.',
      fix: 'Align `@pyreon/core` and `@pyreon/compiler` (and `@pyreon/vite-plugin`) to the same version — `pyreon upgrade` does this — and make sure only ONE `@pyreon/core` resolves (`pyreon info` reports version skew and duplicates). In the monorepo, run `bun scripts/bootstrap.ts` so the built `lib/` catches up with source.',
      fixCode:
        '// every @pyreon/* package on ONE version — the compiler\'s emit and core\'s exports move together\n// package.json\n"@pyreon/core": "0.52.0",\n"@pyreon/compiler": "0.52.0",\n"@pyreon/vite-plugin": "0.52.0"\n\n// or, in one step:\n// npx @pyreon/cli upgrade',
    }),
  },
  {
    // A real, user-facing error in `@pyreon/router`'s loader path that the
    // catalog did not teach at all. A cycle in loader data is one of the few
    // SSR failures that surfaces as a hard 500 with a stack pointing into
    // framework code, and the cause is almost always an ORM instance rather
    // than anything the author wrote deliberately — so the paste-the-error path
    // is exactly where it should be answered.
    pattern: /\[Pyreon\] Loader returned circular reference at|Loader returned circular reference/i,
    diagnose: () => ({
      cause:
        'A route loader returned an object graph containing a CYCLE, and loader data must be serialized into the page as JSON so the client can hydrate without re-fetching. The key path in the message is where the cycle closes. The overwhelmingly common source is an ORM instance with its back-references intact — a Prisma/Mongo/TypeORM row whose `author` points at a user whose `posts` array points back at the row. Note the serializer distinguishes a real cycle from a SHARED reference: `{ author: user, lastEditor: user }` is a DAG, not a cycle, and serializes fine — so this error means the graph genuinely closes on itself.',
      fix: 'Return a plain projection of the fields the route actually renders, rather than the ORM object. That is worth doing regardless of this error: everything a loader returns is embedded in the HTML and shipped to every visitor, so returning a whole row also ships columns the page never displays. If you need the nested shape, select it explicitly (Prisma `select`, a Mongo projection) or map it yourself — a custom `replacer` is not an option, because the framework owns this serialization.',
      fixCode:
        '// throws — `post.author.posts` points back at `post`\n// export const loader = () => db.post.findUnique({ where: { id }, include: { author: true } })\n\n// returns a plain projection: no cycle, and no columns the page never renders\nexport const loader = async () => {\n  const post = await db.post.findUnique({\n    where: { id },\n    select: { id: true, title: true, body: true, author: { select: { id: true, name: true } } },\n  })\n  return { post }\n}',
    }),
  },
  {
    // `JSON.parse` of an inline JSON `<script>` body (JSON-LD, import map,
    // speculation rules, a `type="application/json"` state block) that was
    // given the script-CODE escape `<\!--` / `<\/`. `\!` is an identity escape
    // in JS but not a JSON escape, so the block stops parsing: the browser
    // drops an import map / speculation rules with a console error, crawlers
    // drop the structured data, and an app reading its own state block throws
    // this. Pyreon's head serializer shipped that rewrite for JSON types
    // before `escapeJsonForScript`. Engine wordings: V8, Firefox, JavaScriptCore.
    pattern:
      /Bad escaped character in JSON|JSON\.parse: bad escaped character|JSON Parse error: Invalid escape character/i,
    diagnose: () => ({
      cause:
        'JSON text contains a backslash escape JSON does not define. When the text is the body of an inline `<script>` (JSON-LD, `importmap`, `speculationrules`, `type="application/json"`), the usual source is the script-CODE escape: `</script` → `<\\/script` is harmless, but `<!--` → `<\\!--` produces `\\!`, which is an identity escape in JavaScript and INVALID in JSON. The whole block then fails to parse — browsers ignore an import map or speculation rules with a console error, search engines silently drop the structured data, and code that reads the block back with `JSON.parse` throws. The Pyreon head serializer applied that rewrite to JSON-typed scripts in earlier versions whenever the data contained `<!--`.',
      fix: "Escape JSON by what reads it back: every `<` as `\\u003C` (plus U+2028/U+2029), which is a valid JSON escape and still prevents `</script>` and `<!--<script` from forming. Use `escapeJsonForScript` from `@pyreon/core` for any hand-built JSON `<script>` body, and upgrade Pyreon so `useHead({ script: [{ type: 'application/ld+json', children }] })` and `jsonLd()` take that path. If the JSON did not come from a `<script>` body, look for a hand-written backslash before a character other than `\" \\ / b f n r t u`.",
      fixCode:
        "import { escapeJsonForScript } from '@pyreon/core'\n\n// breaks JSON.parse when data contains '<!--' (\\! is not a JSON escape)\n// const body = JSON.stringify(data).replace(/<\\//g, '<\\\\/').replace(/<!--/g, '<\\\\!--')\n\nconst body = escapeJsonForScript(JSON.stringify(data)) // every '<' → '\\u003C'\nconst tag = `<script type=\"application/ld+json\">${body}</script>`",
    }),
  },
  {
    // The residual footgun left by narrowing the native audit's
    // `native-unsupported-decl` rule. That rule used to flag EVERY top-level
    // `interface`, on the false premise that PMTC drops them silently — it
    // compiles a plain one into a struct / data class, and told authors of
    // correct code to rewrite it. What it does NOT compile is an interface
    // carrying generics or `extends`, and for those PMTC warns by name. The
    // audit no longer covers that case, so the catalog teaches it instead:
    // the warning is easy to skim past in a build log, and the symptom on the
    // far side is a device build referencing a type that was never emitted.
    pattern:
      /Top-level `interface [A-Za-z0-9_$]+` with generics or `extends` is NOT compiled to native|interface[^\n]{0,60}(generic|extends)[^\n]{0,60}not (compiled|lowered) to native/i,
    diagnose: () => ({
      cause:
        'PMTC synthesizes a native struct (Swift) / data class (Kotlin) from an object-shape interface by reading its fields directly. It cannot do that for an interface that carries GENERICS — there is no single field list to emit, since the shape depends on a type argument — nor for one that uses `extends`, because the inherited members live in another declaration the emitter would have to resolve and flatten. Neither lowers, so the declaration is skipped and anything typed by it references a symbol that was never emitted. A plain interface, one with optional fields, one with a nested object field and one with an array field ALL compile normally — this is specifically the generic / `extends` case.',
      fix: 'Flatten the shape into a single non-generic declaration. For `extends`, write the inherited fields out in the child (or keep the parent as a separate struct and hold it as a FIELD, which does lower). For a generic, declare the concrete instantiation you actually cross with — `interface UserPage { items: User[] }` rather than `interface Page<T> { items: T[] }`. Both spellings work identically on web, so this costs the shared source nothing.',
      fixCode:
        '// does NOT lower — generics have no single field list to emit\n// interface Page<T> { items: T[]; total: number }\n\n// lowers on both targets\ninterface UserPage {\n  items: User[]\n  total: number\n}',
    }),
  },
  {
    // A reactive boundary's child stops updating. Two distinct causes, and the
    // catalog carries both because the symptom is identical and neither throws:
    // the pre-fix teardown/remount destroying a memoized child, and the
    // post-fix identity skip declining to re-mount a value mutated in place.
    // Symptom-matched rather than message-matched (see the _mountSlot entry
    // above for the same precedent) because there IS no error to paste.
    pattern:
      /(Show|Switch|Match|conditional|reactive (child|boundary|branch))[^\n]{0,80}(stale|stopped? updating|not (re-?)?updating|frozen|pinned)|(stale|stopped? updating|frozen)[^\n]{0,80}(inside|within|under) (a )?<?(Show|Switch|Match)/i,
    diagnose: () => ({
      cause:
        "A reactive boundary (`<Show>` / `<Switch>` / any `{() => …}` that mounts a subtree) re-runs whenever ITS OWN accessor's dependencies change, even when the resulting value is unchanged — `when={() => selected() !== undefined}` re-runs on every `selected` change while staying `true`. Two things can make the child go stale there. (1) On @pyreon/runtime-dom BEFORE the identity-skip release, the boundary tore down and re-mounted on every such re-run, and put the SAME compiled element back, whose bindings the teardown had ended: one node on the page, permanently stale, with no warning. (2) On current versions the boundary SKIPS re-mounting when the accessor returns the value it already mounted, so an accessor that returns the same object after mutating it IN PLACE (`items.push(x); return items`) is correctly seen as unchanged and nothing re-renders.",
      fix: 'For (1), upgrade @pyreon/runtime-dom. For (2), return a NEW value rather than mutating: `return [...items, x]`, or drive the list from a signal (`items.set([...items(), x])`) — mutation-in-place is invisible to every identity-based check in the framework, not just this one. If the child genuinely must rebuild on each re-run, give the accessor a value that differs per run rather than relying on the boundary to rebuild an unchanged one.',
      fixCode:
        '// mutating in place is invisible to the boundary\n// items.push(next); return items\n\n// return a new value instead\nreturn [...items, next]',
    }),
  },
  {
    // The sanitized `innerHTML` prop fails LOUD during SSR/SSG/stream: its
    // allowlist sanitizer is DOM-based (DOMParser) and cannot run in Node, so
    // the server refuses to emit the value raw (that would be an XSS that fires
    // at initial parse, before hydration re-sanitizes). Teaching it because the
    // message names a prop the developer DID write, at render time, and the
    // remedy (switch to dangerouslySetInnerHTML with a server-safe sanitizer,
    // or render client-only) is not obvious from the throw alone.
    pattern: /sanitized ['"`]?innerHTML['"`]? prop cannot be sanitized during SSR/,
    diagnose: () => ({
      cause:
        "Pyreon's `innerHTML` prop is the SANITIZED innerHTML path — the client sanitizes it in the browser via a DOM-based allowlist sanitizer. That sanitizer cannot run in Node, so the SSR / SSG / streaming renderers refuse to emit the value: emitting attacker-controlled markup raw would execute at initial HTML parse, before hydration could clean it (a stored/reflected XSS). The server fails loud rather than ship a silent XSS.",
      fix: 'If the HTML is UNTRUSTED, render this element in a client-only island / SPA route so `innerHTML` is sanitized in the browser. If you own the sanitization (trusted markup, or you run your own server-safe sanitizer such as DOMPurify+jsdom or sanitize-html), use `dangerouslySetInnerHTML={{ __html }}` — it is raw by design and emits verbatim on the server.',
    }),
  },
  {
    // SSR drops an attribute whose resolved NAME carries a breakout character
    // (whitespace, '=', '/', '>', '<', quotes). The common trigger is spreading
    // a user-keyed object onto an element; the remedy (validate the keys) is not
    // obvious from the dev warning alone.
    pattern: /Attribute name ["'`]?.+?["'`]? contains characters that could break HTML/,
    diagnose: () => ({
      cause:
        "The SSR renderer refused to emit an attribute whose NAME contains a character that could terminate the name token and inject a live event handler — whitespace, '=', '/', '>', '<', or a quote. Attribute VALUES are escaped, but a NAME is never quoted, so an attacker-controlled key (typically a spread of a user-keyed object, `<el {...userKeys}>`) such as `x onmouseover=alert(1)` would break out into a handler. The attribute is dropped instead — React and Preact do the same, and the client leaves out a name that the browser refuses.",
      fix: 'If the attribute name comes from user data (a spread of a user-keyed object), validate the keys against an allowlist of expected attribute names before passing them to the element. If the name is your own, use a valid HTML attribute name — no whitespace, `=`, `/`, `>`, `<`, or quotes; use `data-*` for custom keys.',
    }),
  },
  {
    // The residual footgun created by defaulting `templatizeComponentChildren`
    // ON. The emit INJECTS `import { _mountChild } from "@pyreon/runtime-dom"`
    // into app source whenever an element absorbs a component child — which is
    // now the common case rather than an opt-in one. So an app that upgrades
    // `@pyreon/vite-plugin` without upgrading `@pyreon/runtime-dom` in step
    // stops building (or stops booting) where before the mismatch was
    // unreachable unless it had turned the option on deliberately.
    //
    // Worth teaching because the message names a symbol the user never wrote,
    // in a file they did not edit, and nothing in it points at a version skew —
    // the natural reading is "the compiler emitted something broken".
    //
    // Keyed on both spellings the skew produces: the bundler's missing-export
    // error, and the runtime TypeError when a stale copy is resolved instead.
    pattern:
      /(?:does not provide an export named|no exported member|is not a function|is not defined)[^\n]*?['"`]?_mountChild['"`]?|_mountChild[^\n]*?(?:is not a function|is not defined)/,
    diagnose: () => ({
      cause:
        '`_mountChild` is emitted by the compiler when an element absorbs a COMPONENT child into its template (`templatizeComponentChildren`, default ON since 0.52). It is exported by `@pyreon/runtime-dom`, so this means the resolved `@pyreon/runtime-dom` predates the option being defaulted on — a version skew between it and `@pyreon/vite-plugin`, not a bad emit. Before 0.52 the option was opt-in, so only a project that had enabled it deliberately could reach this.',
      fix: 'Align the `@pyreon/*` versions — they ship as one fixed release group and are meant to move together. `pyreon info` reports the skew and `pyreon upgrade` aligns it. If you must stay on the older runtime for now, turn the emit off in the plugin instead of pinning around it.',
      fixCode: `// check first — this prints the mismatched versions
// $ pyreon info

// align them (preferred)
// $ pyreon upgrade

// or, to stay on an older @pyreon/runtime-dom for now:
// vite.config.ts
export default defineConfig({
  plugins: [pyreon({ templatizeComponentChildren: false })],
})`,
      related:
        'See anti-patterns "Absorbing COMPONENT children into a template". The option absorbs `[element*][component+]` and bails every other shape to `h()`, so turning it off costs mount speed on component-heavy trees but changes no behaviour.',
    }),
  },
  {
    // #4086 residual. The compiled DOM-property sinks `_setProp` /
    // `_setPropStatic` (a function value in `checked={isOn}` is an ACCESSOR,
    // as on the h() path), their attribute / class / innerHTML siblings
    // `_setAttrStatic` / `_setClassStatic` / `_setHtmlStatic` (#5182) and the
    // text sink `_setText` (#4446) are runtime-dom
    // exports a compiler newer than the resolved `@pyreon/runtime-dom` can name,
    // so the error names a symbol the user never wrote.
    pattern:
      /(?:does not provide an export named|no exported member|is not a function|is not defined)[^\n]*?['"`]?_set(?:Prop(?:Static)?|(?:Attr|Class|Html)Static|Text)\b['"`]?|\b_set(?:Prop(?:Static)?|(?:Attr|Class|Html)Static|Text)\b[^\n]*?(?:is not a function|is not defined)/,
    diagnose: () => ({
      cause:
        '`_setProp` / `_setPropStatic` are emitted by the compiler for DOM-property bindings (`checked`, `disabled`, `selected`, `multiple`, `readOnly`, `indeterminate`, `value`) whose value is not a literal, so that a FUNCTION held in a named binding (`checked={isOn}`, a helper param, a function-valued prop) is treated as an accessor rather than assigned as-is (which left a checkbox permanently checked). `_setAttrStatic` / `_setClassStatic` / `_setHtmlStatic` do the same for a static-position attribute, class or `dangerouslySetInnerHTML` whose value may be a function (`title={label}` with `const label = () => …` follows its signal). `_setText` is emitted for formatted single-signal text (`{price().toFixed(2)}`) and a selector ternary in a text position, so devtools can link the text to its signal. All of them are exported by `@pyreon/runtime-dom`, so this error means the resolved `@pyreon/runtime-dom` predates the compiler — a version skew, not a bad emit.',
      fix: 'Align the `@pyreon/*` versions — they ship as one fixed release group. `pyreon info` reports the skew and `pyreon upgrade` aligns it. If you evaluate compiled output by hand (a test harness passing runtime helpers as function arguments), add `_setProp`, `_setPropStatic`, `_setAttrStatic`, `_setClassStatic`, `_setHtmlStatic` and `_setText` to the helpers you provide.',
      fixCode: `// $ pyreon info      # prints the mismatched versions
// $ pyreon upgrade   # aligns them`,
      related:
        'A named accessor as a CHILD (`<p>{label}</p>`) is mounted reactively by `_setChild`; as an attribute, class or style it is bound live by the static twin (or `_setStyleOnce`), as the h() path binds a function prop.',
    }),
  },
  {
    // On `@pyreon/runtime-dom` versions before the explicit-whitespace fix, the
    // hydration cursor skipped EVERY whitespace-only text node as "server
    // formatting", so a client child that was itself `{' '}` found the cursor
    // already past the server's space, warned `expected TextNode, got 1`, and
    // inserted a SECOND space (`<span>One</span>  <span>Two</span>`). Only the
    // `text` + `got 1` (an element where the text should be) shape is matched;
    // a genuine divergence of that shape reads the same, so the entry teaches
    // both causes. Fixed forward — this teaches the residual and the old shape.
    pattern: /Hydration mismatch \(text\): expected TextNode, got 1 at /,
    diagnose: () => ({
      cause:
        'Hydration expected a text node and found an ELEMENT. Two causes. (1) On `@pyreon/runtime-dom` versions before the explicit-whitespace fix, an explicitly rendered whitespace-only child (`<First />{\' \'}<span/>`) was skipped by the hydration cursor as "server formatting" and a duplicate space was inserted — upgrade. (2) The client renders text where the server rendered an element (a real server/client divergence).',
      fix: "Upgrade `@pyreon/runtime-dom` if the text in question is only whitespace (`{' '}`) — the walker now decides whitespace by the client VNODE, not by the DOM alone. Otherwise make the first client render match the server render (branch on `typeof window`/`Date.now()`/locale only inside `onMount`).",
      fixCode: `// Works on current versions: the explicit space is adopted, not duplicated
<div><First />{' '}<span>Two</span></div>`,
      related: 'https://pyreon.dev/docs/troubleshooting/ssr',
    }),
  },
  {
    // The hint of `emptiedHint` (runtime-dom/src/hydration-debug.ts). In front of the entry for any mismatch, which fits its first half.
    pattern: /Hydration mismatch \((?:tag|text)\): expected nothing, .*The browser renders (<[^>]*>) empty, so what it held was removed/,
    diagnose: (m) => ({
      cause: `The server's HTML has content in \`${m[1]}\`, and the browser renders this element without children. After hydration it is empty, as it is after a navigation in the browser. Either only the server renders that content, or a script fills the element before the page is hydrated.`,
      fix: "Render the same children on both sides. If a script fills the element, do that in its `ref`, or in the `onMount` of the component that renders it. To keep what is there, give the element `dangerouslySetInnerHTML={{ __html: '' }}`: hydration then leaves its content alone.",
      fixCode:
        "// filled by a script before hydration, and kept\n<div id=\"chart\" dangerouslySetInnerHTML={{ __html: '' }} />\n\n// filled after hydration\n<div ref={(el) => el && drawChart(el)} />",
      related: 'https://pyreon.dev/docs/troubleshooting/ssr',
    }),
  },
  {
    // The residual footgun left by compiled-template hydration ADOPTION.
    // Hydration now binds a component's root `_tpl` against the SERVER nodes
    // instead of cloning, which is what makes typed input, focus and scroll
    // survive. Adoption is gated on the template's static skeleton matching
    // the server's, so a server/client divergence in a STATIC attribute or a
    // STATIC text now costs the adoption as well as producing this warning —
    // the subtree is rebuilt and anything living on those nodes is discarded.
    // Worth teaching because the second half is SILENT: the page still looks
    // right, and only the state the user had already put into it is gone.
    //
    // The blast radius GREW when adoption was extended past compiled templates
    // to `.map()`-composed and multi-root dynamic regions. Those used to be
    // rebuilt unconditionally, so a divergence inside one cost nothing extra —
    // there was no adoption to lose. Now there is, which means a list rendered
    // with `.map()` carries the same "mismatch also discards your DOM state"
    // consequence that only compiled templates used to.
    pattern: /Hydration mismatch \((tag|text)\): expected (.+?), got (.+?) at /,
    diagnose: (m) => ({
      cause: `The server rendered ${m[3]} where the client expected ${m[2]}, so hydration could not claim that node. Beyond the mismatch itself, a divergence in static markup also blocks ADOPTION — for a compiled template, and equally for a \`.map()\`-composed or multi-root dynamic region: the subtree is rebuilt from the client render, so text typed into an uncontrolled input before the bundle booted, focus, scroll position, and any listener attached outside Pyreon are lost with the old nodes.`,
      fix: 'Make the first client render byte-identical to the server render. The usual causes are branching on something that differs across the boundary — `typeof window`, `Date.now()`, `Math.random()`, `localStorage`, or a locale/timezone-dependent format. Compute the value once and pass it through, or move the browser-only branch into `onMount` so it runs AFTER hydration has claimed the DOM.',
      fixCode: `// diverges — the server has no window, so the markup differs
function Greeting() {
  return <p class={typeof window === 'undefined' ? 'ssr' : 'csr'}>hi</p>
}

// stable — same markup on both sides; the browser-only bit lands after hydration
function Greeting() {
  const cls = signal('ssr')
  onMount(() => cls.set('csr'))
  return <p class={() => cls()}>hi</p>
}`,
      related: 'https://pyreon.dev/docs/troubleshooting/ssr',
    }),
  },
  {
    // The residual footgun left by lazy component children. That change moved a
    // compiled template in COMPONENT-CHILD position from an eager `jsx()`
    // argument to a thunk the component runs when it READS `props.children` —
    // which is what put a provider's own element child AFTER its `provide()`.
    // The deferral covers the SOLE-child case; with several children
    // `props.children` is an array and the emit stays eager, so the original
    // ordering (and this symptom) survives there. Also survives when a fragment
    // sits between the component and the element, and for a member-expression
    // tag, which the compiler does not classify as a component anywhere.
    //
    // Keyed on the shape a missed context read actually produces: a theme /
    // store / client pulled from context is undefined, so the first property
    // read off it throws. `base` is `@pyreon/rocketstyle` reading an unprovided
    // PyreonUI theme — the exact message the ui-showcase regression produced.
    pattern:
      /Cannot read (?:property |properties of )['"]?undefined['"]?\s*\(reading ['"](base|theme|palette)['"]\)/,
    diagnose: (m) => ({
      cause: `Something read \`${m[1]}\` off a context value that resolved to its DEFAULT (undefined) — the read happened BEFORE the provider above it called \`provide()\`. A compiled template that is a component's child is deferred so this cannot happen, but only when it is that component's SOLE child; with two or more children, with a fragment in between, or under a member-expression tag (\`<Ctx.Provider>\`), the template is still built as an eager argument and runs first.`,
      fix: 'Give the provider exactly ONE element child (wrap siblings in that one element), or move the context read into a child COMPONENT — a component mounts through the mount pipeline, which always runs after its provider.',
      fixCode: `// eager: two children, so each template is built before provide() runs
<PyreonUI theme={t}>
  <Header />
  <main class={themed()}>…</main>
</PyreonUI>

// deferred: ONE child, built when PyreonUI reads props.children
<PyreonUI theme={t}>
  <div class="shell">
    <Header />
    <main class={themed()}>…</main>
  </div>
</PyreonUI>`,
      related:
        'See anti-patterns "A compiled template in COMPONENT-CHILD position runs before the component\'s own body". Reading context inside a child component is always safe; the ordering only bites a binding compiled into the provider\'s own element child.',
    }),
  },
  {
    // The residual footgun left by the nested-setup-frame fix. That fix removed
    // the FRAMEWORK cause of this warning (a child component mounting mid-setup
    // — which the compiler does whenever `_tpl`'s bind fn calls `_mountSlot` —
    // used to close the parent's frame, so the parent's own later hooks were
    // dropped and blamed on the user). What remains is the genuine user error
    // the warning was always meant to name, and it is worth teaching because
    // the failure is SILENT: the hook simply never runs, and the component
    // renders fine.
    //
    // Keyed on the warning text rather than a thrown message — nothing throws.
    pattern: /(?<!\w)(\w*)\(\) called outside component setup/,
    diagnose: (m) => ({
      cause: `\`${m[1]}()\` ran when no component setup frame was open, so the callback was DROPPED — it will never fire. Lifecycle hooks register into the frame that is open while a component's body is executing, and that body runs exactly once, synchronously.`,
      fix: 'Call the hook synchronously in the component body — not inside an effect, an event handler, a `.then()`, a `setTimeout`, or after an `await`. To do work when a dependency changes, register the hook at setup and put the reactive read inside it.',
      fixCode: `// dropped — the await closed the setup frame
async function Panel() {
  const data = await load()
  onMount(() => start(data))
}

// registered — hook at setup, async work inside it
function Panel() {
  onMount(() => {
    let cancelled = false
    load().then((d) => { if (!cancelled) start(d) })
    return () => { cancelled = true }
  })
}`,
      related:
        'A child component mounting partway through a parent\'s setup no longer triggers this — the frame is restored rather than reset (see anti-patterns "set-then-NULLED instead of saved-then-RESTORED"). If you see it from a plain synchronous body, the call really is outside setup.',
    }),
  },
  {
    // `<Async>` checks its sources in development. The two ways to get `of`
    // wrong are to pass nothing and to pass the DATA instead of its source.
    pattern: /<Async> got (.+?) in `of`/,
    diagnose: (m) => ({
      cause: `\`of\` of <Async> takes the async SOURCE: an object with pending, error and data accessors, or an array of them. It got ${m[1]}.`,
      fix: 'Pass the query or resource itself to `of`. The content function gets one accessor per source and reads the data with it.',
      fixCode: `<Async of={todos.data()}>…</Async>  // wrong: the data has no accessors
<Async of={todos}>{(rows) => <p>{rows().length}</p>}</Async>  // right
<Async of={[todos, user]}>{(rows, me) => …}</Async>  // several sources`,
      related:
        '@pyreon/query results (useQueries too) are sources already; a hand-rolled source exposes all three as functions.',
    }),
  },
  {
    pattern:
      /Cannot read (?:property |properties of )['"]?(?:undefined|null)['"]?\s*\(reading ['"](isPending|isError)['"]\)/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` was read off an async source that is undefined or null: a query or resource that was not created, not returned from its hook, or not passed on as a prop.`,
      fix: 'Pass the result object itself (`todos`), not its data (`todos.data()`), which is undefined until it has loaded.',
      related: 'To render the states of a source, `<Async of={todos} pending={…} error={…}>` reads them for you.',
    }),
  },
  {
    // A one-character unauthenticated 500: `GET /?q=%`. Every decode in the
    // matcher runs on attacker-supplied text, and the matcher is reached
    // pre-auth from `preloadRoute` inside the SSR handler — so this needed
    // no dynamic route and no session, because the QUERY parser decodes too.
    pattern: /URIError|URI malformed|malformed URI sequence/i,
    diagnose: () => ({
      cause:
        '`decodeURIComponent` throws on a malformed percent-escape — a lone `%`, `%zz`, or a truncated multi-byte sequence like `%E0%A4`. If this surfaced from a request path or query string, an unguarded decode turned a malformed URL into a server error rather than a route miss.',
      fix: 'Upgrade `@pyreon/router` (and `@pyreon/zero` if you serve island fragments) — the matcher now resolves an undecodable segment to its literal text instead of throwing, and the fragment endpoint answers 400. In your OWN code, never call `decodeURIComponent` on request text without a try/catch: decide deliberately between the raw value and a 400, because the default is a 500.',
      fixCode: `// throws on \`?q=%\` — and this runs before any auth check
const q = decodeURIComponent(raw)

// decide what a malformed escape means, rather than crashing
let q: string
try { q = decodeURIComponent(raw) } catch { return new Response('Bad Request', { status: 400 }) }`,
      related:
        'Residual worth knowing: because the matcher now yields the RAW text for an undecodable segment, a param can contain a literal `%`. Code that decodes params a second time will still throw on it — decode once, at the edge.',
    }),
  },
  {
    // The residual footgun this PR's fix leaves behind. Removing the redundant
    // per-traversal write lowers the router's own history traffic, but an APP
    // that writes history on every keystroke still trips the browser's rate
    // limit — Firefox and Safari throw, Chrome warns and drops the write.
    pattern:
      /(?:Too many calls to Location or History APIs|more than 100 times per 10 seconds|Throttling navigation|browser refused to write "[^"\n]*" to the history)/i,
    diagnose: () => ({
      cause:
        'The browser rate-limits history writes (~100 per 10s). Something is calling pushState/replaceState per keystroke or per animation frame — most often a URL-synced signal bound directly to an input.',
      fix: 'Debounce the URL write, and use replace (not push) for transient state so each keystroke does not add a history entry the user must Back through.',
      fixCode: `const q = useUrlState('q', '', { replace: true })
const debounced = useDebouncedValue(q, 300)  // write the URL from this`,
      related:
        'The router itself no longer writes the URL for a browser-initiated traversal (the browser already owns it), so remaining throttle hits come from app-level writes.',
    }),
  },
  {
    // A component pinned to the branch its first render picked (#4254). Like
    // the destructure entry below, nothing throws: the trigger is the symptom
    // ("stuck on the skeleton") or the detector code a user pastes. Placed
    // first so a pasted `props-early-return-conditional` finding is not
    // answered with the destructure explanation.
    pattern:
      /(?:static|props)-early-return-conditional|static-return-null-conditional|early[- ]return[^\n]{0,80}(?:prop|signal|run|once|stuck|pinned|never|update)|(?:stuck|pinned|stays|frozen) on (?:the )?(?:loading|skeleton|spinner|fallback|first branch|placeholder)/i,
    diagnose: () => ({
      cause:
        'A component body ran an early return — `if (props.loading) return <Skeleton/>` or `if (loading()) return <Skeleton/>`. Pyreon components run ONCE, so that `if` is evaluated a single time at mount. When the prop or signal changes later, nothing re-runs the body, and the component stays on whichever branch the first run picked. Nothing throws.',
      fix: 'Move the branch into what the component returns: `<Show when={() => props.loading} fallback={<Content/>}>` or a returned accessor `return () => (props.loading ? <Skeleton/> : <Content/>)` — both re-run when the condition changes. MCP `validate` / `pyreon check` flag the shapes: `static-early-return-conditional` (a signal call), `static-return-null-conditional` (`return null`), `props-early-return-conditional` (a prop). A prop that never changes for the life of the component is a correct read; silence that line with `// pyreon-lint-ignore props-early-return-conditional`.',
      fixCode: `// pinned — evaluated once at mount
function Card(props) {
  if (props.loading) return <Skeleton />
  return <Content />
}

// live — the accessor re-runs when props.loading changes
function Card(props) {
  return () => (props.loading ? <Skeleton /> : <Content />)
}`,
      related:
        'Early returns inside an event handler, an effect or a returned accessor are fine: those functions run again. The same run-once rule is why a body-scope `const { x } = props` freezes `x`.',
    }),
  },
  {
    // A hand-written copy of props (#4254): `Object.assign({}, props, …)` or
    // `{ ...props }` reads every getter once. Symptom-keyed, like the entries
    // around it, plus the detector code.
    pattern:
      /props-object-copy|Object\.assign\([^\n]{0,60}\bprops\b|\{\s*\.\.\.props\b[^\n]{0,120}(?:reactiv|never update|not update|stale|lost|lose|snapshot)|spread(?:ing)? (?:of )?props[^\n]{0,80}(?:reactiv|never update|not update|stale|lost|lose|snapshot)/i,
    diagnose: () => ({
      cause:
        'Props were copied into a plain object — `Object.assign({}, props, { extra: 1 })` or `{ ...props, extra: 1 }`. A reactive prop is a getter on `props`; copying reads each getter once and stores the VALUE, so the copy keeps the setup-time values and never updates.',
      fix: 'Use `mergeProps(props, { extra: 1 })` to add props (`mergeProps({ size: \'md\' }, props)` for defaults) or `splitProps(props, [\'a\', \'b\'])` to carve out a group — both copy the getters, not the values. Spreading straight onto JSX (`<div {...props} />`, `<Child {...props} />`) is fine as it is. MCP `validate` / `pyreon check` flag the copy as `props-object-copy`.',
      fixCode: `// snapshot — title never updates
const merged = Object.assign({}, props, { extra: 1 })

// live — getters preserved
import { mergeProps } from '@pyreon/core'
const merged = mergeProps(props, { extra: 1 })`,
      related:
        'A copy inside an event handler or an effect is fine (it re-reads on each call). If you need a plain snapshot on purpose, for example to send over the network, copy inside the handler that sends it.',
    }),
  },
  {
    // The residual footgun left by this PR's captured-once prop fixes. Those
    // components now read through `props`, but the CLASS is still writable by
    // hand: a body-scope destructure freezes the value at setup because
    // components run ONCE. It surfaces as "the prop changed and nothing moved"
    // — no exception at all — so the only reliable trigger string is the
    // reactivity-lens / detector wording a user pastes in when they finally
    // ask why.
    //
    // Keyed on the diagnostic text rather than a thrown message, for the same
    // reason as the <textarea value> entry above: a silent wrong render never
    // produces an exception to match on.
    pattern:
      /props?[- ]destructured|destructur\w* props|prop (?:is |value )?(?:frozen|stale|never updates)/i,
    diagnose: () => ({
      cause:
        'A component body destructured `props` — `const { gap } = props`. Pyreon components run ONCE, so that reads the value a single time at setup and pins it. A later `gap={zoom()}` never reaches the DOM, and nothing throws.',
      fix: 'Read through `props` at the use site, or `splitProps(props, [...])` when you need a group. If the component BRANCHES on a prop (returning different trees), the branch must live inside a returned reactive accessor too — otherwise it stays pinned to whichever branch rendered first.',
      fixCode:
        '// frozen — captured once at setup\nconst { gap = 20 } = props\n\n// live — re-read whenever the accessor re-runs\nconst gapOf = () => props.gap ?? 20\nreturn () => <rect width={String(gapOf())} />',
      related:
        'Destructuring an ACCESSOR prop (`show: () => boolean`) or a stable instance/config reference is safe — the capture is the function or the reference, not a resolved value.',
    }),
  },
  {
    // The pyreon.dev search overlay's failure signature, and `@pyreon/loom`'s
    // Observatory before it: a hook or factory result held in a prop-derived
    // `const` was re-invoked by the reactive-props inlining pass at EVERY JSX
    // use site, so each binding watched its own freshly-minted instance while
    // the event handlers mutated the component body's. Nothing throws — which
    // is why this is keyed on the SYMPTOM a reader would search for, not on an
    // error string. Distinct from the props-destructured entry above: there the
    // value is captured once, here there are N live instances.
    pattern:
      /(use|create)[A-Z]\w*\(.*(never updates|not reactive|does nothing|no effect)|(toggle|click|handler).*(does nothing|no effect).*(signal|state).*(chang|updat)|(two|multiple|separate|fresh|disconnected) (instances?|copies).*(hook|factory|model|store)|signal (chang|updat)\w* but.*(UI|DOM|view).*(not|never|doesn't)/i,
    diagnose: () => ({
      cause:
        "A prop-derived `const` whose initializer is a CALL used to be re-invoked at every JSX use site. The inlining pass exists so `const a = props.x + 1` stays reactive — it splices the initializer back in at each use — but applied to a factory it mints a NEW instance per binding. The handlers write the body's instance; the bindings read their own; the DOM never moves and nothing errors.",
      fix: 'Upgrade `@pyreon/compiler` — a prop-derived const initialized by a `useX` / `createX` call is now REFERENCED at its use sites, not re-invoked. If your factory is named something else (`makeStore`, `buildModel`), it is still inlined: rename it to the `use*` / `create*` convention, or declare the binding `let`, which the inliner has never tracked.',
      fixCode: `// re-invoked per use site on older compilers, and still is when the
// callee matches neither convention
const s = makeStore(props.id)
return <div class={() => s.open() ? 'on' : 'off'} onClick={() => s.toggle()} />

// one instance: the convention is the contract
const s = useStore(props.id)`,
      related:
        'Confirm it from the EMIT, not by reading the source: transform the file and count the callee. A count that GREW between source and emit is an inlined initializer — that sweep is what found the second instance after the first was worked around per-site. See anti-patterns "reactive-props inlining of a stateful factory".',
    }),
  },
  {
    // A dead serialized attribute is distinct from the DOM's defaultValue.
    pattern: /default-value=|defaultValue.*(textarea|select|input)/i,
    diagnose: () => ({
      cause: '`default-value` is not an HTML initial-value attribute. The DOM supports `defaultValue` on input/textarea, but serialized markup needs the control-specific representation.',
      fix: 'Use `value` for SSR initial content: input uses an attribute, textarea uses text, and select marks its matching option selected. A later live value update preserves the initial input/textarea reset default.',
      fixCode: '<textarea value={bio} />',
      related: 'https://pyreon.dev/docs/form#initialvalues-required',
    }),
  },
  {
    pattern: /(?:indeterminate|muted).*(?:not|never|stuck|reset|attribute|live)|(?:checkbox|audio|video).*(?:mixed state|not muted|stays audible)/i,
    diagnose: () => ({
      cause: 'Some boolean DOM properties are live state: input.indeterminate has no attribute, and a media muted attribute controls defaultMuted instead of the current audio state.',
      fix: 'Upgrade @pyreon/runtime-dom and @pyreon/compiler. Bind indeterminate or muted to the state accessor; static mixed inputs, h()/spreads and dynamic media now set the live property. Test a native click that clears indeterminate.',
      fixCode: 'h("input", { type: "checkbox", indeterminate: () => mixed() })',
    }),
  },
  {
    // The most common SSR failure: component or loader code reads a
    // browser-only global while it runs on the server. Must sit BEFORE the
    // generic `(\w+) is not defined` entry below, which explains a compiler
    // scope leak and would otherwise answer "update @pyreon/compiler" for a
    // plain `window is not defined`.
    pattern:
      /\b(window|document|localStorage|sessionStorage|navigator|location|matchMedia|requestAnimationFrame|getComputedStyle|HTMLElement|IntersectionObserver|ResizeObserver) is not defined\b/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` exists only in the browser, and this code ran on the server (an SSR render, an SSG prerender or a loader), where there is no \`${m[1]}\`.`,
      fix: `Read \`${m[1]}\` inside \`onMount\`, which runs only in the browser after hydration, or guard the read with \`isServer\` from \`@pyreon/reactivity\` and render the same markup on both sides so hydration still matches. A loader gets the request as \`ctx.request\` (URL, headers, cookies) instead of browser globals.`,
      fixCode: `const width = signal(0)
onMount(() => width.set(window.innerWidth))`,
    }),
  },
  {
    // A scope leak under the compile-to-string SSR path: a prop-derived
    // `const` whose initializer contained JSX used to be inlined by splicing
    // the ORIGINAL source, so sibling `.map()` callbacks could carry each
    // other's expressions. Kept narrow — only fires when the message names a
    // binding AND the page was being server-rendered.
    pattern: /\b(\w+) is not defined/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` was referenced from a scope that does not declare it. Under SSR this used to happen on its own: a prop-derived \`const\` whose initializer contains JSX was INLINED at its use sites by splicing the original source, which put pre-transform text into an \`_ssr\` hole — and two sibling \`.map()\` callbacks could end up carrying each other's expressions, so a binding from one appeared inside the other.`,
      fix: 'Update @pyreon/compiler — the SSR path now references such a const by name instead of inlining it. If you are pinned to an older version, compute the value into a plain (non-JSX) local first, or move the JSX into its own component. In a static (ssg) build the page fails: `zero build` prints the error and ends with a non-zero exit code.',
    }),
  },
  {
    // The test-environment audit matches on SHAPE: a `{ type, props, children }`
    // literal in a test file reads as a hand-rolled mock VNode, which is the
    // real anti-pattern it exists to catch (PR #197's silent metadata drop).
    //
    // But that shape is not exclusive to Pyreon. `@pyreon/document`'s `DocNode`
    // is its own tree format that happens to share it, and those tests call the
    // REAL constructors — so the audit was reporting HIGH findings on files
    // doing exactly the right thing.
    //
    // The residual footgun the exemption leaves behind is the reflex it invites:
    // when your OWN package has a `{ type, props, children }` tree, the fix is
    // an explicit entry on the ratchet list, NOT a widened heuristic. Guessing a
    // general rule for "this literal is not a VNode" hides genuine findings —
    // which is the failure this audit exists to prevent, committed by the audit.
    pattern: /mock[- ]?vnode|audit_test_environment|audit-tests/i,
    diagnose: () => ({
      cause:
        "The test-environment audit flags `{ type, props, children }` object literals in test files as hand-rolled mock VNodes. That shape is the real anti-pattern in Pyreon tests — a mock vnode bypasses the pipeline, which is how PR #197's metadata drop stayed invisible for a package's whole lifetime. It is NOT exclusive to Pyreon, though: a package with its own tree format (`@pyreon/document`'s `DocNode`) carries the same shape while its tests call the real constructors, and the audit cannot tell the two apart from the literal alone.",
      fix: "First check whether it is a REAL finding: does the test build a vnode by hand instead of calling `h()` or the component? If so, add a parallel real-`h()` test — that is the whole point. Only if the literal is genuinely a different tree format, add the file to the audit's explicit exemption list. Do NOT widen the detector's heuristic to exclude it: a general rule for 'this literal is not a VNode' hides the findings the audit exists to surface.",
      fixCode: `// BAD — a hand-rolled vnode never exercises the real pipeline
const vnode = { type: 'div', props: { _documentProps: {} }, children: [] }
expect(extractDocumentTree(vnode).props).toEqual({})

// GOOD — the real \`h()\` shape, which is what ships
import { h } from '@pyreon/core'
expect(extractDocumentTree(h(DocDocument, { title: 'Test' })).props.title).toBe('Test')`,
      related: 'See `.agents/rules/test-environment-parity.md` (the test-environment parity rules the audit enforces).',
    }),
  },
  {
    // Before the VNodeChild array arm was widened, a reactive accessor was
    // legal as a SOLE child and rejected among MULTIPLE children — so
    // `<Text>Count: {count}</Text>` failed to typecheck on the canonical
    // primitives while the identical shape on a DOM element compiled. The
    // residual footgun the fix leaves behind is the NARROWER accessor return:
    // an accessor may return an atom or an array, but NOT another accessor,
    // because the runtime renders a returned function rather than unwrapping
    // it.
    pattern: /not assignable to type 'VNodeChild(Atom)?'/i,
    diagnose: () => ({
      cause:
        'A value in child position is not a valid VNodeChild. The usual cause is an ACCESSOR returning another accessor: `() => () => value`. VNodeChild allows an accessor that yields an atom or an array, but a returned FUNCTION is rendered as-is rather than called again, so the type rejects it — and if it slipped through you would see a function stringified into the DOM instead of your value.',
      fix: 'Return the VALUE from the accessor, not another function. `{() => count()}` — call the signal inside the accessor. If you are forwarding a signal, pass it directly (`{count}`) and let the compiler auto-call it; do not wrap it in an extra arrow.',
      fixCode: `// BAD — the accessor returns another function
<Text>{() => () => count()}</Text>

// GOOD — the accessor returns the value
<Text>{() => count()}</Text>

// ALSO GOOD — a tracked signal is auto-called by the compiler
<Text>Count: {count}</Text>`,
    }),
  },
  {
    // `<For>`'s keyed reconciler SKIPS a duplicate key (first occurrence wins)
    // to avoid cache-collision DOM corruption — so the visible symptom is a
    // list rendering FEWER rows than the data has, which users rarely connect
    // to the warning.
    pattern: /Duplicate key .* in <For> list/i,
    diagnose: (m) => ({
      cause: `Two items in a <For> list produced the same key${m[0]?.match(/"([^"]*)"/)?.[1] ? ` ("${m[0].match(/"([^"]*)"/)?.[1]}")` : ''}. Keys must be unique: the reconciler stores one cache entry per key, so a collision would overwrite the first row's DOM handle and orphan its nodes. To avoid that corruption it SKIPS the duplicate and keeps the first occurrence — which is why the rendered list is SHORTER than your array, usually the symptom you actually noticed.`,
      fix: 'Return a genuinely unique key from `by`. A database id is ideal. If the data has no natural id, do NOT reach for the array index — it breaks keyed reconciliation on reorder (every row after an insert is treated as changed). Derive a stable composite instead, or assign an id once when the item is created.',
      fixCode: `// BAD — non-unique: two items can share a name
<For each={items} by={(i) => i.name}>{…}</For>

// BAD — index is unique but not STABLE across reorders:
<For each={items} by={(_, idx) => idx}>{…}</For>

// GOOD — a stable unique id:
<For each={items} by={(i) => i.id}>{…}</For>

// GOOD — stable composite when there is no single id field:
<For each={rows} by={(r) => \`\${r.groupId}:\${r.slug}\`}>{…}</For>`,
    }),
  },
  {
    // useControllableState given a VALUE where its contract requires a GETTER.
    // The primitive throws this itself (dev-only) because the alternative is a
    // bare `value is not a function` from inside core — or, worse, silence: any
    // hand-rolled controlled/uncontrolled pattern that reads the prop eagerly
    // captures it ONCE at setup, so the component stops tracking its owner and
    // simply never updates again, with no error at all.
    pattern: /useControllableState: `?value`? must be a GETTER/i,
    diagnose: () => ({
      cause:
        '`useControllableState({ value: props.x })` passes the VALUE of the controlled prop. Components run ONCE in Pyreon, so an eager read captures whatever `props.x` was at setup and the component never sees the owner change it again — the controlled prop is frozen for the lifetime of the component. `value` is typed as a getter (`() => T | undefined`) precisely so the read happens lazily inside a reactive scope on every access.',
      fix: 'Wrap the prop read in an accessor: `value: () => props.x` (or `() => own.x` after `splitProps`). This is the same rule as every other reactive read in Pyreon — the accessor is what makes it live.',
      fixCode: `const [own, rest] = splitProps(props, ['checked', 'onChange'])
const [checked, setChecked] = useControllableState({
  value: () => own.checked,   // GETTER — not \`own.checked\`
  defaultValue: false,
  onChange: own.onChange,
})`,
      related:
        '`useControllableState` lives in `@pyreon/core` (next to `splitProps`/`mergeProps`) and is re-exported from `@pyreon/hooks`; both import paths are the same function. Destructuring props (`const { checked } = props`) breaks reactivity for the same reason.',
    }),
  },
  {
    // Hand-evaluated ssrTemplate output missing one of the runtime helpers.
    // The compile-to-string SSR fast path (default-on under vite-plugin)
    // emits calls to `_ssr` / `_ssrItem` / `_ssrChildren` / `_ssrForKeyed` /
    // `_esc` / `_ssrAttr` variants imported from `@pyreon/runtime-server`.
    // Apps never see this (the import is injected), but a bench harness /
    // REPL / custom eval pipeline that strips imports and injects helpers by
    // hand throws `X is not defined` for whichever helper it forgot — and
    // the helper SET grows across versions (`_ssrForKeyed` is newer than
    // `_ssr`), so a once-complete hand list silently rots.
    pattern: /_ssr(ForKeyed|Children|Item|Attr(Gen|Url)?)? is not defined|_esc is not defined/i,
    diagnose: () => ({
      cause:
        'Compiled SSR output (the `ssrTemplate` compile-to-string fast path, ON by default under the vite-plugin) references helpers imported from `@pyreon/runtime-server` (`_ssr`, `_ssrItem`, `_ssrChildren`, `_ssrForKeyed`, `_esc`, `_ssrAttr`/`_ssrAttrGen`/`_ssrAttrUrl`). A hand-rolled eval pipeline (bench harness, REPL, snippet runner) that strips the emitted imports and injects helpers manually is missing the named one — the helper set grows across versions, so a hand-maintained list rots.',
      fix: 'Let the emitted `import { … } from "@pyreon/runtime-server"` resolve naturally (bundle or run where that package resolves). If you must strip imports and inject by hand, inject the FULL current helper set — or disable the fast path for that pipeline with `transformJSX(src, file, { ssr: true })` (omit `ssrTemplate`), which falls back to plain `h()` output with identical bytes.',
      fixCode: `import * as rts from '@pyreon/runtime-server'
const deps = {
  _ssr: rts._ssr, _ssrItem: rts._ssrItem, _ssrChildren: rts._ssrChildren,
  _ssrForKeyed: rts._ssrForKeyed, _esc: rts._esc,
  _ssrAttr: rts._ssrAttr, _ssrAttrGen: rts._ssrAttrGen, _ssrAttrUrl: rts._ssrAttrUrl,
}
new Function(...Object.keys(deps), compiledBody)(...Object.values(deps))`,
      related:
        'The fast path is byte-identical to the h() SSR walk (hydration-safe by contract); disabling it only costs render speed, never correctness.',
    }),
  },
  {
    // <TransitionGroup> on web — two footguns from the multi-platform shape.
    // (1) The bare tag is only auto-lowered by PMTC on native; on web it needs
    //     a real value in scope, else `TransitionGroup is not defined` at mount
    //     (the whole app fails to render — an empty root element).
    // (2) The web component historically REQUIRED an items/by/render
    //     render-prop; wrapping a keyed <For> as children threw
    //     `props.items is not a function`. Children mode now renders the wrapped
    //     list. Symptom-matched on the two thrown messages + "transitiongroup".
    pattern:
      /transitiongroup is not defined|props\.items is not a function|transitiongroup.*(not defined|undefined|keyfn|render prop|children|items)/i,
    diagnose: () => ({
      cause:
        '`<TransitionGroup>` is a web value from `@pyreon/runtime-dom`; on native PMTC lowers the bare tag by name (no import needed). In a shared multi-platform `.tsx`, using the tag without importing it on the WEB target throws `TransitionGroup is not defined` at mount and the whole app fails to render (an empty root element). Separately, the web component historically required an `items`/`by`/`render` render-prop, so wrapping a keyed `<For>` as CHILDREN threw `props.items is not a function`.',
      fix: 'Import it on the web target: `import { TransitionGroup } from "@pyreon/runtime-dom"`. For the children shape (`<TransitionGroup><For .../></TransitionGroup>`), upgrade `@pyreon/runtime-dom` — it now renders the wrapped keyed list as a plain container when no `items` accessor is given. For the full per-item enter/leave animation, use the render-prop API with all three of `items`, `by`, and `render`.',
      fixCode: `import { TransitionGroup } from '@pyreon/runtime-dom'

// Children (container) shape — wrap a keyed <For>:
<TransitionGroup>
  <For each={rows} by={(r) => r.id}>{(r) => <li>{r.text}</li>}</For>
</TransitionGroup>

// Full-animation shape — items/by/render:
<TransitionGroup items={() => rows()} by={(r) => r.id}
  render={(r) => <li>{r.text}</li>} />`,
      related:
        'A tag PMTC lowers by name on native still needs a real web value in scope. `items` supplied without `by`/`render` now dev-warns and degrades to the plain container instead of throwing.',
    }),
  },
  {
    // Reactive style object with a `null`/`undefined` VALUE not clearing the
    // property. No exception fires — the symptom is behavioral ("multiple
    // toggles stay active", "background/style won't clear/reset", "old style
    // persists"), so match the words a user pastes into `pyreon doctor
    // diagnose` / MCP `diagnose`.
    pattern:
      /(style|background|color|css).*(won'?t|doesn'?t|not).*(clear|reset|remove|update|go away)|(multiple|all|previous).*(toggle|button|item|preset).*(active|highlight|selected|orange)|style.*(null|undefined).*(stuck|persist|stay)|null.*style.*(not|won'?t).*(clear|remove)/i,
    diagnose: () => ({
      cause:
        'On versions before this fix, a reactive style OBJECT whose property VALUE was `null`/`undefined` did not clear that property. `{ background: active ? "orange" : null }` produced `String(null)` → `"null"`, and `setProperty("background", "null")` is an INVALID CSS value the browser silently ignores — leaving the previous value in place. The key was also still tracked as "present", so the stale-key sweep skipped it. Net effect: a single-select toggle (preset selector, tab bar) left EVERY previously-clicked item styled-active.',
      fix: 'Upgrade `@pyreon/runtime-dom` — a `null`/`undefined` value in a reactive style object now removes the property (and stops tracking it), so `{ background: active ? "x" : null }` toggles cleanly. No app code change needed. If you cannot upgrade, use an empty string to unset instead (`background: active ? "x" : ""`), which `setProperty` treats as a removal.',
      fixCode: `// The single-select toggle idiom now clears correctly:
<button style={() => ({
  background: isActive() ? 'var(--accent)' : null,   // null now UNSETS
  color: isActive() ? 'var(--bg)' : null,
})}>{name}</button>`,
      related:
        'Distinct from the "stale key removed when a key DISAPPEARS from the object" behavior (#233), which already worked. This fix covers a key that STAYS in the object with a `null`/`undefined` value — the common `cond ? value : null` toggle.',
    }),
  },
  {
    // FW-2: a props-derived object SHORTHAND in a style/object literal. Before
    // the fix, the compiler inlined the prop-derived local into the shorthand
    // value WITHOUT expanding the `key:` prefix — the native (Rust) backend
    // emitted a keyless `{ (pick(props.v)) }`, a build-time syntax error the
    // user sees as "Unexpected token '('. Expected a property name."; the JS
    // backend didn't crash but left the shorthand captured-once (non-reactive).
    // Only the SHORTHAND form broke — the explicit `{ color: color }` always
    // worked. Matched on the parser message a user pastes, scoped by the fix
    // text to the shorthand-style shape.
    pattern:
      /expected a property name|unexpected token.*(shorthand|style=\{\{|object literal)|prop-?derived.*shorthand|shorthand.*(style|object).*(reactive|keyless|parse|unexpected)/i,
    diagnose: () => ({
      cause:
        'On versions before the FW-2 release, a props-derived local used as an object SHORTHAND inside a style/object literal (`const color = pick(props.v); <span style={{ color }} />`) was inlined without expanding the `key:` prefix. The native (Rust) backend emitted a keyless `{ (pick(props.v)) }` — a build-time syntax error ("Unexpected token \'(\'. Expected a property name."); the JS backend did not crash but left the shorthand captured-once (non-reactive). Only the SHORTHAND form broke — the explicit `{ color: color }` form always worked.',
      fix: 'Upgrade `@pyreon/compiler` — both backends now expand a prop-derived shorthand to `{ color: (pick(props.v)) }`, byte-identical to the explicit form and reactive. No app code change needed. If you cannot upgrade, write the property explicitly: `style={{ color: color }}` instead of `style={{ color }}`.',
      fixCode: `// Before (crashed on the native backend / non-reactive on JS):
const color = pick(props.v)
return <span style={{ color }} />

// After the fix, the shorthand works and is reactive. To work on ANY
// version, expand it yourself:
return <span style={{ color: color }} />`,
      related:
        "The bug was a divergence between the compiler's two backends: the JS backend skipped shorthand object-property values during prop-derived inlining (leaving them non-reactive), while the native backend substituted them and produced a keyless property. The fix expands the shorthand to `key: (value)` in BOTH backends, locked by the native-equivalence oracle.",
    }),
  },
  {
    // Text-binding coercion RESIDUALS, after the `_bindText` VNode upgrade
    // (PZ-02). A signal/accessor holding a VNode now mounts as a subtree, so
    // the classic `[object Object]` is gone — but two coercions REMAIN by
    // design and produce confusing, error-free output the user must be taught:
    //  • a plain-primitive ARRAY joins with commas (`['a','b']` -> "a,b"),
    //    because the mountable discriminator requires a VNode in the array;
    //  • a bound text node with NO parent can't mount a subtree, so it warns
    //    and stringifies (nowhere to put the nodes).
    // Symptom-matched (no exception fires for the array case).
    pattern:
      /(signal|array|binding|text).*(renders?|shows?|prints?|outputs?).*("?[a-z0-9]+,[a-z0-9]+"?|comma)|(comma-?separated|joined with commas).*(signal|array|text|binding)|text node has no parent|could not be mounted in its place/i,
    diagnose: () => ({
      cause:
        "Reactive text bindings are text-FIRST: `{sig()}` writes `String(value)` into a text node, and only a VNode-shaped value (a VNode, a NativeItem, or an array containing one) upgrades the binding to a real subtree mount. A signal holding a plain-primitive ARRAY (`signal(['a','b'])`) therefore renders the JS join — \"a,b\" — with no error, exactly like `String(['a','b'])`. Separately, if the bound text node has no parent (a detached node — compiled templates always bind attached nodes), there is nowhere to mount a subtree, so a VNode value warns and falls back to coercion.",
      fix: 'For a list of primitives, map them into elements (or join them explicitly if the comma output was intended) — a VNode-bearing array mounts as real nodes: `{() => items().map((i) => <li>{i}</li>)}`, or `<For each={items} by={…}>` for keyed reconciliation. For the detached-node warning, attach the text node before binding, or mount the value with `mountChild` directly. (Note: a signal holding a VNode/VNode[] now mounts automatically — upgrade `@pyreon/runtime-dom` if you still see literal `[object Object]`.)',
      fixCode: `const items = signal(['a', 'b'])

// renders the string "a,b" — plain-primitive array is coerced, by design:
<ul>{items()}</ul>

// renders real <li> nodes — the array now carries VNodes:
<ul>{() => items().map((i) => <li>{i}</li>)}</ul>

// keyed reconciliation for a dynamic list:
<For each={items} by={(i) => i}>{(i) => <li>{i}</li>}</For>`,
      related:
        'Companion to the `[object Object]` entry: a VNode-valued signal/accessor in a text position now UPGRADES to a subtree mount (matching what SSR always rendered, so the old guaranteed hydration mismatch is gone). Only plain-primitive arrays and the parentless-text-node degenerate case still coerce.',
    }),
  },
  {
    // TypeScript 7 Compiler-API removal. `@pyreon/compiler`'s detectors,
    // audits, and migrators parse with the classic Compiler API
    // (reading `ts.ScriptTarget.ESNext` when parsing a source file). TS7
    // ("tsgo", now `latest` on npm) removed it, so `ts.ScriptTarget` is
    // `undefined` and the parse throws the cryptic `Cannot read properties of
    // undefined (reading 'ESNext')`. Match the removed-member deref a user
    // would paste. NOTE: this module bundles for the browser and must pull ZERO
    // TypeScript API — `diagnose.test.ts` greps the bundle text, so name the
    // removed members via `ScriptTarget`/`ScriptKind`, never the source-file
    // creation token the grep treats as a bundled-TS marker.
    pattern:
      /reading '(ESNext|Latest|ScriptTarget|ScriptKind|forEachChild)'|ScriptTarget.*(undefined|is not)|typescript\s*7.*(classic|compiler api|tsgo)/i,
    diagnose: () => ({
      cause:
        "TypeScript 7 (\"tsgo\", the native preview published as `latest` on npm) removed the classic Compiler API (`ScriptTarget` / `ScriptKind` and the parse + traverse primitives). `@pyreon/compiler`'s pattern detectors, audits, and migrators parse with that API, so under TS7 `ts.ScriptTarget` is `undefined` and the parse throws `Cannot read properties of undefined (reading 'ESNext')`. A fresh `bunx @pyreon/mcp` — or any clean install that resolved an uncapped `typescript` range to 7.x — hits this.",
      fix: 'Your project can stay on TypeScript 7. `@pyreon/compiler` and `@pyreon/mcp` install a 6.x copy of their own, so either an override (`overrides`, `pnpm.overrides` or `resolutions`) forces 7 on them, or an old version of them has an open `typescript` range. Remove the override for those packages, upgrade `@pyreon/*`, and install again.',
      related:
        'TypeScript 7 is a ground-up native rewrite that does not yet expose the classic Compiler API @pyreon/compiler depends on. The Pyreon packages that parse depend on TypeScript 6.x until that API returns; the published types and the tsconfig presets work on both.',
    }),
  },
  {
    // <select value> fix (PZ-09): no exception fires — the symptom is
    // behavioral ("select always shows the first option", "select value
    // not working / ignored / not selected"), so the pattern matches the
    // words a user would paste into `pyreon doctor diagnose` / the MCP
    // `diagnose` tool rather than an error message.
    pattern:
      /select.*(value.*(ignored|not (work|select|appl|set|updat)|isn'?t (work|select|appl|set|updat)|doesn'?t (work|select|appl|set|updat))|(shows?|stuck (on|at)|always).*(first|wrong) option)|(first|wrong) option.*(selected|shows?).*select/i,
    diagnose: () => ({
      cause:
        'On versions before the PZ-09 release, `<select value>` was applied BEFORE the option children existed (and SSR serialized it as a `value="…"` content attribute, which the HTML parser ignores on <select>) — `HTMLSelectElement.value` is a PROPERTY whose setter selects a matching <option>, so an assignment with no options present is silently dropped and the first option stays selected. The drop hit compiled templates with static values, compiled templates with reactive values + dynamic (`.map`/`<For>`) options, the h()/component path, and SSR output.',
      fix: 'Upgrade `@pyreon/compiler`, `@pyreon/runtime-dom`, and `@pyreon/runtime-server` — the compiler defers select-value bind lines past the children lines, the runtime applies `value` after children mount/hydrate, and SSR marks the matching `<option selected>` instead of the dead attribute. No app code change needed. If you cannot upgrade, set the value imperatively after mount (`onMount(() => { selectRef.value = current() })`) or put `selected` on the matching option.',
      fixCode: `// All of these now select "b" correctly:
<select value="b"><option value="a">A</option><option value="b">B</option></select>
<select value={() => choice()}>{items().map((i) => <option value={i}>{i}</option>)}</select>
h('select', { value: 'b' }, h('option', { value: 'a' }, 'A'), h('option', { value: 'b' }, 'B'))`,
      related:
        'Known gaps: spread value (`<select {...props}>`) on the compiled template path still applies before DYNAMIC options; array values on `multiple` selects are unsupported (String()-coerced, matching the DOM .value setter).',
    }),
  },
  {
    // `<For>` row whose first node a reactive boundary REPLACES (a row that is
    // an accessor, a component returning one, a text value that becomes a
    // VNode). mountFor took the row's anchor from the mounted content, so after
    // the row re-ran the anchor was the detached old node; the next reorder
    // moved it back into the list (stale duplicate row, live content stranded)
    // or threw from `moveEntryBefore`. Must precede the PZ-08 entry below, whose
    // broader pattern also matches an `insertBefore … not a child` message.
    pattern:
      /insertBefore[\s\S]*not a child of this node[\s\S]*(moveEntryBefore|smallKPlace|forLisReorder|applyForMoves)/,
    diagnose: () => ({
      cause:
        'A `<For>` row whose content re-renders (a row that returns an accessor, or a component returning `() => cond ? <A/> : <B/>`) was anchored on its own first node. Once the row re-ran, that node was detached, and moving the row on a reorder failed — on `@pyreon/runtime-dom` versions before the fix this also showed up as a duplicated row or rows in the wrong order with no error.',
      fix: 'Upgrade `@pyreon/runtime-dom`: rows that are not a single element are now delimited by their own stable comment markers. On an older version, make the row a single element that wraps the reactive part — `(x) => <li>{() => x.label()}</li>` instead of `(x) => () => <li>{x.label()}</li>`.',
      fixCode: `<For each={rows} by={(r) => r.id}>{(r) => <li>{() => r.label()}</li>}</For>`,
    }),
  },
  {
    // `moveEntryBefore`, the development and the production text.
    pattern: /A list cannot move one of its rows|A list row lost its end/,
    diagnose: () => ({
      cause:
        'A row of a `<For>`, or of a `.map()` with keys, that is more than a single element ends in a node the list keeps to move the row. When the order changed, that node was no longer in the list. Either code outside of Pyreon removed or moved it (a sortable or DOM library, a browser extension, your own `remove()` or `innerHTML`), or the row ends in a `lazy()` component whose chunk came after the page was hydrated. The list stops the move, because it cannot tell which nodes belong to the row.',
      fix: 'For a `lazy()` row in a server-rendered page: load the chunk before hydration, or put the content of the row into `<Suspense>` or `<Show>`. For other code: change the order or the length of the list through its signal, and let the list move the nodes. When a library has already moved an element, writing the new order is not enough for a row of several nodes: undo the move of the library first, or make the row a single element.',
      fixCode: `// lazy() rows in a server-rendered page: the chunk first
await Row.preload()
hydrateRoot(root, <App />)

// a sortable library: every row is a single element
<For each={rows} by={(r) => r.id}>{(r) => <li>{() => r.label()}</li>}</For>`,
    }),
  },
  {
    // Template ref-hoist fix (PZ-08): a reactive/conditional slot
    // (`{cond() ? <A/> : <B/>}`, `{cond && <el/>}`) BEFORE static siblings
    // broke the compiled template's sibling ref-walk — `_mountSlot` mounts
    // content + a `<!--pyreon-->` marker and REMOVES its `<!>` placeholder,
    // so `const __eN = __root.firstChild.nextSibling…` walks emitted AFTER
    // it landed on the marker comment (TypeError reading 'setProperty' via
    // `_setStyle`), on null (setAttribute / .data), or — with TWO sibling
    // slots — on the FIRST slot's reactive marker, which the second
    // `_mountSlot` then removed (a later falsy→truthy re-flip of slot 0
    // crashed `insertBefore` and SILENTLY LOST the subtree).
    pattern:
      /reading ['"]setProperty['"]|(reading ['"](setAttribute|data|setProperty)['"]|insertBefore.*not a child of this node).*(_mountSlot|_tpl|_setStyle|pyreon|slot|marker|template)|(_mountSlot|<!--pyreon-->).*(sibling|marker|wrong node|null|missing|lost)/i,
    diagnose: () => ({
      cause:
        "On `@pyreon/compiler` versions before the template ref-hoist release, a reactive/conditional slot child (`{cond() ? <A/> : <B/>}`, `{cond && <el/>}`, `{arr.map(…)}`) placed BEFORE static siblings broke the compiled template's sibling ref-walk: `_mountSlot` mounts content + a `<!--pyreon-->` marker and removes its `<!>` placeholder (net sibling-count change), and the sibling refs / second-slot placeholder walks were emitted AFTER that mutation — so they resolved to the marker comment (TypeError: Cannot read properties of undefined (reading 'setProperty') from a style binding), to null (setAttribute / text .data), or to a sibling slot's marker, which was then removed — making that slot's next falsy→truthy re-flip throw `insertBefore … is not a child of this node` and silently lose its subtree. The failure was initial-state-dependent (some states accidentally correct).",
      fix: 'Upgrade `@pyreon/compiler` — templates now capture EVERY pristine-clone node reference (element walks, text captures, placeholder consts) BEFORE any `_mountSlot`/`replaceChild` mutation runs, in both backends. No app code change needed. If you cannot upgrade, wrap the dynamic child in its own static element (`<div style="display:contents">{cond && <X/>}</div>`) or move it after the static siblings.',
      fixCode: `// All of these now compile + run correctly:
<div>{banner() ? <Banner/> : <Fallback/>}<div style={styles.card}>card</div></div>
<div>{loading() && <Spinner/>}{items().length && <List/>}</div>
<div>{show && <em>badge</em>}<span id={dynamicId}>after</span></div>`,
      related:
        'Same fix family: @pyreon/flow MiniMap/Controls overlay child-order workaround and @pyreon/zero-content CodeBlock always-rendered-wrapper workaround existed because of this compiler bug.',
    }),
  },
  {
    pattern: /<Link> rendered without a `to`/,
    diagnose: () => ({
      cause: "A `<Link>` got no `to`, so it renders a dead anchor. Up to 0.59 Zero's own `<Link>` took `href`; since 0.60 there is one `<Link>`, and its prop is `to`. The other cause is a spread object without a `to`.",
      fix: "Rename the prop: `pyreon upgrade` does it with the `link-unify` codemod. It cannot see into a spread (`<Link {...item} />`), so rename the key where the object is built.",
      fixCode: '<Link to="/about">About</Link>',
    }),
  },
  {
    pattern: /<Link to=(.*)> is a script URL/,
    diagnose: (m) => ({
      cause: `A \`<Link>\` got ${m[1] ?? 'a script URL'}, which a browser would run as code (\`javascript:\`, \`data:\` or \`vbscript:\`, also with other case or leading whitespace). The link renders without an \`href\` and never navigates, whatever \`external\` says.`,
      fix: 'If the value comes from user input, validate it where it enters and drop anything but http(s) and in-app paths. To run code on a click, use a button.',
      fixCode: '<button type="button" onClick={run}>Run</button>',
    }),
  },
  {
    pattern: /internal <a href="([^"\n]*)"> triggers a full page reload/,
    diagnose: (m) => ({
      cause: `A plain \`<a href="${m[1] ?? '/'}">\` was clicked in an app with a router, so the browser loads the whole page again instead of navigating in place.`,
      fix: 'Use `<Link to>`. For a deliberate full page load add `target`, `download` or `data-allow-reload` to the anchor (or `data-allow-reload` to an ancestor).',
      fixCode: `<Link to="${m[1] ?? '/'}">…</Link>`,
    }),
  },
  {
    // Link without a resolvable router (PZ-07): matches the dev warning
    // the fixed @pyreon/router emits, AND the symptom descriptions of the OLD
    // behavior (hash-fallback `#/path` href in a history-mode app; click
    // swallowed by an early preventDefault → dead link).
    pattern:
      /(<Link\b|RouterLink).*((without|no|missing).*(RouterProvider|router provider|provider)|(#\/|hash).*(history|href|wrong)|(click|link).*(nothing|dead|inert|not navigat|swallow))/i,
    diagnose: () => ({
      cause:
        'A `<Link>` rendered with NO resolvable router — no `<RouterProvider>` ancestor and no `setActiveRouter()` fallback. On `@pyreon/router` versions before the link-DX release, this was broken three ways: the link read the context BARE (ignoring the active-router fallback every hook uses), the `href` fell back to a hash URL (`#/path` — wrong for history-mode apps, the dominant mode), and `handleClick` called `preventDefault()` BEFORE the no-router bail, swallowing the click entirely (dead link). The fixed version resolves the router like the hooks do, degrades to a plain anchor (plain-path `href`, full-load navigation on click), and warns once per `to` in dev.',
      fix: 'Wrap the tree in `<RouterProvider router={router}>` (the standard fix — Link then client-navigates). If you deliberately render links outside the provider tree (e.g. a portal), call `setActiveRouter(router)` or accept the plain-anchor degradation. Upgrade `@pyreon/router` if you are seeing the hash-fallback `#/path` href or dead-click symptoms.',
      fixCode: `import { createRouter, RouterProvider, RouterView, Link } from "@pyreon/router"

const router = createRouter({ routes, mode: "history" })
mount(
  <RouterProvider router={router}>
    <nav><Link to="/settings">Settings</Link></nav>
    <RouterView />
  </RouterProvider>,
  document.getElementById("app")!,
)`,
      related:
        'Companion dev warning: a plain internal `<a href="/x">` in a router app warns "triggers a full page reload — use <Link to=\\"/x\\">" at the document level. Deliberate full-load links opt out via `target`, `download`, or `data-allow-reload`.',
    }),
  },
  {
    // Auto-call reachability fix (2026-07 fuzz campaign) + template
    // classification TS-transparency fix (PZ-05): symptoms of the OLD emit —
    // a function's SOURCE leaking into DOM output / handler math. Two
    // historical causes, one symptom family: (a) bare signal reads not
    // auto-called in nested handler/callback/JSX positions; (b) TS
    // type-layers (`as never` / `satisfies` / `!` / parens) opaque to the
    // template child/attr classifier, so a cast accessor fell through to a
    // STATIC bake (`textContent = (() => x()) as never`).
    pattern:
      /(\(\.\.\.args\) =>|function\s*\(\)|\(\)\s*=>).*(setAttribute|attribute|title=|id=|textContent)|signal.*(function|source).*(attribute|DOM|rendered)|(as never|satisfies).*(textContent|attribute|source|rendered|literal text)|s\w*\.set\(.*=>.*\+/i,
    diagnose: () => ({
      cause:
        'A function\'s SOURCE text is rendering into the DOM. Two known causes: (1) on `@pyreon/compiler` versions before the auto-call reachability release, bare signal reads inside event-handler bodies, `.map`/callback re-emits, and nested JSX under conditional slots were NOT auto-called on one or both backends — the signal FUNCTION leaked into the emitted code, so string contexts rendered its source (`id="v(...args) => {…"`), boolean contexts were always truthy (`title={sig ? "a" : "b"}` stuck), and the canonical counter (`count.set(count + 1)`) concatenated the function. (2) On versions before the template-classification TS-transparency release, a TS-cast accessor child/attr (`{(() => x()) as never}`, `title={(() => x()) satisfies unknown}`, or even plain parens `{(() => x())}`) was OPAQUE to the template classifier and fell through to a STATIC bake — rendering the function source as literal text / attribute value.',
      fix: 'First, remove the cast: accessor-typed children and attrs accept the function form directly (`{() => x()}`, `title={() => x()}`) — an `as never` around an accessor is never needed and hides type errors. Then upgrade `@pyreon/compiler` if you are on an older release — the auto-call pass walks nested function bodies (shadow-aware) and nested JSX uniformly in BOTH backends, and the template classifier now unwraps TS type-layers/parens at the child + attr seams, so `(expr) as never` compiles byte-identically to `expr`. Both are locked by a seeded differential-fuzz gate.',
      fixCode: `// All of these now compile correctly:
<button onClick={() => count.set(count + 1)}>+</button>
<ul>{items().map((it) => <li title={flag ? "a" : "b"}>{it}</li>)}</ul>
{cond() ? <span id={\`v\${sig}\`}>x</span> : null}
// TS-layer wrappers are value-transparent (but prefer the bare form):
<div>{(() => name()) as never}</div>  // ≡ <div>{() => name()}</div>
<div title={(() => tip())!}>hi</div>  // ≡ <div title={() => tip()}>hi</div>`,
      related:
        'duplicate-jsx-attr warning: duplicate JSX attributes now dedupe last-wins (JSX object semantics) with a compiler warning.',
    }),
  },
  {
    // Hydration-blob same-path collision (fixed alongside the server-loaders
    // correctness PR): a layout and its index page SHARE a route path, and
    // the SSR hydration blob keyed loader data by record.path — so on older
    // @pyreon/router versions, useLoaderData() in one of the two could read
    // the OTHER record's data after hydration (last-write-wins, timing-
    // dependent).
    pattern:
      /useLoaderData\(\).*(wrong|layout|other route|collid|overwrit)|loader data.*(layout|page).*(swap|collid|wrong|overwrit)/i,
    diagnose: () => ({
      cause:
        "On `@pyreon/router` versions before the server-loaders correctness release, the SSR hydration blob (`window.__PYREON_LOADER_DATA__`) keyed loader data by `record.path`. A layout and its index page share a path, so when BOTH carry loaders their data collided in the blob (last-write-wins) — post-hydration, `useLoaderData()` in one component read the other record's data.",
      fix: 'Upgrade `@pyreon/router` — the blob now keys the first record at a path bare (back-compat) and subsequent same-path records as `path#<occurrence>`, so layout + page data never collide. No app code change needed.',
      fixCode: `// routes/dashboard/_layout.tsx — layout loader
export async function loader() { return { user: await getUser() } }
// routes/dashboard/index.tsx — page loader (same /dashboard path)
export async function loader() { return { stats: await getStats() } }
// After the upgrade each component's useLoaderData() reads ITS OWN data.`,
    }),
  },
  {
    // A `serverLoader` on a route record in the browser (`match.ts` in @pyreon/router). Before the next one, which
    // takes a message with such words in the path.
    pattern: /The `serverLoader` of "([^"]*)" does not run in the browser/,
    diagnose: (m) => ({
      cause: `The route \`${m[1]}\` has a \`serverLoader\` and no \`loader\`. Only a server runs a \`serverLoader\`. After a click the browser loads the data, and there it finds nothing to run.`,
      fix: 'Write `loader`, which runs on the server for the first page and in the browser for a click; `request` is `undefined` in the browser. With zero, export `serverLoader` from a `.server.ts` file next to the page: a click then asks the server.',
      fixCode:
        "// a route record of your own\n{ path: '/orders', component: Orders, loader: ({ signal }) => fetchOrders(signal) }\n\n// zero: src/routes/orders.server.ts\nexport const serverLoader = ({ request }: LoaderContext) => ordersOf(request)",
    }),
  },
  {
    // Phase 5 (server loaders) — useLoaderData() returning undefined for a
    // route whose data comes from a `.server.ts` serverLoader sibling, on
    // @pyreon/router versions where the RouterView render gates checked
    // only `record.loader` before wrapping in LoaderDataProvider.
    pattern:
      /useLoaderData\(\).*(undefined|none).*(serverLoader|server loader|\.server\.ts)|serverLoader.*(data|useLoaderData).*(undefined|missing)/i,
    diagnose: () => ({
      cause:
        'On `@pyreon/router` versions before the server-loaders release, BOTH RouterView render-gate branches checked only `record.loader` before wrapping the route in `LoaderDataProvider` — a route whose data comes from a `.server.ts` `serverLoader` sibling rendered WITHOUT the provider, so `useLoaderData()` read the context default (undefined) even though the loader ran and the hydration blob carried the value.',
      fix: 'Upgrade `@pyreon/router` + `@pyreon/zero` to the server-loaders release (the gates now share one `carriesLoaderData` predicate covering loader / serverLoader / hasServerLoader). No code change needed in your app.',
      fixCode: `// src/routes/dashboard.server.ts
export async function serverLoader(ctx) { return db.load(ctx.request) }
// src/routes/dashboard.tsx — works after the upgrade:
const data = useLoaderData<Dashboard>()`,
    }),
  },
  {
    // #4814: `useLoaderData()` returns a reactive ACCESSOR, not the data. Two
    // residual footguns: code written for the old value-returning API
    // (`data.title`, destructuring, `posts.map`) reads properties of a
    // function, and a body-scope `data()` read is a snapshot that misses
    // in-place updates (the page is no longer remounted for new data under
    // the same loader key).
    pattern:
      /useLoaderData\b[^\n]{0,80}(?:returns? (?:a |an )?(?:function|accessor)|is (?:now )?a function|\x5BFunction|is not (?:a function|iterable)|does not exist on type '\(\) =>|never updates?|does(?:n't| not) update|stale|snapshot)|loader data[^\n]{0,60}(?:does(?:n't| not) update|never updates?|stale)[^\n]{0,60}(?:revalidat|staleWhileRevalidate|same (?:loader )?key)/i,
    diagnose: () => ({
      cause:
        '`useLoaderData<T>()` returns a reactive accessor `() => T`, not the data (a 0.x breaking change, consistent with `useRoute()` and `useMiddlewareData()`). Code written for the old API reads properties of the function (`data.title` is undefined, `const { post } = useLoaderData()` destructures nothing, `posts.map` is not a function). And because the page is no longer remounted when loader data changes under the same loader key (`router.revalidate()`, `staleWhileRevalidate`, `gcTime: 0`, a server loader re-run on a query-only navigation), reading `data()` ONCE in the component body is a snapshot that never updates.',
      fix: 'Keep the accessor and call it where the value is used: `{data().title}` in JSX, `<For each={() => data().items} by={…}>`, `<Show when={() => data().post}>`, `useHead(() => ({ title: data().title }))`, or inside an `effect` / `computed`. Do not destructure the result and do not read `data()` into a body-scope const. `useLoaderDataAccessor()` was removed; use `useLoaderData()`.',
      fixCode: `// before — reads properties of a function, and a body read never updates
const { post } = useLoaderData<{ post: Post }>()
// after — read the accessor where the value is used
const data = useLoaderData<{ post: Post }>()
return <h1>{data().post.title}</h1>`,
    }),
  },
  {
    // Phase 4 (server islands) surfaced this runtime-dom bug class: data-*/
    // aria-* props on CUSTOM ELEMENTS landed as JS properties, so
    // getAttribute/dataset/CSS attribute selectors silently read null while
    // SSR HTML carried real attributes.
    pattern:
      /getAttribute\(['"](data-|aria-)[\w-]+['"]\).*(null|undefined)|dataset\.\w+.*undefined.*(custom|hyphen|web component)/i,
    diagnose: () => ({
      cause:
        'On `@pyreon/runtime-dom` versions before the data-/aria- carve-out, `data-*`/`aria-*` props on CUSTOM ELEMENTS (hyphenated tags) were set as JS PROPERTIES via the pre-upgrade branch — `getAttribute("data-x")`, `el.dataset`, and CSS attribute selectors all read null on client-mounted elements even though SSR HTML carried real attributes.',
      fix: 'Upgrade `@pyreon/runtime-dom` to the release where data-*/aria-* always go through setAttribute (React/Vue/Solid behavior). If you cannot upgrade, read the value as a property (`(el as any)["data-x"]`) on client-mounted custom elements — and remove that workaround after upgrading.',
      fixCode: `// after the upgrade this just works on custom elements:
<my-widget data-state={state()} aria-label="Cart" />
// el.getAttribute("data-state") / el.dataset.state both resolve`,
    }),
  },
  {
    // Compiler template fast-path — `dangerouslySetInnerHTML` on a
    // template-ized element (any multi-element JSX tree) fell through to a
    // generic `setAttribute("dangerouslySetInnerHTML", value)`, so the
    // `{ __html }` object stringified to "[object Object]" and the element
    // rendered EMPTY. SSR emitted the inner HTML correctly, then the client
    // template render replaced it with the empty attribute'd node — so an
    // SSR'd `<pre>` (e.g. a Shiki code block) BLINKED then vanished.
    pattern:
      /dangerouslySetInnerHTML.*(\[object Object\]|empty|blank|vanish|disappear|not render)|\[object Object\].*(innerHTML|inner html)/i,
    diagnose: () => ({
      cause:
        'On `@pyreon/compiler` versions before the template-path fix, `dangerouslySetInnerHTML` on an element that the compiler lowered into a `_tpl()` template (any JSX tree with ≥2 elements) fell through to a generic `setAttribute("dangerouslySetInnerHTML", value)`. The `{ __html }` object stringified to "[object Object]" and the element rendered EMPTY — the runtime `applyProp` path (`h()`/spreads) was correct, only the template fast path was wrong. SSR emitted the inner HTML, then the client template render replaced it with the empty node, so content BLINKED then vanished.',
      fix: 'Upgrade `@pyreon/compiler` to the release where the template fast path applies `dangerouslySetInnerHTML` as `el.innerHTML = value.__html` (mirroring the runtime `applyStaticProp` path, both JS + Rust backends). No app code change needed. If you cannot upgrade, set `innerHTML` imperatively in `onMount` from a `ref` instead.',
      fixCode: `// Works after the upgrade (template path now sets innerHTML):
<div class="wrapper">
  <div dangerouslySetInnerHTML={{ __html: html }} />
</div>

// Pre-upgrade workaround — imperative innerHTML via ref:
function Body({ html }) {
  let el
  onMount(() => { if (el) el.innerHTML = html })
  return <div class="wrapper"><div ref={(n) => (el = n)} /></div>
}`,
    }),
  },
  {
    // Compiler template fast-path — a DYNAMIC generic attribute
    // (`aria-disabled={x ? 'true' : undefined}`, `hidden={cond}`,
    // `data-x={maybe}`) fell through to a raw `setAttribute(name, value)`, so
    // a nullish value ToString-coerced to the literal "undefined"
    // (`aria-disabled="undefined"` — an INVALID aria value assistive tech reads
    // as the OPPOSITE state) and a boolean `false` rendered `hidden="false"`
    // (attribute PRESENT → element still hidden). The runtime `h()`/spread path
    // was correct — only the `_tpl()` template fast path diverged. Symptom-
    // matched (no exception fires; the user pastes the wrong attribute value or
    // an a11y complaint).
    pattern:
      /aria-[\w-]+="?undefined"?|(hidden|disabled|checked|draggable|selected|expanded)="(false|undefined)"|(attribute|attr|aria).*(renders?|shows?|set to|value).*("undefined"|=undefined|"false")|(screen ?reader|assistive|a11y|voiceover|nvda).*(wrong|opposite|reversed|ignore).*(state|announce|disabled|checked)/i,
    diagnose: () => ({
      cause:
        'Older @pyreon/compiler templates used raw setAttribute(name, value): nullish values became "undefined" and false stayed present (hidden="false" still hides). Invalid ARIA strings can announce the wrong state. The h()/spread and SSR paths normalized these values, so templates also caused hydration mismatches.',
      fix: 'Upgrade @pyreon/compiler + @pyreon/runtime-dom. Both JS and Rust templates use _setAttr (applyAttrProp): null/undefined remove the attribute, ARIA booleans stringify, and other booleans set presence. Before upgrading, use explicit ARIA "true"/"false" or assign the attribute in onMount via a ref.',
      fixCode: `// All of these now normalize correctly (template + runtime + SSR agree):
<button aria-disabled={busy() ? 'true' : undefined}>Save</button>  // undefined -> ABSENT
<div hidden={collapsed()}>panel</div>                              // false -> ABSENT
<input aria-invalid={hasError() ? 'true' : undefined} />           // toggles absent<->"true"

// Pre-upgrade workaround — avoid the nullish branch for ARIA state:
<button aria-disabled={busy() ? 'true' : 'false'}>Save</button>`,
      related: 'The class/style/innerHTML template fixes share this rule: compiled sinks must preserve runtime normalization. Native parity and real-transform mount tests cover it.',
    }),
  },
  {
    pattern:
      /(?:checkbox|radio).*(?:stays?|remains?).*checked.*(?:reset|signal)|(?:checkbox|radio).*(?:reset|signal).*stays? checked/i,
    diagnose: () => ({
      cause:
        'Older runtime-dom h() bindings update the checked attribute instead of live checkedness after a user click. That attribute controls defaultChecked, the form-reset target.',
      fix: 'Upgrade @pyreon/runtime-dom. Keep checked reactive through an accessor; use defaultChecked for an explicit reset default.',
      fixCode: `h('input', { type: 'checkbox', checked: () => checked() })`,
    }),
  },
  {
    // Core's dev warning for an unmarked object with the keys of a VNode, and
    // TypeScript's error (TS2741 / TS2739) for the same object literal.
    pattern:
      /A plain object with `type`, `props` and `children` was rendered as text|'?\$\$pyreon'? is missing in type|missing the following properties from type 'VNode'[^\n]*\$\$pyreon/,
    diagnose: () => ({
      cause:
        'The object is not a VNode. Only JSX and h() create one: they give it a mark (`$$pyreon`, a symbol) that the renderers look for. Every other object is data and renders as text, whatever its keys are. That includes a `{ type, props, children }` literal, and a VNode that went through JSON (a route loader, storage, a fetch): JSON has no symbols, so what comes back is a plain object.',
      fix: 'Create the element with JSX or h(). Send and store DATA, and create the JSX from it where it is rendered. A copy of a VNode keeps the mark: `{ ...vnode, props }`.',
      fixCode: `// ✗ data: renders as text
const badge = { type: 'b', props: {}, children: ['new'], key: null }

// ✓ a VNode
const badge = <b>new</b>
const badge = h('b', null, 'new')`,
    }),
  },
  {
    // PZ-02 — a VNode String()-coerced into a text binding renders the
    // literal "[object Object]". Historical shapes: a JSX-returning helper
    // called inline in a text position (`<td>{cell(row.status)}</td>`), a
    // no-arg cross-file helper call (`{helper()}`), or a signal whose VALUE
    // is a VNode (`{sig()}` / `{() => sig()}`). SSR renders the subtree
    // correctly, so it also surfaces as a hydration mismatch. FIXED on
    // current versions: in-file helper calls route through `_mountSlot` at
    // the compiler, and `_bindText` (the single-signal/bare-call fast path)
    // upgrades to a subtree mount on the first VNode-shaped value at the
    // runtime — so the entry now leads with "upgrade". Placed AFTER the
    // dangerouslySetInnerHTML entry (innerHTML-mentioning reports route
    // there first) and BEFORE the SSR↔hydration parity entry at the end.
    // The first alternative matches runtime-dom's dev warning text prefix
    // (now fired only for a DETACHED bound text node); the second is scoped
    // to text/render context words to avoid over-broad matching.
    pattern:
      /VNode was coerced to "?\[object Object\]"?|\[object Object\][^\n]{0,80}(text binding|text position|instead of|as (plain )?text|in (a |the )?(table |list )?(cell|text))/i,
    diagnose: () => ({
      cause:
        'A VNode was String()-coerced into a TEXT binding — rendering the literal "[object Object]". On `@pyreon/runtime-dom` versions before the `_bindText` VNode upgrade this hit ANY VNode value reaching a text binding: an inline JSX-returning helper call (`<td>{cell(row.status)}</td>`), a no-arg helper call (`{helper()}`), or a signal holding a VNode (`{sig()}`, `{() => sig()}`). SSR renders the subtree correctly, so the client shows "[object Object]" plus a hydration mismatch.',
      fix: 'Upgrade `@pyreon/compiler` + `@pyreon/runtime-dom` — current versions FIX this shape: `_bindText` permanently upgrades the binding to a subtree mount on the first VNode-shaped value (string bindings are untouched), and in-file helper calls mount via `_mountSlot`. Style guidance still applies: Extract a real component and render it as a JSX element — `<Cell x={x} />` is clearer than `{cell(x)}` and works cross-file on any version. (PascalCase does not change a bare CALL — `{Cell(x)}` is still a call expression; the JSX element form is the component path.)',
      fixCode: `// ✗ on pre-upgrade versions, the returned VNode stringified → "[object Object]":
const cell = (s) => <span class="badge">{s}</span>
<td>{cell(row.status)}</td>

// ✓ upgrade — current runtimes mount the VNode automatically. Or extract a
// component — the JSX element form is mounted on any version:
function Cell(props) { return <span class="badge">{props.s}</span> }
<td><Cell s={row.status} /></td>`,
      related:
        'The one remaining warn-only case is a DETACHED text node bound manually via `_bindText` (nowhere to mount). A reactive accessor that only LATER yields a VNode (`{() => loading() ? "…" : <Table/>}`) was fixed earlier by the SSR↔hydration parity release (`bindPolymorphicText`).',
    }),
  },
  {
    // Universal VNode[] child mounting — before the polymorphic-child release,
    // a VNode ARRAY interpolated as a bare `{value}` child from a source the
    // compiler could not resolve to a literal/map (a prop, a param, a
    // const-from-call, a function return) hit the raw text path and stringified.
    // An array's `.toString()` comma-joins, so the tell-tale signature is
    // `[object Object],[object Object]` (a single VNode renders one
    // `[object Object]`). Distinct from the PZ-02 bare-call entry above (which
    // is scoped to text/cell/render context words and the runtime dev-warning
    // text) — this arm keys on the comma-joined ARRAY signature + the array/prop
    // source words, so the two never double-match.
    pattern:
      /\[object Object\],\[object Object\]|\[object Object\][^\n]{0,80}(VNode array|array of (elements|nodes|VNodes|children)|children prop|\{props\.\w+\}|\{items\}|list of elements)/i,
    diagnose: () => ({
      cause:
        'A `VNode[]` (or single VNode) interpolated as a bare `{value}` child stringified to "[object Object]" (an array shows the comma-joined "[object Object],[object Object]"). On `@pyreon/compiler`/`@pyreon/runtime-dom` versions before universal VNode[] child mounting, only an INLINE array literal or a `.map()` const was mounted — a VNode array reaching the child from a PROP, a function PARAM, a const bound to a call, or a function RETURN hit the raw `textContent`/`_bind(.data =)` text path and was String()-coerced instead of mounted.',
      fix: 'Upgrade `@pyreon/compiler` + `@pyreon/runtime-dom` to the release with universal VNode[] child mounting — a bare `{value}` child then MOUNTS a VNode/VNode[] from any source (prop, param, const, return), text-setting only primitives. If you cannot upgrade: wrap the value in an accessor `{() => value}`, render it with `<For each={value} by={…}>`, or inline the array literal / `.map()` at the JSX site.',
      fixCode: `// ✗ on pre-universal-mount versions, a VNode[] prop/param stringifies:
function List({ items }) { return <ul>{items}</ul> }        // "[object Object],[object Object]"

// ✓ upgrade — a bare {items} now mounts the array as real <li> elements.
// Or, without upgrading, force the mount path:
function List({ items }) { return <ul>{() => items}</ul> }  // accessor → subtree mount
// or:  <For each={items} by={i => i.key}>{i => <li>{i.label}</li>}</For>`,
      related:
        'The compiler lowers these children to `_setChild` (static sole), `_setChildAt` (static mixed), or `bindPolymorphicText` (general reactive) — each detects a VNode/VNode[] value and mounts it. A bare VNode-returning CALL child (`<td>{cell(x)}</td>`) is a DIFFERENT shape — see the PZ-02 "[object Object]" entry.',
    }),
  },
  {
    // Phase 1 render-pipeline unification — the shipped-broken
    // `useRequestLocals` (renderToString/renderToStream opened a FRESH ALS
    // context stack, discarding request-level provide() frames). Users on
    // older runtime-server versions see the locals hook resolving its
    // default ({}), so reads like `locals.nonce` / `locals.user` are
    // undefined inside SSR-rendered components even though the handler's
    // middleware populated ctx.locals.
    pattern:
      /useRequestLocals\(\).*(undefined|empty|\{\})|locals.*(nonce|user).*undefined.*(SSR|server)/i,
    diagnose: () => ({
      cause:
        "`useRequestLocals()` resolves its default ({}) inside SSR-rendered components on `@pyreon/runtime-server` versions where `renderToString`/`renderToStream` opened a FRESH request-context stack — the nested ALS scope silently discarded every request-level `provide()`, including the handler's `provideRequestLocals(ctx.locals)` bridge.",
      fix: 'Upgrade `@pyreon/runtime-server` + `@pyreon/server` to the release where the renderers INHERIT an active `runWithRequestContext` scope (the renderPage unification). Middleware locals then reach components with no code change. If you cannot upgrade, pass values through route loaders instead of locals.',
      fixCode: `// middleware (unchanged):
middleware: [(ctx) => { ctx.locals.nonce = makeNonce() }]
// component (works after the upgrade):
const { nonce } = useRequestLocals()`,
    }),
  },
  {
    pattern: /Cannot read properties of undefined \(reading '(set|update|peek|subscribe)'\)/,
    diagnose: (m) => ({
      cause: `Calling .${m[1]}() on undefined. The signal variable is likely out of scope, misspelled, or not yet initialized.`,
      fix: 'Check that the signal is defined and in scope. Signals must be created with signal() before use.',
      fixCode: `const mySignal = signal(initialValue)\nmySignal.${m[1]}(newValue)`,
    }),
  },
  {
    pattern: /Cannot read properties of undefined \(reading 'ref'\)/,
    diagnose: () => ({
      cause:
        "Pyreon's client mount/hydrate hit a Promise where it expected a VNode — typically an `async function Component()` returned to a route or other JSX call site on a runtime-dom version older than this fix. SSR awaits the Promise and inlines content; the older client read `.props.ref` straight off the Promise and crashed.",
      fix: 'Upgrade `@pyreon/runtime-dom` to the version that ships async-function-component support on the client (parity with `renderToString`). On older versions, refactor to one of the documented sync patterns:\n  • `lazy(() => import(...))` + `<Suspense>`\n  • move the await into `onMount(async () => { ... signal.set(result) })` and render from the signal',
      fixCode:
        '// Old pattern (crashes on the client):\nasync function DocBody({ slug }) {\n  const entry = await getEntry("docs", slug)\n  return <article>...</article>\n}\n\n// Sync + signal alternative (works on every version):\nfunction DocBody({ slug }) {\n  const data = signal(null)\n  onMount(async () => {\n    const entry = await getEntry("docs", slug)\n    data.set(entry)\n  })\n  return () => {\n    const d = data()\n    if (!d) return <article class="loading" />\n    return <article>...</article>\n  }\n}',
    }),
  },
  {
    pattern: /Hydration: async component <(\w+)> SSR markers/,
    diagnose: (m) => ({
      cause: `Pyreon's client hydrate ran <${m[1]}> (an async function component) but couldn't find the SSR sentinel markers (\`<!--$pas-->\`/\`<!--$pae-->\`) that bracket the resolved subtree in the server-rendered HTML. Without them, the client can't attach events / onMount / signal subscriptions to the async subtree — content stays visible but is interactive-dead.`,
      fix: "Almost always a version-skew issue: `@pyreon/runtime-server` (server build) is older than `@pyreon/runtime-dom` (client build). Bump them in lockstep so the SSR side emits the markers the client side expects.\n  • Check both packages are on the SAME version in package.json + lockfile\n  • Rebuild the server bundle after the upgrade — `lib/` may be cached from the older runtime-server\n  • If you intentionally pin runtime-server to an older version, downgrade runtime-dom to match (or accept that async subtrees won't hydrate)",
      fixCode:
        '// package.json — keep these two in lockstep:\n{\n  "dependencies": {\n    "@pyreon/runtime-server": "0.x.y",  // server SSR\n    "@pyreon/runtime-dom":    "0.x.y"   // client hydrate\n  }\n}\n\n// then:\nbun install\nbun run build  // rebuild both server + client bundles',
    }),
  },
  {
    // `_mountSlot` returned `null` for a falsy/boolean conditional slot
    // (`{showLock && <button>}` → false, `{cond ? <x/> : null}` → null), but
    // the compiler emits a template's cleanup as an UNCONDITIONAL call of every
    // slot disposer (`() => { __d0(); __d1(); … }`). So the disposer was `null`
    // and `__dN()` threw `<slot> is not a function` (minified: `g is not a
    // function`) the moment the reactive boundary re-ran or the component
    // unmounted. Surfaced as the @pyreon/flow Controls crash on drag/zoom/nav
    // (`showLock` defaults false → the lock-button slot is `_mountSlot(false)`
    // → null). Matched BEFORE the generic "X is not a function" entry below so
    // the slot-cleanup shape (Unhandled effect error / Object.cleanup) gets the
    // correct explanation instead of the "call your signal" advice.
    pattern:
      /(?:Unhandled effect error|Object\.cleanup|at cleanup|effect.*cleanup).*\bis not a function\b|\bis not a function\b.*\bcleanup\b/i,
    diagnose: () => ({
      cause:
        "On `@pyreon/runtime-dom` versions before the `_mountSlot` callable-cleanup fix, a conditional JSX slot that evaluated FALSY/BOOLEAN (`{cond && <x/>}` → false, `{cond ? <x/> : null}` → null) made `_mountSlot` return `null` instead of a disposer. The compiler emits a template's cleanup as an UNCONDITIONAL call of every slot disposer (`() => { __d0(); __d1(); … }`), so the `null` slot threw `<slot> is not a function` (minified: e.g. `g is not a function` at `Object.cleanup`) the instant the reactive boundary re-ran or the component unmounted. The `@pyreon/flow` Controls crash on drag/zoom/navigate-away was exactly this (`showLock` defaults false → the lock-button slot is `_mountSlot(false)` → null).",
      fix: 'Upgrade `@pyreon/runtime-dom` to the release where `_mountSlot` ALWAYS returns a callable cleanup (a shared no-op for the falsy case), so the compiler-emitted unconditional disposer call is always safe. No app code change needed. If you cannot upgrade, avoid bare falsy conditional slots inside a templatized element — wrap the conditional in a `<Show>` (`<Show when={cond}>{<x/>}</Show>`) so the slot always mounts a real reactive child.',
      fixCode: `// Crashes on re-render/unmount pre-upgrade (falsy slot → null disposer):
<div class="controls">{showLock && <button>Lock</button>}</div>

// Works after the upgrade (slot returns a callable no-op when falsy).
// Pre-upgrade workaround — route through <Show>:
<div class="controls"><Show when={showLock}><button>Lock</button></Show></div>`,
    }),
  },
  {
    // VERSION SKEW introduced by the compile-to-string fast path. The compiler
    // emits calls to runtime helpers (`_ssr`, `_ssrNode`, `_ssrChildren`, …)
    // into the app's own module. If `@pyreon/compiler` is newer than the
    // installed `@pyreon/runtime-server`, the emitted call names a helper the
    // runtime does not export yet — and the failure surfaces at RENDER time in
    // app code, naming an underscore-prefixed symbol the user never wrote,
    // which reads as a framework bug rather than a version mismatch.
    // Anchored on the LINE containing an `_ssr*` symbol plus a failure phrase,
    // in EITHER word order — `_ssrNode is not a function` and
    // `does not provide an export named '_ssrNode'` are both real shapes.
    pattern:
      /^(?=[^\n]*\b_ssr\w*\b)[^\n]*(?:is not a function|is not defined|is not exported|(?:does not provide|has no) an? export named)/im,
    diagnose: (m) => ({
      // Name the symbol from the FULL input, not `m[0]`: in the
      // `does not provide an export named '_ssrX'` word order the symbol sits
      // AFTER the matched phrase, so `m[0]` stops short of it and the message
      // would report a generic `_ssr` instead of the helper actually missing.
      cause: `The compiler emitted a call to \`${(m.input ?? m[0] ?? '_ssr').match(/_ssr\w*/)?.[0] ?? '_ssr'}\`, a runtime helper for the compile-to-string SSR fast path, but the installed \`@pyreon/runtime-server\` does not export it. You did not write this symbol — the JSX transform did. It means \`@pyreon/compiler\` (or \`@pyreon/vite-plugin\`, which bundles it) is NEWER than \`@pyreon/runtime-server\`: each widening of the fast path adds helpers, so a mixed install compiles against a surface the runtime has not caught up to.`,
      fix: `Align every \`@pyreon/*\` package to the same version — they ship as one fixed release group, so a partial upgrade is never expected to work. \`pyreon info\` prints the installed versions and flags skew; \`pyreon upgrade\` aligns them.`,
      fixCode: `pyreon info      # shows @pyreon/* versions + highlights the skew
pyreon upgrade   # align them all to one release

# or pin them together by hand, e.g.
#   "@pyreon/compiler": "0.51.0"
#   "@pyreon/runtime-server": "0.51.0"
#   "@pyreon/vite-plugin": "0.51.0"`,
      related: `Only SSR/SSG builds hit this: the helpers are emitted when the JSX transform runs with the SSR fast path on. A stale lockfile entry or a hoisted duplicate copy of \`@pyreon/runtime-server\` can also cause it even when package.json looks aligned — check for more than one installed copy before assuming the versions are wrong.`,
    }),
  },
  {
    // A component that received a compiler-wrapped reactive prop gets a
    // NULL-prototype props object (makeReactiveProps, a V8 hidden-class win), so
    // Object.prototype methods are not on it.
    pattern: /props\.(hasOwnProperty|propertyIsEnumerable|isPrototypeOf|toString|valueOf|toLocaleString) is not a function/,
    diagnose: (m) => ({
      cause: `The props object has no prototype, so \`props.${m[1] ?? 'hasOwnProperty'}\` is undefined. Pyreon builds a null-prototype props object whenever a component receives a reactive prop (any prop the compiler wraps in _rp).`,
      fix: "Use the static forms: `Object.hasOwn(props, key)` (or `key in props`) instead of `props.hasOwnProperty(key)`, and `String(props.x)` / `Object.prototype.toString.call(props)` instead of calling methods on props itself.",
      related: 'makeReactiveProps returns a null-prototype object',
    }),
  },
  {
    // TWO distinct Pyreon causes share this message shape — teaching only the
    // signal one was actively wrong for the reactive-prop variant (PZ-10),
    // where the fix is the OPPOSITE direction (stop calling it).
    pattern: /\b(\w+) is not a function/,
    diagnose: (m) => ({
      cause: `'${m[1]}' is not callable. Two common Pyreon causes: (1) it is a signal you meant to call — signals are callable functions: ${m[1]}(). (2) it is a component PROP the child typed as an accessor (\`${m[1]}: () => T\`) — but \`${m[1]}={expr}\` with a compiler-visible signal compiles to a reactive prop that Pyreon auto-unwraps, so \`props.${m[1]}\` is already the current VALUE and calling it throws. The prop variant is intermittent across call sites: raw arrows and hook-returned callables pass through un-wrapped and work.`,
      fix: `If '${m[1]}' is a signal: read with ${m[1]}(), write with ${m[1]}.set(value). If '${m[1]}' is a component prop: type it as the VALUE (not \`() => T\`) and read props.${m[1]} in a reactive scope (JSX accessor / effect / computed); if you genuinely need a lazy accessor, have the CALLER pass an explicit arrow: ${m[1]}={() => value}. In dev, Pyreon's setup-catch prints a "compiler-wrapped reactive prop" diagnosis when the throwing name matches a getter-backed prop.`,
      fixCode: `// (1) Signal — read / write:\nconst value = ${m[1]}()\n${m[1]}.set(newValue)\n\n// (2) Reactive prop — type as the value, read reactively:\nfunction Child(props: { ${m[1]}: Item[] }) {\n  return <ul><For each={props.${m[1]}} by={i => i.id}>{i => <li>{i.name}</li>}</For></ul>\n}\n// Need laziness? The caller passes an explicit arrow:\n<Child ${m[1]}={() => items()} />`,
    }),
  },
  {
    pattern: /Cannot find module '(@pyreon\/\w[\w-]*)'/,
    diagnose: (m) => ({
      cause: `Package ${m[1]} is not installed.`,
      fix: `Run: bun add ${m[1]} (or npm/pnpm/yarn)`,
      fixCode: `bun add ${m[1]}`,
    }),
  },
  {
    pattern: /Cannot find module 'react'/,
    diagnose: () => ({
      cause: "Importing from 'react' in a Pyreon project.",
      fix: 'Replace React imports with Pyreon equivalents.',
      fixCode:
        '// Instead of:\nimport { useState } from "react"\n// Use:\nimport { signal } from "@pyreon/reactivity"',
    }),
  },
  {
    pattern: /Property '(\w+)' does not exist on type 'Signal<\w+>'/,
    diagnose: (m) => ({
      cause: `Accessing .${m[1]} on a signal. Pyreon signals don't have a .${m[1]} property.`,
      fix:
        m[1] === 'value'
          ? 'Pyreon signals are callable functions, not .value getters. Call signal() to read, signal.set() to write.'
          : `Signals have these methods: .set(), .update(), .peek(), .subscribe(). '${m[1]}' is not one of them.`,
      fixCode:
        m[1] === 'value' ? '// Read: mySignal()\n// Write: mySignal.set(newValue)' : undefined,
    }),
  },
  {
    pattern: /Type '(\w+)' is not assignable to type 'VNode'/,
    diagnose: (m) => ({
      cause: `Component returned ${m[1]} instead of VNode. Components must return JSX, null, or a string.`,
      fix: 'Make sure your component returns a JSX element, null, or a string.',
      fixCode: 'const MyComponent = (props) => {\n  return <div>{props.children}</div>\n}',
    }),
  },
  {
    pattern: /onMount callback must return/,
    diagnose: () => ({
      cause: 'onMount expects a callback that optionally returns a CleanupFn.',
      fix: 'Return a cleanup function, or return nothing.',
      fixCode: 'onMount(() => {\n  // setup code\n})',
    }),
  },
  {
    pattern: /Expected 'by' prop on <For>/,
    diagnose: () => ({
      cause: "<For> requires a 'by' prop for efficient keyed reconciliation.",
      fix: 'Add a by prop that returns a unique key for each item.',
      fixCode:
        '<For each={items()} by={item => item.id}>\n  {item => <li>{item.name}</li>}\n</For>',
    }),
  },
  {
    // <For> keyed reconciler — a NEW key added into a slot VACATED by a removal
    // landed at the physical TAIL instead of its logical position. No exception
    // fires — the symptom is behavioral (wrong DOM order), so match the words a
    // user pastes into `pyreon doctor diagnose` / MCP `diagnose`. Kept specific
    // to list/<For> ORDER wording so it can't shadow the generic entries.
    pattern:
      /<?for>?\b.*(wrong|incorrect|out.?of).*order|list.*(wrong|incorrect|out.?of).*order|(new|added|inserted).*(row|item|element|key).*(end|tail|bottom|last)|(row|item|key).*(strand|stuck|end up).*(end|tail|bottom)|list.*order.*(after|when).*(add|remov|insert|delet)/i,
    diagnose: () => ({
      cause:
        'On `@pyreon/runtime-dom` versions before this fix, adding a NEW key into a slot VACATED by a removal (e.g. `[1,2,3,4]` → `[1,5,3]`) placed the new row at the physical TAIL instead of its logical position, rendering `[1,3,5]`. In the general LIS reconciler path (taken when the list LENGTH changes, i.e. an add + a remove together), the new entry was mounted at the tail but recorded its `pos` as its NEW logical index. The LIS reads `pos` as the entry\'s CURRENT DOM position to decide which rows stay vs. move, so a new row whose index sat between two survivors looked "already in order" and was never moved off the tail. The small-k reorder path (used when the list length is unchanged) was unaffected because it places via survivor anchors, not `pos`.',
      fix: 'Upgrade `@pyreon/runtime-dom` — a new `<For>` entry that has a survivor after it in the new order is now excluded from the reorder\'s "already-ordered" set and moved to its logical slot, while trailing appended rows stay put (so the prepend/append fast paths are unaffected). No app code change needed. If you cannot upgrade, force a full re-render for that update (change the container `key`, or clear then re-set the array) so the reconciler rebuilds from scratch instead of reordering.',
      fixCode: `// This now renders [1,5,3] (was [1,3,5] before the fix):
const items = signal([1, 2, 3, 4])
<For each={items} by={(x) => x}>{(x) => <li>{x}</li>}</For>
items.set([1, 5, 3])  // remove 2 & 4, add 5 in the middle`,
      related:
        "The mount-order-vs-logical-position class: any reconciler that mounts new nodes at a fixed anchor (the tail) but feeds a position-based reorder must record the node's ACTUAL physical position, not its target logical index — the reorder trusts that position to decide moves.",
    }),
  },
  {
    pattern: /useHook.*outside.*component/i,
    diagnose: () => ({
      cause:
        'Hook called outside a component function. Pyreon hooks must be called during component setup.',
      fix: 'Move the hook call inside a component function body.',
    }),
  },
  {
    // The compat hook-context error. Its residual shape after the compat
    // `lazy()` fix: a `lazy` imported from `@pyreon/core` (not the compat
    // package) mounts its loaded component RAW, outside the compat render
    // frame, so the component's first hook throws this.
    pattern: /Hook called outside of a component render/,
    diagnose: () => ({
      cause:
        'A React/Preact/Vue/Solid-style hook ran outside the compat render frame. Inside a compat app this usually means the component was mounted by something that does not go through the compat `jsx()` — most often a `lazy()` imported from `@pyreon/core` instead of the compat package, which mounts the loaded component RAW.',
      fix: 'Import `lazy` from the compat package (`@pyreon/react-compat`, `@pyreon/preact-compat`, `@pyreon/solid-compat`) or use `defineAsyncComponent` from `@pyreon/vue-compat`. Those mount the loaded component the way `jsx()` would, and expose the `__loading`/`__load` protocol so `<Suspense>` shows its fallback and the SSR renderers wait for the chunk.',
      fixCode: `// WRONG in a compat app — the loaded component is mounted raw:
import { lazy } from '@pyreon/core'
// RIGHT:
import { lazy } from '@pyreon/react-compat'
const Page = lazy(() => import('./Page'))`,
    }),
  },
  {
    // The native compiler binary is from a different release than
    // `@pyreon/compiler` (load-native.ts). The backends are byte-identical
    // per version only, so the loader falls back to the JS compiler.
    pattern: /(@pyreon\/compiler-[a-z0-9-]+)@(\S+) does not match @pyreon\/compiler@(\S+);/,
    diagnose: (m) => ({
      cause: `The installed native compiler binary ${m[1]}@${m[2]} is from a different release than @pyreon/compiler@${m[3]}. The Rust and JavaScript backends produce identical output only within one version, so Pyreon is using the JavaScript compiler instead. Output is correct; builds are slower.`,
      fix: `Reinstall so the lockfile resolves ${m[1]}@${m[3]} (delete the lockfile entry for ${m[1]} if needed), and remove any \`overrides\`/\`resolutions\` that pin it. Every @pyreon/* package should be on one version.`,
      fixCode: `// package.json: no override for ${m[1]}; then reinstall
// bun install   (or npm install / pnpm install)`,
    }),
  },
  {
    // A subpath whose shipped `lib/` file came from the WRONG source entry
    // (#4283). The build takes each entry from the export KEY and the output
    // file from the `import` target, so two keys pointing at one target
    // collide. In 0.53.0 every compat `jsx-runtime.js` was the dev entry (no
    // `jsxDEV`, blank page under `vite` dev only), and
    // `@pyreon/runtime-dom/transition` was built from `transition.ts` (no
    // `TransitionGroup`). In-repo tests read `src/` through the `bun`
    // condition, so only an app on the published packages sees it.
    // `check-export-entries` now rejects the shape; this teaches the
    // residual (an app still on 0.53.0).
    pattern:
      /does not provide an export named ['"](jsxDEV|TransitionGroup)['"]|["']?(jsxDEV|TransitionGroup)["']? is not exported by/,
    diagnose: (m) =>
      (m[1] ?? m[2]) === 'TransitionGroup'
        ? {
            cause:
              '`@pyreon/runtime-dom/transition` in `@pyreon/runtime-dom` 0.53.0 was built from the wrong source file: its `lib/transition-entry.js` holds `Transition` but not `TransitionGroup`. Tests inside the Pyreon repo read `src/` and never saw it; an app on the published package does.',
            fix: 'Upgrade every `@pyreon/*` package to a release newer than 0.53.0 (`npx @pyreon/cli upgrade`). On 0.53.0, import `TransitionGroup` from the `@pyreon/runtime-dom` root instead of the `/transition` subpath.',
            fixCode: `// on @pyreon/runtime-dom 0.53.0 — the /transition subpath lacks it:
import { TransitionGroup } from '@pyreon/runtime-dom'`,
          }
        : {
            cause:
              'The JSX runtime your dev server resolved has no `jsxDEV`. In development the JSX transform imports `jsxDEV` from `@pyreon/core/jsx-dev-runtime`, and `pyreon({ compat })` redirects that to the compat package\'s `jsx-runtime`. In 0.53.0 every compat package (`react-`, `preact-`, `vue-`, `solid-`, `svelte-compat`) shipped a `lib/jsx-runtime.js` built from its dev-runtime entry, which exports only `Fragment`, `jsx` and `jsxs`. So `vite` dev renders a blank page while `vite build` works.',
            fix: 'Upgrade every `@pyreon/*` package to a release newer than 0.53.0 (`npx @pyreon/cli upgrade`). There is no app-side workaround in dev; `vite build` + `vite preview` are unaffected. If you see this inside the Pyreon monorepo, a stale `lib/` is the likelier cause: run `bun scripts/bootstrap.ts`.',
            fixCode: `// every @pyreon/* package on one version newer than 0.53.0
// npx @pyreon/cli upgrade`,
          },
  },
  {
    // `<Defer>` inline form (compiler `defer-inline.ts`, #5006): the child uses
    // `await` / `yield`, which cannot move into the generated render-prop arrow.
    pattern: /<Defer> inline form cannot move a child that uses `?await`? or `?yield`?/,
    diagnose: () => ({
      cause:
        "The inline `<Defer>` form rewrites its child into a render-prop arrow so the child's module can load later. This child contains an `await` or `yield` that belongs to the enclosing async or generator function, and an arrow function cannot hold it, so the compiler left this `<Defer>` unchanged: the child is not split into its own chunk.",
      fix: 'Await the value into a `const` before the JSX and pass that `const` to the child, so the child no longer contains `await`. Or use the explicit form: give `<Defer>` a `chunk` prop and a render-prop child.',
      fixCode: `// before: <Defer when={open}><Chart data={await load()} /></Defer>
const data = await load()

return (
  <Defer when={open}>
    <Chart data={data} />
  </Defer>
)`,
    }),
  },
  {
    // `<Defer>` (core `defer.ts`): its chunk load failed and no <ErrorBoundary>
    // encloses it, so the slot renders nothing. Listed before the generic
    // chunk-load entry: the logged line carries the browser's error too.
    pattern: /<Defer> failed to load and no <ErrorBoundary> encloses it/,
    diagnose: () => ({
      cause:
        "A `<Defer>`'s chunk failed to load (its `chunk` promise rejected: a network error, or a deploy that replaced the hashed chunk files while this page was open), and no `<ErrorBoundary>` encloses the `<Defer>`. The failure was reported to `registerErrorHandler` and the slot renders nothing, so the region stays empty.",
      fix: "Wrap the `<Defer>` in an `<ErrorBoundary>`. The load error then goes to the boundary like any other render error, and the fallback's `reset()` remounts the `<Defer>`, which loads the chunk again.",
      fixCode: `<ErrorBoundary fallback={(_err, reset) => <button onClick={reset}>Retry</button>}>
  <Defer chunk={() => import('./Chart')} when={open}>
    {(Chart) => <Chart />}
  </Defer>
</ErrorBoundary>`,
    }),
  },
  {
    // runtime-server: an <ErrorBoundary> took a child's throw during a server
    // render (dev console line; the real error follows it).
    pattern: /<ErrorBoundary> caught an error; its fallback was rendered in its place/,
    diagnose: () => ({
      cause:
        'A child of an `<ErrorBoundary>` threw while the page rendered on the server. The boundary rendered its fallback in that place, the page still answers 200, and the error went to `registerErrorHandler`. The error itself is logged after this line.',
      fix: 'Fix the thrown error. In the browser the fallback is kept when the page hydrates; its `reset()` renders the children again.',
      fixCode: `<ErrorBoundary fallback={(err, reset) => <button onClick={reset}>Retry</button>}>
  <Widget />
</ErrorBoundary>`,
    }),
  },
  {
    // runtime-server (#5209): the host's `renderToStream({ onFlowControl })`
    // callback threw; the stream logged it and went on.
    pattern: /renderToStream onFlowControl threw/,
    diagnose: () => ({
      cause:
        'The `onFlowControl` callback passed to `renderToStream` threw while handling a `redirect()` or `notFound()` a component threw. The stream logged it and went on, so the component was left out and the host did not act on it. The callback\'s error is logged after this line.',
      fix: 'Make `onFlowControl` record what it needs and return; do not throw from it. `getRedirectInfo(thrown)` returns `null` for a `notFound()`.',
      fixCode: `renderToStream(app, {
  onFlowControl: (thrown) => {
    redirect ??= getRedirectInfo(thrown)
  },
})`,
    }),
  },
  {
    // server (#5209): a component's `redirect()` came after a streamed
    // response started, so it was answered in the browser.
    pattern: /threw redirect\(.*\) after the streamed response started/,
    diagnose: () => ({
      cause:
        'A component threw `redirect()` while a streamed page rendered, after the status line and the headers had gone out. The server could no longer answer a 3xx, so the document got a client-side redirect (a `location.replace` script and a meta refresh) and closed without the client entry.',
      fix: "Throw the redirect from the route's `loader` or a guard: they run before the response starts, so the visitor gets a real HTTP redirect. A component redirect before the stream's first flush point is answered with a 3xx too.",
      fixCode: `export const loader = async ({ request }) => {
  if (!(await session(request))) redirect('/login')
  return load()
}`,
    }),
  },
  {
    // runtime-server: a part of the page failed whose error the caller of the
    // render did not get (dev console line; the error itself follows it).
    pattern: /\[Pyreon SSR\] An async part of the page failed/,
    diagnose: () => ({
      cause:
        'An async component, or a promise the page holds, rejected while the page rendered on the server, and the render did not end with this error: another part of the page failed first, or the component that got the promise as a child caught it. The error is logged after this line, and it went to `registerErrorHandler` and to `onError` of `createHandler`.',
      fix: 'Fix the logged error like any other: once the first one is gone, this one fails the page. If the page can go without that part, put it into an `<ErrorBoundary>`.',
      fixCode: `<ErrorBoundary fallback={() => <p>Not available</p>}>
  <Recommendations />
</ErrorBoundary>`,
    }),
  },
  {
    // core: what a boundary's fallback receives for an error a PRODUCTION
    // server render caught (the thrown value stays on the server).
    pattern: /This part of the page failed to render on the server/,
    diagnose: () => ({
      cause:
        'A production server render caught an error in an `<ErrorBoundary>`. The fallback receives this generic error, never the thrown one, so no detail reaches the HTML; the real error went to `registerErrorHandler` on the server.',
      fix: 'Read the server log or your `registerErrorHandler` sink for the real error. Do not branch on the error type in `fallback`; decide such cases in a loader.',
      fixCode: `registerErrorHandler((ctx) => report(ctx.error))`,
    }),
  },
  {
    // Deferred lazy hydration: a server-rendered `lazy()` whose client chunk
    // had not landed keeps its server nodes until the chunk settles. When the
    // chunk FAILS instead, those nodes are dropped and the error reaches the
    // nearest <ErrorBoundary> — the residual a user now sees is the browser's
    // own chunk-load error, arriving after the page looked complete.
    pattern:
      /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/,
    diagnose: () => ({
      cause:
        'A code-split chunk (a `lazy()` / `defineAsyncComponent` import) failed to load. During hydration the server-rendered content of that component stayed on screen while the chunk loaded; when the load failed it was removed and the error was sent to the nearest `<ErrorBoundary>`. The usual causes are a deploy that replaced the hashed chunk files while this page was open, or a network error.',
      fix: "Wrap lazily loaded regions in an `<ErrorBoundary>` with a fallback that offers a reload, so a stale deploy degrades visibly instead of emptying the region. Keep the previous deploy's assets available for a while (most hosts do), or reload the page on this error.",
      fixCode: `<ErrorBoundary fallback={() => <button onClick={() => location.reload()}>Reload</button>}>
  <Suspense fallback={<Spinner />}>
    <Settings />
  </Suspense>
</ErrorBoundary>`,
    }),
  },
  {
    // runtime-dom (#5434): `<Portal>` brings its mount function, a vnode built by hand has none.
    pattern: /A vnode of the Portal type was built by hand/,
    diagnose: () => ({
      cause: 'A vnode with the type of a Portal was built by hand. Only the vnode that `<Portal>` returns carries the code that mounts it, so nothing is shown.',
      fix: 'Use `<Portal>` or call `Portal({ target, children })` from `@pyreon/core`.',
      fixCode: `<Portal target={() => document.getElementById('modals')}>…</Portal>`,
    }),
  },
  {
    // core: the target of a Portal is an object that is no DOM node.
    pattern: /<Portal> target must be a DOM node/,
    diagnose: () => ({
      cause: 'The `target` of a `<Portal>` is neither an element nor a function that returns one, for example a selector string.',
      fix: 'Pass the element, or a function that looks it up when the Portal mounts.',
      fixCode: `<Portal target={() => document.querySelector('#modals')}>…</Portal>`,
    }),
  },
  {
    // vue-compat: `<Teleport to>` looks its target up once, when it is set up.
    pattern: /<Teleport> found no element for to=/,
    diagnose: () => ({
      cause: 'A `<Teleport>` found no element for its `to`, so its content is not shown. The selector is wrong, or the element is not in the document yet when the Teleport mounts.',
      fix: 'Put the target into the page before the Teleport, for example in `index.html`, or correct the selector.',
      fixCode: `<div id="modals"></div> <!-- index.html -->
<Teleport to="#modals">…</Teleport>`,
    }),
  },
  {
    // core (#5434): a Portal without a target mounts nothing.
    pattern: /<Portal> received a falsy `target`/,
    diagnose: () => ({
      cause:
        'The `target` of a `<Portal>` was null or undefined when the Portal mounted, or its `target` function returned nothing, so the content is not shown. Usually the element is looked up before it is in the document, or its id is wrong.',
      fix: 'Pass a function: it is called when the Portal mounts, never on the server. The element must be in the document by then. Leave `target` out to use `document.body`.',
      fixCode: `<Portal target={() => document.getElementById('modals')}>…</Portal>`,
    }),
  },
  {
    pattern: /Hydration mismatch/,
    diagnose: () => ({
      cause: "Server-rendered HTML doesn't match client-rendered output.",
      fix: 'Ensure SSR and client render the same initial content. Check for browser-only APIs (window, document) in SSR code.',
      related: "Use typeof window !== 'undefined' checks or onMount() for client-only code.",
    }),
  },
  {
    // W16 — Transition wrapped in Portal/Show queued applyEnter before the
    // child ref was assigned, so el.classList.remove threw. Closed in PR
    // #960 by retrying for up to 16 microtasks. Catch the rarer residual
    // shape (e.g. ref never resolves) and explain the fix.
    pattern: /Cannot read propert(?:y|ies) of null \(reading 'classList'\)/,
    diagnose: () => ({
      cause:
        "A <Transition> tried to read .classList on a null element. Usually the ref to the animated child element wasn't assigned by the time applyEnter/applyLeave ran — e.g. the child is itself an async-mounted component, or the Transition wraps something other than a single DOM element.",
      fix: "Transition must wrap a single DOM element directly (not a component VNode). If you need a component, wrap the component's root DOM element in Transition externally, or expose the ref via forwardRef.",
      fixCode:
        '// ✗ Component child — Transition can\'t inject ref\n<Transition show={open}>\n  <MyComponent />\n</Transition>\n\n// ✓ DOM element child\n<Transition show={open}>\n  <div class="modal">...</div>\n</Transition>',
    }),
  },
  {
    // W14 — hotkeys sequential combos. Catch the rare case where a user
    // sees the warning about an empty shortcut string.
    pattern: /\[@pyreon\/hotkeys\] empty shortcut/,
    diagnose: () => ({
      cause:
        'registerHotkey() / useHotkey() was called with an empty or whitespace-only shortcut string.',
      fix: 'Provide a non-empty key combo. Sequential combos use whitespace: useHotkey("g t", ...). Modifier combos use +: useHotkey("ctrl+s", ...).',
      fixCode: "useHotkey('g t', () => router.push('/top'))",
    }),
  },
  {
    // W19 — user runs `zero build` against an SPA-only
    // project that has no `src/entry-server.ts`. As of v0.25.2 the CLI
    // skips the server build for `mode: 'spa'` AND when entry-server.ts
    // is absent; this pattern catches older zero-cli versions or apps
    // that declare a non-SPA mode without the matching entry file.
    pattern: /\[UNRESOLVED_ENTRY\][^\n]*src\/entry-server\.ts/,
    diagnose: () => ({
      cause: "`zero build` is doing an SSR build pass but `src/entry-server.ts` doesn't exist.",
      fix: "If your app is SPA-only: declare `zero({ mode: 'spa' })` in vite.config.ts AND upgrade `@pyreon/zero-cli` to ≥0.25.2 (where the SSR build pass is skipped for SPA mode). If your app needs SSR/SSG: add `src/entry-server.ts` exporting `createServer(...)` from `@pyreon/zero/server`.",
      fixCode:
        "// vite.config.ts\nimport zero from '@pyreon/zero/server'\nexport default {\n  plugins: [zero({ mode: 'spa' })],\n}",
    }),
  },
  {
    // W18 — user pairs only one half of the cross-list
    // dnd contract. `groupId` is the opt-in; the destination must
    // provide `onCrossListReceive`, the source must provide
    // `onCrossListDrop`. Without one half, items appear duplicated
    // (no source removal) or disappear (no destination insert).
    pattern: /\[@pyreon\/dnd\] useSortable cross-list/,
    diagnose: () => ({
      cause:
        'A useSortable with groupId received a cross-list drop but missed either onCrossListReceive (destination inserts) or onCrossListDrop (source removes).',
      fix: 'Pair both callbacks across the two sortables that share a groupId. Destination inserts; source removes.',
      fixCode:
        "const a = useSortable({\n  items: colA, by: c => c.id, onReorder: setColA,\n  groupId: 'kanban',\n  onCrossListDrop: item => setColA(colA().filter(c => c.id !== item.id)),\n})\nconst b = useSortable({\n  items: colB, by: c => c.id, onReorder: setColB,\n  groupId: 'kanban',\n  onCrossListReceive: (item, i) => {\n    const next = [...colB.peek()]\n    next.splice(i, 0, item)\n    setColB(next)\n  },\n})",
    }),
  },
  {
    // R1 — `useRouter()` / `useNavigate()` / `useParams()` /
    // `useRoute()` / `onBeforeRouteLeave()` / `onBeforeRouteUpdate()`
    // / `useBlocker()` / `useSearch()` / etc. all share this
    // "[Pyreon] No router installed" throw shape. The most common
    // cause: the hook is called from a component mounted OUTSIDE
    // a `<RouterProvider router={createRouter({...})}>`. Common
    // forms: forgotten provider at app root, mounted a test fixture
    // without the provider, or split a component into a module
    // that's reused outside the routed tree.
    pattern: /\[Pyreon\] No router installed/,
    diagnose: () => ({
      cause:
        'A router hook (useRouter / useNavigate / useParams / useRoute / onBeforeRouteLeave / etc.) was called from a component that is not mounted inside a <RouterProvider>. The router context is provided per-tree, so descendants without a provider get the explicit "no router installed" throw rather than silently no-op.',
      fix: 'Wrap the app root in <RouterProvider router={createRouter({...})}>. For tests, render the unit under <RouterProvider router={...}> with a stub router. For shared components that may render in both routed AND non-routed contexts, accept the navigate callback as a prop instead of calling useNavigate() directly.',
      fixCode: `const router = createRouter({ routes })
mount(() => <RouterProvider router={router}><App /></RouterProvider>, root)`,
    }),
  },
  {
    // A provider destroys its router when it leaves the page. Common shape: a
    // `<UserScope>` around the provider, which takes it off at a sign-out.
    pattern: /<RouterProvider> was given a router that was destroyed/,
    diagnose: () => ({
      cause:
        '<RouterProvider> destroys its router when it leaves the page: the listeners for the back and forward buttons end with it. Here a provider was mounted again with the same router, so links work and the buttons only change the URL. A <UserScope> around the provider does this at every sign-out: it takes everything inside it off the page and builds it again.',
      fix: 'Put <UserScope> inside <RouterProvider>, around the part of the app shell that shows the user. The pages in <RouterView> leave at a sign-out without it. When the provider itself comes and goes, call createRouter() in the component that renders it, so each provider gets a router of its own.',
      fixCode: `const App = () => (
  <RouterProvider router={router}>
    <UserScope><Header /></UserScope>
    <RouterView />
  </RouterProvider>
)`,
    }),
  },
  {
    // After a reset the router loads the page again. A guard or a loader that
    // resets each time it finds no session would do that for ever.
    pattern: /The page was loaded \d+ times after resetScope/,
    diagnose: () => ({
      cause:
        "resetScope('user') takes the page away and the router loads it again for whoever is there now. A guard, a middleware or a loader of that page called resetScope('user') again and named no other page, so nothing was ever shown. The router stopped after ten times and shows the route's error page.",
      fix: "Say where to go right after the reset: a guard or a middleware returns the path, a loader calls redirect(). The router follows it and does not load the old page again. When one handler resets for every 401, return the path from the guard when there is no user.",
      fixCode: `router.beforeEach(async (to) => {
  if (to.path === '/login' || (await currentUser())) return true
  await resetScope('user')
  return '/login'
})`,
    }),
  },
  {
    // The batch flush drops queued effects after 64 passes. Emitted in BOTH dev
    // and prod (a silently-inconsistent reactive graph is worse than a log), so
    // users hit this string in production builds too.
    pattern: /MAX_PASSES|batch effect flush exceeded/i,
    diagnose: () => ({
      cause:
        'An effect re-enqueued itself for more than 64 batch passes, so the flush gave up and DROPPED the remaining queued effects — some ran, some did not, leaving the reactive graph inconsistent. The usual cause is an effect that WRITES a signal it also READS, with no guard: the write re-dirties the effect, which re-runs, which writes again. A computed whose body writes a signal, or two effects that write each other’s dependencies, produce the same cycle.',
      fix: 'Break the read-write cycle. If the effect only DERIVES a value, use `computed()` (pure, never re-enqueues) instead. If it must write, either read the dependency with `.peek()` (reads without subscribing) or guard the write so it cannot re-trigger. For two effects that feed each other, collapse them into one or make one direction `.peek()`.',
      fixCode: `// BAD — writes a signal it also reads, so it re-enqueues until MAX_PASSES:
effect(() => { count.set(count() + 1) })

// GOOD (derive) — a computed is pure and never re-enqueues:
const doubled = computed(() => count() * 2)

// GOOD (must write) — read untracked, and gate the write:
effect(() => {
  const next = source() * 2
  if (next !== total.peek()) total.set(next)
})`,
    }),
  },
  {
    // R2 — `ResolvedRoute.meta` is reference-stable + frozen (cached
    // per FlattenedRoute; dynamic-route nav `/posts/42` and `/posts/99`
    // share the SAME meta object identity). User code that does
    // `(route.meta as any).x = …` to stash per-navigation state now
    // throws this TypeError in strict mode (every Pyreon module file
    // is strict). The captured property name varies by user code, so
    // the regex captures it. Common code paths hit by this:
    // - navigation guards: `to.meta.requireRecheck = true` in a guard
    // - components: `route.meta.cached = …` to memoize per-route
    // - middleware: assignments to `ctx.route.meta.*`
    // Fix shape: never write THROUGH route.meta. Put per-navigation
    // state in your own store / context / signal.
    pattern: /Cannot assign to read only property '(\w+)' of object '#<Object>'/,
    diagnose: (m) => ({
      cause: `Attempted to write '${m[1]}' to a frozen object. If this came from \`route.meta.${m[1]} = …\` or similar, ResolvedRoute.meta is frozen and shared across every navigation through the same matched route — mutation would silently poison the cache, so the framework freezes it at flatten time.`,
      fix: "Don't write through `route.meta`. Move the per-navigation state to your own store, context, or signal. If you need a route-specific default, define `meta` on the route record itself (read-only by design) and read it via `useRoute().meta.X`.",
      fixCode: `// BAD — throws TypeError, meta is frozen + shared across navigations:
// (route.meta as any).viewedAt = Date.now()

// GOOD — per-navigation state in your own store:
const viewedAt = signal<number | null>(null)
onBeforeRouteEnter(() => { viewedAt.set(Date.now()) })`,
    }),
  },
  {
    // The residual this PR's fix leaves behind. `isSafeImageDataUri` used to
    // swallow a `decodeURIComponent` failure and scan the still-encoded bytes,
    // which the scripted-SVG regex cannot match — so a payload with a malformed
    // escape was ALLOWED. It now fails closed, like the base64 branch always
    // did. The visible consequence is the opposite direction: a data URI that
    // rendered before can now be refused, and the cause is in the URI, not the
    // guard.
    pattern:
      /data:image\/svg\+xml[^\s"']*%(?![0-9a-fA-F]{2})|svg[- ]?data[- ]?uri\b[^.]{0,40}\b(blocked|refused|rejected|not render|stopped)|data uri[^.]{0,40}(malformed|percent|escape)/i,
    diagnose: () => ({
      cause:
        'An SVG `data:` URI whose percent-encoding does not decode is treated as UNSAFE. The guard cannot read a payload it cannot decode, so it cannot vouch that the payload carries no `<script>` or `on*=` handler — and a guard that scans undecodable bytes is not scanning anything: `%3Cscript%3E` matches no pattern that `<script` would.',
      fix: 'Fix the encoding rather than the guard. A lone `%`, a `%zz`, or a truncated multi-byte escape like `%E0%A4` will all do it — the usual cause is a raw `%` in the SVG source that was never encoded as `%25`. Encode the payload with `encodeURIComponent`, or use the base64 form (`data:image/svg+xml;base64,…`), which has always been held to the same standard.',
      fixCode: `// refused — the trailing % is not a valid escape
<img src="data:image/svg+xml,%3Csvg%3E…%3C/svg%3E%" />

// encode the payload, do not hand-assemble it
const src = \`data:image/svg+xml,\${encodeURIComponent(svgSource)}\``,
      related:
        'This branch used to differ from the base64 one, which returned "unsafe" on an undecodable payload from the start — the two disagreeing was the defect, and one trailing `%` was enough to flip a scripted SVG from blocked to allowed. Scoped to `src`/`srcset`/`poster` on `<img>`/`<source>`/`<video>`, where a scripted SVG does not execute, so this is defence-in-depth rather than a live hole.',
    }),
  },
  {
    // @pyreon/router redirect boundary. A blocked target is rewritten to "/",
    // which is the right runtime behaviour and an awful debugging experience:
    // the redirect "works", the user lands on the home page, and nothing
    // connects that to the target that was written. The 2026-09 fix broadened
    // the protocol-relative check from the `//` spelling to the whole class of
    // authority-delimiter prefixes (`\\host`, `/\host`, `\/host` — the URL
    // parser treats `\` as `/` in authority position), so three more spellings
    // now block, and the commonest way to meet ANY of them is not an attack: a
    // legitimately-intended protocol-relative CDN URL blocks identically.
    pattern: /Blocked redirect target/,
    diagnose: () => ({
      cause:
        'A `redirect()` / `router.push()` target was refused by the router\u2019s redirect boundary and rewritten to "/" (a server action\u2019s redirect is not followed at all: nothing navigates, and the caller gets an error). A target is blocked when it begins with an AUTHORITY DELIMITER \u2014 two or more characters from `/` and `\\` in any order (`//host`, `\\\\host`, `/\\host`, `\\/host`), all of which the URL parser resolves to `https://host/` \u2014 or when it carries any scheme other than http(s) (`javascript:`, `data:`, `mailto:`, \u2026). Both shapes are open-redirect vectors when the target comes from user input such as a `?next=` parameter, and the boundary cannot tell an intended protocol-relative URL apart from an injected one.',
      fix: 'For an in-app navigation use a root-relative path ("/dashboard"). To leave the site deliberately, write the scheme out in full ("https://cdn.example.com/x") instead of relying on a protocol-relative URL. If the target came from user input, validate it against an allowlist BEFORE redirecting \u2014 the boundary is a backstop, not authorization.',
      fixCode: `// \u2717 blocked \u2014 protocol-relative, and its backslash twins
// redirect('//cdn.example.com/logo.png')
// redirect('/\\\\evil.com')

// \u2713 in-app
redirect('/dashboard')
// \u2713 off-site, stated explicitly
redirect('https://cdn.example.com/logo.png')

// \u2713 user-supplied \u2014 allowlist first
const next = allowed.has(params.next) ? params.next : '/'
redirect(next)`,
    }),
  },
  {
    // runtime-dom URL-injection guard. The warning fires when a
    // javascript:/data: URL is dropped from a URL-bearing attribute
    // (href/src/action/formaction/poster/cite/data). data:image/* is allowed
    // on image elements (<img>/<source>/<video> via src/srcset/poster) — this
    // is why <Image>/<OptimizedImage> blur+color placeholders work; the
    // post-0.28.0 fix stopped this guard from over-blocking them.
    // `[\w:-]+`, not `\w+`: the guard also covers `xlink:href`, whose
    // qualified name contains a COLON — `\w+` silently failed to match it, so
    // the one URL attribute that is easiest to get wrong was the one this
    // entry could not explain.
    pattern: /Blocked unsafe URL in "([\w:-]+)" attribute/,
    diagnose: (m) => ({
      cause: `A \`javascript:\` or \`data:\` URL was blocked in the "${m[1]}" attribute to prevent injection. \`data:image/*\` URIs are allowed ONLY on image elements (\`<img>\`/\`<source>\`/\`<video>\` via \`src\`/\`srcset\`/\`poster\`); \`data:text/html\` on \`<iframe>\`/\`<object>\`, scripted SVG (\`<script>\`/\`on*=\`), \`data:\` on \`<a href>\`/\`<form action>\`, and \`javascript:\` anywhere stay blocked.`,
      fix: 'For an image/placeholder data URI, render it on an <img>/<source>/<video> src/srcset/poster. For everything else use a real URL — the runtime blocks javascript:/data: in URL attributes by design.',
      fixCode: `// ✓ allowed — image data URI on an image element:
<img src="data:image/webp;base64,UklGRvoA..." />
// ✓ allowed — scriptless SVG placeholder:
<img src="data:image/svg+xml,<svg>...</svg>" />

// ✗ blocked — data: on a navigable element:
// <a href="data:text/html,..." />
// ✗ blocked — scripted SVG:
// <img src="data:image/svg+xml,<svg onload=...>" />`,
    }),
  },
  {
    // mountFor LIS-scratch retention (fixed 2026-07): memory-growth symptom
    // when a large keyed list is reordered then filtered down.
    pattern:
      /(memory|heap|retained).*(For|list|rows).*(shrink|filter|grow|leak)|removed rows.*(retain|pinned|memory|leak)/i,
    diagnose: () => ({
      cause:
        'On `@pyreon/runtime-dom` versions before the LIS-scratch release fix, `<For>`\u2019s reorder scratch retained ForEntry references after each pass. A large reorder followed by a SHRINK (10k rows filtered to 50) left the stale scratch tail pinning every removed row\u2019s DOM subtree + cleanup closure for as long as the <For> stayed mounted.',
      fix: 'Upgrade `@pyreon/runtime-dom` — the scratch is now released (`entries.fill(undefined, 0, n)`) at the end of every reorder pass. No app code change needed.',
      fixCode: `// This access pattern no longer retains the removed 9,950 rows:
rows.set(tenThousandRows)   // large keyed <For>
rows.update(shuffle)        // reorder fills the LIS scratch
rows.set(filtered50)        // shrink — removed rows are now GC-eligible`,
    }),
  },
  {
    // SSR↔hydration parity fixes (2026-07 fuzz campaign): symptoms of the
    // OLD hydration behavior — duplicated lists, mismatches, or dynamic
    // content rendered wrong after hydration.
    pattern:
      /hydrat.*(duplicat|twice|doubled|wrong order)|<For>.*(duplicat|twice|doubled).*hydrat|\[object Object\].*(hydrat|reactive|accessor)|SSR.*(duplicat|doubled).*hydrat/i,
    diagnose: () => ({
      cause:
        'On `@pyreon/runtime-dom` / `@pyreon/runtime-server` versions before the SSR↔hydration parity release, hydration had cursor/extent bugs: a `<For>` duplicated its list (fresh rows mounted while the SSR rows stayed), adjacent text-producing children (merged into one node by the HTML parser) misaligned the sibling cursor, a reactive accessor with a multi-root initial removed only ONE node before re-mounting, and a reactive text accessor that later yielded a VNode rendered `[object Object]`.',
      fix: 'Upgrade `@pyreon/runtime-dom` + `@pyreon/runtime-server` together. The SSR renderer now wraps reactive-accessor children in `<!--$-->…<!--/$-->` hydration range markers and hydration consumes them (plus the `<!--pyreon-for-->` block) as a unit; a shared `bindPolymorphicText` upgrades a text binding to a subtree mount when the value stops being text. No app code change needed. NOTE: reactive-accessor children carry `<!--$-->` comment markers in SSR output UNLESS the accessor is its element\u2019s only child (there the tag boundary supplies the extent and the markers are elided) — update any snapshot/string assertions on SSR HTML for dynamic content to account for both shapes.',
      fixCode: `// All correct after upgrade — no code change:
<ul><For each={rows} by={r => r.id}>{r => <li>{r.name}</li>}</For></ul>  // no dup on hydrate
<div>{count()}{' items'}</div>                                            // adjacent text OK
{() => loading() ? 'Loading…' : <Table/>}                                 // text→VNode OK`,
    }),
  },
  {
    // Sole-child accessor marker elision (2026-08): the residual footgun is a
    // SPLIT upgrade. `@pyreon/runtime-server` decides whether to emit the
    // `<!--$-->` pair and `@pyreon/runtime-dom` decides whether to expect it;
    // upgrading one without the other makes them disagree about every
    // sole-child slot, which surfaces as hydration mismatches or text bound to
    // the wrong node — never as a build error, since neither package imports
    // the other's decision.
    pattern:
      /hydrat.*mismatch.*(text|accessor)|(text|accessor).*hydrat.*mismatch|sole.?child.*(marker|hydrat)|marker.*(missing|absent).*hydrat/i,
    diagnose: () => ({
      cause:
        "`@pyreon/runtime-server` and `@pyreon/runtime-dom` disagree about hydration range markers. An accessor that is its element's ONLY child is SSR-emitted WITHOUT `<!--$-->…<!--/$-->` (the tag boundary already delimits its extent); a renderer and a hydrator from different releases take opposite views of that slot, so hydration looks for a marker pair that was never emitted — or steps over one it did not expect — and the binding lands on the wrong node.",
      fix: 'Upgrade `@pyreon/runtime-server` and `@pyreon/runtime-dom` to the SAME version — they ship as one fixed changeset group, and the marker contract is shared state between them, not a public API either one can version independently. No app code change. If you assert on SSR HTML strings, note a sole-child dynamic slot now emits its value bare (`<a>text</a>`), while an accessor WITH siblings still emits `<a><!--$-->text<!--/$-->…</a>`.',
      fixCode: `// Same version for BOTH — the marker contract is shared state:
//   "@pyreon/runtime-server": "0.x.y"
//   "@pyreon/runtime-dom":    "0.x.y"

<a>{() => label()}</a>          // sole child  → SSR: <a>L1</a>          (elided)
<a>{() => label()} tail</a>     // has sibling → SSR: <a><!--$-->L1<!--/$--> tail</a>`,
    }),
  },
  {
    // VNode-array-child fix: a VNode[] interpolated as a bare `{arr}` child of
    // a DOM element renders "[object Object],[object Object]". No exception —
    // behavioral, so match the pasted symptom words.
    pattern:
      /\[object Object\](,\[object Object\])+|\[object Object\].*(array|list|map|children|render)|(array|list|\.map|vnode).*renders?.*\[object Object\]/i,
    diagnose: () => ({
      cause:
        'A VNode ARRAY interpolated as a bare `{arr}` child of a DOM element — `const arr = [<a/>, <b/>]` or `const rows = items.map(i => <li/>)` then `<div>{arr}</div>` — was baked to `element.textContent = arr`, which stringifies the array to "[object Object],[object Object]". The single-VNode case (`const v = <x/>; {v}`) already mounted; array/map const children did not, because the compiler only tracked a DIRECT JSX-element initializer as mountable.',
      fix: 'Upgrade `@pyreon/compiler` (+ `@pyreon/runtime-dom`) — the compiler now classifies array-of-JSX and map-of-JSX const initializers as VNODE COLLECTIONS and mounts them via `_mountSlot` → `mountChild` (which renders arrays element-by-element). No app code change needed for an array LITERAL or a `.map()` const. If the array comes from a function call the compiler cannot statically see (`const arr = getVNodes()`), inline the `.map()` at the JSX site (`<div>{items.map(i => <li/>)}</div>` — already mounted) or use `<For each={items} by={i => i.id}>`.',
      fixCode: `// Fixed by upgrade (statically visible array/map consts):
const arr = [<span>a</span>, <span>b</span>]; // -> mounts both spans
const rows = items.map((i) => <li>{i}</li>);  // -> mounts each <li>
<div>{arr}</div>; <ul>{rows}</ul>;
// For a function-returned array, inline the map or use <For>:
<div>{getItems().map((i) => <li>{i}</li>)}</div>
<ul><For each={items} by={(i) => i.id}>{(i) => <li>{i.name}</li>}</For></ul>`,
      related:
        'A bare `h()`-call const (`const v = h("span")`) is also not tracked (write JSX, or wrap in a JSX element). A single primitive/string const stays on the text fast path (correct).',
    }),
  },
  {
    // SVG className-assignment throw — a `class={…}` binding on an SVG element
    // (`<g>`, `<path>`, `<rect>`, …) inside a compiled template. Pre-fix the
    // template path emitted `el.className = …`, but on a real SVGElement
    // `className` is a read-only `SVGAnimatedString`, so the assignment threw
    // — which surfaced once `_tpl` learned to give SVG-rooted templates the
    // correct namespace (before that, the elements were HTML and the throw
    // was latent). Chromium: "Cannot set property className of #<SVGElement>
    // which has only a getter"; Firefox/WebKit: "setting getter-only property
    // className". The classic symptom is an `@pyreon/flow` diagram whose nodes
    // render but whose edge LINES do not.
    pattern:
      /className.*(getter|read-?only)|(getter|read-?only).*className|(className|class).*SVGElement|SVGElement.*(className|class)|(flow|svg|edge).*(lines?|edges?|paths?).*(not|missing|don'?t).*(render|show|draw)/i,
    diagnose: () => ({
      cause:
        'A `class={…}` binding on an SVG element (`<g>`/`<path>`/`<rect>`/…) in a compiled template used `element.className = …`. On an HTMLElement `className` is a writable string, but on an SVGElement it is a READ-ONLY `SVGAnimatedString`, so the assignment throws — the reactive binding effect throws, and (for a `<For>` of edges) the item is skipped, so the shape renders nothing. It stayed hidden until `_tpl` began parsing SVG-rooted templates in the correct namespace: before that the cloned `<g>`/`<path>` were HTML-namespaced (writable `className`, but inert / invisible).',
      fix: 'Upgrade `@pyreon/compiler` + `@pyreon/runtime-dom`. The compiler now emits `_setClass(el, value)` for every class binding (the runtime `applyClassProp`), which uses `setAttribute("class", …)` — valid on BOTH HTML and SVG — instead of `el.className = …`. No app code change is needed. If you cannot upgrade, avoid a reactive `class=` on SVG elements in templates; set the class via `setAttribute` in a `ref` callback, or wrap the SVG element so its class lives on an HTML ancestor.',
      fixCode: `// Fixed by upgrade — a reactive class on an SVG element now works:
<svg>
  <For each={edges} by={(e) => e.id}>
    {(e) => <path d={() => e.path()} class={() => (e.selected() ? 'sel' : '')} />}
  </For>
</svg>
// Pre-upgrade workaround (set class imperatively via setAttribute):
<path ref={(el) => effect(() => el.setAttribute('class', cls()))} />`,
      related:
        'Same family as the SVG-namespace `_tpl` fix: an SVG-rooted template string (`<g><path…`) was parsed as HTML and rendered nothing. Both ship together — flow edges need the namespace fix AND the `_setClass` fix to render.',
    }),
  },
  {
    // #2348 — component-child {props.x} frozen on PRE-fix compilers. The
    // stable-reference carve-out emitted props-backed reads BARE in component
    // CHILD position: the jsx() runtime fired the compiler-emitted `_rp`
    // getter once and the child froze, while the identical expression as a
    // component ATTR (`_rp(() => …)`) or under a DOM element
    // (`bindPolymorphicText`) stayed live. Fixed: props-backed stable refs
    // (props-member reads, splitProps holders, prop-derived consts) now emit
    // the `() => expr` accessor in child position; plain stable refs stay
    // bare. This entry teaches the RESIDUAL for apps pinned to older
    // compilers, where the accessor form is the manual fix.
    pattern:
      /(child(ren)?|component).*(frozen|stale|not.*(updat|react)|stuck)|(\{props\.[a-zA-Z_$][\w$]*\}).*(frozen|stale|not.*updat)|(frozen|stale).*(component.*child|\{props\.)/i,
    diagnose: () => ({
      cause:
        'A bare `{props.x}` (or a prop-derived const) as a COMPONENT child was emitted without an accessor wrap on compilers before the #2348 fix — the automatic JSX runtime read the reactive-prop getter ONCE at jsx() time, freezing the child, while the identical expression as a component attr (`label={props.x}`) stayed live via `_rp(() => …)`. The counter-intuitive split: the same `{props.x}` under a DOM element was live too.',
      fix: 'Upgrade `@pyreon/compiler` (the component-child props-backed stable-reference fix, issue #2348) — `{props.x}` in component-child position now compiles to the live accessor automatically. If you cannot upgrade, write the accessor form explicitly: `<Comp>{() => props.x}</Comp>` (and for prop-derived consts, `<Comp>{() => myDerived}</Comp>`).',
      fixCode: `// Pinned-compiler workaround — make the child an explicit accessor:
const B = (props) => <Heading label={props.title}>{() => props.title}</Heading>
// After upgrading, the bare form is live automatically:
const B = (props) => <Heading label={props.title}>{props.title}</Heading>`,
      related:
        'Component ATTRS and DOM-element children were always live — only the component-CHILD position was frozen. Plain (non-props) stable refs are still emitted bare deliberately: structural children consumers (kinetic-style VNode iteration) rely on `resolveChildren` for function children.',
    }),
  },
  {
    // `pyreon doctor` (0.50+) resolves its scan scope from the workspace's
    // OWN `workspaces` globs and refuses to read an empty scan as a clean
    // pass. Users hitting this message have a layout the resolver could
    // not see (no `workspaces` field, roots outside the declared globs)
    // or invoked an audit outside a project directory.
    pattern:
      /matched no (source|test) files under \d+ package root|doctor --ci measured nothing|No (?:project|monorepo) root found/i,
    diagnose: () => ({
      cause:
        "A `pyreon doctor` file-scanning gate resolved the workspace's package roots (from `package.json` `workspaces` / `pnpm-workspace.yaml`, or the nearest package dir) and found NO files to audit. The doctor deliberately reports this as a skipped gate + warning instead of a clean pass — pre-0.50 the same situation silently scored 100/100 Grade A while inspecting nothing (a false green).",
      fix: 'Check that the repo root `package.json` declares every source root in `workspaces` (e.g. `["apps/*", "packages/*", "modules/*"]`). For a non-workspace layout, pass the roots explicitly: `pyreon doctor --roots src,apps/*`. To exclude demo/docs workspaces from health grading, add `pyreon.doctor.excludeRoots` globs to the root package.json.',
      fixCode: `// package.json (repo root)
{
  "workspaces": ["apps/*", "packages/*", "modules/*"],
  "pyreon": { "doctor": { "excludeRoots": ["examples/*"] } }
}
// or, for a bare layout with no workspaces:
//   pyreon doctor --roots src`,
      related:
        'The per-gate scan counts are printed in the report header (`Scanned: react-patterns 1050 · …`) and in `--json` under `gates[].meta.scanned` + `workspace` — verify the scope there. `--ci` exits non-zero when NOTHING was measured, by design.',
    }),
  },
  {
    pattern: /Duplicate island names/i,
    diagnose: () => ({
      cause:
        'Multiple islands in the audited project share a hydration registry name. The registry selects the first loader for that name, so another island can stay non-interactive without throwing.',
      fix: 'Give every island in the application a unique name. Run auditIslands from that application root: the nearest package.json scopes the scan, while an explicit monorepo audit compares all included apps.',
      fixCode: `const One = island(() => import('./One'), { name: 'One', hydrate: 'load' })
const Two = island(() => import('./Two'), { name: 'Two', hydrate: 'load' })`,
      related:
        'Independent apps can reuse names when audited separately. Check the root and filesScanned fields before treating a workspace-wide report as an application report.',
    }),
  },
  {
    // Dev warning from `@pyreon/server/client` `visibilityTargets` (#4435).
    pattern: /island "([^"]*)" uses hydrate: 'visible' but nothing in it can be observed/,
    diagnose: (m) => ({
      cause: `The \`visible\` trigger observes the first elements under island "${m[1]}" that generate a box, walking through \`display: contents\` wrappers at any depth; an IntersectionObserver never reports a box-less target. This island is \`display: contents\` and holds no element at all (only text, or nothing), so there is nothing of its own to observe. It falls back to its nearest ancestor that has a box, so it hydrates when that ancestor scrolls into view, which may be much earlier than the island itself.`,
      fix: 'Give the island content a real element root (wrap the text in a <span>/<div>), or drop `display: contents` from the island, or pick a strategy that does not depend on layout (`hydrate: "idle"` or `"load"`). A `display: contents` island whose content IS an element (including under further contents wrappers such as a nested PyreonUI scope) needs no change.',
      fixCode: `export default function Tagline() {
  return <span>{() => text()}</span>   // an element the trigger can observe
}`,
      related:
        'An element that is hidden right now (display: none at this width, inside a closed <details>) is still observed and hydrates once it is shown; that case does not warn.',
    }),
  },
  {
    // `renderToString` is a MAYBE-SYNC renderer: it concatenates with zero
    // promise hops for a fully-sync tree, but a single `async function`
    // component promotes its whole subtree to a Promise. Calling a string
    // method on the result then throws — and the shape is treacherous because
    // the SAME call site works until someone deep in the tree adds an `async`.
    // The silent variant is worse: string-interpolating the Promise bakes a
    // literal `[object Promise]` into the shipped HTML with no error at all.
    pattern:
      /renderToString\(\.\.\.\)\.\w+ is not a function|renderToStream\(\.\.\.\)\.\w+ is not a function|\[object Promise\]/i,
    diagnose: () => ({
      cause:
        '`renderToString` is a MAYBE-SYNC renderer — it returns a plain string for a fully-synchronous tree (zero promise hops, which is what makes SSR fast), but promotes to a `Promise<string>` the moment any `async function Component()` appears anywhere in the subtree. So `renderToString(app).replace(...)` works today and throws `renderToString(...).replace is not a function` the day someone adds an async component several levels down. The silent form is worse: interpolating the un-awaited result (`` `<div>${renderToString(app)}</div>` ``) bakes the literal string `[object Promise]` into the shipped HTML — no error, no stack, just a broken page.',
      fix: 'Always `await` the result. `await` on a plain string is a no-op microtask tick, so awaiting costs nothing on the sync path and is correct on both — there is no reason to branch on the return type.',
      fixCode: `// WRONG — works only while the tree stays fully synchronous
const html = renderToString(<App />).replace('<!--x-->', head)

// RIGHT — correct for both the sync and the async-promoted path
const html = (await renderToString(<App />)).replace('<!--x-->', head)`,
      related:
        'Same for `renderToStream`. A `lazy()` component whose chunk has not loaded yet is WAITED for exactly like an async component, so it promotes the subtree too; under `renderToStream` a lazy inside `<Suspense>` resolves inside the boundary without holding up the shell. If you need a hard guarantee that a tree stays on the fast synchronous path, keep `async function` components out of it and preload lazy chunks before rendering (`preloadRoute(router, path)` or `router.preloadComponents(path)`). The framework-owned page pipeline (`renderPage` in `@pyreon/server`) already awaits correctly; this bites hand-rolled SSR handlers and test/bench harnesses.',
    }),
  },
  {
    // Void element given children. The CLIENT warns (mount.ts); SSR does NOT —
    // `renderElement` closes a void tag as `{open} />` and returns without ever
    // walking children. So the same source silently drops content on the
    // server and warns only in the browser, which is exactly the kind of
    // asymmetry that reads as "my markup vanished in production".
    pattern: /<(\w+)> is a void element and cannot have children/i,
    diagnose: (m) => ({
      cause: `\`<${m[1] ?? 'img'}>\` is a VOID element — the HTML spec gives it no closing tag and no content model, so the browser discards anything you nest inside it. Pyreon warns about this on the client, but SSR does NOT: \`renderElement\` emits the open tag, closes it as \` />\`, and returns without walking children at all. The result is an asymmetry that is easy to misread — the content is missing in the server-rendered HTML with no diagnostic, and the warning only appears once the page hydrates.`,
      fix: `Move the content out of the void element. If you were trying to label it, use an attribute (\`alt\` on an image, \`aria-label\` elsewhere); if you wanted a wrapper, nest the void element INSIDE a normal element instead of the other way round.`,
      fixCode: `// WRONG — children are dropped (silently on the server)
<img src={src}>{caption}</img>

// RIGHT — attribute for the accessible name, sibling for visible text
<figure>
  <img src={src} alt={caption} />
  <figcaption>{caption}</figcaption>
</figure>`,
      related: `The void set is the HTML standard one: area, base, br, col, embed, hr, img, input, link, meta, param, source, track, wbr. The SSR compile-to-string fast path deliberately BAILS on a void tag written with an explicit children list (rather than guessing which side to match), so this shape also silently costs you the fast path for that subtree.`,
    }),
  },
  {
    // A keyed <For> row that keeps the first value of an item field (#4468).
    // Nothing throws, so the symptom is the report itself: "the row does not
    // update", "it updates on iOS but not on web", "only the count moves".
    pattern:
      /(?:<For>|\bFor\b row|keyed (?:list|row)|list (?:row|item)|todo row)[^\n]{0,100}(?:not update|doesn'?t update|never updates|stale|old value|keeps? (?:the |its )?(?:old|first))/i,
    diagnose: () => ({
      cause:
        "A keyed `<For each={items} by={(t) => t.id}>` runs a row's callback ONCE per key on the web. An update that replaces the item object but keeps its key (`items.set(items().map((t) => (t.id === id ? { ...t, done: !t.done } : t)))`) keeps the row, so a plain read of the item's fields in it (`{t.done ? …}`, `class={t.done ? …}`, or `todo={t}` to a child reading `props.todo.done`) shows the value the row mounted with. A count derived from the list still moves, and iOS/Android (PMTC) redraw the row, so only the web row looks frozen. A checkbox hides it when it is the only writer, because the browser flips `checked` itself.",
      fix: 'Read the live value by key through a call, e.g. `const isDone = (id) => items().some((t) => t.id === id && t.done)` and `{isDone(t.id) ? …}` (reactive on web, a plain lookup on native), pass it to a child as its own prop (`done={isDone(t.id)}`), or give the changing field its own signal (`done: Signal<boolean>`). The `for-stale-item-field` detector (`pyreon check`, MCP `validate`) and lint `pyreon/no-stale-for-item-field` flag the shape when the same file replaces items under their key.',
      fixCode: `// WRONG — the row keeps the first value of t.done on web
<For each={todos} by={(t) => t.id}>
  {(t) => <li class={t.done ? 'done' : ''}>{t.title}</li>}
</For>

// RIGHT — read the live value by id
const isDone = (id: number) => todos().some((t) => t.id === id && t.done)
<For each={todos} by={(t) => t.id}>
  {(t) => <li class={isDone(t.id) ? 'done' : ''}>{t.title}</li>}
</For>`,
      related:
        'The `by` key field never goes stale (the row exists because of it), and fields the update never replaces are fine. A `<For>` whose `each` is a call inside a `{() => …}` accessor is rebuilt on every list change, so its rows are fresh.',
    }),
  },
  {
    // Accessor interpolated UNCALLED — function source rendered into a CSS
    // value or DOM text. No exception fires (String(fn) is legal), so the
    // symptom is the pasted OUTPUT: "() =>" appearing in a style/width/text.
    // The compiler's signal auto-call pass covers JSX expression regions,
    // NOT template-literal interpolations, so nothing rewrites or warns.
    pattern:
      /(width|height|style|transform|margin|padding|class)\s*[:=]\s*["'`]?\s*\(\)\s*=>|\(\)\s*=>[^\n]{0,120}(render|interpolat|template literal|css|style|dom text|text content)|(render|interpolat)[^\n]{0,80}function source/i,
    diagnose: () => ({
      cause:
        'A reactive accessor (a signal/computed, or a zero-arg callable returned by a hook) was interpolated into a template literal WITHOUT being called — `` `${itemWidth}%` `` where `itemWidth = computed(...)`. `String(fn)` is legal JavaScript, so no error fires; the function SOURCE (`() => …`) is silently baked into the CSS value / text. The compiler auto-calls known signals in JSX expression regions, but template-literal interpolations are plain JS — nothing rewrites them.',
      fix: 'Call the accessor inside the interpolation: `` `${itemWidth()}%` ``. For a REACTIVE result, build the template inside a tracking scope — a JSX accessor (`style={() => `width: ${itemWidth()}%`}`), an effect, or a computed — so the string re-derives when the signal changes. The `accessor-uncalled-in-template` static detector (MCP `validate` / `pyreon check`) flags this shape at edit time.',
      fixCode: `// WRONG — bakes the function source into the CSS value
const style = \`width: \${itemWidth}%\`   // -> "width: () => 100 / count()%"

// RIGHT — call it (and derive reactively where it should track)
<div style={() => \`width: \${itemWidth()}%\`} />`,
      related:
        'Sibling shape: a bare accessor as an `if`/ternary condition outside JSX (`if (!has) return null` where `has = useHasAnyItem()`) — a function is always truthy, so the branch is pinned; call it (`if (!has())`). Flagged by `accessor-uncalled-in-condition`.',
    }),
  },
  {
    // elementRef()'s `.current` is a getter-only compatibility view — the
    // value is SET by calling the ref (that is what the runtime does at
    // mount/unmount). Code migrated from createRef() (where `.current` is a
    // writable data property) that assigns `el.current = node` by hand throws
    // this exact TypeError in strict mode (ESM is always strict).
    pattern: /Cannot set property current of .+ which has only a getter/i,
    diagnose: () => ({
      cause:
        'An `elementRef()` value had `.current` assigned directly — `el.current = node`. `elementRef` is a CALLABLE ref (the runtime sets it by invoking `el(node)` on mount and `el(null)` on unmount), and its `.current` is a read-only getter kept only so reads written against `createRef` keep working. Assigning it throws because the value has no setter.',
      fix: 'Set by CALLING the ref: `el(node)` (and `el(null)` to clear). In JSX just pass it as the ref — `<div ref={el}>` — and the runtime does both halves. If you genuinely need a manually-assignable container with a writable `.current`, use `createRef()` instead; `elementRef` is for the read-side dual shape (`() => T | null`) the element-consuming hooks take.',
      fixCode: `// WRONG — .current on elementRef is a read-only getter
const el = elementRef<HTMLDivElement>()
el.current = node          // TypeError: Cannot set property current

// RIGHT — a callable ref is SET by calling it
el(node)                   // set
el(null)                   // clear (what unmount passes)
<div ref={el} />           // the runtime calls it for you

// Or, for a hand-assigned container, use createRef():
const box = createRef<HTMLDivElement>()
box.current = node         // writable by design`,
      related:
        'Reading before mount returns `null` — `el()` at component-body scope runs at setup, before the element exists. Read inside `onMount`/an effect, or pass `el` itself to hooks that take `() => HTMLElement | null` (`useElementSize(el)`, `useClickOutside(el)`, …).',
    }),
  },
  {
    // The residual footgun left by the read-only IDL guard. `setStaticProp`
    // routed to a property assignment on `key in el` — an EXISTENCE test, where
    // the assignment needs WRITABILITY. `in` is true for a getter-only IDL
    // accessor, and framework code is ESM (strict mode), so the assignment threw
    // and took the whole mount down. `<input list="dl">` — an advertised JSX
    // prop — crashed.
    //
    // Kept in the catalog because it is still reachable two ways: on any version
    // before the fix (the message is verbatim what a user pastes into a search),
    // and TODAY from user code that assigns a read-only DOM property directly in
    // a ref callback or an effect, which the framework guard never sees.
    pattern: /Cannot set property (\w+) of #<(\w+)> which has only a getter/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` is a READ-ONLY IDL accessor on \`${m[2]}\` — it exists on the element, so an \`in\` check passes, but it has no setter. ES modules run in strict mode, so assigning to it THROWS rather than silently no-opping, which takes down whatever was mounting at the time. The DOM has a family of these: \`input.list\`, \`input.form\`, \`input.labels\`, \`input.validity\`, \`select.options\`, \`form.elements\`, \`table.rows\`, \`video.buffered\` — each returns a RESOLVED element or live collection, which is exactly why it is not writable.`,
      fix: `Set the ATTRIBUTE instead of the property. For \`list\` and \`form\` that is the correct destination anyway: the content attribute holds an id, and the read-only property resolves it to the element. In JSX, \`<input list="dl">\` now does the right thing automatically — \`applyStaticProp\` falls back to \`setAttribute\` when the property assignment throws. If you are assigning directly in a ref callback or an effect, call \`el.setAttribute(name, value)\` yourself; the framework guard only covers props it applies.`,
      fixCode: `// throws — \`list\` resolves the <datalist>, so it has no setter
<input ref={(el) => { el.list = 'suggestions' }} />

// correct — the content attribute holds the ID the property resolves
<input ref={(el) => { el.setAttribute('list', 'suggestions') }} />

// or just let JSX do it (guarded since the read-only IDL fix)
<input list="suggestions" />
<datalist id="suggestions"><option value="a" /></datalist>`,
      related:
        'The inverse trap is worth knowing too: whether a DOM property is safe to assign is decided by measured REFLECTION, not by the name. `value` is non-reflecting on `input`/`textarea`/`select` but reflects on `option`/`button`/`progress`/`meter`/`li`/`data`/`param`/`output`.',
    }),
  },
  {
    // The residual footgun left by defaulting `templatizeComponentChildren` ON.
    // Two compiler passes rewrite the same node: the template pass relocates a
    // component child's text into a CALL ARGUMENT, while `collapseRocketstyle`
    // decided whether to wrap its replacement in JSX braces by looking at the
    // node's AST parent — which is STILL a JSX element after the relocation.
    // So collapse emitted braces into an argument position:
    //
    //   _mountChild({__rsCollapse(...)}, ...)   <- not parseable JavaScript
    //
    // Unreachable while templatization was opt-in; the moment the default
    // flipped, any app using BOTH passes failed to build. Kept in the catalog
    // because the message a user actually sees is a bundler PARSE error naming
    // a file they did not write that way, with no hint that two transforms
    // collided.
    pattern:
      /(Unexpected token|Expected .*? but found|Parse error|Transform failed).*(__rsCollapse|_mountChild\(\{)/s,
    diagnose: () => ({
      cause:
        "`templatizeComponentChildren` moved a child into a call argument, but `collapseRocketstyle` used its old JSX parent to add braces. The resulting `_mountChild({__rsCollapse(…)}, …)` is invalid JavaScript.",
      fix: "Upgrade @pyreon/compiler and @pyreon/vite-plugin; both backends now use the emitted position. Until then, set `templatizeComponentChildren: false` (loses an optimization) or `collapseRocketstyle: false` (can affect rendered output) in `pyreon()`.",
      fixCode: `// vite.config.ts — temporary workaround on an affected version
export default defineConfig({
  plugins: [
    pyreon({
      // Either flag alone breaks the overlap; prefer this one.
      templatizeComponentChildren: false,
    }),
  ],
})`,
      related:
        "When composing transforms, decide syntax from the emitted position; an earlier pass may have moved the node away from its AST parent.",
    }),
  },
  {
    // The typed-value siblings of `value`. These throw only for input TYPES
    // that do not support them, so the same line works on one field and fails
    // on another — and the framework's writability guard SWALLOWS the throw
    // when the value arrives as a JSX prop, falling back to an attribute. So
    // the two paths present differently: direct assignment throws this message,
    // while `<input valueAsNumber={n}>` silently writes a dead attribute and
    // leaves the field empty. Both are the same underlying mistake.
    pattern:
      /Failed to set the '(valueAs\w+)' property on 'HTMLInputElement': This input element does not support (\w+) values/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` is only defined for input TYPES that carry a ${String(m[2]).toLowerCase()} value — \`number\`/\`range\` for \`valueAsNumber\`, and the date-like types (\`date\`, \`month\`, \`week\`, \`time\`, \`datetime-local\`) for \`valueAsDate\`. On any other type, including the default \`text\`, the setter rejects the write. A common way to land here is setting the value BEFORE the \`type\` prop has been applied, so the element is still \`text\` at the moment of assignment.`,
      fix: `Set \`type\` first, then the typed value — or skip the typed accessor entirely and assign the plain \`value\` as a string, which every input type accepts. Note that assigning through JSX will NOT throw: the runtime's property-writability guard catches it and writes an attribute instead, so a mistyped field shows up as a silently EMPTY input rather than an error.`,
      fixCode: `// throws — the element is still type="text" when valueAsNumber is set
<input ref={(el) => { el.valueAsNumber = 42 }} type="number" />

// correct — set the type first, then the typed value
<input
  type="number"
  ref={(el) => { el.type = 'number'; el.valueAsNumber = 42 }}
/>

// simplest — the string form works for every input type
<input type="number" value={String(n())} />`,
      related:
        'Plain `value` on an `input`/`textarea` also establishes the reset default on its FIRST application, so `form.reset()` restores what the field mounted with. Later changes deliberately do not move that default — a controlled input rewrites its signal on every keystroke, and dragging the default along would make reset a no-op.',
    }),
  },
  {
    // Not a thrown message — the SYMPTOM STRING a user pastes in, which is how
    // this one is found (same convention as the hydration-duplication entry
    // above). Two shapes of the SAME root cause: the compile-to-string SSR
    // path's lean `_ssrAttrGen`/`_ssrAttrUrl` helpers are selected from the
    // attribute NAME, and they used to omit the branches of `renderProp` that
    // a name cannot decide — the FUNCTION branch (value-type) and the
    // `<textarea value>` skip (tag, which `_ssrAttrGen` is not even given).
    //
    // Kept in the catalog because it stays reachable on any version before the
    // fix, and because both symptoms are silent: nothing throws, the page just
    // renders wrong, so there is no stack trace to search on.
    pattern:
      /=["']?\(\s*\)\s*=(?:&gt;|>)|["'(]\(\s*\)\s*=(?:&gt;|>)[^"']*["']\s*(?:\/?>|\sdata-)|textarea[^\n]{0,60}(?:blank|empty)[^\n]{0,40}(?:ssr|server|hydrat|prefill)/i,
    diagnose: () => ({
      cause:
        'A compiled SSR attribute rendered its value\'s SOURCE TEXT instead of the value (`d="() =&gt; geometry()?.path"`), or a prefilled `<textarea>` server-rendered empty with a dead `value="…"` attribute. Both come from the compile-to-string SSR fast path (`ssrTemplate`, on by default): it routes an attribute to a LEAN helper chosen from the attribute NAME, and those helpers omitted two branches the name cannot decide. Whether the value must be RESOLVED depends on its TYPE — a bare identifier holding an accessor (`d={geometry}`, where the compiler only auto-wraps syntactically-visible functions) arrives as a raw function and gets stringified. And `<textarea>` has no `value` content attribute at all — the value IS the text content — but the lean helper is not passed the tag, so that skip could not fire. Either way the client disagrees, so hydration mismatches too.',
      fix: "Upgrade — both are fixed at the SSR seam: the lean helpers now resolve a callable before serializing (and before the url-guard), and `<textarea value>` bails to the `h()` path, which emits the value as the element's text content. To confirm you are on a fixed build, server-render `<path d={someAccessor} />` and check the HTML holds the RESOLVED value. If you cannot upgrade, call the accessor at the JSX site (`d={geometry()}`) so a value — not a function — reaches the attribute, and set a textarea's initial text as its child instead of `value`. NOTE the fix makes attribute accessors RUN during SSR: one that touches `window`/`document`, or a signal only populated on the client, now throws at render where it previously stringified silently — guard it with `isServer` or move the read into `onMount`.",
      fixCode: `// Renders the closure SOURCE on affected versions — a bare identifier
// holding an accessor is not auto-wrapped, so a function reaches the attr.
const geometry = () => props.shape
<path d={geometry} />        // d="() =&gt; geometry()?.path ?? &quot;&quot;"

// Portable: call it, so a VALUE reaches the attribute.
<path d={geometry()} />

// <textarea> has NO \`value\` content attribute — the value IS the content.
<textarea value={draft} />   // dead attribute + EMPTY textarea (affected)
<textarea>{draft}</textarea> // the value as a child — correct everywhere

// After the fix an attribute accessor RUNS on the server. Guard client-only
// reads, or the render throws where it used to silently stringify.
<div data-w={() => (isServer ? '' : String(window.innerWidth))} />`,
      related:
        'Same class as the client-side twin: the compiled template `attrSetter` emitting a raw `setAttribute` instead of the runtime `applyAttrProp`, which rendered `aria-disabled="undefined"` on the nullish branch. The general rule for both: a fast path selected by ONE dimension of a value must still carry every branch of the path it claims byte-identity with that the dimension cannot exclude — and a lean variant that is not even given the input a branch needs must not be selected for that input.',
    }),
  },
  {
    // Plain Mode marker reached the runtime — the file was never processed by
    // the Pyreon compiler (missing pyreon() plugin, a bare tsc/esbuild build,
    // or a bundler whose transform filter excluded the file). The runtime
    // throws LOUDLY by design: silently degrading would produce a
    // non-reactive app that looks right on first paint.
    pattern: /from ['"`]@pyreon\/core\/plain['"`] reached the runtime/,
    diagnose: () => ({
      cause:
        "A Plain Mode marker (`state()` / `derived()` / `effect()` / `signalOf()` / `state.from()` / `derived.from()` from `@pyreon/core/plain`) executed at runtime. Plain Mode is a compile-time dialect: the Pyreon compiler's plain pre-pass rewrites the markers to `signal`/`computed`/`effect` and removes the import. Reaching the marker body means this module was never transformed — the `pyreon()` vite plugin is missing, the build bypassed it (bare `tsc`, a non-Vite bundler without the plugin), or the module fell outside the transform filter. Note the filter covers `.tsx`/`.jsx`/`.pyreon` plus any `.ts`/`.mts` module that carries the `'use plain'` directive or the `@pyreon/core/plain` import — a plain store in a `.ts` file works, but only through the plugin.",
      fix: "Add `pyreon()` from `@pyreon/vite-plugin` to `vite.config.ts` `plugins`, and make sure the failing module is actually served through Vite (not consumed from a prebuilt output that skipped the plugin). The most common case is a TEST: vitest needs the same plugin in `vitest.config`'s `plugins` — a generic `jsx: 'automatic'` / `jsxImportSource` setting compiles the JSX but never runs the Plain Mode pre-pass. Note that `pyreon plain --write` skips test files by default for exactly this reason; a test that IMPORTS plain app code still needs the plugin.",
      fixCode:
        "// vite.config.ts\nimport { pyreon } from '@pyreon/vite-plugin'\nexport default defineConfig({ plugins: [pyreon()] })",
    }),
  },
  {
    // `<Tag />` in Plain Mode where `Tag` is a prop or state (`_tag` in core).
    pattern: /A JSX tag that is a prop or state has no value/,
    diagnose: () => ({
      cause:
        'In Plain Mode a JSX tag can be a prop or state (`function Box({ as: Tag }) { return <Tag /> }`). When this one was rendered, it held `undefined`, `null` or an empty string: the parent did not pass the prop, or the state is filled later. The tag renders nothing until it gets a value.',
      fix: "Give the prop a default (`{ as: Tag = 'div' }`), or the state a first value. If the tag is meant to be missing at times, say so: `{Row ? <Row /> : null}`.",
      fixCode: "function Box({ as: Tag = 'div', ...rest }) { return <Tag {...rest} /> }",
    }),
  },
  {
    // A Plain Mode signal-bridge marker the pre-pass could not lower. The
    // compiler leaves the call in place (so it throws at runtime) and warns —
    // this entry teaches the warning. `signalOf` needs a binding the pre-pass
    // KNOWS is a signal; `state.from`/`derived.from` need exactly one argument.
    pattern:
      /(signalOf\(\) takes exactly one state\/derived binding|(state|derived)\.from\(\) takes exactly one signal argument)/,
    diagnose: () => ({
      cause:
        'A Plain Mode signal bridge could not be compiled. `signalOf(x)` returns the SIGNAL behind a plain binding, so `x` must be a binding the compiler knows is reactive: one declared with `state(…)` / `derived(…)` / `state.from(…)` in plain code, or an imported plain export. A prop, a local, an expression (`signalOf(a + 1)`) or a second argument has no signal behind it. `state.from(sig)` / `derived.from(sig)` adopt ONE existing signal as a plain binding and must initialize a variable declaration.',
      fix: "Pass the plain binding itself: `signalOf(count)`. To expose a derived value as a signal, declare it with `derived(…)` first and pass that binding. To use a library signal in plain code, adopt it once — `let theme = state.from(useStorage('theme', 'light'))` — and read/assign `theme` directly. In a call argument next to arrow siblings, pin the type with `signalOf<typeof x>(x)` if TypeScript infers `unknown`.",
      fixCode:
        "let count = state(0)\nconst doubled = derived(count * 2)\nuseAutosave(signalOf(count))\nregister(signalOf(doubled))\n\nlet theme = state.from(useStorage('theme', 'light'))",
    }),
  },
  {
    // Plain Mode makes an early return live by moving the rest of the body into
    // the accessor that the component returns (`findReactiveTail` in plain.ts
    // and plain.rs). A name of that rest must not be needed above it.
    pattern: /a reactive early return could not be made live/,
    diagnose: () => ({
      cause:
        'Plain Mode keeps `if (loading) return <Skeleton/>` live: the condition and everything below it move into a function that runs again when `loading` changes. Here something above the condition needs a name from below it: a `function` or a `var`, which JavaScript hoists to the top of the body, or a state, constant or class that a function further up uses. Inside the new function that name would be out of reach, so the component stays as written: the condition is checked once, when the component is called.',
      fix: 'Declare the name above the condition. A state is best declared at the start of the component.',
      fixCode:
        "// `add` uses `count`, which is declared below the condition:\nconst add = () => { count++ }\nif (loading) return <Skeleton />\nlet count = state(0)\n\n// live:\nlet count = state(0)\nconst add = () => { count++ }\nif (loading) return <Skeleton />",
    }),
  },
  {
    // One `var` name that is a state in one block and something else in the same
    // function (`findVarStates` in plain.ts, `find_var_states` in plain.rs).
    pattern: /is declared with `var` here, and as something else in the same function/,
    diagnose: () => ({
      cause:
        'A `var` belongs to the whole function, whatever block it stands in. So `if (open) { var n = state(1) }` is a state in the whole function, but only when that is all `n` is there. Here the function has another `n`: a parameter, a function, a loop variable, or a `var` with another kind of value. The state stays in its block, and everywhere else `n` is that other value.',
      fix: 'Declare the state with `let`, and give it a name of its own.',
      fixCode:
        "// `n` is the parameter outside the block, and a state inside it:\nfunction setup(n) { if (n > 1) { var n = state(1) } … }\n\n// two names:\nfunction setup(n) { if (n > 1) { let count = state(1) } … }",
    }),
  },
  {
    // Plain Mode could not turn a destructured prop into a live `props.x`
    // read, so it kept the pattern as written (`keptMessage` in plain.ts and
    // plain.rs). One warning, one reason in front of it, one fix behind it.
    pattern: /props destructuring kept, read once, not live/,
    diagnose: () => ({
      cause:
        "Plain Mode turns a destructured prop into a live read of `props.x`. Here that would give another value than JavaScript does, so the component keeps its destructuring as written: it works, but its props are read once, when the component is called, and do not follow the parent. The start of the warning names the reason: the prop (or the rest) is assigned, a `var` declares its name again, a name that its default reads means something else where the prop is read, its default is awaited, the default of another parameter reads it, a function further up in the body uses it, or its default reads a name that is not initialized yet. In the last case JavaScript throws `Cannot access 'x' before initialization` when the prop is missing, and so does the component.",
      fix: 'Do what the end of the warning says: change a local copy instead of the prop, rename the `var` or the inner binding, await in a statement of its own, read the prop in the body, move the destructuring to the start of the body, or declare the name before the default that reads it. Or take `props` whole and read `props.x` where you need it: that is always live.',
      fixCode:
        "// `b` is read before it is initialized:\nfunction Field({ a = b, b }) { … }\n// declare it before the default that reads it:\nfunction Field({ b, a = b }) { … }\n\n// `open` is written:\nfunction Panel({ open }) { open = false; … }\n// keep a state of its own:\nfunction Panel(props) { let open = state(props.open); … }",
    }),
  },
  {
    // Deep plain state reassigned with a NON-OBJECT value. `let user =
    // state({ … })` (a literal object/array initializer) is DEEP state — a
    // whole reassignment compiles to `user.set(createStore(v))`, and
    // `createStore` proxies its argument, so a primitive (`user = 5`,
    // `user = null`) dies in the Proxy constructor. The dialect keeps the
    // deep/shallow split static, so the fix is at the declaration or the
    // assignment, never a runtime branch.
    pattern: /Cannot create proxy with a non-object/,
    diagnose: () => ({
      cause:
        'A DEEP plain-state binding (declared with a literal object/array initializer — `let user = state({ … })`) was reassigned with a non-object value. Deep state compiles whole reassignment to `signal.set(createStore(v))`, and `createStore` wraps its argument in a Proxy — primitives (numbers, strings, `null`, `undefined`) cannot be proxied. This also fires when classic code passes a primitive to `createStore` directly.',
      fix: 'Assign an OBJECT (`user = { …user, name }`), or — if the binding legitimately holds primitives sometimes — declare it shallow with `state.raw(initial)`, which keeps replace-the-value signal semantics for any type. TypeScript catches this shape when the state is typed: `state<T>` returns `T`, so assigning a primitive to object-typed state is a type error before it is a runtime one.',
      fixCode:
        "// deep state stays an object:\nlet user = state({ name: 'Ada' })\nuser = { name: 'Bo' }        // ✓ replace with an object\n\n// a sometimes-primitive value is SHALLOW state:\nlet selection = state.raw<{ id: number } | null>(null)\nselection = { id: 1 }        // ✓ replace semantics, any type",
    }),
  },
  {
    // A chart JSX component reached the native build unlowered. The radial
    // components (`PieChart` / `GaugeChart` from `@pyreon/charts`) DO
    // lower — but only in the supported shape, and every decline path warns
    // by name at transform time (an `(d, index)` accessor, a missing
    // `data`/`value`/`label`/`value` prop). `PlotChart` and the rest of the
    // cartesian family are web-only, so their tags emit verbatim and die in
    // the platform compiler instead.
    pattern:
      /(cannot find '(?:Pie|Gauge|Plot|Heatmap|Candlestick)Chart' in scope|Unresolved reference '(?:Pie|Gauge|Plot|Heatmap|Candlestick)Chart')/,
    diagnose: () => ({
      cause:
        'A chart component from `@pyreon/charts` reached the emitted Swift/Kotlin as a literal tag — nothing by that name exists on either platform. For `<PieChart>`/`<GaugeChart>` this means the native lowering DECLINED: the transform warnings name the reason (an `(d, index)` two-argument accessor, or a missing required prop — the lowering needs `data`, `value` and `label` for pie, `value` for gauge). For `<PlotChart>`/heatmap/candlestick there is no native lowering at all — the cartesian family is marks-based and web-only.',
      fix: 'Read the transform warnings first — the decline paths are named. For the radials: use single-argument accessors (`value={(t) => t.amount}`) and pass the required props; index-dependent slices need a precomputed array. For the cartesian family: keep it in a `<Web>` branch, or embed the web chart via the `@pyreon/charts/webview` bridge inside a `<WebView>` host.',
      fixCode:
        '// radial: lowers to the native PyreonPieChart over the generated engine\n<PieChart data={txns} value={(t) => Math.abs(t.amount)} label={(t) => t.description} />\n\n// cartesian: web-only — branch it\n<Web><PlotChart data={rows} marks={[line((d) => d.y)]} /></Web>',
    }),
  },
  {
    // The @pyreon/flow twin of the chart entry above — `createFlow` DOES
    // lower now (PyreonFlowState), but the JSX components it renders through
    // do not, so the SAME class of error (a literal tag reaching the emitted
    // Swift/Kotlin) is reachable through the OPPOSITE decline path: not a
    // rejected shape, but a symbol with no native emit at all.
    pattern:
      /cannot find '(?:Flow|Background|Controls|MiniMap|Handle|NodeToolbar|NodeResizer|Panel)' in scope|Unresolved reference '(?:Flow|Background|Controls|MiniMap|Handle|NodeToolbar|NodeResizer|Panel)'/,
    diagnose: () => ({
      cause:
        "A `@pyreon/flow` JSX component reached the emitted Swift/Kotlin as a literal tag — nothing by that name exists on either platform. `<Flow>` and everything it renders (`<Background>`/`<Controls>`/`<MiniMap>`/`<Handle>`/`<NodeToolbar>`/`<NodeResizer>`/`<Panel>`) are SVG/DOM rendering plus pointer-event gesture handling, with no native emit at all — this is NOT a decline path the way an unsupported PieChart shape is; `createFlow` itself lowers correctly and the transform stays silent about it, which is exactly what makes the JSX usage's failure surprising.",
      fix: "For the diagram's STATE and DATA: use `createFlow({ nodes, edges })` directly — it lowers to the native PyreonFlowState engine (node/edge CRUD, selection, pan/zoom/fitView, graph queries), so mutate it from native event handlers with no JSX involved. For DRAWING edges: `PyreonFlowEdgeCanvas` (SwiftUI Canvas / Compose Canvas) draws the built-in edge geometry from hand-written native code. For the FULL JSX-driven editor (custom node/edge components, drag-to-connect): host it via the `@pyreon/flow/webview` bridge inside a `<WebView>`, or keep the `<Flow>` tree in a `<Web>` branch.",
      fixCode:
        "// state crosses — mutate it from native code, no JSX render needed\nconst flow = createFlow({ nodes: [{ id: '1', position: { x: 0, y: 0 }, data: { label: 'Start' } }], edges: [] })\nflow.addNode({ id: '2', position: { x: 200, y: 0 }, data: { label: 'End' } })\n\n// the JSX tree itself stays web-only\n<Web><Flow instance={flow}><Background /></Flow></Web>",
    }),
  },
  {
    // A compiled template whose bind threw on a DETACHED placeholder: a phase-2
    // line reached its parent by walking from an earlier placeholder that a
    // previous `_setChildAt` had already replaced. Reachable on compilers before
    // the fragment-aware `elementHasDynamic` (two fragment-wrapped texts in one
    // template — `<p><>{""}</><b><i/><>{"t"}</></b></p>`); the catalog teaches
    // the shape because the stack points into runtime-dom, not at the fragment.
    pattern:
      /Cannot read properties of null \(reading 'replaceChild'\)[\s\S]{0,400}(_setChildAt|_textSlot|_tpl)|(_setChildAt|_textSlot)[\s\S]{0,200}Cannot read properties of null \(reading 'replaceChild'\)/,
    diagnose: () => ({
      cause:
        "A compiled template's bind called `replaceChild` through a parent it computed by walking from an earlier placeholder — `_setChildAt(__p0.nextSibling, __p1, …)` — after the line before it had already REPLACED `__p0`, so the walk started from a detached node and the parent was `null`. The element that parents the second placeholder never got a phase-1 const because the compiler classified it as static: its expression child was wrapped in a FRAGMENT (`<b><i/><>{text}</></b>`), and the classifier read the element's direct children while the emit reads the flattened list. The crash is on the client mount, and the stack blames runtime-dom rather than the fragment.",
      fix: "Upgrade `@pyreon/compiler` (the classifier looks through fragments since the compiled-path parity fuzz landed). On an older compiler, unwrap the fragment — write the text directly as the element's child, or wrap it in a real element — so the parent is classified as dynamic and gets its own const.",
      fixCode:
        '// crashes on older compilers — two fragment-wrapped texts in one template\n// <p><>{""}</><b class="c1"><i>x</i><>{label}</></b></p>\n\n// same output, no fragments\n<p>{""}<b class="c1"><i>x</i>{label}</b></p>',
    }),
  },
  {
    // A hydration mismatch inside a reactive range now sweeps the server DOM
    // the client did not claim immediately. The warning the user sees names
    // the shape; the residual is the CAUSE of that mismatch — server-only
    // state (a module-level query client warm from an earlier request) that
    // renders data the client cannot reproduce on its first render.
    pattern: /Hydration mismatch \(tag\): expected (\w+), got (\w+) at [^\n]*> reactive/,
    diagnose: (m) => ({
      cause: `A reactive accessor's FIRST client render (<${m[1]}>) is not what the server rendered (<${m[2]}>), so hydration could not adopt the server subtree and re-mounted the client's render. The common shape is DATA on the server and a PLACEHOLDER on the client (a list vs "Loading…"). The usual reason is server-only state: a module-level QueryClient/store that stayed warm from an EARLIER request served the data synchronously during SSR, while the browser's fresh cache starts cold. Current runtime-dom removes the unclaimed server nodes at once; older versions left them on screen — visible, countable, with no handlers — until the accessor's next run, so a click on a server-rendered button did nothing.`,
      fix: "Make the server and the client agree on the FIRST render: create the query client / store per request (`runWithRequestContext`, a factory called in the route or `createApp`), or gate the fetch on `isServer` so SSR renders the same placeholder the client will; or hand the server data to the client through the loader-data pipeline (`useLoaderData`) so the client's first render has it too. Upgrade `@pyreon/runtime-dom` so a residual mismatch never leaves dead server DOM behind.",
      fixCode:
        '// server renders rows from a cache warmed by an earlier request;\n// the client renders "Loading…" and the two disagree\nconst client = new QueryClient() // module-level — shared across SSR requests\n\n// per-request client: SSR and the browser both start cold\nexport function App() {\n  const client = createQueryClient()\n  return <QueryClientProvider client={client}>…</QueryClientProvider>\n}',
    }),
  },
  {
    // A compiled slot's STATIC children (`<div>{rows}</div>` with a plain
    // array) tear down as a unit with the clone; only an ACCESSOR slot keeps a
    // per-node remover, because it must clear its own range on every flip.
    // The residual footgun is outside code detaching one of those range nodes
    // (a DOM library that re-parents or removes rows behind the framework):
    // the boundary's next flip walks its range and `removeChild`s a node that
    // is no longer where it was mounted.
    pattern:
      /removeChild[^\n]{0,120}not a child of this node[\s\S]{0,400}(mountReactive|clearBetween|_mountSlot|mountKeyedList|mountFor)/,
    diagnose: () => ({
      cause:
        'A reactive boundary (`<Show>`, `{cond && <el/>}`, an accessor slot, a keyed list) tried to remove a node from its previous render, and that node had already been moved or removed by code outside the framework — a DOM-manipulating library, a manual `el.remove()`, a drag library re-parenting a row. The boundary owns the DOM between its markers and clears that range itself on every flip; a STATIC slot child (`<div>{rows}</div>` with a plain array) leaves with its clone instead and never hits this, so the crash means something external reached inside a REACTIVE range.',
      fix: 'Do not detach nodes that a reactive boundary owns. Give the external library its own host element (a `ref` on a stable wrapper the boundary renders ONCE), let it manage the DOM inside that host, and tear it down in the `ref` cleanup / `onUnmount` — never from a signal flip. If rows must move, drive the order through state (a `<For>` over the reordered array) rather than moving nodes.',
      fixCode:
        '// crashes: the library re-parents rows the boundary owns\n// <Show when={() => open()}><ul>{rows.map(r => <li>{r}</li>)}</ul></Show>\n// sortable.mount(ul) // moves <li> nodes outside Pyreon\n\n// give the library a host the boundary never touches\n<Show when={() => open()}>\n  <ul ref={(el) => { const s = sortable.mount(el); return () => s.destroy() }} />\n</Show>',
    }),
  },
  {
    // A namespaced JSX attribute (`xlink:href`, `xml:lang`) whose name the
    // template emitter could not read reached the runtime as an EMPTY
    // qualified name, and `setAttribute('')` throws. Fixed, so this only
    // reaches someone on an older version — which is exactly who needs the
    // explanation, because the message names neither JSX nor the attribute.
    pattern:
      /InvalidCharacterError[\s\S]{0,200}(setAttribute|String contains an invalid character)/i,
    diagnose: () => ({
      cause:
        'A namespaced JSX attribute — a name with a colon, like `xlink:href` or `xml:lang` — reached a compiler whose template path could only read a plain identifier, so it emitted an EMPTY attribute name and the browser rejected it. The same shape had two other outcomes depending on the path taken: a STATIC namespaced attribute baked malformed HTML, and the native backend dropped the attribute silently. The visible symptom for an SVG sprite is an element that renders nothing at all, because a `<use>` whose href is missing or in the wrong namespace draws nothing.',
      fix: 'Upgrade: the compiler reads qualified names on both backends now, and the runtime puts `xlink:*` / `xml:*` into their real namespace in foreign content (SVG, MathML) rather than a null-namespace attribute an SVG `<use>` ignores. On an older version, avoid the namespaced spelling — a plain `href` works on `<use>` in every browser that supports SVG2, which is all current ones — or set it from a `ref` with `setAttributeNS`.',
      fixCode:
        "// throws on older versions (empty qualified name)\n// <svg><use xlink:href=\"#icon\" /></svg>\n\n// SVG2 spelling — no namespace needed\n<svg><use href=\"#icon\" /></svg>\n\n// or set it explicitly\n<svg><use ref={(el) => el.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#icon')} /></svg>",
    }),
  },
  {
    // `applyProps`' getter-descriptor branch handed a getter's VALUE straight
    // to the static sink, so a getter yielding an accessor (a primitive's
    // `getItemProps()` spread through a rocketstyle element) stringified the
    // closure into the attribute. Fixed by resolving the accessor inside the
    // tracked frame; the residual is an app on an older runtime, or a custom
    // prop pipeline that stores accessors behind getters of its own.
    //
    // The same warning had a second source: `applyProp`'s plain-function
    // branch, reached by the compiler inlining a function-valued const into
    // `prop={() => (() => …)}` on a spread element. Also resolved now; one
    // entry covers both because the message is identical.
    pattern: /applyStaticProp received a function for "([^"]+)"/,
    diagnose: (m) => ({
      cause: `A prop reached the DOM sink as a FUNCTION. \`${m[1] ?? 'the prop'}\` was an accessor whose value was itself an accessor: either stored behind a getter (a primitive's helper object such as \`getItemProps()\` after a descriptor-copying spread), or a function-valued \`const\` passed as the prop on a spread element (\`const tabIndexFor = () => …; <div {...rest} tabIndex={tabIndexFor} />\`), which the compiler inlines as \`() => (() => …)\`. The inner closure was passed through unresolved, so the element got the function instead of its value — for \`tabIndex\` that is 0 on every item, which breaks roving focus.`,
      fix: 'Upgrade: `applyProps` and `applyProp` now resolve an accessor that returns an accessor, inside the same tracked frame, so the value stays live. On an older runtime, pass the value (`tabIndex={tabIndexFor()}`) rather than the function; for a helper object, call the accessor at the spread site (`tabIndex={props.tabIndex()}`) or pass the helper object through `mergeProps` / `splitProps` from `@pyreon/core` instead of a hand-rolled descriptor copy.',
      fixCode:
        '// stringified on older runtimes: a getter whose value is an accessor\n// <Star {...state.getItemProps(i)} />  // { tabIndex: () => 0 | -1 }\n\n// resolve at the site if you cannot upgrade\nconst item = state.getItemProps(i)\n<Star {...item} tabIndex={item.tabIndex()} />',
    }),
  },
  {
    // Appended at the END of the array deliberately: an open PR edits the
    // `ErrorPattern` interface at the top of this file, and a new entry here
    // cannot conflict with it.
    //
    // The dev warning the handler-attribute refusal emits. A user hitting this
    // has written (or spread) a LOWERCASE handler name, which is HTML's inline
    // spelling rather than Pyreon's prop spelling, so the fix is a rename — but
    // the reachable way to get here is a spread of a user-keyed object, and then
    // the fix is an allowlist at the boundary.
    pattern: /Refused to write event-handler attribute "([^"]+)"/,
    diagnose: (m) => ({
      cause: `An event-handler ATTRIBUTE reached a DOM sink. \`${m[1] ?? 'the name'}\` is HTML's inline-handler spelling, which is executable markup: written as an attribute, the browser compiles its value and runs it. Pyreon's own spelling is camelCase (\`onClick\`), which binds a real listener and never becomes an attribute, so a lowercase name is either a typo or — the reachable case — a spread of an object whose KEYS came from user data.`,
      fix: 'Use the camelCase prop (`onClick={fn}`) to attach a handler. If the props come from a spread of a user-keyed object, validate the keys against an allowlist before spreading — an attacker-chosen key is the whole threat model here, and the same spread can inject a URL or a structurally-invalid attribute name too.',
      fixCode:
        "// refused — an inline handler attribute is executable markup\n<button onclick={`alert(1)`}>x</button>\n\n// bind a listener instead\n<button onClick={() => alert(1)}>x</button>\n\n// spreading user-keyed data? allowlist the keys first\nconst SAFE = new Set(['id', 'title', 'class'])\nconst safe = Object.fromEntries(Object.entries(userProps).filter(([k]) => SAFE.has(k)))\n<button {...safe}>x</button>",
    }),
  },
  {
    // The dev warning of `applyStaticProp` in @pyreon/runtime-dom's props.ts.
    pattern: /Left out the attribute "(.*)": the browser refuses this name/,
    diagnose: (m) => ({
      cause: `The browser refuses \`${m[1]}\` as the name of an attribute, so the element is rendered without it. Such a name usually comes from data whose field names are spread onto an element, like the columns of a table export. Older browsers refuse more of them, for example a name that starts with a digit.`,
      fix: 'Pass only the fields that are attributes, or give the value a `data-*` name.',
      fixCode: "const { id, 'first name': firstName } = row\n<li id={id} data-first-name={firstName}>{firstName}</li>",
    }),
  },
  {
    // A route record without anything to show (`match.ts` in @pyreon/router).
    pattern: /The route "([^"]*)" shows nothing\. Give it a `component`/,
    diagnose: (m) => ({
      cause: `The route \`${m[1]}\` has no \`component\`, no \`children\` and no \`redirect\`, so its address has nothing to show. The \`component\` may be \`undefined\`: an import with a wrong name, or a file that imports this one.`,
      fix: 'Give the route a `component`. Leave it out only for a route that groups its `children`, or one that has a `redirect`.',
      fixCode:
        "const routes = [\n  { path: '/about', component: About },\n  { path: '/admin', children: [{ path: 'users', component: Users }] },\n  { path: '/old', redirect: '/about' },\n]",
    }),
  },
  {
    // The dev warning for `outerHTML` / `outerText` as a prop.
    pattern: /Refused to write "(\w+)": it replaces the element/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` replaces the element itself, not its content, so it is not a prop.`,
      fix: 'Use `textContent`, the sanitized `innerHTML` prop, or `dangerouslySetInnerHTML`.',
      fixCode: '<p textContent={text} />',
    }),
  },
  {
    // The dev hint of `hintInputLimits` in @pyreon/runtime-dom's props.ts.
    pattern: /An <input type="range"> shows .* because its limits changed after its value was written/,
    diagnose: () => ({
      cause:
        "A range cuts its value to `min`, `max` and `step` at the moment it is written, and it ends at 100 until it has another `max`. This field got its value first and its limits later, so the browser cut the value and the wider limits do not bring it back. Pyreon writes the value again after each limit, but only in an app that has asked for it: the compiler does that when it sees `type=\"range\"` on the element. It cannot see a type that comes from a spread, and it does not compile the modules of a compat app.",
      fix: 'Write `type="range"` on the `<input>` itself, next to the spread. For a field that the compiler does not see, call `trackInputLimits()` once when the app starts.',
      fixCode:
        "<input type=\"range\" {...field} max={max()} />\n\n// in an app that is not compiled or uses a compat package, once at the start\nimport { trackInputLimits } from '@pyreon/runtime-dom'\ntrackInputLimits()",
    }),
  },
  {
    // The dev hint of `hintUntrackedField` in @pyreon/runtime-dom's visitor-changes.ts.
    pattern: /What a visitor types into this <\w+> before the page is hydrated is lost/,
    diagnose: () => ({
      cause:
        'A page of the server can be filled in before its JavaScript has loaded. Hydration keeps that only in an app that has asked for it: the compiler does so when it sees a field in the source, like `<input>`, `h("textarea")`, `<Element tag="select">` or a field component of a Pyreon package. It cannot see a tag that is only known when the app runs.',
      fix: 'Call `trackVisitorChanges()` once, before `hydrateRoot()`.',
      fixCode: "import { trackVisitorChanges } from '@pyreon/runtime-dom'\n\ntrackVisitorChanges()",
    }),
  },
  {
    // zero's `<Script>`: the URL guard refused `src`, reported through `onError`.
    pattern: /<Script> did not load/,
    diagnose: () => ({
      cause: 'The URL guard refused the `src`: a script loads from an http(s) or relative URL, not from a `data:` or `javascript:` one.',
      fix: 'Point `src` at a real URL, or put inline code into the `children` of `<Script>`.',
      fixCode: '<Script src="/widget.js" />\n<Script>{`window.dataLayer = []`}</Script>',
    }),
  },
  {
    // Appended at the END on purpose: the catalog is matched in ORDER and a
    // broad `/(\w+) is not defined/` entry already sits above, so the V8
    // spelling of this error can never reach a rule added here. The JSC /
    // Safari spelling is unclaimed, and it is the one a `bun` runner or a
    // Safari user actually sees.
    //
    // Found while fixing the hydration boundary sweep: two real-`transformJSX`
    // test harnesses in `runtime-dom` omitted `_setChild` / `_setChildAt` /
    // `_fuse` from their `new Function` dependency map, the compiled body hit a
    // free variable, `hydrateComponent` caught the throw — and the specs PASSED
    // anyway, because nothing swept the server DOM the crashed client build
    // never claimed. That is the general shape: under hydration this error is
    // SILENT at the page level, because the SSR markup stays on screen and
    // looks like a working render.
    pattern:
      /Can't find variable: (_(?:tpl|bind\w*|applyProps|set\w+|mount\w+|textSlot|fuse|lc|ssr\w*|esc\w*|rsCollapse\w*))/,
    diagnose: (m) => ({
      cause: `Injected runtime helper \`${m[1]}\` is missing: runtime-dom/core is older than the compiler, a later transform removed its import, or an eval/new Function harness omitted it. Core owns \`_fuse\`. During hydration, surviving server markup can hide the failed client mount and its missing bindings.`,
      fix: "Use `pyreon info` to find version skew and `pyreon upgrade` to align packages. Preserve injected imports. In an eval harness, derive dependencies from emitted imports and assert that every name is provided, so a missing helper cannot leave tests checking only server DOM.",
      fixCode: `// harness: assert the deps cover the emit instead of discovering a gap
const { code } = transformJSX(source, 'app.tsx')
for (const m of code.matchAll(/^import\\s*\\{([^}]*)\\}/gm))
  for (const raw of m[1].split(',')) {
    const name = raw.trim().split(/\\s+as\\s+/).pop()
    if (name && !(name in RUNTIME_DEPS)) throw new Error(\`missing runtime dep: \${name}\`)
  }`,
    }),
  },
  {
    // `ssg: { workers }` — a worker thread died (an uncaught error at module
    // evaluation of the SSG entry, `process.exit` in app code, an OOM).
    pattern: /\[Pyreon\] SSG worker exited \(code (-?\d+)\)/,
    diagnose: (m) => ({
      cause: `A prerender worker thread exited with code ${m[1]} while it had pages in flight. Each worker imports the built SSG entry on its own, so something that only fails in a fresh module instance — a top-level side effect, a \`process.exit()\` in app or loader code, an out-of-memory — takes the worker down; its pages are recorded as failed and the remaining workers continue.`,
      fix: 'Look at the first per-path error for the original stack. Remove `process.exit()` from code that runs during render, make module top-level code safe to evaluate once per worker, or build without `ssg.workers` to confirm the page renders on the main thread.',
      fixCode: `// vite.config.ts — rule out the worker model first
zero({ mode: 'ssg', ssg: { workers: 1 } })`,
    }),
  },
  {
    // A streamed boundary whose child THREW. Its fallback stays and no swap is
    // emitted. Since the server began waiting for still-loading `lazy()`
    // chunks, a chunk that fails to load (a stale hashed filename after a
    // deploy, a 404, a network error) lands HERE instead of the boundary
    // silently swapping in nothing — the residual footgun of that change.
    pattern: /Suspense boundary caught an error — fallback will remain/,
    diagnose: () => ({
      cause:
        'A child of a streamed `<Suspense>` threw while the server was resolving it, so the boundary keeps its fallback and emits no swap. A `lazy()` component whose chunk FAILED to load lands here too: the server waits for a still-loading lazy chunk, and a rejected import is rethrown by the lazy component on render.',
      fix: 'Read the error logged right after this line — it is the original throw. For a failed `lazy()` import, check the chunk path the server resolves (a stale hashed filename after a deploy, a missing file in the server bundle). Under `renderToString` the same throw rejects the whole render instead of keeping a fallback.',
      fixCode: `// The boundary keeps its fallback when the child throws:
<Suspense fallback={<Spinner />}>
  <Page />   {/* lazy(() => import('./Page')) — its import rejected */}
</Suspense>`,
    }),
  },
  {
    // A streamed page whose shell never arrives before its Suspense content —
    // the symptom of an SSR stream that buffers until the slowest boundary.
    pattern: /Suspense boundary timed out after (\d+)ms/,
    diagnose: (m) => ({
      cause: `A streamed Suspense boundary did not resolve within ${m[1]}ms, so its fallback stays on the page. The shell and fallback were already delivered; only the swap is missing.`,
      fix: 'Make the slow child resolve faster (cache its data, move it to a loader) or raise `suspenseTimeoutMs` / pass `Infinity` to wait indefinitely.',
      fixCode: `createHandler({ App, routes, mode: 'stream', suspenseTimeoutMs: 60_000 })`,
    }),
  },
  {
    // The multiplatform (PMTC) project audit moved OUT of `@pyreon/compiler`
    // -- the web compiler -- into `@pyreon/native-compiler`, the package that
    // owns the native story and the web-only package map the audit reads. It
    // was never on the main entry, so an importer hits the same four error
    // shapes as the entry below, against either the main entry or `/audits`.
    // Quotes as \x22 / \x27 escapes for the same lexical-scanner reason as the
    // charts entry above.
    pattern:
      /(?:Module \x27\x22@pyreon\/compiler(?:\/audits)?\x22\x27 has no exported member \x27(auditNative|detectNativePatterns)\x27|The requested module \x27@pyreon\/compiler(?:\/audits)?\x27 does not provide an export named \x27(auditNative|detectNativePatterns)\x27|\x22(auditNative|detectNativePatterns)\x22 is not exported by \x22[^\x22]*compiler[^\x22]*\x22|No matching export in \x22[^\x22]*compiler[^\x22]*\x22 for import \x22(auditNative|detectNativePatterns)\x22)/,
    diagnose: (m) => {
      const name = m.slice(1).find((g) => g !== undefined) ?? ''
      return {
        cause: `\`${name}\` is no longer exported by \`@pyreon/compiler\`. The multiplatform project audit moved out of the WEB compiler into the native compiler package, under its \`/audit\` subpath — it is the native story, so it lives beside the native compiler and the web-only package map it reads.`,
        fix: `Import \`${name}\` from the \`/audit\` subpath of the native compiler package (installing that package if the project does not have it). \`pyreon doctor --only native-audit\` and the MCP \`validate\` tool load it lazily and skip with an install hint when it is absent.`,
      }
    },
  },
  {
    // The main entry of `@pyreon/compiler` stopped re-exporting everything that
    // parses with the TypeScript compiler API: those exports moved to three
    // subpaths so a consumer that only needs `transformJSX` does not load it.
    // An importer still on the old barrel hits one of four errors, none naming
    // the move: the type checker's missing member, Node's missing named
    // export, or the bundler's missing export (rolldown / esbuild wording).
    // Quotes as \x22 / \x27 escapes for the same lexical-scanner reason as the
    // charts entry above.
    pattern:
      /(?:Module \x27\x22@pyreon\/compiler\x22\x27 has no exported member \x27(detectReactPatterns|hasReactPatterns|migrateReactCode|detectPyreonPatterns|hasPyreonPatterns|migratePyreonCode|AUTO_FIXABLE_PYREON_CODES|analyzeReactivity|formatReactivityLens|firesToCreationSiteFindings|mergeFireDataIntoFindings|auditTestEnvironment|formatTestAudit|auditIslands|formatIslandAudit|auditSsg|formatSsgAudit|generateContext|analyzeValidate|emitSchemaSource|emitValidator|isEmittable)\x27|The requested module \x27@pyreon\/compiler\x27 does not provide an export named \x27(detectReactPatterns|hasReactPatterns|migrateReactCode|detectPyreonPatterns|hasPyreonPatterns|migratePyreonCode|AUTO_FIXABLE_PYREON_CODES|analyzeReactivity|formatReactivityLens|firesToCreationSiteFindings|mergeFireDataIntoFindings|auditTestEnvironment|formatTestAudit|auditIslands|formatIslandAudit|auditSsg|formatSsgAudit|generateContext|analyzeValidate|emitSchemaSource|emitValidator|isEmittable)\x27|\x22(detectReactPatterns|hasReactPatterns|migrateReactCode|detectPyreonPatterns|hasPyreonPatterns|migratePyreonCode|AUTO_FIXABLE_PYREON_CODES|analyzeReactivity|formatReactivityLens|firesToCreationSiteFindings|mergeFireDataIntoFindings|auditTestEnvironment|formatTestAudit|auditIslands|formatIslandAudit|auditSsg|formatSsgAudit|generateContext|analyzeValidate|emitSchemaSource|emitValidator|isEmittable)\x22 is not exported by \x22[^\x22]*compiler[^\x22]*\x22|No matching export in \x22[^\x22]*compiler[^\x22]*\x22 for import \x22(detectReactPatterns|hasReactPatterns|migrateReactCode|detectPyreonPatterns|hasPyreonPatterns|migratePyreonCode|AUTO_FIXABLE_PYREON_CODES|analyzeReactivity|formatReactivityLens|firesToCreationSiteFindings|mergeFireDataIntoFindings|auditTestEnvironment|formatTestAudit|auditIslands|formatIslandAudit|auditSsg|formatSsgAudit|generateContext|analyzeValidate|emitSchemaSource|emitValidator|isEmittable)\x22)/,
    diagnose: (m) => {
      const name = m.slice(1).find((g) => g !== undefined) ?? ''
      const subpath = compilerExportSubpath(name)
      return {
        cause: `\`${name}\` is no longer exported from the main entry of \`@pyreon/compiler\`. It moved to \`@pyreon/compiler/${subpath}\` so that importing \`transformJSX\` does not load the TypeScript compiler API.`,
        fix: `Import it from \`@pyreon/compiler/${subpath}\` instead of \`@pyreon/compiler\`. The main entry keeps \`transformJSX\`, \`transformDeferInline\`, the Plain Mode functions, the fs-route convention and island naming.`,
        fixCode: `import { ${name} } from '@pyreon/compiler/${subpath}'`,
      }
    },
  },
  {
    // `migrateReactCode` (MCP `migrate_react`, `pyreon check --fix`,
    // `doctor --fix`) applies its rewrites as non-overlapping source spans; a
    // structural edit swallows the edits inside what it replaces. Two edits
    // that overlap WITHOUT one containing the other mean an input shape the
    // migrator did not anticipate, so it refuses rather than drop either edit
    // (the pre-#4287 dedupe silently dropped one, e.g. the `memo` unwrap).
    pattern: /migrateReactCode: two rewrites overlap at offset (\d+)/,
    diagnose: (m) => ({
      cause: `The React-to-Pyreon migrator planned two rewrites whose source ranges partly overlap, around character offset ${m[1] ?? '?'} of the input. That is an input shape it does not handle (typically two constructs it rewrites, such as a \`memo\`/\`forwardRef\` wrapper and a hook call or JSX attribute, nested or adjacent in an unusual way). It stops instead of writing output with one of the rewrites silently missing, so nothing was changed.`,
      fix: 'Find the construct at that offset of the file or snippet you passed (count characters from the start; in an editor, "go to offset"). Migrate the rest by passing the code without it, convert that construct by hand, and report the input at https://github.com/pyreon/pyreon/issues so the migrator learns the shape.',
      fixCode: `// locate the offset the error names (0-based) in the input:
const src = readFileSync('Component.tsx', 'utf8')
console.log(JSON.stringify(src.slice(offset - 40, offset + 40)))`,
    }),
  },
  {
    // Per-tab back stacks (#4060). `router.selectTab(name)` / `<Tabs router>`
    // need `createRouter({ tabs: routerTabs([...]) })`, and each `<Tab value>` must name a
    // configured tab. Both failures used to read as "the tab bar does nothing":
    // the router warns and the navigation is cancelled.
    pattern:
      // The name is JSON-quoted at runtime (`selectTab("feed")`); the quotes are
      // optional so the pattern also matches the message as written in source.
      /\[Pyreon Router\] selectTab\("?([^"\n)]*)"?\): (?:no tab with that name \(configured: ([^)\n]*)\)|this router has no `tabs`)|<Tabs router=\{router\}>: this router has no `tabs`/,
    diagnose: (m) =>
      m[2] !== undefined
        ? {
            cause: `\`selectTab("${m[1]}")\` names no tab of this router (configured: ${m[2]}). A \`<Tab value>\` inside \`<Tabs router>\` is the tab's NAME, so a typo or a tab missing from \`routerTabs([...])\` makes that tab unselectable — the navigation is cancelled.`,
            fix: `Make the \`<Tab value>\` match a \`tabs[].name\`, or add \`{ name: "${m[1]}", root: "/${m[1]}" }\` to \`routerTabs([...])\` (with a route at that root).`,
            fixCode: `createRouter({ routes, tabs: routerTabs([{ name: '${m[1]}', root: '/${m[1]}' }]) })`,
          }
        : {
            cause:
              'The router passed to `<Tabs router>` / `selectTab()` was created WITHOUT `tabs`, so it has one stack and no tabs to select: the tab bar never switches and a push from inside a tab is not kept per tab.',
            fix: 'Configure the tabs on the router — `createRouter({ routes, tabs: routerTabs([{ name, root }]) })` — with one entry per `<Tab value>`, and put a `<RouterView />` in each `<Tab>`. For a tab bar whose selection is your own signal, use `<Tabs value onChange>` instead.',
            fixCode: `createRouter({ routes, tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]) })`,
          },
  },
  {
    // `createRouter({ tabs })` takes the value `routerTabs([...])` returns (0.54):
    // the tab engine is reached only through it, so apps without tabs do not
    // bundle it. A plain array (the pre-0.54 shape) throws at createRouter.
    pattern: /\[Pyreon Router\] createRouter\(\{ tabs \}\) takes routerTabs\(\[\.\.\.\]\)/,
    diagnose: () => ({
      cause:
        '`createRouter({ tabs })` was given a plain array of `{ name, root }`. Since router 0.54 the option takes the value `routerTabs([...])` returns, so the per-tab back-stack engine is bundled only by apps that use tabs.',
      fix: 'Wrap the array in `routerTabs(...)`, exported next to `createRouter`. The tabs themselves and every router method (`activeTab`, `selectTab`, `tabStack`, `withTab`) are unchanged. `pyreon upgrade` rewrites it (codemod `router-tabs-function`).',
      fixCode: `createRouter({ routes, tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]) })`,
    }),
  },
  {
    pattern: /\[Pyreon Router\] This lazy `search` is not loaded yet, so it refuses every address/,
    diagnose: () => ({
      cause:
        'What `lazySearch(…)` made was asked before its module was there: by a component of another route, by `useUrlState(search)` outside the page, or by a form or a server function that got it as a schema. The router loads it on the way to its own route only, and until then it refuses every address.',
      fix: 'Hand the `defineSearch(…)` itself to what is not that route: import it from the module it is written in. The lazy one stays in the route table, and the components of that route can read it, for they render after it is loaded.',
      fixCode: "// orders.search.ts\nexport const search = defineSearch(schema)\n// a component that is not of that route\nimport { search } from './orders.search'\nconst { page } = useUrlState(search)",
    }),
  },
  {
    pattern: /Plugin "([^"\n]+)" recognized a declaration of type "([^"\n]+)" but declares no/,
    diagnose: (m) => ({
      cause: `The native plugin ${m[1]} returned a declaration type (${m[2]}) without registering its target emitters.`,
      fix: 'Declare matching Swift and Kotlin emitters in the plugin decls map, or return undefined to decline the call. Install package-owned plugins through their native-plugin subpaths when calling createCompiler directly.',
    }),
  },
  {
    // zero SSG: a guard or route middleware threw notFound() for a path the
    // build tried to prerender.
    pattern: /was not prerendered: a guard or route middleware threw notFound\(\)/,
    diagnose: () => ({
      cause: 'A guard (or router route middleware) threw notFound() while the SSG build prerendered this path, so no page was written for it. In an SSG build a guard\'s notFound() renders no page and answers a bare 404 (an SSR server and the browser render the not-found page above the guard instead).',
      fix: 'To prerender a not-found page, throw notFound() from the route\'s loader instead (it renders the nearest notFoundComponent / _404 inside the layouts). Or leave the path out of getStaticPaths.',
    }),
  },
  {
    // A guard cancelled on the server for a client navigation's data
    // request: the route's server loader is unreachable by navigation.
    pattern: /(?:returned false for|cancelled) "([^"\n]*)" on a data request/,
    diagnose: (m) => ({
      cause: `A guard (or router route middleware) of ${m[1] ?? "the route"} cancelled on the SERVER for a client navigation's /_pyreon/data request, so the endpoint answered 403 and the route's server loader never ran. Usually the guard denies on the server on purpose (\`!isServer && …\`) or reads client-only state that is empty there.`,
      fix: "A guard that cannot decide on the server must PASS there (`isServer || isAdmin()`); protect the data in the server loader (it receives the request and its cookies) or in route middleware. A guard that can decide on the server reads the request's session through route middleware.",
      related: 'Router guards run on the initial navigation (Vue Router model)',
    }),
  },
  {
    // A guard or route middleware returned something the router does not know.
    // The production message names neither.
    pattern: /\[Pyreon Router\] (?:(\S+) \((.+)\) returned (.+?), (?:so the navigation was cancelled|which is not an answer)|a guard or middleware returned an unknown value)/,
    diagnose: (m) => ({
      cause: `${m[1] ? `\`${m[1]}\` on ${m[2]}` : 'A guard (or route middleware)'} returned ${m[3] ?? 'a value'}, which is not an answer the router knows: \`true\` or nothing continues, \`false\` cancels, a string is the path to redirect to. Any other value cancels, so a check that returns \`null\` for a signed-out visitor never opens the route. A leave guard is the exception: there the navigation continues.`,
      fix: 'Turn the check into an answer: return `true` to continue, or the path to go to instead. For a guard from `createGuard` (@pyreon/auth), return `true` or its `redirect` path, not the whole object.',
      fixCode: "beforeEnter: async () => ((await session()) ? true : '/login')",
      related: 'What a guard returns: https://pyreon.dev/docs/router#what-a-guard-returns',
    }),
  },
  {
    // Guards or blockers that keep adding more during one navigation. Before
    // the entries for a guard that threw: their console line carries this error.
    pattern: /\[Pyreon\] The navigation was cancelled: its guards or blockers keep adding more of them/,
    diagnose: () => ({
      cause: 'While one navigation ran, its guards (`beforeEach`, `onBeforeRouteLeave`, `onBeforeRouteUpdate`) or blockers kept adding more of them. The router asks the ones registered meanwhile in further rounds; after ten rounds it refuses the navigation and stays on the last committed route (on the server the request fails).',
      fix: 'Register each guard once, where the router is created, and read the changing value inside the guard. Do not register one inside another guard or blocker.',
      fixCode: "// once, not inside another guard\nrouter.beforeEach((to) => (user() || to.path === '/login' ? true : '/login'))",
    }),
  },
  {
    // #5103: a client guard (or route middleware) threw: reported, cancelled.
    pattern: /\[Pyreon Router\] A navigation guard or route middleware threw on the navigation to "([^"\n]*)"/,
    diagnose: (m) => ({
      cause: `A navigation guard (or route middleware) threw on the client navigation to ${m[1] || 'the route'}, so the navigation was cancelled and the route on screen stays. A stale chunk after a deploy is not this message: that loads the page as a document instead.`,
      fix: 'Handle the failure inside the guard (return false, or a path such as "/login"), or pass `onError` to createRouter to report it. A guard that can only decide on the server must pass on the client and leave the decision to the server.',
      fixCode: "router.beforeEach(async (to) => {\n  try {\n    return (await session()).signedIn || '/login'\n  } catch {\n    return '/login'\n  }\n})",
    }),
  },
  {
    // #5130: a revalidate() the server answered without the route's data.
    pattern: /\[Pyreon Router\] (?:revalidate\(\) of "([^"\n]*)": the server answered HTTP (\d*)|The server refused the data of "([^"\n]*)" on revalidate\(\))/,
    diagnose: (m) => ({
      cause: `\`router.revalidate()\` of ${m[1] || m[3] || 'the route on screen'} was answered ${m[2] ? `HTTP ${m[2]}` : 'with a refusal'} by the data endpoint without the route's data: a guard or middleware denied it (after a logout, say) or failed, or a page (a sign-in page, an SPA fallback) answered instead. The data on screen is no longer vouched for. (A loader failure, a proxy's 5xx page or a network failure keeps the data: revalidate() rejects and onError hears of it.) The router reloads the page once so the server answers it as on a full page load; when it cannot (a hash or memory router, or the same URL was already reloaded within a minute) the route shows its error state.`,
      fix: 'Expected after a logout. To land somewhere better than the error state, make the server guard redirect (return "/login") instead of returning false, or navigate away yourself after the logout action.',
    }),
  },
  {
    // #5130: a navigation nobody awaited (or a revalidate) failed and no onError was passed.
    pattern: /\[Pyreon Router\] The navigation to "([^"\n]*)" failed\. Pass `onError`/,
    diagnose: (m) => ({
      cause: `A navigation to ${m[1] || 'a route'} that nobody awaited failed (a <Link> click, a locale switch, a <Form> redirect or revalidate, or a revalidate(): its server-data request answered an error status or the network was down), and the router has no \`onError\` to report it to.`,
      fix: 'Pass `onError` to createRouter to report navigation failures (an error tracker, a toast). The route on screen stays; the navigation did not commit.',
      fixCode: "createRouter({ routes, onError: (error, to) => reportError(error, { path: to.path }) })",
    }),
  },
  {
    // #5112: a redirect chain (returned redirects; on the server also guards
    // and middleware that push() each other) passed the cap of 10 hops.
    pattern: /\[Pyreon Router\] (?:Navigation to "([^"\n]*)" stopped: more than 10 redirects in one chain|redirect loop)/,
    diagnose: (m) => ({
      cause: `The navigation${m[1] ? ` to ${m[1]}` : ''} was stopped after more than 10 redirects in one chain: a redirect loop (guards, middleware or loaders that return each other's path), or on the server guards that navigate to each other (A push()es B, B push()es A, or a guard that push()es its own route). On the client the navigation is cancelled and reported; on the server the request fails with HTTP 500.`,
      fix: 'Return the redirect target from the guard ("/login") instead of calling router.push() inside it, and make sure every chain ends: the redirect target\'s own guards must approve it.',
      fixCode: "router.beforeEach((to) => (to.path !== '/login' && !signedIn() ? '/login' : true))",
    }),
  },
  {
    // Development only, once per layout: a layout without a child route at its
    // own address has no page there.
    pattern: /\[Pyreon Router\] "([^"\n]*)" is not found: the layout at "([^"\n]*)" has no page for its own address/,
    diagnose: (m) => ({
      cause: `${m[1] && m[1] !== '${}' ? `"${m[1]}"` : 'The address'} is the own address of a layout, and the layout has no page there, only pages below it. So the router shows the not-found page, with status 404 from a server.`,
      fix: 'With @pyreon/zero, add an `index.tsx` beside the `_layout.tsx`; an empty one is enough. In a route table by hand, add a child with the path of the layout.',
      fixCode: '// routes/app/index.tsx\nexport default () => <h1>Overview</h1>',
    }),
  },
  {
    // #5146: on the client, steps (guards, middleware, loaders, afterEach) that
    // push() each other synchronously are stopped 11 step calls deep.
    pattern: /\[Pyreon\] (?:Navigation to "([^"\n]*)" stopped: guards or afterEach hooks kept starting navigations from one another|navigation loop stopped)/,
    diagnose: (m) => ({
      cause: `The navigation${m[1] && m[1] !== '${}' ? ` to ${m[1]}` : ''} was stopped: guards, middleware, loaders or afterEach hooks called push() or replace() while they ran, and each of those navigations started another, 11 steps deep. The push() that started it rejects and the router stays on its last committed route.`,
      fix: 'Return the target path from the guard, middleware or loader instead of calling push() or replace() inside it, and make sure the navigations reach a route whose own guards let it stay. An afterEach hook must not navigate back to where it came from.',
      fixCode: "router.beforeEach((to) => (to.path !== '/login' && !signedIn() ? '/login' : true))",
    }),
  },
  {
    // #5146: development-only warning; an async chain of navigations (a push
    // after an await, or the app's own) started 500 times without a commit.
    pattern: /\[Pyreon\] 500 navigations started without one committing/,
    diagnose: () => ({
      cause: 'Navigations kept starting one another (through an await in a guard, middleware or loader, or from input bound to the URL) and 500 of them started without one committing. The router does not stop these; it warns once per chain, in development only.',
      fix: 'If a guard, middleware or loader keeps navigating, return a redirect from it instead of calling push(), or stop the cycle. If a slider or text input is bound to the URL, debounce the URL writes (useUrlState takes a debounceMs option).',
      fixCode: "let timer: ReturnType<typeof setTimeout> | undefined\nconst onInput = (q: string) => {\n  clearTimeout(timer)\n  timer = setTimeout(() => router.replace(`/search?q=${encodeURIComponent(q)}`), 200)\n}",
    }),
  },
  {
    // `runServerLoaders(router, path, request, { from })` after an await: the
    // initial navigation already started with the START route.
    pattern: /A `from` was passed after the initial navigation had started/,
    diagnose: () => ({
      cause: 'runServerLoaders received a `from` after the router\'s initial navigation had started (createRouter starts it on the next microtask), so the guards saw the START route instead of the route the client navigates from.',
      fix: 'Call runServerLoaders synchronously right after createRouter, with nothing awaited between them.',
      fixCode: 'const router = createRouter({ routes, url: path })\nconst result = await runServerLoaders(router, path, request, { from })',
    }),
  },
  {
    pattern: /notFound\(\) refused "([^"\n]*)" after [^\n]* had run, so the answer is a bare 404/,
    diagnose: (m) => ({
      cause: `A guard refused ${m[1] || 'the route'} with notFound(), but something else had already run: an earlier step of the same route, a global guard before the one that refused, or a middleware or beforeEnter of a matched route that is not a layout of the not-found page. What that step loaded could be in the not-found page, so the answer is a bare 404 (in the browser, a cancelled navigation).`,
      fix: "Load data in the route's loader, which never runs for a refused route. If an approved layout between the not-found page and the refusing route has steps of its own, give that layout its own notFoundComponent, so the page renders inside it. Refuse in the route's first step: its middleware runs before its beforeEnter.",
      fixCode: "{ path: 'doc/:id', component: Doc, beforeEnter: requireOwner, loader: loadDoc }",
    }),
  },
  {
    // Both run the guards of the path they serve, which are the router's own
    // only when it was created there.
    pattern: /(?<![^\s(])([^\s(]*)\(router, "([^"\n]*)"\) was given a router created at a different URL/,
    diagnose: (m) => ({
      cause: `${m[1]} was asked for ${m[2] ?? "a path"} with a router created at another URL, so that path's guards would not have run before its loaders.`,
      fix: `Create a router per request at the path whose data it serves, then call ${m[1]} with the same path. To warm another route, load its code only: router.preloadComponents(path).`,
      fixCode: `const router = createRouter({ routes, url: path })\nawait ${m[1]}(router, path, request)`,
    }),
  },
  {
    pattern: /prefetchLoaderData\(router, "([^"\n]*)"\) skipped \d+ loader/,
    diagnose: (m) => ({
      cause: `On a server, prefetchLoaderData was asked for ${m[1]} with a router that is at another URL (the query counts). That URL's guards have not run, so only loaders with \`prefetchLoader: true\` ran and the render has no data from the others.`,
      fix: 'Create the router at the URL you render, query included, and prepare the render with preloadRoute: it runs the guards, loads the lazy components and runs the loaders.',
      fixCode: 'const path = url.pathname + url.search\nconst router = createRouter({ routes, url: path })\nawait preloadRoute(router, path, request)',
    }),
  },
  {
    pattern: /The first page "([^"]*)" was refused, and there is no page to stay on/,
    diagnose: (m) => ({
      cause: `A guard or route middleware refused ${m[1]}, the page the app was opened at (or the page its redirect led to). \`false\` means "stay where you are", and nothing was shown before it.`,
      fix: "Return where to go instead of `false`: a path of the app, or the address of another site. When you want to say no on the page itself, give the route an `errorComponent`. HTML that the server sent stays on the page as it is; the app takes over with the next navigation.",
      fixCode: "beforeEnter: () => isServer || isLoggedInLocally() || '/login'",
      related: 'https://pyreon.dev/docs/router#a-first-page-that-is-refused',
    }),
  },
  {
    // The initial navigation (deep link / reload / SSR request URL) runs the
    // router's guards. On the server a throw fails closed (the request
    // answers 500); a guard reading browser-only state throws there.
    // The subject is interpolated in the router source (`${what} threw …`),
    // so it is matched loosely and trimmed.
    pattern: /(?<![\w ])([\w ]*?) ?threw (during SSR )?on the initial navigation/,
    diagnose: (m) => ({
      cause: m[2]
        ? `A ${(m[1] ?? "").trim().toLowerCase() || "guard"} threw while the server evaluated the initial navigation (it reads window or localStorage, or a service it checks is down). The server fails closed: the route is not rendered, no loader runs, and the request answers 500.`
        : `A ${(m[1] ?? "").trim().toLowerCase() || "guard"} threw on the client's initial navigation, so the deep link was cancelled and <RouterView> shows the route's error state.`,
      fix: "Make the guard decide explicitly on the server (import { isServer } from '@pyreon/reactivity'). Its SERVER answer gates both the page and the route's /_pyreon/data request: a guard that can only decide in the browser must PASS there (`isServer || isAdmin()`), and the data must be protected by the server loader or route middleware, which receive the request. `!isServer && isAdmin()` (deny on the server) keeps the page out of the server HTML but makes a server loader unreachable by client navigation (403). A guard that throws because a service is down is answered with 500 on purpose.",
      related: 'Router guards run on the initial navigation (Vue Router model)',
    }),
  },
  {
    // The content audit's `orphaned-md-file` finding (`pyreon doctor`,
    // MCP). Before 0.54 the audit only recognised a literal
    // `defineCollection({...})`, so every post of a collection declared any
    // other way — the `blogCollection()` preset from
    // `@pyreon/zero-content/blog`, an app's own factory, a variable — was
    // reported as orphaned although the runtime served it.
    pattern: /lives under `src\/content\/` but is not under any declared collection's `path`|\borphaned-md-file\b/,
    diagnose: () => ({
      cause:
        "The content audit found a markdown file under `src/content/` that no declared collection claims. Either it really is outside every collection's directory (the runtime ignores it), or the collection that holds it is declared in a way an older `@pyreon/compiler` could not read: before 0.54 the audit only understood a literal `defineCollection({ ... })`, so a `blogCollection()` preset, a factory call or a collection held in a variable left its whole directory looking orphaned.",
      fix: "If the file's collection is declared with `blogCollection()`, a factory or a variable, upgrade `@pyreon/compiler` (`npx @pyreon/cli upgrade`); the audit now treats any value in `collections` as a collection, using its literal `path` or `src/content/<name>`. Otherwise move the file into a collection's directory, declare a collection whose `path` includes it, or delete it.",
      fixCode: `// content.config.ts — every value here is a collection; a non-literal one
// reads from src/content/<name> unless it passes a literal path
export const collections = {
  blog: blogCollection(),                       // src/content/blog
  notes: defineCollection({ path: 'src/notes' }),
}`,
    }),
  },
  {
    // core `For()` throws this at mount; the compiler's `for-without-by`
    // warning ("<For> without a \"by\" prop throws when it mounts") says the same.
    pattern: /<For> requires a `by` prop|<For> without a "by" prop throws when it mounts/,
    diagnose: () => ({
      cause:
        '<For> keys its rows with the `by` function, and one was not given (or it is not a function). `key` does not stand in for it: JSX keeps `key` for the element itself, so <For> never sees it.',
      fix: 'Add `by`, a function returning a stable, unique key per item: `by={(item) => item.id}`. For a list of unique strings or numbers use `by={(item) => item}`.',
      fixCode: '<For each={items()} by={(item) => item.id}>{(item) => <li>{item.name}</li>}</For>',
    }),
  },
  {
    // @pyreon/reactivity `_detached`: a signal method called without its signal
    // (`promise.then(sig.set)`, `ref={props.sig.set}`). The compiler binds every
    // reference it can prove is a signal's (`sig.set.bind(sig)`, #4356), so
    // this is a reference it could not see: through props, an object, or code
    // outside JSX.
    pattern: /signal\.(\w+)\(\) was called without its signal/,
    diagnose: (m) => ({
      cause: `\`${m[1]}\` ran detached from its signal. Signal methods live on a shared prototype and read \`this\`; a reference such as \`promise.then(sig.${m[1]})\` or \`ref={props.sig.${m[1]}}\` loses it. Inside JSX the compiler binds a reference to a signal it knows (\`ref={el.set}\` works), but not one reached through props, an object or code outside JSX.`,
      fix: `Call the method on the signal: \`(v) => sig.${m[1]}(v)\`, or bind it: \`sig.${m[1]}.bind(sig)\`.`,
      fixCode: `(v) => sig.${m[1]}(v)`,
    }),
  },
  {
    // @pyreon/runtime-dom `hydrateComponent`: a throw while hydrating a
    // component's subtree, contained exactly like a mount-time render throw.
    pattern: /<([\w$.]+)> threw during hydration/,
    diagnose: (m) => ({
      cause: `\`<${m[1]}>\` threw while its server-rendered subtree was being hydrated: in a reactive accessor, a child component or a compiled template binding. Hydration contained it like a mount-time throw: the component's effects were disposed, the error went to the nearest <ErrorBoundary> (or this log), and the rest of the page hydrated. The component's server HTML stays in place but is not interactive.`,
      fix: 'Read the logged error and its stack: it names the accessor or child that threw. A value that exists on the server but not yet on the client (a browser-only API, data loaded after hydration) is the usual cause; guard it, or wrap the subtree in <ErrorBoundary> to show a fallback.',
      fixCode: '<ErrorBoundary fallback={(err) => <p>Could not load: {String(err)}</p>}>\n  <Widget />\n</ErrorBoundary>',
    }),
  },
  {
    // @pyreon/runtime-dom `logFailure`: a component failed on mount, and no boundary took the error.
    pattern: /\[Pyreon\] <([^<>]*)> threw during (?!hydration)([^:]*):/,
    diagnose: (m) => ({
      cause:
        `\`<${m[1]}>\` threw ${m[2] === 'render' ? 'while its content was built' : 'in its body'}, and nothing took the error. An \`async\` component whose promise is rejected fails the same way. ` +
        'The component shows nothing, and the rest of the page goes on. The handlers of `registerErrorHandler` got the error too.',
      fix: 'Read the logged error and its stack. Wrap the component in an `<ErrorBoundary>` to show something in its place. If the logged value is a `notFound()` or a `redirect()`, call it where a `<NotFoundBoundary>` or the router can take it.',
      fixCode: '<ErrorBoundary fallback={(err) => <p>Could not load: {String(err)}</p>}>\n  <Widget />\n</ErrorBoundary>',
      related: 'https://pyreon.dev/docs/core#errorboundary',
    }),
  },
  {
    // @pyreon/runtime-dom `guardTeardown` (`teardown.ts`): user code that ran
    // while a component unmounted threw. The teardown went on.
    pattern: /\[Pyreon\] Error in (?:onUnmount hook of <([\w$.]*)>|ref callback):/,
    diagnose: (m) => {
      const where = m[1] === undefined ? 'a ref callback (it was handed `null`), or an object ref\'s `current` setter' : `an \`onUnmount\` hook of \`<${m[1] || 'Anonymous'}>\`, or a cleanup its \`onMount\` callback returned`
      return {
        cause: `User code threw while a component was being unmounted: ${where}. The throw was caught and reported (\`registerErrorHandler\`, \`phase: 'unmount'\`), and the teardown continued: the other hooks ran, the row or root was removed. Whatever that code was meant to release (a listener, a timer, a subscription) may still be live.`,
        fix: 'Read the logged error and its stack: it points at the hook or ref. Make it safe to run once the component is gone (a ref receives `null` on unmount; an element may already be detached), or guard the part that can fail. An `onCleanup` registered inside `onMount` that throws is reported as an effect error instead, without the component name: move it to `onUnmount` (or return it from `onMount`) to get the name.',
        fixCode: "onMount(() => {\n  const id = setInterval(tick, 1000)\n  return () => clearInterval(id)\n})\n\n// a ref is handed null on unmount\nconst measure = (el: Element | null) => {\n  if (el === null) return\n  observer.observe(el)\n}",
      }
    },
  },
  {
    // @pyreon/runtime-server `callStreamHook`: a `renderToStream` hook
    // (`shellPrefix` / `interleave`) threw. Logged and skipped; the stream
    // went on without that hook's output.
    pattern: /\[Pyreon\] renderToStream: options\.(\w+) threw/,
    diagnose: (m) => ({
      cause: `The \`${m[1]}\` hook passed to \`renderToStream\` threw. The stream did not fail: the throw was logged and the hook's output was left out of the response (for \`shellPrefix\`, whatever it should have written ahead of the first chunk, usually the document's head; for \`interleave\`, what it should have written after the shell or a Suspense swap).`,
      fix: `Make \`${m[1]}\` return a string on every call (\`''\` when it has nothing to write) and catch its own failures. @pyreon/server's stream mode passes hooks that never throw; this comes from a custom streaming pipeline.`,
      fixCode: `renderToStream(app, {\n  ${m[1]}: () => {\n    try {\n      return buildMarkup()\n    } catch (err) {\n      report(err)\n      return ''\n    }\n  },\n})`,
    }),
  },
  {
    // @pyreon/head `createStreamHead` (`shell()` / `update()`) and
    // @pyreon/server's stream mode, which reports the same failure: the head
    // registered with `useHead()` could not be serialized for a streamed page.
    pattern: /\[Pyreon\] useHead(?:\(\))?:? (?:the streamed head )?could not be serialized/,
    diagnose: () => ({
      cause:
        'A streamed page\'s head could not be serialized: an input to `useHead()` threw while it was turned into markup, usually a `titleTemplate` function. The response did not fail: it went out with the template\'s head only (no page title, meta or `<html>` / `<body>` attributes from `useHead()`), and later head updates for that request were skipped. @pyreon/server also reports it to `onError` with phase `stream`.',
      fix: 'Read the logged error: it names what threw. Make `titleTemplate` (and any value computed for `useHead`) total: handle an empty or missing title instead of throwing.',
      fixCode: "useHead({\n  titleTemplate: (title) => (title ? `${title} | Site` : 'Site'),\n})",
    }),
  },
  {
    // @pyreon/head `applyTitleTemplate`, for the `meta.title` of a route.
    pattern: /\[Pyreon\] The titleTemplate "([^"\n]*)" goes around the title of the route "([^"\n]*)", and its meta\.title "([^"\n]*)"/,
    diagnose: (m) => ({
      cause: `A \`titleTemplate\` applies to the \`meta.title\` of a route, as to every title. The \`meta.title\` of ${m[2]} is "${m[3]}", which has the text of the template "${m[1]}" in it already, so the title of the page shows it twice.`,
      fix: 'Write only the name of the page in `meta.title`. A page whose title is to stand alone says `useHead({ titleTemplate: "%s" })` in its component.',
      fixCode: "export const meta = { title: 'Pricing' } // 'Pricing | Acme' with titleTemplate: '%s | Acme' in the layout",
    }),
  },
  {
    // @pyreon/query `./client` backstop (#5019): the `browser` build (no
    // request scoping) in a process that serves requests, because a server
    // build or a test runner resolved the `browser` export condition.
    pattern: /@pyreon\/query's browser build is running on a server/,
    diagnose: () => ({
      cause:
        "This process loaded the `browser` build of @pyreon/query AND the server renderer (@pyreon/runtime-server). The browser build has no request scoping, so a module-level `QueryClient` would be one cache for every visitor; instead every client, cache, hook and `dehydrate` throws, inside and outside requests. A bundler, runtime or test runner resolved the `browser` export condition for code that renders on the server. The default entry (Node, Bun, Deno, Vite SSR with @pyreon/vite-plugin on node and webworker targets, Wrangler's `workerd` / `worker`, Vercel Edge's `edge-light`) is request-scoped.",
      fix: "Resolve the default entry there by adding the `pyreon-server` export condition, which @pyreon/query lists before `browser`. @pyreon/vite-plugin sets it for every SSR environment and, when Vitest runs Vite (any `--mode`), for the client environment too; a production client build never gets it. Elsewhere: esbuild `conditions: ['pyreon-server', ...]` (or `platform: 'node'`); Rollup `@rollup/plugin-node-resolve` `exportConditions: ['pyreon-server']`; Jest `testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] }`; webpack `resolve.conditionNames`. The client build keeps `browser`.",
      fixCode:
        "// jest.config.js: a jsdom suite that also renders on the server\nexport default {\n  testEnvironment: 'jsdom',\n  testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] },\n}\n\n// esbuild server bundle for a Worker\nawait build({ platform: 'browser', conditions: ['pyreon-server', 'worker'] })",
    }),
  },
  {
    // A route's `revalidate` export that cannot be read without running the
    // module (@pyreon/zero build error, `pyreon/revalidate-not-pure-literal`,
    // the doctor SSG audit; one reader, `readRevalidateExport`).
    pattern: /`(?:export const )?revalidate` (?:must be a NUMERIC LITERAL|is not a literal|is declared with `(?:let|var)`|is re-exported from another module|is -?\d)/,
    diagnose: () => ({
      cause:
        "A route's `revalidate` export sets how long the ISR cache keeps the page, and @pyreon/zero reads it from the route file's syntax tree at route scan, without running the module. Only a number literal of seconds >= 0 (`60`, `86_400`, `3_600 as const`, `0x3c`) or `false` can be read that way, declared `const` in the route file itself (`export const revalidate = 60`, or `const revalidate = 60` exported through an export list). A reference to another constant, arithmetic, a call, a string, `true`, a negative number, `export let`/`var` or a re-export from another module is a build error naming the route.",
      fix: 'Inline the number in the route file: `export const revalidate = 3600` (`0` = never cached, `false` = cached until explicitly revalidated). To share one value across routes, put it in a routeRules glob or in `zero({ isr: { revalidate } })` instead of a constant.',
      fixCode: "// src/routes/blog/[slug].tsx\nexport const revalidate = 3600 // not TTL, not 60 * 60",
    }),
  },
  {
    // @pyreon/runtime-dom `warnPlaced` (dev only): a `TPL_PLACED` root inserted under a parent
    // of another namespace than the one it was built in (#5285).
    pattern: /A compiled <([a-z]+)>, a tag HTML shares with SVG, is inserted under a parent that takes (HTML|SVG|MathML) children, but it was already built as (HTML|SVG|MathML)/,
    diagnose: (m) => ({
      cause: `\`<${m[1]}>\` exists in HTML and in SVG, and an element cannot change its namespace. The component that returns this one was called as a function before the element had its place, so it was built as ${m[3]}, and its parent takes ${m[2]} children. The browser may not draw it or follow its link.`,
      fix: 'Use the component as JSX (`<Label />`), or call it inside the element it belongs to (`<svg>{Label()}</svg>`). Do not call it first and keep the element in a variable. If it is JSX in its place already, the element around it comes from a library that an older @pyreon/compiler compiled: build that library again with the @pyreon/compiler version of the app.',
      fixCode: `// const label = Label({ to: '/docs' })   // built here, in no element
<svg>
  <Label to="/docs" />
</svg>`,
    }),
  },
  {
    // Compiler warning `variable-read-once`: a component's `let`, or a property of
    // an object or array it makes, is read as a plain value in its JSX and changes later.
    pattern: /`([^`]+)` is read once here, so the (assignment|change) in line (\d+) does not reach the page/,
    diagnose: (m) => ({
      cause: `A component runs once, and a plain value in its JSX is taken in that run. \`${m[1]}\` is an ordinary variable, so nothing tells the page about the ${m[2]} in line ${m[3]}. Up to 0.59 the content of \`<Show>\` and other components read such a variable when it was mounted, so a value that was filled in before that did appear; from 0.60 it is the value of the line where the JSX stands, on every path (\`h()\` always worked this way).`,
      fix: `Make \`${m[1]}\` a signal, or a store when it is an object or an array: then every later value reaches the page. If the content is mounted only after the ${m[2]}, a function in the JSX is enough, because it runs at the mount.`,
      fixCode: `const ${m[1]} = signal('')\n${m[1]}.set('loaded') // where it was assigned\n\n<p>{${m[1]}()}</p>\n\n// or, for content that is mounted after the ${m[2]}\n<Show when={ready}><p>{() => ${m[1]}}</p></Show>`,
      related: 'A property of an object that is not there yet (`{user.name}` with no `user`) is read when the content is mounted.',
    }),
  },
  {
    // Compiler warning `variable-read-late`: a component's variable is read by a live
    // expression in its JSX, and has its last value by the time that is mounted.
    pattern: /`([^`]+)` is read here when this content is mounted\. The (assignment|change) in line (\d+) has run by then/,
    diagnose: (m) => ({
      cause: `An expression with a call is a binding: it runs when its content is mounted, and again when a signal in it changes. \`${m[1]}\` is an ordinary variable, and the ${m[2]} in line ${m[3]} runs before that, so in a loop or a \`.map()\` every item shows the last value. An element without a key is built where its JSX stands in such a loop and is right. One with a key, the content of a component and the props of a component wait for their mount.`,
      fix: 'Work the value out in a `const` above the JSX, one for each round, and show that.',
      fixCode:
        m[2] === 'change'
          ? `const rows = items.map((item) => {\n  ${m[1]}.total += item.price\n  const total = format(${m[1]}.total)\n\n  return <li key={item.id}>{total}</li>\n})`
          : `const rows = items.map((item) => {\n  ${m[1]}++\n  const number = ${m[1]}\n\n  return <li key={item.id}>{format(number)}</li>\n})`,
    }),
  },
  {
    // @pyreon/runtime-dom `outdated` (template.ts): compiled output that gives `_tpl` the
    // namespace flags, or `_rsCollapse*` one of them, which `_tplNs` takes now.
    pattern: /\[Pyreon\] Compiled by an older @pyreon\/compiler/,
    diagnose: () => ({
      cause:
        'A library ships JSX that an older @pyreon/compiler compiled. A template that is SVG or MathML content, or that has a link or a title for its root, is made by `_tplNs` now. The older output asks `_tpl` for it, which makes HTML only, so an icon or a chart of the library would be on the page and show nothing. The stack names the component.',
      fix: 'Build the library again with the @pyreon/compiler version of the app, and publish it. If it is not yours, look for a newer version of it. Code of the app itself is compiled with the app, so there a clean build is enough.',
      fixCode: '# In the library, with the @pyreon version of the app:\nbun update @pyreon/vite-plugin @pyreon/runtime-dom\nbun run build',
    }),
  },
  {
    // @pyreon/runtime-dom `_tpl` (dev only): parsing a template string inside
    // its `<svg>` / `<math>` wrapper moved an HTML element out (#5296 review).
    pattern: /\[Pyreon\] _tpl: an HTML element in this (SVG|MathML) template ends foreign content/,
    diagnose: (m) => ({
      cause: `A template string rooted at ${m[1] === 'SVG' ? 'an' : 'a'} ${m[1]} element contains an HTML element that ends foreign content (\`div\`, \`span\`, \`p\`, \`b\` and the rest of the HTML parser's "breakout" tags) directly under ${m[1] === 'SVG' ? 'an' : 'a'} ${m[1]} element that is not an integration point. The browser's parser closes the ${m[1]} elements there and puts the HTML element after them, so it is not part of the template and does not render. @pyreon/compiler keeps such an element on the h() path, so this comes from a template string written by hand or produced by another tool, or from an \`<annotation-xml>\` whose \`encoding\` was not in the string.`,
      fix: 'Put HTML content inside an integration point: `<foreignObject>` in SVG; `<mi>` / `<mo>` / `<mn>` / `<ms>` / `<mtext>` or `<annotation-xml encoding="text/html">` in MathML. Or build that element with JSX compiled by @pyreon/compiler, or with h().',
      fixCode: '<svg>\n  <foreignObject width="100" height="20">\n    <div>label</div>\n  </foreignObject>\n</svg>\n\n<math>\n  <mtext><b>note</b></mtext>\n</math>',
    }),
  },
  {
    // @pyreon/runtime-dom `flushCompat`: a component of a compat layer that
    // asks for a render in every render (#5249).
    pattern: /\[Pyreon\] Stopped a component after 50 renders in a row/,
    diagnose: () => ({
      cause:
        'A component of a compat layer (@pyreon/react-compat) set state every time it rendered: in its body, in a `ref` callback, or in a layout effect without a dependency list. Each render asked for the next one, so it never settled, and Pyreon stopped it. What the page shows is the last render.',
      fix: 'Set the state only when the value differs, or give the effect a dependency list. A value computed from props or other state needs no state: compute it in the body. A new object on every render is never equal to the last one; store its numbers or strings instead.',
      fixCode:
        '// In a layout effect: the same number again renders nothing.\nsetHeight(box.current.offsetHeight)\n\n// In the body: only when it differs.\nif (count !== items.length) setCount(items.length)',
    }),
  },
  {
    // The dev warning of `Async` (core/src/async.ts).
    pattern: /<Async> received an error but has no `error` prop/,
    diagnose: () => ({
      cause:
        'The source of an `<Async>` (a query, a resource) has failed, and the `<Async>` has no `error` prop, so it shows nothing. An `<ErrorBoundary>` around it does not show the error either: the source reports it in `error()` and does not throw it.',
      fix: 'Give the `<Async>` an `error` prop. To let the nearest `<ErrorBoundary>` show it, throw the error there.',
      fixCode:
        '<Async of={todos} pending={<Spinner />} error={(e) => <p>{String(e)}</p>}>\n  {(rows) => <List rows={rows()} />}\n</Async>',
    }),
  },
  {
    // The dev warning of `Switch` (core/src/show.ts).
    pattern: /\[Pyreon\] <Switch> found no <Match> that applies, and it does not look into <([^>]*)>/,
    diagnose: (m) => ({
      cause:
        `\`<Switch>\` reads the condition of each \`<Match>\` itself. It finds one that stands directly in it, in a list, in a fragment or in an expression, but not one inside \`<${m[1]}>\`. No other \`<Match>\` applied, so the \`fallback\` is shown.`,
      fix: 'Put the `<Match>` into the `<Switch>`, and the other element or component into the `<Match>`. For one `<Match>` per item, use `.map()` instead of `<For>`. If nothing in there is a `<Match>`, move it out of the `<Switch>`.',
      fixCode:
        '<Switch fallback={<p>Choose a tab.</p>}>\n  {tabs().map((tab) => (\n    <Match when={() => active() === tab.id}>{tab.text}</Match>\n  ))}\n</Switch>',
      related: 'https://pyreon.dev/docs/core#switch-match',
    }),
  },
]

/** Longer than any message of the catalog, and short enough for the patterns that read a line more than once. */
const MAX_LINE = 1000
const LONG_LINES = new RegExp(`([^\\n]{${MAX_LINE}})[^\\n]+`, 'g')

/**
 * Diagnose an error message, or a log that contains one, and return structured fix information. Only the first 1000
 * characters of a line are read: a crash of minified code prints its whole source line, and some patterns take time
 * that grows with the square of the line.
 */
export function diagnoseError(error: string): ErrorDiagnosis | null {
  const text = error.replace(LONG_LINES, '$1')
  for (const { pattern, diagnose } of ERROR_PATTERNS) {
    const match = text.match(pattern)
    if (match) {
      return diagnose(match)
    }
  }

  return null
}

/** A diagnosis as Markdown: what the MCP `diagnose` tool and `pyreon doctor diagnose` print. */
export function formatDiagnosis({ cause, fix, fixCode, related }: ErrorDiagnosis): string {
  const parts = [`**Cause:** ${cause}`, `**Fix:** ${fix}`]
  if (fixCode) parts.push(`**Code:**\n\`\`\`typescript\n${fixCode}\n\`\`\``)
  if (related) parts.push(`**Related:** ${related}`)

  return parts.join('\n\n')
}
