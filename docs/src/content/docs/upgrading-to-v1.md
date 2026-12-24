---
title: Upgrading to 1.0
description: What to change in your app from Pyreon 0.54 to 0.56, on the way to 1.0, with before-and-after code and the pyreon upgrade codemod that does it, or the step you take by hand.
---

This page takes an app from **0.54** to **0.56**, on the way to 1.0. The sections up to [Smaller behaviour changes](#smaller-behaviour-changes) cover 0.55. [Upgrading from 0.55 to 0.56](#upgrading-from-055-to-056) lists each change of 0.56 with its reason, a before-and-after example and the step to take. For the releases after that, read their posts: [0.57](/blog/pyreon-0-57), [0.58](/blog/pyreon-0-58) and [0.59](/blog/pyreon-0-59). [Upgrading from 0.59 to 0.60](#upgrading-from-059-to-060) lists the changes of 0.60. From 1.0 on, a breaking change to a Stable package ships only in a major release (see [Stability, Versioning & Direction](/docs/stability-and-direction)).

**On 0.55 and moving to 0.56?** Go straight to [Upgrading from 0.55 to 0.56](#upgrading-from-055-to-056).

Each change says which `pyreon upgrade` codemod handles it, or that it is **by hand**. A codemod only makes edits that keep behaviour the same. Changes that alter behaviour, or that a codemod cannot make safely, are by hand: the type checker or a `[Pyreon]` dev warning points at most of them.

On an older version than 0.54? The same command also runs the codemods of the releases you skip (every codemod introduced after your lowest `@pyreon/*` version), so you can upgrade in one step. Read those releases' changelogs too: the [codemod table](/docs/cli#upgrade-codemods) lists what they migrate.

## How to upgrade

1. **Check the platform floors.** Pyreon 1.0 needs Node.js 22 or later (or Bun 1.3 or later); browsers at Baseline 2024; iOS 17 and Android `minSdk` 26 for the native targets. See the [support matrix](/docs/stability-and-direction#support-matrix).
2. **Run `pyreon upgrade` from the new CLI.** The codemods ship inside `@pyreon/cli`, so run the newest CLI, not the one your project has installed:

   ```bash
   npx @pyreon/cli@latest upgrade --to 0.59.1 --exact          # dry run: the version plan and every file each codemod would change
   npx @pyreon/cli@latest upgrade --to 0.59.1 --exact --write  # apply
   npm install                                                  # or bun install / pnpm install
   ```

   From 0.60 on, the codemods bring their own TypeScript parser, so the project can be on any TypeScript version; an older CLI needs the `typescript` package in the project. `--exact` pins every `@pyreon/*` dependency to the same version, which the packages require (see [one version for every package](#one-version-for-every-package)).
3. **Work through the by-hand changes below** that apply to the packages you use. The [summary](#summary) lists them, and the [0.56 summary](#056-summary) lists those of 0.56.
4. **Typecheck, test, and run `pyreon doctor`.** In development, watch the console for `[Pyreon]` warnings: several changes below warn at the exact call site. With an AI assistant, the MCP `diagnose` tool recognises the symptoms of code written for the old `useLoaderData()` shape.

## Summary

| Change | Packages | Handled by |
| --- | --- | --- |
| [Node.js 22 and the other platform floors](#platform-floors) | all | by hand |
| [One version for every package](#one-version-for-every-package) | all | `pyreon upgrade --exact` |
| [Internal exports moved to `./internal` and `@pyreon/core/compat`](#internal-exports-moved-off-the-public-entries) | core, reactivity, runtime-dom, runtime-server, server, zero, zero-content, fundamentals, tools | codemod `internal-exports-subpath`, plus by hand for the `@internal` set |
| [`EVENT_HANDLER_ATTRS` is removed](#event_handler_attrs-is-removed) | core | by hand |
| [`useForm` has one option shape](#useform-has-one-option-shape) | form | codemod `form-use-form-fields` |
| [`toast.list()` replaces `_toasts`](#toastlist-replaces-_toasts) | toast | by hand |
| [Ambient test hooks lose the underscore](#ambient-test-hooks-lose-the-underscore) | ambient | by hand |
| [`useLoaderData()` returns an accessor](#useloaderdata-returns-an-accessor) | router, zero | by hand |
| [A query-only navigation keeps the page mounted](#a-query-only-navigation-keeps-the-page-mounted) | router | by hand |
| [`provide()` after a child was built is not visible to it](#provide-after-a-child-was-built-is-not-visible-to-it) | core, runtime-dom | by hand (dev warning) |
| [A computed resolves context where it was created](#a-computed-resolves-context-where-it-was-created) | reactivity, runtime-dom, runtime-server | by hand, rarely needed |
| [Compiled refs run after children and attributes](#compiled-refs-run-after-children-and-attributes) | compiler, runtime-dom | by hand (recompile libraries) |
| [An element that shows only signals waits for its mount](#an-element-that-shows-only-signals-waits-for-its-mount) | compiler, core, runtime-dom | by hand (recompile libraries) |
| [An error reaches the `<ErrorBoundary>` that encloses it](#an-error-reaches-the-errorboundary-that-encloses-it) | core, runtime-dom | by hand |
| [A write no longer throws the error of a reader](#a-write-no-longer-throws-the-error-of-a-reader) | reactivity, runtime-dom | by hand |
| [Server island names are validated](#server-island-names-are-validated) | server | by hand |
| [Money uses ISO 4217 digits and codes](#money-uses-iso-4217-digits-and-codes) | money | by hand |
| [Calendar business hours default to a Saturday and Sunday weekend](#calendar-business-hours-default-to-a-saturday-and-sunday-weekend) | calendar | by hand |
| [Atlas runs as a zero app](#atlas-runs-as-a-zero-app) | atlas | by hand |
| [The `pyreon` bin moved; importing `@pyreon/cli` runs nothing](#the-pyreon-bin-moved) | cli | by hand |
| [Native router stack elements carry no query](#native-router-stack-elements-carry-no-query) | native-router-swift, native-router-kotlin | by hand |
| [Android remote images use Coil 3](#android-remote-images-use-coil-3) | native-cli, create-multiplatform | by hand |
| [Smaller behaviour changes](#smaller-behaviour-changes) | validate, runtime-dom, runtime-server, core | by hand, rarely needed |

## Everyone

### Platform floors

Every published package now declares `"engines": { "node": ">=22" }`, and `@pyreon/native-router-swift` declares iOS 17 / macOS 14, like `@pyreon/native-runtime-swift` already did (its public types already required iOS 17). By hand: run on Node.js 22 or later (or Bun 1.3 or later), and raise an iOS app's deployment target to 17.0 and an Android app's `minSdk` to 26 if they are lower.

```yaml
# ios/project.yml, before
deploymentTarget:
  iOS: '16.0'
# after
deploymentTarget:
  iOS: '17.0'
```

### One version for every package

Every `@pyreon/*` package depends on the others at **exactly** its own version (`"@pyreon/core": "0.59.1"`, not `^…`), because packages share internals that change in any release. An install that mixes versions gets duplicate copies of stateful packages (core, router, styler) and fails at runtime. `pyreon upgrade --exact --write` sets every `@pyreon/*` dependency in your `package.json` to the same version; `pyreon info` reports any skew left in the installed tree.

```jsonc
// before
"@pyreon/core": "^0.54.0",
"@pyreon/router": "^0.53.0"
// after
"@pyreon/core": "0.59.1",
"@pyreon/router": "0.59.1"
```

## Core and runtime

### Internal exports moved off the public entries

Exports that were never public API left the main entries for subpaths with no semver promise: each package's `./internal` (`./internal-server` for the Node-only helpers of `@pyreon/zero` and `@pyreon/zero-content`), and `@pyreon/core/compat` for the plumbing of the compat layers. Application code should not need any of them; tests that call a reset helper change the import specifier. The compiler-emitted helpers (`_rp`, `_tpl`, `_ssr*`, …) are the compiler ABI and stay where they were.

```ts
// before
import { _resetIdCounter } from '@pyreon/core'
import { _resetHotkeys } from '@pyreon/hotkeys'
import { shallowEqualProps } from '@pyreon/core'
// after
import { _resetIdCounter } from '@pyreon/core/internal'
import { _resetHotkeys } from '@pyreon/hotkeys/internal'
import { shallowEqualProps } from '@pyreon/core/compat'
```

**Codemod `internal-exports-subpath`** rewrites static imports of every `_`-prefixed export that moved (core, reactivity, runtime-dom, runtime-server, server, zero, zero-content, primitives, solid-compat, vite-plugin, lint, store, i18n, state-tree, form, command, http, storage, document, hotkeys, toast, ambient) and of the `@pyreon/core/compat` names (`isNativeCompat`, `NATIVE_COMPAT_MARKER`, `shallowEqualProps`, `_compatProps`). `nativeCompat()` stays public on `@pyreon/core`.

**By hand:** internals without a `_` prefix moved too, and no codemod rewrites them. Import each from the package's `./internal` (or `./internal-server`) subpath:

- `@pyreon/core/internal`: `dispatchToErrorBoundary`, `propagateError`, `runWithHooks`, `setContextStackProvider`, `getContextStackLength`, `removeContextFrame`, `REACTIVE_PROP`, `isSafeImageDataUri`. (`pushContext` / `popContext` stay public.)
- `@pyreon/zero/internal`: the action plumbing (`ACTION_QUERY_PARAM`, `ENHANCED_ACTION_HEADER`, `ACTION_REDIRECT_HEADER`, `formActionSearch`, `resolveActionOptions`, `checkActionOrigin`, `readActionPayload`, `runActionHandler`), `toRfc822`, `matchLocale`, `validateLocale`, `islandsOnlyNavigation`, `buildHydrationReport`. `@pyreon/zero/internal-server`: the image, font, favicon, OG-image, SEO, cache-glob and API-route helpers the build uses. `LocaleCtx` is removed from `@pyreon/zero/i18n-routing` (nothing provided or read it).
- `@pyreon/zero-content/internal` and `/internal-server`: the registry, search, breadcrumb, blog-frontmatter and plugin helpers, `joinUrl` among them.
- `@pyreon/lint/internal`: `formatRuleList`, `parseRuleOptionsOverride`, `formatInitResult`, `parsePresetList`, `lintSlice`. `@pyreon/storybook/internal`: `previewPathFor`. `@pyreon/styler/internal`: `setStyleExtraction`. `@pyreon/ui-core/internal`: `getThemeEngine`, `setThemeEngine`. `@pyreon/validate/internal`: `installServerCheck`, `getServerCheck` (`uninstallServerCheck` stays on `@pyreon/validate/server`). `@pyreon/vite-plugin/internal`: the LPIH helpers, `isPyreonPackageFile`, `plainMarkerLocalNames`.

The full list, name by name, is in each package's changelog for this release. The type checker reports every import that no longer resolves.

### `EVENT_HANDLER_ATTRS` is removed

`@pyreon/core` no longer exports the list of event-handler names. Whether an attribute name is an event handler follows from its form (`on` and letters), so ask the function:

```ts
// before
EVENT_HANDLER_ATTRS.has(name.toLowerCase())
// after
isEventHandlerAttr(name)
```

### `provide()` after a child was built is not visible to it

A component becomes its children's context owner on its first `provide()`. A `provide()` that runs after the component already built a child (late in the setup body, in `onMount`, in an effect) is no longer visible to that child; before, the child could see it by accident of the owner chain. By hand; development builds warn at the late call.

```tsx
// before: worked by accident
function Panel() {
  const body = <Toolbar />
  provide(ThemeContext, theme)
  return body
}
// after: provide before building children
function Panel() {
  provide(ThemeContext, theme)
  return <Toolbar />
}
```

### A computed resolves context where it was created

`useContext()` inside a `computed()`, and everything that reads context when it is called (`formatNumber()`, `locale()`), now resolves at the place where the computed was created, as in an `effect()`. The server render does the same. Before, it resolved wherever the computed happened to be read. By hand: a computed created **above** a provider, or before the `provide()` call of its own component, no longer sees that provider.

```tsx
// before: `price` used the provider on the first read, and the default after the next change
function App() {
  const price = computed(() => formatNumber(1234.5))
  return <GermanLocale>{() => price()}</GermanLocale>
}
// after: a plain function resolves where it is called; or create the computed below the provider
function App() {
  const price = () => formatNumber(1234.5)
  return <GermanLocale>{() => price()}</GermanLocale>
}
```

A computed created outside any component, one created after an `await` in an async component, and one that outlives the page that created it (a store's) resolve where they are read.

### Compiled refs run after children and attributes

A compiled `ref` (written on the element or carried in a spread) now runs after its element's children and attributes are in place, as an `h()` ref always did. A child's ref fires before its parent's, and in a compiled template every ref fires once the whole template is built. A ref that read its element used to see template placeholders and attributes not yet computed; it now sees the mounted content. Most code needs no change, and code that worked around the old order can drop the workaround. Layout reads still belong in `onMount`.

```tsx
// before: deferred to see the real children
<ul ref={(el) => queueMicrotask(() => setCount(el.children.length))}>{rows}</ul>
// after
<ul ref={(el) => setCount(el.children.length)}>{rows}</ul>
```

By hand, for library authors: **recompile** a library that ships compiled Pyreon output. Output from the new compiler needs the new `@pyreon/runtime-dom`; old output keeps the old ref order on the new runtime. Both are in the same version group, so matching versions (see above) keep them aligned.

### An element that shows only signals waits for its mount

Compiled JSX that is a value (a `const`, a prop, a condition) is built where it stands, as before. New is that it waits for its mount when it shows only what is known: fixed text, an element, a component, and signals that the same file makes with `signal()`, like `<b>{count()}</b>`. Such an element follows its signals after it was hidden and shown again, leaves nothing behind when it is never shown, and is two elements when it is used twice. [When an Element Is Built](/docs/compiler#when-an-element-is-built) has the whole rule.

By hand:

- **A ref on such an element** is set at the mount.

  ```tsx
  const box = <div ref={ref}>Total</div>
  ref.current // before: the element; after: null until `box` is on the page
  ```

  A component inside such an element runs at the mount as well. With server rendering both were so after a reload already.

- **A row with a `key` and the content of a component** are built at the mount, before and after. A call in a row that counts, like `{format(sum.total)}`, sees the last value there. Work the value out above the JSX, which is right everywhere:

  ```tsx
  const rows = items.map((item) => {
    sum.total += item.price
    const total = format(sum.total)

    return <li key={item.id}>{total}</li>
  })
  ```

  The compiler warns about it (`variable-read-late`), now also for an object, an array, a `Map` and a `Set` of the component, and in braces that become a function.

- **A built-in method** of a string or an array that the file made, like `{path.join('/')}`, is a plain value and shows the one of its line.

- **A hook called inside JSX** can run after the setup, in the content of a component for example. Call it above the JSX.

  ```tsx
  const link = <a href={useHref()}>Home</a> // in `<Show>` or a fragment: outside the setup
  const href = useHref() // in the setup
  const link = <a href={href}>Home</a>
  ```

  What a component returns is still built in its setup, also when it was a variable first (`return link`).

- **An id made in the JSX of a component's child** can differ between the server and the browser. In `<Card><label {...idProps()}>Name</label></Card>`, where `idProps()` calls `createUniqueId()`, the server makes the id where the JSX stands and the browser when the label is mounted, after the ids of `Card`. Make ids in the component's setup.

  ```tsx
  const name = idProps() // in the setup: the same id on both sides
  return <Card><label {...name}>Name</label></Card>
  ```

- **A plain part next to a signal in one text** keeps its value in an element that is a `const`, a prop or a row without a `key`. Before, it was read again whenever the signal beside it changed. That was an accident: `{state.count}` alone never followed the store. Write an accessor, as [everywhere in JSX](/docs/reactivity#reading-a-store-in-jsx).

  ```tsx
  const el = <p>{state.count} {name()}</p> // the `state.count` of this line
  const el = <p>{() => state.count} {name()}</p> // live
  ```

- **A library compiled with 0.59 or older** has to be built again: its output can import `_lc`, which `@pyreon/core` no longer exports. The error names the library's file, for example:

  ```text
  # vite build
  [MISSING_EXPORT] "_lc" is not exported by "node_modules/@pyreon/core/lib/index.js".
     ╭─[ node_modules/some-library/lib/index.js:1:10 ]

  # Node.js and the browser
  SyntaxError: The requested module '@pyreon/core' does not provide an export named '_lc'
  ```

  Update the library to a version built with the new compiler, or rebuild it if it is yours. Until there is one, stay on 0.59 for all `@pyreon/*` packages.

### An effect that writes what it has read runs again after its first run

The effect runs again after its first run, not in the middle of it. So the code after the write still sees what this run has read, and the cleanup of the first run comes before the second run. Later runs always worked this way.

```tsx
const step = signal(0)
effect(() => {
  const now = step()
  if (now === 0) step.set(1)
  log(now)
})
// before: 1, 0; after: 0, 1
```

### An error reaches the `<ErrorBoundary>` that encloses it

`<ErrorBoundary>` now catches errors from the subtree it encloses, found through the component tree. Before, an error went to the boundary mounted **last**, so a component that threw next to a mounted boundary rendered that sibling's fallback, and an async component's rejection went to whichever boundary mounted last. An error thrown while a boundary shows its fallback (including a `fallback` that rethrows) goes to the next boundary out. By hand: if a component relied on a sibling's boundary, wrap it in its own.

```tsx
// before: an error in <Feed> rendered the Sidebar boundary's fallback
<ErrorBoundary fallback={SidebarError}><Sidebar /></ErrorBoundary>
<Feed />
// after: give <Feed> its own boundary (or one around both)
<ErrorBoundary fallback={SidebarError}><Sidebar /></ErrorBoundary>
<ErrorBoundary fallback={FeedError}><Feed /></ErrorBoundary>
```

A part of the page that throws, or calls `notFound()`, while the page is hydrated now shows the fallback of its boundary, as on a fresh mount. Before, the server's content stayed, and what stood behind the part no longer followed its signals. An error in a row of a `<For>`, in a row of a `.map()` that has a key or stands directly in a component, or in an element that also holds a component, still does not reach the boundary.

In stream mode, a `notFound()` inside a `<Suspense>`, with the `<NotFoundBoundary>` around it, answers 200: the server sends the fallback of the `<Suspense>`, and the not-found page appears in the browser. A component that calls `notFound()` there already did that. New is that it goes for one directly in an element too, `<Suspense fallback={…}><p>{() => notFound()}</p></Suspense>`. For a 404, call `notFound()` in the route's loader. The fallback of an `<ErrorBoundary>` around a `<Suspense>` appears in the browser in the same way.

An error with no enclosing boundary is printed and reported to `registerErrorHandler`. A `<Defer>` chunk that fails to load now goes to the enclosing boundary as well, and the boundary's `reset()` retries it.

### A write no longer throws the error of a reader

`count.set(1)` threw when a binding of the page or a `subscribe()` listener that reads `count` failed. Now that error goes to the error handler, as an error in an `effect()` always did, and the write returns. By hand: move what a `catch` around a write did into the handler.

```ts
// before
try {
  count.set(1)
} catch (err) {
  report(err) // a listener or a binding failed
}
// after: once, where the app starts
setErrorHandler(report)
```

A test that expects the throw collects the errors instead:

```ts
const errors: unknown[] = []
setErrorHandler((err) => errors.push(err))

count.set(1)

expect(errors).toHaveLength(1)
```

A test that says `expect(() => count.set(1)).not.toThrow()` now passes also when a binding fails. Look at the collected errors there as well.

The code inside a `batch()` still throws at its caller, and a component that fails while it is built still fails in its mount.

In a browser, the error of a reader is reported like any uncaught error when no `setErrorHandler()` takes it, so monitoring that listens on `window` sees it. An error in an `effect()` was only printed before: after the upgrade your monitoring can list errors that were always there. With `setErrorHandler()` the handler gets them all, and nothing is reported to `window`. An app that passes errors to its monitoring with `registerErrorHandler()` and also lets the monitoring listen on `window` hears of such an error on both ways, with the same error object; `setErrorHandler(() => {})` leaves only the first. A `redirect()` or `notFound()` that nothing takes is printed and never reported.

## Router and data loading

### `useLoaderData()` returns an accessor

`useLoaderData()` returns `() => T`, like `useRoute()` and `useMiddlewareData()`, so data that changes under the same route (`revalidate()`, `staleWhileRevalidate`, a server loader) arrives in place without remounting the page. By hand: call the accessor where the value is used.

```tsx
// before
const data = useLoaderData<Post>()
return <h1>{data.title}</h1>
// after
const data = useLoaderData<Post>()
return <h1>{data().title}</h1>
```

A destructure (`const { title } = useLoaderData()`) or a read of `data()` into a body `const` no longer follows the data. Read it in JSX (`{data().title}`), `<For each={() => data().items}>`, `<Show when={() => data().post}>`, `useHead(() => ({ title: data().title }))`, or an `effect` / `computed`. An early `if (!data) return …` in the body becomes a returned accessor: `return () => (data() ? <Page /> : null)`. On the native targets the accessor lowers to the same Swift and Kotlin reads; a destructure is no longer lowered and warns.

### A query-only navigation keeps the page mounted

A navigation that changes only the query or the hash no longer remounts the route component, on `push`, `replace`, Back/Forward, nested layouts and tab stacks. The page's `params`, `query` and `meta` props are live instead. It still remounts when its params or its loader key change. By hand: code that read the query **once** in the body stops updating; read it reactively.

```tsx
// before: re-ran on every ?page= change because the page remounted
function Results(props: { query: { page?: string } }) {
  onMount(() => { load(Number(props.query.page ?? 1)) })
  return <List />
}
// after
function Results(props: { query: { page?: string } }) {
  effect(() => { load(Number(props.query.page ?? 1)) })
  return <List />
}
```

Alternatively, give a query-dependent route a `loaderKey` that includes the query, which remounts the page per key. A `replace()` that changes only the query now defaults to `{ scroll: false, viewTransition: false }`; pass `{ scroll: true }` to keep the old scroll-to-top. `useSearchParams` setters and `@pyreon/url-state` writes pass both as `false`.

### Server island names are validated

One name rule now applies to `serverIsland()` registration, the browser and zero's fragment endpoint: no `/`, `\` or `%` (or a full-width look-alike), no control or format characters (C0, DEL, C1, U+2028, U+2029, bidi overrides, zero-width characters), not empty and not only dots. A name that breaks it throws a `[Pyreon]` error at `serverIsland()`. By hand: rename the island.

```ts
// before
const Weekly = serverIsland(() => import('./Weekly'), { name: 'reports/weekly' })
// after
const Weekly = serverIsland(() => import('./Weekly'), { name: 'reports-weekly' })
```

## Fundamentals

### `useForm` has one option shape

`useForm({ initialValues, validators, onSubmit, … })` is the one shape. The `fields` shape, `useForm({ fields: [field('email', '', validate), …] })`, is removed together with `field()` and the `FieldDefinition`, `InferFieldValues` and `UseFormFieldsOptions` types. `useField`, `<Form>`, `<FormProvider>` and context-based reads are unchanged.

```ts
// before
import { field, useForm } from '@pyreon/form'
const email = field('email', '', required)
const form = useForm({ fields: [email, field('age', 0)], onSubmit })
// after
import { useForm } from '@pyreon/form'
const form = useForm({ initialValues: { email: '', age: 0 }, validators: { email: required }, onSubmit })
```

**Codemod `form-use-form-fields`** makes this rewrite when every field is an inline `field(…)` call or a `const x = field(…)` in the same file with a string-literal name; explicit type arguments become an `as` cast so the inferred types do not change. Definitions imported from another module, computed names and spreads are left for the type checker to report. `_resetDevtools` moved from `@pyreon/form/devtools` to `@pyreon/form/internal` (codemod `internal-exports-subpath`).

### `toast.list()` replaces `_toasts`

`_toasts` and `_reset` moved to `@pyreon/toast/internal`. App code that read the queue uses the new public `toast.list()`, a reactive, read-only view of the live toasts, oldest first. By hand (the codemod moves `_reset` but not `_toasts`, so the type checker points at each use).

```ts
// before
import { _toasts } from '@pyreon/toast'
const count = () => _toasts().length
// after
import { toast } from '@pyreon/toast'
const count = () => toast.list().length
```

In tests, use `clearToasts`, `getToasts`, `expectToast` and `findToast` from `@pyreon/testing/toast`.

### Ambient test hooks lose the underscore

`@pyreon/ambient/testing` stays the supported test kit; its two documented hooks are renamed with no alias. By hand.

```ts
// before
import { _resetClockState, _resetLocaleState } from '@pyreon/ambient/testing'
// after
import { resetClockState, resetLocaleState } from '@pyreon/ambient/testing'
```

`_fireAll` and `_tickerStats` moved to `@pyreon/ambient/internal` (codemod `internal-exports-subpath`).

### Money uses ISO 4217 digits and codes

`@pyreon/money` (Experimental) now ships ISO 4217 list one (178 codes) with ISO 4217 minor units, the same on every engine. Both used to come from `Intl`, which differs between V8 and JavaScriptCore. By hand:

- On V8 (Node, Chrome), `currencyDigits('HUF')` is now 2 (was 0) and `IQD` is 3 (was 0). A stored HUF amount such as `"100"` must become `"100.00"`.
- Codes withdrawn from ISO 4217 (`BGN`, `HRK`, `ANG`, `CUC`, `SLL`, `ZWL` and others) are rejected: `isMoney` fails and `money()` throws. To keep reading old records, register the code at startup, in a module both the server and client entries import:

```ts
// before: accepted on JavaScriptCore, rejected on V8
money('10.00', 'BGN')
// after
defineCurrency('BGN', { digits: 2 }) // once, at startup
money('10.00', 'BGN')
```

`_currencyStats()` no longer reports `remembered`.

### Calendar business hours default to a Saturday and Sunday weekend

`businessHours` in `@pyreon/calendar` (Experimental) is now read through `@pyreon/schedule`, so the shading and `constrainTo: 'businessHours'` agree with `isOpen`. A `BusinessCalendar` without `weekend` now closes Saturday and Sunday (it used to have no weekend). A holiday no longer cuts off the previous night's overnight window, and `specialHours` is honoured. A malformed value is now validated and reports schedule's `[Pyreon]` error instead of being read leniently. By hand: to keep every day open, say so.

```ts
// before: no weekend
businessHours: { hours }
// after: the same calendar
businessHours: { hours, weekend: [] }
```

A bare `WorkingHours` (without the `BusinessCalendar` wrapper) still opens every weekday it lists.

## Tools

### Atlas runs as a zero app

`atlas dev` and `atlas build` (Experimental) now run the workbench as a `@pyreon/zero` app. By hand:

- Install zero next to Vite and the plugin (all optional peers; `atlas scan` needs none): `bun add -d vite @pyreon/vite-plugin @pyreon/zero`.
- `atlas build --base` must be absolute (`/` or `/my-repo/`); a relative base is refused.
- The `__ATLAS_ROUTES__` global is gone: a host that wants path URLs passes the new `route` prop to `<Workbench>`.
- `@pyreon/atlas/dev` no longer exports `devHtml` or `ENTRY_ID`; it exports `SHELL_ID`.
- Atlas no longer accepts a `pyreon` named export from `@pyreon/vite-plugin` as an alias for its default export (the package never had one): import the default.

```bash
# before
atlas build --base ./
# after
atlas build --base /my-repo/
```

### The `pyreon` bin moved

The `pyreon` command is now `bin/pyreon.js` in `@pyreon/cli`, and importing `@pyreon/cli` as a library no longer runs the CLI (it used to, which made `zero doctor` print two reports). `pyreon …` in a project that installs `@pyreon/cli`, `npx @pyreon/cli …` and package scripts are unaffected. By hand, only if you invoked the package's library entry directly:

```bash
# before
node node_modules/@pyreon/cli/lib/index.js doctor
# after
npx @pyreon/cli doctor
```

Every CLI now exits only after piped output has flushed, so `pyreon doctor --ci --json | jq` receives the whole report.

## Native targets

### Native router stack elements carry no query

In `@pyreon/native-router-swift` and `@pyreon/native-router-kotlin` (Experimental), each `router.path` and `tabPaths` element is now the route **without** its query or fragment (`/search`, not `/search?q=cat`), so a query-only change no longer rebuilds the screen. Loader data is keyed by the route without the query. By hand:

```swift
// before
let current = router.path.last // "/search?q=cat"
let data = router.loaderData[fullUrl]
// after
let current = router.currentPath // "/search?q=cat" (routePath gives "/search")
let data = router.loaderData[PyreonRouter.loaderKey(fullUrl)]
```

On Kotlin, read `router.currentPath`, `router.query` or `tabTop(name)` the same way.

### Android remote images use Coil 3

A remote `<Image src="http…">` now emits Coil 3's `AsyncImage`. By hand, in an existing scaffolded app's `android/app/build.gradle.kts`:

```kotlin
// before
implementation("io.coil-kt:coil-compose:2.7.0")
// after
implementation("io.coil-kt.coil3:coil-compose:3.6.3")
implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
```

The network artifact is required: without it, Coil 3 has no HTTP fetcher and an http(s) image renders nothing.

### Android `<WebView>` and androidx.webkit

The Android `<WebView>` host defines `window.pyreonPostMessage` at document start through androidx.webkit. Nothing breaks and nothing is required: for an app whose source uses `<WebView>`, `pyreon-native wire` adds the artifact and an R8 keep rule through `pyreon-native.dependencies` and `pyreon-native-rules.pro`. An app module created by create-multiplatform 0.54 or earlier does not read those files; `wire` then leaves the document-start sources out, prints a warning and the app keeps the late bridge (announced with `pyreonready`). To get the document-start bridge there, add to `android/app/build.gradle.kts` and run `wire` again:

```kotlin
// in dependencies { }
implementation("androidx.webkit:webkit:1.18.0")
// in the release build type
proguardFile("pyreon-native-rules.pro")
```

androidx.webkit 1.18 needs compileSdk 33 and minSdk 24; every create-multiplatform app uses compileSdk 35 or higher and minSdk 26.

A hosted page that waited for the bridge by polling can wait for the `pyreonready` window event instead (see the WebView section of the multiplatform guide).

## Smaller behaviour changes

These need action only if your code depends on the old behaviour:

- **`@pyreon/validate` `email()`** accepts internationalised domains (`jan@müller.de`, punycode TLDs such as `xn--p1ai`) at every precision, and `rfc5322` refuses a domain label longer than 63 characters.
- **Server HTML** has a name that is in no standard in lower case, as the browser does: `dataTestId` is `datatestid`, not `data-test-id`. Write data attributes with their dashes.
- **`pyreon check` and `pyreon-lint`** end with exit code 1 when a path you pass does not exist. They passed before, so a CI job with a mistyped or removed path turns red: correct the path, or remove it from the command. A list from `git diff --name-only` also contains deleted files. Leave them out with `--diff-filter=d`, and add `--relative` in a subfolder of the repository: `pyreon check $(git diff --name-only --diff-filter=d --relative main)`.
- **`pyreon-lint` and `pyreon doctor`** read `src/lib/`, which they skipped before, so they may report code there that runs only on the server, for example `pyreon/no-secret-in-shared-module` in a `src/lib/db.ts` that reads `process.env.DATABASE_URL`. Mark such a file: name it `db.server.ts`, or put it into a `server/` folder.
- **Hydration** recovers from a server/client mismatch without leaving its range. A value that renders nothing (`null`, `false`, `''`) over server content now removes that content and reports the mismatch in development.
- **`PortalSymbol`** (from 0.60, not 0.55): `import { PortalSymbol } from '@pyreon/core'` now fails, because the export is gone. Use `<Portal>`, or `Portal({ target, children })` where there is no JSX.
- **`@pyreon/auth`** (Experimental) first appeared on npm as 0.54.0, published by hand; from 0.55 it is published by CI with provenance. Nothing changes for an app already on 0.54.0.

For everything else, including fixes and new features, read the package changelogs (or ask the MCP `get_changelog` tool for the range you are crossing).

## Upgrading from 0.55 to 0.56

0.56 has no codemods: no change in it can be made by rewriting code mechanically, so every step below is by hand. Most apps need none or one of them. Upgrade the versions together, then read the rows of the summary for the packages you use:

```bash
npx @pyreon/cli@latest upgrade --to 0.56.0 --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to 0.56.0 --exact --write  # apply
npm install                                                  # or bun install / pnpm install
```

### 0.56 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [A `QueryClient` is request-scoped on the server](#a-queryclient-is-request-scoped-on-the-server) | query | custom servers that prefetch or `dehydrate` outside the render; apps whose API routes, actions or middleware use the module client |
| [Server-only code leaves browser bundles: the `pyreon-server` condition](#server-only-code-leaves-browser-bundles-the-pyreon-server-condition) | query, vite-plugin | builds of server code that resolve browser conditions without `@pyreon/vite-plugin` |
| [`vite` is a peer dependency of Zero](#vite-is-a-peer-dependency-of-zero) | zero, zero-cli, zero-content, atlas, loom | apps that did not declare `vite` themselves |
| [Google Fonts no longer fall back to the CDN](#google-fonts-no-longer-fall-back-to-the-cdn) | zero | builds without network access to Google Fonts |
| [Secure storage stays on the device](#secure-storage-stays-on-the-device) | hooks, storage, auth, create-multiplatform | iOS apps whose users expect to stay signed in after moving to a new phone; apps that keep an encryption key in secure storage |
| [OpenID Connect requires an ID token; every IdP request has a deadline](#openid-connect-requires-an-id-token-every-idp-request-has-a-deadline) | auth | apps whose provider registration is plain OAuth 2.0 while `scope` asks for `openid` |
| [The server detects the locale with `matchLocale`](#the-server-detects-the-locale-with-matchlocale) | zero, i18n | apps that configure several variants of one language |
| [`useHead` attributes reach the served HTML; `class` merges](#usehead-attributes-reach-the-served-html-class-merges) | head, server, zero | apps that relied on `htmlAttrs.class` replacing the template's class |
| [Streaming SSR writes `useHead()` into `<head>`](#streaming-ssr-writes-usehead-into-head) | server, runtime-server, head | stream-mode apps (register SEO tags before the first await) |
| [`loggerMiddleware` logs the final response](#loggermiddleware-logs-the-final-response) | zero, server | custom `format`s that parse the default line; a logger called by hand |
| [`compressionMiddleware` compresses; the node runner follows disconnects](#compressionmiddleware-compresses-the-node-runner-follows-disconnects) | zero | apps that enabled the middleware; handlers that pass `request.signal` upstream |
| [A broken `content.config.ts` fails the build](#a-broken-contentconfigts-fails-the-build) | zero-content | sites whose content config did not load |
| [A timeout is a `TimeoutError`, also inside middleware](#a-timeout-is-a-timeouterror-also-inside-middleware) | http, upload | custom http middleware that branches on abort errors |
| [Command palette words, errors and retry](#command-palette-words-errors-and-retry) | command | custom palette layouts; code that wrote to `palette.messages` |
| [Kotlin enums carry their string](#kotlin-enums-carry-their-string) | native-compiler, native-cli, native-runtime-kotlin | Android files compiled without the `pyreon-native build` header |
| [Kotlin field names from OpenAPI keep their original key](#kotlin-field-names-from-openapi-keep-their-original-key) | lathe, validation, validate, native-compiler | Android apps that stored such models on the device |
| [Native builds resolve imports across files](#native-builds-resolve-imports-across-files) | native-compiler, native-cli | none; new warnings name code that never compiled |
| [Scaffolded multiplatform apps](#scaffolded-multiplatform-apps) | create-multiplatform, native-cli | apps scaffolded with 0.55 or earlier (optional) |
| [Fixes that change output without an upgrade step](#fixes-that-change-output-without-an-upgrade-step) | compiler, format, time, native-compiler, hooks, primitives, sized-map | none |

### Security and privacy in 0.56

#### A `QueryClient` is request-scoped on the server

**Why.** A server evaluates a module once for every visitor. A `QueryClient` created at module scope, which the `create-zero` scaffold and the docs both showed, was therefore one cache for everyone: a `['me']` query fetched for one visitor rendered for the next, `dehydrate(client)` shipped every visitor's queries in each page, and ISR could cache a page holding another user's data. The [query docs](/docs/query#one-client-per-request-on-the-server) list every way out.

**What changed.** While a server request is active, every method of a `QueryClient` from `@pyreon/query` runs on that request's own client, which starts empty and is dropped when the request ends. A request is its render, its route loaders and everything they await. **An app rendered by Zero, `createServer` or `createHandler` needs no change**: its module-level client stops sharing data in renders and loaders by upgrading.

**A custom server** that prefetches or dehydrates outside the render now renders the loading state and ships an empty state, because what code outside a request writes is never rendered by a request, and `dehydrate` from `@pyreon/query` returns an empty state there (dev mode warns in both cases). Put the prefetch, the render and `dehydrate` in one `runWithRequestContext`:

```tsx
// before (0.55): TanStack's recipe; worked, and shared one cache between every visitor
await client.prefetchQuery({ queryKey: ['me'], queryFn: () => fetchMe(req) })
const html = await renderToString(<QueryClientProvider client={client}><App /></QueryClientProvider>)
return page(html, dehydrate(client))

// after: the prefetch, the render and dehydrate share this request's client
import { runWithRequestContext } from '@pyreon/runtime-server'

const { html, state } = await runWithRequestContext(async () => {
  await client.prefetchQuery({ queryKey: ['me'], queryFn: () => fetchMe(req) })
  const html = await renderToString(<QueryClientProvider client={client}><App /></QueryClientProvider>)
  return { html, state: dehydrate(client) }
})
return page(html, state)
```

By hand, check three more things:

- **Import `QueryClient`, `QueryCache`, `MutationCache` and `dehydrate` from `@pyreon/query`**, not `@tanstack/query-core`: TanStack's own classes and `dehydrate` are not request-scoped.
- **API routes, server actions and middleware** run outside the request in 0.56. A module-level client there is still one cache for every caller. Create a client per call (`new QueryClient()`), or wrap the code in `runWithRequestContext` (example in [Server rendering and per-visitor data](/docs/ssr#server-rendering-and-per-visitor-data)).
- **Public data every request may read** (site configuration, navigation) now has to be shared on purpose: memoise the value at module scope, or keep it in a second client created with `shareAcrossRequests: true`. A startup prefetch into your normal client no longer reaches pages. See [public data for every request](/docs/query#public-data-for-every-request).

#### Server-only code leaves browser bundles: the `pyreon-server` condition

**Why.** The request scoping above is server-only code, so `@pyreon/query` now has two builds of the same exports: the default entry installs the request scoping, and the `browser` export condition resolves a build without it. Node, Bun, Deno, Vite SSR and Vitest through `@pyreon/vite-plugin`, and Cloudflare / Vercel Edge / Netlify Edge (`workerd`, `worker`, `edge-light`, `deno`) get the default entry. To mark server code that is bundled with browser conditions, Pyreon introduces its own condition, `pyreon-server`, listed before `browser`.

**What can break.** A server bundle that resolved the browser build would run without isolation, so it fails loudly instead: once a process has loaded both the browser build and `@pyreon/runtime-server`, every `QueryClient` method, hook and `dehydrate` throws `[Pyreon] @pyreon/query's browser build is running on a server`. Pyreon's own tooling sets the condition (Zero, `@pyreon/vite-plugin` for SSR and under Vitest). **By hand**, add it where you bundle or resolve server code with browser conditions yourself:

```ts
// esbuild, a Worker or server bundle built with platform: 'browser'
import { build } from 'esbuild'

// before
await build({ entryPoints: ['src/worker.ts'], bundle: true, platform: 'browser' })
// after
await build({ entryPoints: ['src/worker.ts'], bundle: true, platform: 'browser', conditions: ['pyreon-server'] })
```

| Tool | Add |
| --- | --- |
| Rollup with `@rollup/plugin-node-resolve` `browser: true` | `exportConditions: ['pyreon-server']` |
| webpack, browser or webworker target for server code | `resolve.conditionNames: ['pyreon-server', '...']` |
| `Bun.build({ target: 'browser' })` for a Worker | `conditions: ['pyreon-server']`, or `target: 'bun'` |
| Vite `ssr.target: 'webworker'` without `@pyreon/vite-plugin` | `ssr.resolve.conditions: ['pyreon-server', 'module', 'browser', 'development\|production']` |
| Jest with `testEnvironment: 'jsdom'` whose suite loads `@pyreon/runtime-server` | `testEnvironmentOptions: { customExportConditions: ['pyreon-server', 'browser'] }` |

`diagnoseError` from `@pyreon/compiler` (and `pyreon doctor diagnose`, the MCP `diagnose` tool) recognises the error and prints the same table.

**`@pyreon/vite-plugin` client builds now resolve like plain Vite.** The plugin used to set the client's `resolve.conditions` to `['bun']`, which replaced Vite's defaults (`module`, `browser`, `development|production`), so a client bundle took every dependency's server build. Client bundles now get each dependency's `browser` build, its `development` build in dev and its `production` build in a build. No action is needed unless a dependency's browser build behaves differently from the build you tested against; check a dependency that ships separate browser and node builds once after upgrading.

#### `vite` is a peer dependency of Zero

**Why.** `@pyreon/zero`, `@pyreon/zero-cli` and `@pyreon/zero-content` depended on `vite` directly. An app whose own `vite` resolved to another version got a second copy under `node_modules/@pyreon/zero/node_modules/vite`, and `zero build` failed in the SSR step with `Cannot redefine property: filter`. As a peer dependency (`^8.3.8`) there is one Vite, the app's.

**By hand:** declare `vite` if the app relied on Zero installing it. Apps made with `create-zero` already declare it. A dev dependency is enough: nothing Zero loads at runtime imports Vite, so a server installed with `--production` starts without it.

```jsonc
// package.json, before: no vite (Zero brought its own)
"devDependencies": { "@pyreon/vite-plugin": "0.55.0" }
// after
"devDependencies": { "@pyreon/vite-plugin": "0.56.0", "vite": "^8.3.8" }
```

`@pyreon/atlas` and `@pyreon/loom` declare the same range for their optional `vite` peer (it was `>=6`). `atlas dev`, `atlas build` and `loom build` run a Zero app, so Vite 6 or 7 never worked there; the range now says so at install time. `atlas scan` and `loom scan` still need no Vite.

#### Google Fonts no longer fall back to the CDN

**Why.** When a production build could not download the fonts it self-hosts, `zero({ font: { google } })` warned and linked `fonts.googleapis.com` instead. That HTML sends every visitor's IP address to Google (a German court ruled in 2022 that doing so without consent breaches the GDPR), is blocked by a Content-Security-Policy that does not list Google's hosts, and shifts layout when the font swaps. `font.onFetchError` now defaults to `'error'`: the build fails with a `[Pyreon]` error that names the fixes. The download is retried before it fails, and an empty or non-CSS answer counts as a failure.

**By hand,** only for builds that run without reliable access to Google Fonts (offline, air-gapped, flaky CI). Pick one:

```ts
// 1. Cache the downloads between CI runs: point PYREON_FONT_CACHE_DIR at a cached directory.
// 2. Vendor the files: .woff2 in public/fonts/, declared as local fonts.
zero({ font: { local: [{ family: 'Inter', src: '/fonts/inter-400.woff2', weight: 400 }] } })
// 3. Accept the CDN explicitly (the 0.55 behaviour):
zero({ font: { google: ['Inter:wght@400;700'], onFetchError: 'fallback' } })
// or PYREON_FONT_FETCH_ERROR=fallback in the build environment
```

`zero dev` is unchanged: it never downloads and links the CDN. Details: [Images and fonts](/docs/images-and-fonts).

#### Secure storage stays on the device

**Why.** On iOS, `useSecureStorage` (and the `@pyreon/auth` native session store) wrote every Keychain item with `kSecAttrAccessibleAfterFirstUnlock`. An encrypted backup or a device-to-device transfer therefore copied session and refresh tokens to another phone. New writes use `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`: still readable while the device is locked after the first unlock (background refresh and push handlers keep working), never restored onto another device and never synced to iCloud Keychain. Items written by 0.55 are re-protected in place the next time they are read or written; nothing is deleted to change the class.

**What users notice.** After restoring a backup onto a new iPhone, or transferring to one, they sign in again there. Android always kept secrets on the device (the Keystore key is never backed up); the web ignores the option.

**By hand, decide per secret.** Tokens: keep the new default. To keep the 0.55 behaviour:

```ts
// before (0.55): moved with an encrypted backup
const secrets = useSecureStorage()
const auth = useOidc({ issuer, clientId, redirectUri })

// after, only where you want that behaviour back
const secrets = useSecureStorage({ accessibility: 'afterFirstUnlock' })
const auth = useOidc({ issuer, clientId, redirectUri, sessionAccessibility: 'afterFirstUnlock' })
```

**An encryption key for data that is backed up** (an encrypted database, end-to-end encryption keys) is the case to check now: with the new default, a restore brings the data back without the key, and the data is unreadable forever. Either store that key with `accessibility: 'afterFirstUnlock'` so it travels with the backup, or exclude the encrypted data from the backup too. The value must be a string literal for the native compiler to read it.

**Android apps scaffolded with 0.55 or earlier:** new apps exclude the encrypted secrets file (`pyreon_secure.xml`) from backup and device transfer. Add the same two resource files and manifest attributes to an existing app: [Secret storage stays on the device](/docs/multiplatform#secret-storage-stays-on-the-device). Reference: [`useSecureStorage`](/docs/hooks#usesecurestorage).

#### OpenID Connect requires an ID token; every IdP request has a deadline

**Why.** When `scope` includes `openid`, the ID token is the only verified statement of who signed in, and it carries the `nonce` that binds the response to this sign-in. A token response without one used to report `signedIn` with no verified identity and the nonce check skipped. Now, when `scope` includes `openid` (the default and every preset) and the provider publishes signing keys, such a response fails the sign-in with `AuthError` code `missing_id_token` (OIDC Core §3.1.3.3) and the issued tokens are revoked. Discovery also refuses a document without `jwks_uri` (`no_jwks`), because OpenID Connect Discovery requires it.

**By hand,** only if a provider you configured now fails with `missing_id_token` or `no_jwks`: the client is registered for plain OAuth 2.0 there. Fix the registration at the provider, or configure it as plain OAuth 2.0 on purpose:

```ts
// before: discovery, openid scope, provider registration without ID tokens
createAuth({ issuer: 'https://idp.example.com', client, flows, redirect })
// after: explicit OAuth 2.0 metadata (no jwks_uri), so no ID token is expected
import { oauth2 } from '@pyreon/auth'

createAuth({
  metadata: oauth2('https://idp.example.com', 'https://idp.example.com/authorize', 'https://idp.example.com/token'),
  client,
  flows,
  redirect,
})
```

`useOidc` and the iOS / Android containers are discovery-only, so they now support OpenID Connect providers only. On iOS and Android, a stored session from such a sign-in (no verified subject under an `openid` scope) is no longer restored on launch: the user signs in again.

**New: a deadline on every request to the provider.** Discovery, the key set, the code exchange, refresh and revocation fail with `timeout` after `timeoutMs` (default 30 000 ms; `createAuth({ timeoutMs })`, and `useOidc({ timeoutMs })` on the web). A stalled refresh used to leave every later `refresh()` pending forever; now it fails, keeps the session (status `error`) and the next `refresh()` sends a new request. A provider that rotates refresh tokens with reuse detection may have processed a refresh the client gave up on, so for a slow provider that rotates, raise `timeoutMs` well above its worst response time. On iOS and Android a transport timeout is now reported as `timeout`, not `network_error`. Details: [Auth](/docs/auth).

### Server and rendering in 0.56

#### The server detects the locale with `matchLocale`

**Why.** The server and the device should pick the same language for the same person. `@pyreon/i18n` gains `preferredLocales()` (the user's languages, on the web, iOS and Android) and `matchLocale(requested, supported, defaultLocale)`, which ranks by the Unicode CLDR data behind ICU's `LocaleMatcher` (likely scripts and regions, parent locales, language aliases). Zero's `detectLocaleFromHeader`, which `i18nRouting` uses on `Accept-Language`, now delegates to the same `matchLocale`. It used to match the exact tag, then the first configured locale with the same base language.

**What changes.** Only apps that configure several variants of one language, or a script variant, can detect a different locale for the same header (the default locale is `en` in every row):

| `Accept-Language` | Configured | 0.55 detected | 0.56 detects |
| --- | --- | --- | --- |
| `zh-TW` | `zh-Hans`, `zh-Hant` | `zh-Hans` (first `zh-*`) | `zh-Hant` |
| `es-MX` | `es-ES`, `es-419` | `es-ES` | `es-419` |
| `pt-AO` | `pt-BR`, `pt-PT` | `pt-BR` | `pt-PT` |
| `en-AU` | `en-US`, `en-GB` | `en-US` | `en-GB` |
| `es` | `es-MX`, `es-ES` | `es-MX` (first listed) | `es-ES` (CLDR likely region) |
| `zh-TW,en;q=0.5` | `en`, `zh-Hans` | `zh-Hans` | `en` (the reader's own script) |
| `nb` | `en`, `no` | `en` | `no` |
| `de;q=0` | `en`, `de` | `de` | `en` (`q=0` means not acceptable) |

The header is also read more fully: `en_US` reads as `en-US`, `cmn` as `zh`, extensions and private use are ignored, and an unreadable weight (`q=abc`) drops the entry instead of counting as 1. An entry that matches a configured locale exactly (case-insensitive) detects what it did before. **By hand:** no code change; if you configure several variants of one language, check which one your visitors now get.

To start a client-only or native app in the user's language:

```ts
import { createI18n, matchLocale, preferredLocales } from '@pyreon/i18n'

const i18n = createI18n({ locale: matchLocale(preferredLocales(), ['en', 'cs', 'pt-BR'], 'en'), messages })
```

In a server-rendered app, do not seed from `preferredLocales()` (it is `[]` on the server, so the server and the client would disagree); carry the locale in the URL. See [Pick the starting locale](/docs/i18n#pick-the-starting-locale).

#### `useHead` attributes reach the served HTML; `class` merges

**Why.** `useHead({ htmlAttrs, bodyAttrs })` set the attributes only after hydration. SSG, string-mode SSR (and so ISR hits), islands-only pages, the 404 page and `vite dev` left `<html>` and `<body>` as the template had them, so every prerendered page in every locale shipped the template's `<html lang>`. The attributes are now written into the template's own start tags on the server.

**Behaviour change: `class` adds and removes tokens instead of replacing.** On the client, `htmlAttrs: { class }` replaced the whole `class` attribute, dropping the template's classes. Now head adds its tokens and later removes only the ones it added, on the server and on the client, so a class the template or the app put there stays:

```html
<!-- template -->
<html class="light">
```

```ts
useHead({ htmlAttrs: { class: 'dark' } })
// 0.55, after hydration: <html class="dark">
// 0.56, server and client: <html class="light dark">
```

**By hand:** if you relied on the replacement to clear a template class, remove that class from the template and let head own it. A `true` value is now a bare attribute (`hidden`, not `hidden="true"`), as the element renderer writes it.

**On ISR routes, keep the attributes free of per-request data.** They are now part of the cached HTML, so every visitor gets the attributes of the render that filled the cache. Do not derive `lang` from `Accept-Language` or a theme class from a cookie there; put the locale in the URL. For custom pipelines, `@pyreon/head/ssr` exports `applyDocumentAttrs(template, htmlAttrs, bodyAttrs)`. Details: [Head](/docs/head).

#### Streaming SSR writes `useHead()` into `<head>`

**Why.** `mode: 'stream'` sent the template's `<head>` before rendering and rendered with no head context, so every `useHead()` was dropped: the wrong `<title>`, and no `description`, `robots` or OpenGraph tags for crawlers and link previews.

**What changed.** The first chunk now waits for the render's first flush point (the shell's first real wait, its first 4 KB, or the end of the shell) and carries every `useHead()` registered by then. Later registrations arrive as a small inline script that only browsers run. **By hand:** register a page's title and SEO tags before its first `await` and outside `<Suspense>`, give every inline head script its own `key` (without one an inline script is keyed by its position, so a shell script and a late boundary's first inline script share a key and both run; a script with a `src` is keyed by it), and do not set the title in a Suspense fallback. Example and the timing trade-off: [The head in a streamed page](/docs/ssr#the-head-in-a-streamed-page).

Two smaller changes for code that uses `renderToStream` directly: it takes two new options, `shellPrefix` and `interleave`, and a wait inside a Suspense boundary no longer flushes the shell early (the concatenated output is the same; only the chunk boundaries move). A request aborted after a Suspense boundary started but before the shell's first flush point now gets the template document with an empty app container (before, the boundary's wait had already flushed the shell with its fallback; the client has left in both cases).

#### `loggerMiddleware` logs the final response

**Why.** The logger wrote its line from a microtask scheduled when the middleware ran, before any response existed, so the status was never known and every duration was about 0 ms. It now logs from a response hook once the final response exists, in `createServer`, `zero dev` and a plain `createHandler`.

```text
before:   GET     /about 0ms
after:    GET     /about 200 12ms
```

`LogEntry` (what a custom `format` receives) gains `status`, `error` and `reportedError`, and `ip` is filled with the socket address on the node and bun adapters. Behind a proxy that address is the proxy's: pass `trustProxy` (the number of proxies in front of the server) to log the forwarded address. Forwarded headers are never read by default, because a client can write them.

```ts
// src/entry-server.ts
import { routes } from 'virtual:zero/routes'
import { loggerMiddleware } from '@pyreon/zero/logger'
import { createServer } from '@pyreon/zero/server'

export default createServer({ routes, middleware: [loggerMiddleware({ trustProxy: 1 })] })
```

**By hand:** a custom `format` or a log pipeline that parsed the old default line needs the status column; a `loggerMiddleware` called by hand outside `createServer`, `zero dev` or `createHandler` logs nothing (there is no response to report), so run it through one of them; code that tested `ctx.reportError` for presence to detect an `onError` hook needs another check, because `createHandler` now always sets it.

#### `compressionMiddleware` compresses; the node runner follows disconnects

**Why.** Enabling `compressionMiddleware()` did nothing: it recorded the chosen coding where nothing read it. From 0.56 it compresses the final response of every request (string and streamed SSR, API routes, ISR hits and misses, error pages) with the best of `br`, `zstd` and `gzip` the client accepts. It stands down on Vercel, Netlify, Cloudflare and Deno, whose platforms compress. **An app that enabled it gets compressed responses** with no change; review the `filter` option for routes that echo user input next to a secret (BREACH):

```ts
import { compressionMiddleware } from '@pyreon/zero/compression'

compressionMiddleware({ filter: (req) => !new URL(req.url).pathname.startsWith('/account') })
```

Static files can be precompressed at build time on the node and bun adapters with `nodeAdapter({ precompress: true })` / `bunAdapter({ precompress: true })` (off by default).

**The node runner changes for every app on the node adapter**, with or without the middleware: a client that disconnects now aborts the request's `AbortSignal`, cancels the response body and stops a streamed render (Bun already behaved this way); a slow client holds the body back instead of buffering it in memory; a body that errors after the headers were sent ends the response as aborted instead of looking complete; and a body that cannot be read answers 500 instead of crashing the process. **By hand:** a handler that passes `request.signal` to an upstream `fetch` now has that call cancelled when the client leaves. Where the work must finish (a payment, a write), do not pass the request's signal upstream. Details: [Zero middleware](/docs/zero).

#### A broken `content.config.ts` fails the build

**Why.** A build whose `content.config.*` failed to load used to finish anyway, with every collection empty and no message. A site that renders markdown but never calls `getCollection()` could carry a broken config without noticing. That build now stops with the underlying error:

```text
[Pyreon] zero-content: Failed to load content config content.config.ts: <the original error>
    at <the original stack>
```

**By hand:** fix the import or file the error names (run `vite dev` to see it without a full build), or delete a config the site does not use. The config is now loaded through Vite in a build too, so its imports resolve like the app's (extensionless relative imports, `resolve.alias`, `.tsx`). A config that only sets `components` or `mdxDir` may leave out `collections`. Collection names may now be any string (`docs-en`, `2024`, `class`); a name with `/`, `\` or a control character is rejected at load, and a name with characters outside letters, digits, `-`, `_`, `.` and `~` is URL-encoded in default page URLs (sitemap, RSS, search documents).

### Fundamentals in 0.56

#### A timeout is a `TimeoutError`, also inside middleware

**Why.** A middleware could not tell a client timeout from a user cancellation: the timeout aborted the request signal with a generic `AbortError`, so a middleware saw an abort, and a timeout on the caller's own `AbortSignal.timeout()` ended as a `NetworkError` (default transport) or a silent `AbortError` (mock or custom transport). Now the client's `timeout` aborts the signal with the request's own `TimeoutError`, the caller receives that object, and a caller's timeout settles as a `TimeoutError` too (with `timeout: undefined` and the reason as `cause`).

```ts
import { isAbortError, TimeoutError, type HttpMiddleware } from '@pyreon/http'

// before: a timeout arrived here as an AbortError and was swallowed as a cancellation
const appErrors: HttpMiddleware = async (req, next) => {
  try {
    return await next(req)
  } catch (e) {
    if (isAbortError(e)) throw e
    throw new AppError('failed', { cause: e })
  }
}

// after: check for the timeout first
const appErrors: HttpMiddleware = async (req, next) => {
  try {
    return await next(req)
  } catch (e) {
    if (e instanceof TimeoutError) throw new AppError('no-answer')
    if (isAbortError(e)) throw e // a cancellation: never report it
    throw new AppError('failed', { cause: e })
  }
}
```

**By hand:** a middleware that used `isAbortError(e)` for "the request's own signal ended it" also checks `e instanceof TimeoutError`; code that reads `TimeoutError.timeout` handles `undefined`; put error mappers above `dedupe()` in `use`. `retry()` never replays a timeout or a cancellation, also on iOS and Android, where a connect or read timeout used to be retried. In `@pyreon/upload`, `toUploadError` maps a timeout to a retryable `timeout` error (it was a non-retryable `network` error), and a user cancel through `xhrHttpTransport` is an `AbortError`, never a failure. Details: [HTTP → Timeout vs cancellation](/docs/http#timeout-vs-cancellation-inside-a-middleware).

#### Command palette words, errors and retry

Three changes to `@pyreon/command`, each with its own step:

- **The words follow a locale switch.** Every text field of `messages` (`label`, `placeholder`, `noResults`, `loading`, `recent`, `back`, `close`, and the new `retry`) takes a string or an accessor, typed by the new `PaletteMessagesInput` (the option takes `Partial<PaletteMessagesInput>`), so `() => i18n.t('…')` updates an open palette in place. `palette.messages` is now typed `Readonly<PaletteMessages>` and resolves each text field when it is read; assigning to a text field throws. `results`, `failed` and `unavailable` are called without `this`.

  ```ts
  // before
  palette.messages.back = 'Zpět'
  const messages = { noResults: 'Nothing', results(n: number) { return n ? `${n} results` : this.noResults } }
  // after
  const palette = createPalette({ commands, messages: { back: () => i18n.t('back') } })
  const none = 'Nothing'
  const messages = { noResults: none, results: (n: number) => (n ? `${n} results` : none) }
  ```

  Code that read `options.messages?.back` from `PaletteOptions` or `CommandPaletteProps` now gets a string or an accessor; read the resolved word from `palette.messages`.
- **A failed source drops its rows.** An async source that rejects, throws or returns a non-array no longer keeps listing the rows it returned for an earlier query. **Custom layouts** (your own children inside `<CommandPalette>`) add `<CommandError />`, or they show an empty list on failure:

  ```tsx
  import { CommandError, CommandPalette } from '@pyreon/command/components'

  <CommandPalette>
    <MyInput />
    <CommandError retry />
    <MyList />
  </CommandPalette>
  ```
- **Retry.** `palette.retry()` asks the sources that failed for the current query again, and `palette.canRetry()` says whether there is one. The default dialog shows a Retry button under the error; in your own layout, `<CommandError retry />` adds it. See [Pages and async sources](/docs/command#pages-and-async-sources).

### Native targets in 0.56

#### Kotlin enums carry their string

**Why.** A string-literal union becomes an enum natively, and Kotlin's enum entry names had to be identifiers, so a value such as `'list-view'` or `'text/plain'` was written under a mangled name (`listView`, `text_plain`), and an enum value read as a string printed that name instead of the web's string. Every generated Kotlin enum now declares its string:

```kotlin
// before
enum class Filter { all, active }
// after
enum class Filter(val rawValue: String) { `all`("all"), `active`("active"); override fun toString(): String = this.rawValue }
```

For a union of plain identifiers the declaration line is the only change: same entry names, same JSON and storage format. A value that is not an identifier carries `@SerialName` with the original string, so JSON and storage now hold `text/plain`, what the web and iOS always wrote. Data stored by 0.55 under the mangled name still decodes (`@JsonNames`); an older build cannot read data this one writes for such values. **By hand:** nothing for files built by `pyreon-native build`, whose header imports `SerialName` (and `JsonNames` where needed). A Kotlin file compiled without that header adds `import kotlinx.serialization.SerialName`. A value named like an enum member (`name`, `ordinal`, `entries`, `rawValue`) gets a `_` suffix on its entry name and keeps its string; such unions did not compile before.

#### Kotlin field names from OpenAPI keep their original key

**Why.** When the native compiler has to rewrite a property name into a Kotlin identifier (the empty key, or a key such as `posts.edit`, which became `posts_edit`), the `@Serializable` property was read and written under the rewritten name, so JSON from the server did not decode. It now carries `@SerialName` with the original key. **By hand:** data an Android app already **saved** with such a model (local storage, a cache, a file written by kotlinx) holds the rewritten name and no longer decodes; clear or migrate it. Swift is unaffected (its `CodingKeys` already used the original key). This applies to models from Lathe's `target: 'multiplatform'` and to `@pyreon/validation` / `@pyreon/validate` schemas lowered to native structs.

#### Native builds resolve imports across files

**Why.** Each file was lowered with partial knowledge of the files it imports, so an imported component lost its callbacks and children, two files exporting a common name collided, and `tsconfig` `paths` did not resolve. One module index per build now resolves every import across the app. **No step:** a project that compiled before still compiles. What used to become uncompilable code is now named by a warning instead: an import under another name, a namespace import read as `UI.Panel`, a value from a `.ts` module or a file outside the build, a hook no compiled file declares, and a name two files declare. `pyreon-native check --source=<path>` now knows the whole app source tree (`--app-source`) and reports only on what `--source` names.

#### Scaffolded multiplatform apps

Optional for apps scaffolded with 0.55 or earlier:

- **A fresh clone builds with one command.** New apps run `pyreon-native wire` while Gradle configures the Android module and find `node` without the shell's `PATH`. Copy the new build block into an existing app: [Upgrading an app scaffolded with 0.55 or earlier](/docs/create-multiplatform#upgrading-an-app-scaffolded-with-055-or-earlier).
- **Warning-free Android build.** AGP 9 deprecates `srcDir(...)` in `android/app/build.gradle.kts`; the scaffold now uses `directories.addAll(...)` / `directories.add(...)`. Make the same change to silence the warning.
- **Secret storage backup rules**: see [Secure storage stays on the device](#secure-storage-stays-on-the-device).
- **`<WebView>` bridge at document start**: `window.pyreonPostMessage` now exists before the hosted page's first script on Android (through androidx.webkit, added by `wire` for apps that use `<WebView>`) and in an `html` page on the web. Where it can only appear later, every host dispatches a `pyreonready` window event; a page uses the bridge if it is a function and otherwise waits for that event. On the web, an `html` page's `srcdoc` now starts with the bridge script, so it is no longer equal to the `html` prop. New `onDownloadError` prop: a download that fails on iOS or Android is reported instead of only logged.

### Fixes that change output without an upgrade step

These fix bugs; they are listed because the output differs from 0.55:

- **`@pyreon/compiler`**: an `await` in JSX is compiled as a value evaluated once, where the async component body runs; it used to be wrapped in an accessor and the build failed. See [`await` and `yield` in JSX are values](/docs/compiler#await-and-yield-in-jsx-are-values).
- **`@pyreon/format`, `@pyreon/time`**: with `numeric: 'always'`, a time less than a second in the past reads "0 seconds ago" (it read "in 0 seconds"). `relativeDistance` returns `{ value: -0, unit: 'second' }` for it. With the default `numeric: 'auto'` it still reads "now".
- **`@pyreon/native-compiler`**: on iOS, a sized `<Image>` with `fit="cover"` (the default) or `"none"` is clipped to its frame, as on web and Android; a block-bodied accessor (`each={() => { …; return kept }}`) is lifted into a computed instead of lowering to an empty string, and is named where it cannot be; an object literal with a conditional field lowers to a struct; `pyreon-native check` names a scroller nested in an unbounded scroller of its own axis, which throws at measure time on Android.
- **`@pyreon/sized-map`**: an LRU `get` on a single-entry map no longer deletes and re-inserts it. Eviction order is unchanged.
- **Dependency floors** of `@pyreon/code`, `query`, `http`, `table`, `virtual`, `rich-text`, `zero`, `zero-content` and `create-zero` were raised to current patch and minor releases. No API changes.

## Upgrading from 0.59.1 to 0.60

Upgrade the versions together, then read the rows of the summary that concern your app:

```bash
npx @pyreon/cli@latest upgrade --to 0.60.0 --exact          # dry run: the version plan and every file the codemod would change
npx @pyreon/cli@latest upgrade --to 0.60.0 --exact --write  # apply
npm install                                                  # or bun install / pnpm install
```

### 0.60 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [`<select defaultValue>` is not in the JSX types any more](#select-defaultvalue-is-not-in-the-jsx-types-any-more) | core | a `<select>` with `defaultValue` |
| [Style names with a prefix start with a capital](#style-names-with-a-prefix-start-with-a-capital) | core, react-compat, preact-compat | styles with a `webkit…` name |
| [`mergeProps()` and `from()` of `@pyreon/solid-compat`](#mergeprops-and-from-of-pyreonsolid-compat) | solid-compat | Solid code that passes `undefined` to override a default, or calls `from()` with a source of its own |
| [`shallowReactive()` of `@pyreon/vue-compat` is shallow](#shallowreactive-of-pyreonvue-compat-is-shallow) | vue-compat | Vue code that changes nested objects of a `shallowReactive()` |
| [`useReducer()` of `@pyreon/react-compat` keeps a function as its state](#usereducer-of-pyreonreact-compat-keeps-a-function-as-its-state) | react-compat | code that passes a function as the second argument of `useReducer()` |
| [The types of the React and the Preact layer follow React's and Preact's](#the-types-of-the-react-and-the-preact-layer-follow-reacts-and-preacts) | react-compat, preact-compat | TypeScript apps with props that are no attributes, `forwardRef`, `FC` or `cloneElement` |
| [`renderToStream` yields bytes](#rendertostream-yields-bytes) | runtime-server | code that calls `renderToStream` itself and reads its chunks as strings |
| [`.config({ styled })` is removed from rocketstyle](#config-styled-is-removed-from-rocketstyle) | rocketstyle | definitions with `styled` in `.config()` |
| [`css` templates in a rocketstyle theme apply](#css-templates-in-a-rocketstyle-theme-apply) | rocketstyle | definitions with a `css` template in `.theme()` or a dimension |
| [rocketstyle's `Provider` reaches `styled()` components](#rocketstyles-provider-reaches-styled-components) | rocketstyle, styler | apps that nest the `Provider` of rocketstyle around a `styled()` component |
| [The Swift and Kotlin validators have their own entry](#the-swift-and-kotlin-validators-have-their-own-entry) | native-compiler | tools that run `swiftc` or `kotlinc` over emitted code: codemod `native-compiler-validators`, plus by hand for mocks and `validateSwift` |
| [`atlas verify-browser` compares with stored baselines](#atlas-verify-browser-compares-with-stored-baselines) | atlas | CI jobs that run `atlas verify-browser` |

### Servers in 0.60

#### `renderToStream` yields bytes

**Why.** `renderToStream` returned a stream of strings. Node's `Response` accepts only bytes, so `new Response(renderToStream(<App />))` worked in Bun and failed in Node with `TypeError: Received non-Uint8Array chunk`.

**What changed.** It returns a `ReadableStream<Uint8Array>` of UTF-8, which is the body of a `Response` on every runtime. Apps that render through `createHandler`, `createServer` or Zero have nothing to do.

**By hand**, for code that reads the stream itself. Look for it: old code can fail without an error and print `60,112,62,…` where the HTML should be.

- **Chunks joined to a string.** TypeScript accepts the old form too, because `+=` takes any value:

  ```ts
  // before
  for await (const chunk of renderToStream(<App />)) html += chunk
  // after
  for await (const chunk of renderToStream(<App />).pipeThrough(new TextDecoderStream())) html += chunk
  // or, for the whole page at once
  html = await new Response(renderToStream(<App />)).text()
  ```

- **A `TextEncoderStream` that was added for Node.** It now encodes the bytes a second time. TypeScript rejects it; JavaScript does not:

  ```ts
  // before
  new Response(renderToStream(<App />).pipeThrough(new TextEncoderStream()))
  // after
  new Response(renderToStream(<App />))
  ```

- **Strings of your own around the stream**, such as a document shell: encode them with a `TextEncoder`, as in [Streaming SSR with Document Shell](/docs/runtime-server#streaming-ssr-with-document-shell).

### JSX in 0.60

#### `<select defaultValue>` is not in the JSX types any more

**Why.** It did nothing: HTML has no such attribute, and the first option stayed selected.

**By hand**: give the start as a plain `value`, `<select value="b">`. The user can change it, and only a signal moves it later. For a form with a reset button mark the option instead, `<option value="b" selected>`: `form.reset()` goes back to that one.

React's `defaultValue` still works with `@pyreon/react-compat` and `@pyreon/preact-compat`.

#### Style names with a prefix start with a capital

**Why.** Every capital in a style name becomes a dash and a small letter. `webkitLineClamp` was written as `webkit-line-clamp`, which no browser knows, so it had no effect. TypeScript refuses the `webkit…` names in a `style` now, in every Pyreon app.

**By hand:** search your styles for `webkit`. TypeScript reports a name that is written in the `style` itself, but not one in an object of its own, as here. The style works from then on, so look at the page once:

```tsx
// was: webkitBoxOrient and webkitLineClamp, without an effect
const threeLines = {
  display: '-webkit-box',
  overflow: 'hidden',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: '3',
}

export const Teaser = (props: { text: string }) => <p style={threeLines}>{props.text}</p>
```

The same goes for `MozOsxFontSmoothing` and the other names with a prefix. Only `ms` stays small, as in `msOverflowStyle`.

### Compat layers in 0.60

#### `mergeProps()` and `from()` of `@pyreon/solid-compat`

**Why.** Both now do what Solid does, so ported code and `solid-js` libraries behave the same.

- `mergeProps({ size: 'm' }, props)` gives `'m'` when `props.size` is `undefined`. It gave `undefined`. Pass `null` where a prop has to override a default with nothing.
- `from(source)` calls `source.subscribe(set)` with a function, which rxjs and `svelte/store` take. It passed an object with `next`. A source of your own that calls `observer.next(value)` calls `set(value)` now:

```ts
const now = from({
  subscribe(set) {
    const timer = setInterval(() => set(Date.now()), 1000)

    return () => clearInterval(timer)
  },
})
```

- `createContext<T>()` without a default is a `Context<T | undefined>`, so TypeScript asks for a check after `useContext()`.

#### `shallowReactive()` of `@pyreon/vue-compat` is shallow

**Why.** It was the same as `reactive()`. In Vue it follows only the properties of the object itself, which is why code uses it.

**By hand**, where nested objects have to be followed:

```ts
// was shallowReactive({ user })
const state = reactive({ user })
```

- A ref in a property of a `readonly()` object reads as its value (`config.host`, not `config.host.value`), as in Vue.
- `ref()` keeps its value as it is, as before: a change inside an object is not tracked. Writing back the object it holds already (`list.value = list.value`) renders nothing any more. After a change in place call `triggerRef(list)`.

#### `useReducer()` of `@pyreon/react-compat` keeps a function as its state

**Why.** React calls only the third argument to make the first state. Here a function as the second argument was called too, so a reducer whose state is a function started with its result.

**By hand**, where the second argument is a function that makes the state:

```ts
// was: useReducer(reducer, loadCart)
const [cart, dispatch] = useReducer(reducer, undefined, loadCart)
```

`useState(loadCart)` still calls the function, and so does `useReducer()` of `@pyreon/preact-compat`, as in Preact.

#### The types of the React and the Preact layer follow React's and Preact's

**Why.** `HTMLAttributes`, `ComponentProps<'button'>` and the types like them took any name with any value, so a misspelled prop passed. They have the attributes of the element now.

**By hand**, where TypeScript reports an error. It is the same with `@pyreon/preact-compat/compat`:

```tsx
import {
  cloneElement,
  type ComponentType,
  type FC,
  forwardRef,
  type HTMLAttributes,
  type ReactElement,
} from '@pyreon/react-compat'

// a prop that is no attribute belongs in the props of your component
interface CardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: 'plain' | 'loud'
}

// was: forwardRef<CardProps>(…). The first type is what the ref holds.
export const Card = forwardRef<HTMLDivElement, CardProps>(({ tone, ...rest }, ref) => (
  <div ref={ref} data-tone={tone} {...rest} />
))

// was: FC, which took any prop. ComponentType is the same.
export const Title: FC<{ text: string }> = ({ text }) => <h2>{text}</h2>
export const pages: ComponentType<{ text: string }>[] = [Title]

// was: child: ReactElement. Say which props you add; the Preact layer takes any.
export const Active = ({ child }: { child: ReactElement<{ className?: string }> }) =>
  cloneElement(child, { className: 'active' })
```

Set `jsxImportSource`, and add `src/compat.d.ts` if your code imports from `react`: see [TypeScript](/docs/react-compat#typescript), also for [Preact](/docs/preact-compat#typescript).

### Styling in 0.60

#### `.config({ styled })` is removed from rocketstyle

**Why.** The option never had an effect.

**By hand**: delete it from the `.config()` calls that have it. TypeScript names them.

#### `css` templates in a rocketstyle theme apply

**Why.** A `css` template inside `.theme()` or a dimension (``extendCss: css`…` ``) was dropped in light and dark mode, unless the app used CSS variables.

**By hand**: look at the definitions that have one. Its styles show now; delete the template where the look without it is the one you want.

#### rocketstyle's `Provider` reaches `styled()` components

**Why.** The `theme` of the `Provider` from `@pyreon/rocketstyle` reached only the rocketstyle components inside. A `styled()` component below it kept the theme of the app.

**By hand**: look at `styled()` components inside such a nested `Provider`. They see its theme now, added to the one around it: a key that both have comes from the nearer one, except that with CSS variables `styled()` keeps the outer variable.

### Native targets in 0.60

#### The Swift and Kotlin validators have their own entry

The functions that run `swiftc` and `kotlinc` over emitted code come from `@pyreon/native-compiler/validators`: `validateSwiftWithStubs`, `validateSwiftFilesWithStubs`, `validateSwiftTypecheck`, `validateKotlin`, `validateKotlinFiles`, `isSwiftcAvailable`, `isSwiftUIAvailable`, `isKotlincAvailable`, `typecheckSwiftAppModule`, `swiftSourcesIn` and their types. The main entry no longer exports them, so it no longer carries the Swift and Kotlin stubs they compile against. The commands of `pyreon-native` need no change.

`validateSwift` is gone: it only parsed the source. Use `validateSwiftWithStubs`, which type-checks it with the same toolchain. The types `AppModuleTypecheckEnv` and `SwiftRunResult` are no longer exported.

**Codemod `native-compiler-validators`** rewrites `import { … }` and `export { … }` declarations. By hand:

- a namespace import, `export * from`, `require()` or a dynamic `import()`;
- `vi.mock('@pyreon/native-compiler', …)` or `jest.mock`. The codemod moves the import and leaves the mock, so the test then runs the real validator. Mock `@pyreon/native-compiler/validators` instead.

```ts
// before
import { transform, validateSwiftWithStubs } from '@pyreon/native-compiler'
// after
import { transform } from '@pyreon/native-compiler'
import { validateSwiftWithStubs } from '@pyreon/native-compiler/validators'
```

### Tools in 0.60

#### `atlas verify-browser` compares with stored baselines

Before 0.60 a scenario without a baseline recorded one and passed. A CI machine starts empty, so every run recorded what it saw and no visual change could fail. Now nothing is recorded unless you ask for it, and a run that has nothing to compare with exits 1. **A CI job that only runs `atlas verify-browser` is red after the upgrade.** By hand, one of the two:

```yaml
# before
- run: bunx @pyreon/atlas verify-browser .

# after, without visual comparison: reactive coverage and axe-core only
- run: bunx @pyreon/atlas verify-browser . --no-snapshots

# after, with it: main records, pull requests compare
- if: github.event_name == 'push'
  run: bunx @pyreon/atlas verify-browser . --update-snapshots
- if: github.event_name == 'pull_request'
  run: bunx @pyreon/atlas verify-browser .
```

The second form also has to keep `atlas-snapshots/` between the two runs: [CI wiring](/docs/atlas#ci-wiring) has the whole workflow with the cache.

**Baselines stored by 0.59.1: record all of them once after the upgrade**, on a state you trust, with `bunx @pyreon/atlas verify-browser . --update-snapshots`. 0.59.1 accepted small differences and kept the old image, so every component that changed a little since then fails now. If components load fonts or images from another origin, allow it first with [`allowRequests`](/docs/atlas#requests-while-verifying): requests to other origins are closed, and the images would show the components without them.

Two more things can turn a green run red:

- **Any differing pixel fails a scenario.** The old limit was one percent of the whole preview, and a badge could lose its text within it. A colour that changed only a little and the smoothed edge of a letter count now, too. Record baselines on the same system that compares them; `--max-diff-pixels <n>` allows a number of pixels where you have measured noise.
- **A run without any scenario exits 1**, as `atlas verify` does.
