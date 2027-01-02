---
title: Upgrading to 1.0
description: What to change in your app for each Pyreon release from 0.55 to 0.63, on the way to 1.0, with before-and-after code and the pyreon upgrade codemod that does it, or the step you take by hand.
---

This page says what to change in your app when you raise Pyreon, one section per release. Start at the version you have, then work through the sections after it, in order:

- on 0.62: [Upgrading from 0.62 to 0.63](#upgrading-from-062-to-063)
- on 0.61: [Upgrading from 0.61 to 0.62](#upgrading-from-061-to-062)
- on 0.60: [Upgrading from 0.60 to 0.61](#upgrading-from-060-to-061)
- on 0.59.1: [Upgrading from 0.59.1 to 0.60](#upgrading-from-0591-to-060)
- on 0.59.0: [Upgrading from 0.59.0 to 0.59.1](#upgrading-from-0590-to-0591)
- on 0.58: [Upgrading from 0.58 to 0.59](#upgrading-from-058-to-059)
- on 0.57: [Upgrading from 0.57 to 0.58](#upgrading-from-057-to-058)
- on 0.56: [Upgrading from 0.56 to 0.57](#upgrading-from-056-to-057)
- on 0.55: [Upgrading from 0.55 to 0.56](#upgrading-from-055-to-056)
- on 0.54: the changes of 0.55, from the [summary](#summary) to [Smaller behaviour changes](#smaller-behaviour-changes)

You can install 0.63 in one go. The steps of each section still apply. The [summary of 0.60](#060-summary) begins with what concerns most apps. An app that is older than 0.59.1 looks at these six as well:

1. **Update all `@pyreon/*` packages together**, to [one version](#one-version-for-every-package).
2. **Check what your guards return.** Only `true`, `false`, nothing or a path [is an answer](#a-guard-answers-with-true-false-or-a-path).
3. **Remove old options from `cacheMiddleware`.** Since 0.57 it [applies only the `rules` you pass](#caching-and-locales-in-057).
4. **Look for loaders that read `request`.** Their pages [are not cached any more](#a-loader-that-reads-ctxrequest-makes-its-page-per-visitor).
5. **Move functions out of `zero({ … })`** into your [server entry](#server-functions-belong-in-the-server-entry). The build names each of them.
6. **Decide which pages load their data before the click.** Since 0.59.1 a link [loads only the code](#a-prefetch-loads-code-not-data).

Each change says which `pyreon upgrade` codemod handles it, or that it is **by hand**. A codemod only makes edits that keep behaviour the same. Changes that alter behaviour, or that a codemod cannot make safely, are by hand: the type checker or a `[Pyreon]` dev warning points at most of them.

On an older version than 0.54? The same command also runs the codemods of the releases you skip (every codemod introduced after your lowest `@pyreon/*` version), so you can upgrade in one step. Read those releases' changelogs too: the [codemod table](/docs/cli#upgrade-codemods) lists what they migrate.

From 1.0 on, a breaking change to a Stable package ships only in a major release. See [Stability, Versioning & Direction](/docs/stability-and-direction).

## How to upgrade

1. **Check the platform floors.** Pyreon needs Node.js 22 or later (or Bun 1.3 or later); browsers at Baseline 2024; iOS 17 and Android `minSdk` 26 for the native targets. See the [support matrix](/docs/stability-and-direction#support-matrix).
2. **Run `pyreon upgrade` from the new CLI.** The codemods ship inside `@pyreon/cli`, so run the newest CLI, not the one your project has installed:

   ```bash
   npx @pyreon/cli@latest upgrade --to {{@version}} --exact          # dry run: the version plan and every file each codemod would change
   npx @pyreon/cli@latest upgrade --to {{@version}} --exact --write  # apply
   npm update                                                   # or bun install / pnpm install / yarn install
   ```

   With npm, take `npm update` and not `npm install`. The packages of your lockfile still ask for each other in the old version, so `npm install` can stop with `ERESOLVE`. `npm update` also raises your other packages, within the ranges in your `package.json`. To raise only ours, run `npm uninstall` with the names of all your `@pyreon/*` packages, then `npm install` with the same names in the new version, and `npm install -D` for those of your `devDependencies`.

   The codemods bring their own TypeScript parser, so the project can be on any TypeScript version. `--exact` pins every `@pyreon/*` dependency to the same version, which the packages require (see [one version for every package](#one-version-for-every-package)).
3. **Work through the by-hand changes below** that apply to the packages you use. The [summary](#summary) lists them, and each later release has its own: [0.56](#056-summary), [0.57](#057-summary), [0.58](#058-summary), [0.59](#059-summary), [0.59.1](#0591-summary), [0.60](#060-summary), [0.61](#061-summary), [0.62](#062-summary) and [0.63](#063-summary).
4. **Typecheck, test, and run `pyreon doctor`.** In development, watch the console for `[Pyreon]` warnings: several changes below warn at the exact call site. With an AI assistant, the MCP `diagnose` tool recognises the symptoms of code written for the old `useLoaderData()` shape.
5. **Rebuild your iOS and Android apps.** Their code is generated from your source at build time, so every Pyreon update reaches them with a new build (`pyreon-native build`) and a new release of the app.

### The versions are raised already

The codemods run when `pyreon upgrade` raises the versions, and `one-name-per-concept` reads the types of the version you come from. If you raised the versions by hand, or installed first, go back one step. Your source files need no change for that.

1. Take `package.json` and the lockfile from the commit before you raised them, for example `git checkout <commit> -- package.json bun.lock`. In a workspace, take the `package.json` of each package, and the file with your version catalog if you have one (`pnpm-workspace.yaml` with pnpm, the `package.json` in the root with Bun).
2. Install, so that the old packages are in `node_modules`.
3. Run the upgrade from the new CLI, and name the version:

   ```bash
   npx @pyreon/cli@latest upgrade --to {{@version}} --exact --write
   ```

   Without `--to` the command goes to the highest version it finds in the project, which can be the old one again. The `pyreon` in `node_modules` can be the old one too, and does not have the new codemods.
4. Install again, with npm by `npm update`.

### npm stops with "Invalid Version"

`npm ci` and `npm install` can end with `npm error Invalid Version:` when the lockfile is from 24 December 2026, the day 0.60.0 came out. The packages with the native compiler, one for each platform, stand in that lockfile without a version. Raise the versions as in [How to upgrade](#how-to-upgrade), with `npm update` at the end: the new lockfile has them.

The same steps help with Bun and pnpm. Nothing stops there, but the project builds with the slower JavaScript compiler until the lockfile has the native one.

## Summary

| Change | Packages | Handled by |
| --- | --- | --- |
| [Node.js 22 and the other platform floors](#platform-floors) | all | by hand |
| [One version for every package](#one-version-for-every-package) | all | `pyreon upgrade --exact` |
| [Internal exports moved to `./internal` and `@pyreon/core/compat`](#internal-exports-moved-off-the-public-entries) | core, reactivity, runtime-dom, runtime-server, server, zero, zero-content, fundamentals, tools | codemod `internal-exports-subpath`, plus by hand for the `@internal` set |
| [`useForm` has one option shape](#useform-has-one-option-shape) | form | codemod `form-use-form-fields` |
| [`toast.list()` replaces `_toasts`](#toastlist-replaces-_toasts) | toast | by hand |
| [Ambient test hooks lose the underscore](#ambient-test-hooks-lose-the-underscore) | ambient | by hand |
| [`useLoaderData()` returns an accessor](#useloaderdata-returns-an-accessor) | router, zero | by hand |
| [A query-only navigation keeps the page mounted](#a-query-only-navigation-keeps-the-page-mounted) | router | by hand |
| [`provide()` after a child was built is not visible to it](#provide-after-a-child-was-built-is-not-visible-to-it) | core, runtime-dom | by hand (dev warning) |
| [Compiled refs run after children and attributes](#compiled-refs-run-after-children-and-attributes) | compiler, runtime-dom | by hand (recompile libraries) |
| [An error reaches the `<ErrorBoundary>` that encloses it](#an-error-reaches-the-errorboundary-that-encloses-it) | core, runtime-dom | by hand |
| [Server island names are validated](#server-island-names-are-validated) | server | by hand |
| [Money uses ISO 4217 digits and codes](#money-uses-iso-4217-digits-and-codes) | money | by hand |
| [Calendar business hours default to a Saturday and Sunday weekend](#calendar-business-hours-default-to-a-saturday-and-sunday-weekend) | calendar | by hand |
| [Atlas runs as a zero app](#atlas-runs-as-a-zero-app) | atlas | by hand |
| [The `pyreon` bin moved; importing `@pyreon/cli` runs nothing](#the-pyreon-bin-moved) | cli | by hand |
| [Native router stack elements carry no query](#native-router-stack-elements-carry-no-query) | native-router-swift, native-router-kotlin | by hand |
| [Android remote images use Coil 3](#android-remote-images-use-coil-3) | native-cli, create-multiplatform | by hand |
| [Smaller behaviour changes](#smaller-behaviour-changes) | validate, runtime-dom | by hand, rarely needed |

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

Raise all `@pyreon/*` packages to the same version together. They share internals that change in any release. From 0.60 on, every package therefore asks for the others in the **exact** version of the same release, without a `^`; in older versions many of them do, among them `@pyreon/zero`, `@pyreon/server` and `@pyreon/router`.

- **To raise them**, run `pyreon upgrade` with `--to` and `--write`, and then `npm update`, as in [How to upgrade](#how-to-upgrade). For a release that fits the `^` ranges in your `package.json`, which is a patch release before 1.0, `npm update` alone is enough. `pyreon info` reports any package that is left behind.
- **One package alone** can be refused, also with `npm install @pyreon/zero@latest`: npm keeps the others from your lockfile and stops with `ERESOLVE`. Bun installs a second copy of a package beside the first, and two copies of a package that keeps state (core, router, styler) fail at runtime.
- **To add a package**, run `npx @pyreon/cli@latest add query`: it installs the version your project has. With your package manager alone, name that version yourself, because without one you get the newest.

```jsonc
// before
"@pyreon/core": "^0.54.0",
"@pyreon/router": "^0.53.0"
// after
"@pyreon/core": "{{@version}}",
"@pyreon/router": "{{@version}}"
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

- `@pyreon/core/internal`: `dispatchToErrorBoundary`, `runWithHooks`, `setContextStackProvider`, `getContextStackLength`, `removeContextFrame`, `REACTIVE_PROP`, `isSafeImageDataUri`. (`pushContext` / `popContext` stay public.)
- `@pyreon/zero/internal`: the action plumbing (`ACTION_QUERY_PARAM`, `ENHANCED_ACTION_HEADER`, `ACTION_REDIRECT_HEADER`, `formActionSearch`, `resolveActionOptions`, `checkActionOrigin`, `readActionPayload`, `runActionHandler`), `toRfc822`, `matchLocale`, `validateLocale`, `islandsOnlyNavigation`, `buildHydrationReport`. `@pyreon/zero/internal-server`: the image, font, favicon, OG-image, SEO, cache-glob and API-route helpers the build uses. `LocaleCtx` is removed from `@pyreon/zero/i18n-routing` (nothing provided or read it).
- `@pyreon/zero-content/internal` and `/internal-server`: the registry, search, breadcrumb, blog-frontmatter and plugin helpers, `joinUrl` among them.
- `@pyreon/lint/internal`: `formatRuleList`, `parseRuleOptionsOverride`, `formatInitResult`, `parsePresetList`, `lintSlice`. `@pyreon/storybook/internal`: `previewPathFor`. `@pyreon/styler/internal`: `setStyleExtraction`. `@pyreon/ui-core/internal`: `getThemeEngine`, `setThemeEngine`. `@pyreon/validate/internal`: `installServerCheck`, `getServerCheck` (`uninstallServerCheck` stays on `@pyreon/validate/server`). `@pyreon/vite-plugin/internal`: the LPIH helpers, `isPyreonPackageFile`, `plainMarkerLocalNames`.

The full list, name by name, is in each package's changelog for this release. The type checker reports every import that no longer resolves.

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

### Compiled refs run after children and attributes

A compiled `ref` (written on the element or carried in a spread) now runs after its element's children and attributes are in place, as an `h()` ref always did. A child's ref fires before its parent's, and in a compiled template every ref fires once the whole template is built. A ref that read its element used to see template placeholders and attributes not yet computed; it now sees the mounted content. Most code needs no change, and code that worked around the old order can drop the workaround. Layout reads still belong in `onMount`.

```tsx
// before: deferred to see the real children
<ul ref={(el) => queueMicrotask(() => setCount(el.children.length))}>{rows}</ul>
// after
<ul ref={(el) => setCount(el.children.length)}>{rows}</ul>
```

By hand, for library authors: **recompile** a library that ships compiled Pyreon output. Output from the new compiler needs the new `@pyreon/runtime-dom`; old output keeps the old ref order on the new runtime. Both are in the same version group, so matching versions (see above) keep them aligned.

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

An error with no enclosing boundary is reported to `registerErrorHandler` and logged in development. A `<Defer>` chunk that fails to load now goes to the enclosing boundary as well, and the boundary's `reset()` retries it.

From 0.59 on, a boundary also works while the server renders, and `redirect()` and `notFound()` pass through it: see [`<ErrorBoundary>` works on the server](#errorboundary-works-on-the-server).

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

A navigation that changes only the query or the hash no longer remounts the route component, on `push`, `replace`, Back/Forward, nested layouts and tab stacks. The page's `params`, `query` and `meta` props are live instead. It still remounts when its params change, or when the `loaderKey` you gave the route changes. By hand: code that read the query **once** in the body stops updating; read it reactively.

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

Alternatively, give a query-dependent route a `loaderKey` that includes the query, which remounts the page per key. A `replace()` that changes only the query now defaults to `{ scroll: false, viewTransition: false }`; pass `{ scroll: true }` to keep the old scroll-to-top. Writes of `@pyreon/url-state` pass both as `false`.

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

In tests, use `getToasts`, `expectToast` and `findToast` from `@pyreon/testing/toast`; the `@pyreon/testing/vitest` setup file clears the queue after each test.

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
- **Hydration** recovers from a server/client mismatch without leaving its range. A value that renders nothing (`null`, `false`, `''`) over server content now removes that content and reports the mismatch in development.
- **`@pyreon/auth`** (Experimental) first appeared on npm as 0.54.0, published by hand; from 0.55 it is published by CI with provenance. Nothing changes for an app already on 0.54.0.

For everything else, including fixes and new features, read the package changelogs (or ask the MCP `get_changelog` tool for the range you are crossing).

## Upgrading from 0.55 to 0.56

0.56 has no codemods: no change in it can be made by rewriting code mechanically, so every step below is by hand. Most apps need none or one of them. Upgrade the versions together, then read the rows of the summary for the packages you use:

```bash
npx @pyreon/cli@latest upgrade --to 0.56.0 --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to 0.56.0 --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

### 0.56 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [A `QueryClient` is request-scoped on the server](#a-queryclient-is-request-scoped-on-the-server) | query | custom servers that prefetch or `dehydrate` outside the render; startup code and background jobs that use the module client |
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
- **API routes, server actions and middleware** under `createHandler` and Zero have a client of their own for each request, so they can use the module-level client. The page renders in a separate scope and does not see that client: pass data to the page through `ctx.locals`. Code outside any request (startup, background jobs, a custom server) creates its own `new QueryClient()`, or runs in `runWithRequestContext` (example in [Server rendering and per-visitor data](/docs/ssr#server-rendering-and-per-visitor-data)).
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

**Why.** The server and the device should pick the same language for the same person. `@pyreon/i18n` gains `preferredLocales()` (the user's languages, on the web, iOS and Android) and `matchLocale(requested, supported, defaultLocale)`, which ranks by the Unicode CLDR data behind ICU's `LocaleMatcher` (likely scripts and regions, parent locales, language aliases). Zero's `detectLocaleFromHeader`, which reads `Accept-Language`, now delegates to the same `matchLocale`. (In 0.56, `i18nRouting` calls it, in the dev server only. Since 0.57, `zero({ i18n })` does, [in production too](#the-production-server-picks-the-visitors-locale).) It used to match the exact tag, then the first configured locale with the same base language.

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

**What changed.** The first chunk now waits for the render's first flush point (the shell's first real wait, its first 4 KB, or the end of the shell) and carries every `useHead()` registered by then. Later registrations arrive as a small inline script that only browsers run. **By hand:** register a page's title and SEO tags before its first `await` and outside `<Suspense>`, from 0.58 on, give every inline head script its own `key` (without one an inline script is keyed by its position, so a shell script and a late boundary's first inline script share a key and both run; a script with a `src` is keyed by it), and do not set the title in a Suspense fallback. Example and the timing trade-off: [The head in a streamed page](/docs/ssr#the-head-in-a-streamed-page).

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

**By hand:** a middleware that used `isAbortError(e)` for "the request's own signal ended it" also checks `e instanceof TimeoutError`; code that reads `TimeoutError.timeoutMs` (`timeout` before 0.60) handles `undefined`; put error mappers above `dedupe()` in `use`. `retry()` never replays a timeout or a cancellation, also on iOS and Android, where a connect or read timeout used to be retried. In `@pyreon/upload`, `toUploadError` maps a timeout to a retryable `timeout` error (it was a non-retryable `network` error), and a user cancel through `xhrHttpTransport` is an `AbortError`, never a failure. Details: [HTTP → Timeout vs cancellation](/docs/http#timeout-vs-cancellation-inside-a-middleware).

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

## Upgrading from 0.56 to 0.57

0.57 has no codemods: every step below is by hand. If your app has route guards, start there, because a guard that only works in the browser now stops its page on the server. No peer dependency and no minimum version changes. Upgrade the versions together, then read the rows of the summary for the packages you use:

```bash
npx @pyreon/cli@latest upgrade --to 0.57.0 --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to 0.57.0 --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

### 0.57 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [A guard that throws on the server answers 500](#a-guard-that-throws-on-the-server-answers-500) | router, server, zero | apps whose guards read `window`, `localStorage` or a browser-only store; custom servers |
| [`setCookieSource()` no longer takes a string](#setcookiesource-no-longer-takes-a-string) | storage, runtime-server | apps that call it with a string; pages that read an `HttpOnly` cookie in a component |
| [Pages leave as `private, no-cache`](#pages-leave-as-private-no-cache) | zero | apps that use `cacheMiddleware` (every app scaffolded with 0.56 or earlier); apps behind a CDN |
| [`revalidate` has one meaning](#revalidate-has-one-meaning) | zero | apps with `revalidate: 0`, or a route `revalidate` that is not a plain number |
| [The production server picks the visitor's locale](#the-production-server-picks-the-visitors-locale) | zero | apps with `zero({ i18n })` or `i18nRouting()` |
| [The loader cache key covers the query](#the-loader-cache-key-covers-the-query) | router, zero | loaders that read `location.search`; code that builds a cache key by hand; hand-written routers |
| [Server loaders need `serverData()` in a hand-written router](#server-loaders-need-serverdata-in-a-hand-written-router) | router | apps that call `createRouter` themselves and have `hasServerLoader` routes |
| [Middleware sees the page URL on data requests](#middleware-sees-the-page-url-on-data-requests) | zero | middleware that matches `/_pyreon/data`; tests that expect a `302` from it |
| [`validateSearch` is a named export](#validatesearch-is-a-named-export) | zero | route files that put it inside the default export |
| [A conditional keeps its branch](#a-conditional-keeps-its-branch) | compiler, runtime-dom | components in a ternary or `&&` that copy a prop once |
| [`usePayments` results name their operation](#usepayments-results-name-their-operation) | hooks | apps that wire their own store with `connect` |
| [The native HTTP timeout covers the whole call](#the-native-http-timeout-covers-the-whole-call) | http, native-runtime-swift, native-runtime-kotlin | iOS and Android apps with transfers longer than 30 seconds |
| [Native schemas treat `null` and a missing key as the web does](#native-schemas-treat-null-and-a-missing-key-as-the-web-does) | validation, validate, native-runtime-swift, native-runtime-kotlin | iOS and Android apps whose API leaves out `.nullable()` keys |

### Guards and cookies in 0.57

#### A guard that throws on the server answers 500

**Why.** A guard that throws has not allowed the visit. So the server stops there.

**What changed.** A guard (`beforeEnter`, `beforeEach`, or `export const guard` in a Zero route file) and a router route `middleware` run on the server for a page load. They now also run there for the data request that a client navigation sends to a route with a server loader. Their answer decides both:

| On the server, the guard | The page load | The data request |
| --- | --- | --- |
| allows the visit | renders | sends the data |
| returns `false` | renders nothing of the route, as before | `403`, and the navigation is cancelled |
| returns a path, or throws `redirect()` | redirects | redirects |
| throws `notFound()` | a bare `404`, without your not-found page | `404`, and the navigation is cancelled |
| throws anything else | `500 Internal Server Error`, `Cache-Control: no-store` | `500`, and the navigation fails |

A throw is reported to the server's `onError` with the phase `'render'`. No loader runs, ISR stores nothing, and a prerender build records the path as failed. To show your not-found page, throw `notFound()` from the route's loader instead of its guard.

**By hand:** check every guard for what it does on the server. A guard that can only decide in the browser must **pass** on the server, and the data must be protected where the request is: in route middleware or in the loader.

```tsx
// src/routes/admin.tsx

// before: throws on the server, where there is no `window`
import type { NavigationGuard } from '@pyreon/router'

export const guard: NavigationGuard = () => window.localStorage.getItem('role') === 'admin' || '/login'
```

```tsx
// src/routes/admin.tsx

// after
import { isServer } from '@pyreon/reactivity'
import type { NavigationGuard } from '@pyreon/router'
import { requireUser } from '@pyreon/zero/session'

// Runs on the server, for the page and for its data.
export const middleware = requireUser<{ role?: string }>({
  redirectTo: '/login',
  check: (session) => session.get('role') === 'admin',
})

// Runs in both places, and decides in the browser only.
export const guard: NavigationGuard = () =>
  isServer || window.localStorage.getItem('role') === 'admin' || '/login'
```

`requireUser` needs `sessionMiddleware` in your server entry ([signed cookie sessions](/docs/zero#signed-cookie-sessions-pyreonzerosession)). A guard written as `!isServer && isAdmin()` answers `false` on the server, so every client navigation to a route with a server loader is now cancelled: write `isServer || isAdmin()`. The guard's `from` comes from the browser on a data request, so use it for navigation comfort only, never to decide access. From 0.58 on, a loader that reads the request also keeps its page out of the ISR cache ([why](#a-loader-that-reads-ctxrequest-makes-its-page-per-visitor)).

**Custom servers:**

- `runServerLoaders` can also return `{ kind: 'denied', status: 403 | 404 }`, `{ kind: 'guardError', error }` and `{ kind: 'prepareError', error }`. It throws when the router was created at another URL than the path it serves.
- `renderPage` can also return `{ kind: 'guardNotFound' }`: answer 404.
- A renderer built on `prefetchLoaderData` calls `await preloadRoute(router, path, request)` instead, which runs the guards and then the loaders, and rejects when a guard throws.

Details: [the initial navigation](/docs/router#the-initial-navigation), [server loaders](/docs/zero#server-loaders).

#### `setCookieSource()` no longer takes a string

**Why.** The cookies come from the request being rendered.

**What changed.** `setCookieSource('…')` throws a `TypeError`. Under `createHandler` and Zero, `useCookie` reads the visitor's cookies on the server with no setup. A page whose render reads a cookie depends on the visitor, so it answers `Cache-Control: private` and ISR does not store it. Pages that read no cookie are cached as before.

**By hand:** under `createHandler` or Zero, delete the call. In a custom server, pass the request to the render:

```tsx
// before
import { renderToString } from '@pyreon/runtime-server'
import { setCookieSource } from '@pyreon/storage'
import { App } from './App'

export async function render(request: Request) {
  setCookieSource(request.headers.get('cookie') ?? '')
  return renderToString(<App />)
}
```

```tsx
// after
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { App } from './App'

export async function render(request: Request) {
  return runWithRequestContext(() => renderToString(<App />), { request })
}
```

If your server keeps the request in a context of its own, pass an accessor once at startup: `setCookieSource(() => requestStore.getStore()?.headers.get('cookie') ?? '')`.

**Check `HttpOnly` cookies.** The server can now read them in `useCookie`, and the browser cannot. A component that renders one shows different text on the two sides. Read it in a loader or in middleware, and pass on only what the page needs. Details: [cookies on the server](/docs/storage#ssr-support).

### Caching and locales in 0.57

#### Pages leave as `private, no-cache`

**Why.** The scaffold's `cacheMiddleware` marked every page `no-cache`, and the ISR cache does not store such a page. So ISR pages were rendered again on every request. A page's cache header now comes from its render mode.

**What changed.**

- Every page leaves the server as `Cache-Control: private, no-cache`, unless the page or your middleware sets the header. The ISR cache inside your server still stores and serves ISR pages.
- `cacheMiddleware` only applies the `rules` you pass. Its options `pages`, `immutable`, `static` and `staleWhileRevalidate` are gone: passing one logs a warning and does nothing. Your deploy adapter caches the static files.
- A `Cache-Control: public` set by middleware no longer makes ISR store a page for a request that carries a `Cookie` or `Authorization` header.

**By hand:** remove `cacheMiddleware` from the server entry, or keep only its `rules`:

```ts
// src/entry-server.ts, before
import { cacheMiddleware, securityHeaders, varyEncoding } from '@pyreon/zero/cache'
import { createServer } from '@pyreon/zero/server'
import { routes } from 'virtual:zero/routes'

export default createServer({
  routes,
  middleware: [securityHeaders(), cacheMiddleware({ staleWhileRevalidate: 120 }), varyEncoding()],
})
```

```ts
// src/entry-server.ts, after
import { securityHeaders, varyEncoding } from '@pyreon/zero/cache'
import { createServer } from '@pyreon/zero/server'
import { routes } from 'virtual:zero/routes'

export default createServer({
  routes,
  middleware: [securityHeaders(), varyEncoding()],
})
```

Keep the other options your entry passes, such as `apiRoutes` and `routeMiddleware`.

**If a CDN should keep your ISR pages,** say so. A CDN answers without running your middleware, so turn this on only when no app-wide middleware decides who may see a page or changes it per visitor:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    pyreon(),
    zero({ mode: 'isr', isr: { revalidate: 60, sharedCache: { staleWhileRevalidate: 30 } } }),
  ],
})
```

`revalidateTag` and `revalidateNow` clear the cache inside your server only, so purge the CDN as well. Details: [ISR](/docs/zero#isr-incremental-static-regeneration-runtime).

#### `revalidate` has one meaning

**Why.** The app-wide `isr.revalidate` and a route's `export const revalidate` read the same value differently.

**What changed.** Both now follow one table, and the route's value wins:

| Value | Meaning |
| --- | --- |
| a number of seconds | fresh for that long; after that, the stored page is served while a new one renders |
| `0` | never cached, rendered on every request |
| `false` | cached until you revalidate it yourself |
| left out of an `isr` block | 60 seconds |

A route's value must be a number or `false` written out in the file. Anything else is a `[Pyreon]` build error that names the route. A negative or infinite number in the `isr` options is an error at startup.

**By hand:**

```ts
// src/routes/news.tsx, before
export const revalidate = 60 * 60
// after
export const revalidate = 3600
```

If you set `isr: { revalidate: 0 }` to always serve the stored page and refresh it in the background, use `1`. Details: [ISR in SSR apps](/docs/ssr#isr-incremental-static-regeneration).

#### The production server picks the visitor's locale

**Why.** Only the dev server sent a visitor from `/` to their language. Production showed everyone the default locale.

**What changed.** With `zero({ i18n })`, a page load of `/` answers a `302` to the visitor's locale, in dev and in production. The locale cookie decides first, then `Accept-Language`. With the default strategy, a visitor of the default locale stays at `/`. Other URLs are never redirected, and a static site still serves the default locale at `/`. `i18nRouting()` does nothing any more and logs a warning.

**By hand:** remove `i18nRouting()` and move its options into `zero({ i18n })`:

```ts
// vite.config.ts, before
import pyreon from '@pyreon/vite-plugin'
import zero, { i18nRouting } from '@pyreon/zero/server'
import { defineConfig } from 'vite'

const i18n = { locales: ['en', 'de'], defaultLocale: 'en' }

export default defineConfig({
  plugins: [pyreon(), zero({ i18n }), i18nRouting({ ...i18n, cookieName: 'lang' })],
})
```

```ts
// vite.config.ts, after
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon(), zero({ i18n: { locales: ['en', 'de'], defaultLocale: 'en', cookieName: 'lang' } })],
})
```

To keep serving `/` to everyone without a redirect, add `detectLocale: false`. The `LocaleStore` type of `@pyreon/zero/i18n-routing` is removed; `useLocale()` reads the locale from the URL. Details: [i18n in Zero](/docs/zero#i18n).

### Routing and data in 0.57

#### The loader cache key covers the query

**Why.** The default key was the path and the params. A loader that reads the query got the cached result of `?page=1` for `?page=2`.

**What changed.** The default key is now the path, the params and the whole query, so a loader runs again when any query parameter changes. The page stays mounted, and the new data arrives through `useLoaderData()`. With `loaderKeys: queryReadKeys()` the key covers only the parameters a loader reads through `ctx.query`: a layout's loader that reads none does not run again, and `utm_source` refetches nothing. Zero turns this on for you.

**By hand:**

- A loader that reads the query from `location.search` reads it from `query` instead, or gets a `loaderKey`:

  ```ts
  import type { LoaderContext } from '@pyreon/router'

  // before
  export const loader = async () => {
    const q = new URLSearchParams(window.location.search).get('q') ?? ''
    return (await fetch(`https://api.example.com/search?q=${encodeURIComponent(q)}`)).json()
  }

  // after
  export const loader = async ({ query, signal }: LoaderContext) => {
    const q = encodeURIComponent(query.q ?? '')
    return (await fetch(`https://api.example.com/search?q=${q}`, { signal })).json()
  }
  ```

- Code that calls `router.invalidateLoader()` with a default key it built itself passes a predicate, or the route gets a `loaderKey`:

  ```ts
  // before
  router.invalidateLoader('/search:{}')
  // after: every cached query of /search
  router.invalidateLoader((key) => key.startsWith('/search:'))
  ```

  A key starts with the `path` as the route record has it. For a nested record with `path: 'search'`, that is `search:`.

- A router you create yourself passes `queryReadKeys()` if its layouts have loaders. The example is in the next section.

Details: [loader cache](/docs/router#loader-cache).

#### Server loaders need `serverData()` in a hand-written router

**Why.** The code that asks the server for loader data is now a separate value, so an app without server loaders does not ship it.

**By hand:** only if you call `createRouter` yourself and have routes with `hasServerLoader`. Zero's generated routes already do this. Without it, a navigation to such a route fails with a `[Pyreon Router]` error that names the fix.

```ts
import { createRouter, queryReadKeys, serverData } from '@pyreon/router'
import { routes } from './routes'

// before
export const router = createRouter({ routes, mode: 'history' })

// after
export const router = createRouter({
  routes,
  mode: 'history',
  serverData: serverData(),
  loaderKeys: queryReadKeys(),
})
```

Details: [server loaders in the router](/docs/router#server-loaders-single-fetch).

#### Middleware sees the page URL on data requests

**Why.** A client navigation to a route with a server loader asks `/_pyreon/data` for the data. Middleware sees the address of the page for it, so one rule covers a page and its data.

**What changed.** `ctx.url` and `ctx.path` now show the page. A redirect from middleware reaches the client as `{ "redirect": { "to", "status" } }` with status 200, and the router follows it. Any other answer, such as a 401 page, makes the browser load the page as a document.

**By hand:** middleware that looked for `/_pyreon/data` uses `dataRequestOf(ctx)`. It returns `null` for a normal request. `requestUrl(ctx)` gives the address the request was sent to.

```ts
import type { MiddlewareContext } from '@pyreon/server'
import { dataRequestOf } from '@pyreon/zero/server'

// before
export const countPageViews = (ctx: MiddlewareContext) => {
  if (ctx.url.pathname.startsWith('/_pyreon/data')) return
  console.log('page view', ctx.url.pathname)
}

// after
export const countPageViews = (ctx: MiddlewareContext) => {
  if (dataRequestOf(ctx)) return
  console.log('page view', ctx.url.pathname)
}
```

A test that expected a raw `302` from `/_pyreon/data` checks the JSON answer instead.

#### `validateSearch` is a named export

**Why.** The router needs the validator before the page's code has loaded. Inside the default export it was never read, and `useValidatedSearch()` was always `{}` in a file-routed app.

**By hand:** export it by name. A `validateSearch` that exists only inside the default export is now a build error that names the file.

```tsx
// src/routes/search.tsx
import { useValidatedSearch } from '@pyreon/router'

export const validateSearch = (raw: Record<string, string>) => ({ page: Number(raw.page ?? 1) })

export default function SearchPage() {
  const search = useValidatedSearch<{ page: number }>()
  return <p>Page {search().page}</p>
}
```

If you exported it by name before, it now starts to work: guards and components see the validated values. Details: [route module exports](/docs/zero#route-module-exports).

### Components and hooks in 0.57

#### A conditional keeps its branch

**Why.** `{n() > 5 ? <input /> : <span />}` built a new input whenever `n` changed, even from 6 to 7, and the typed text was lost.

**What changed.** A compiled `{test ? <A /> : <B />}` or `{test && <A />}` now keeps the branch on screen until the condition changes between true and false. A component in that branch is no longer created again on every change.

**By hand:** a component that copies a prop once, in a destructure or a `const`, used to get the new value because it was created again. Read the prop where you use it:

```tsx
import { signal } from '@pyreon/reactivity'

const n = signal(6)

// before: `value` is read once and now stays at 6
function Badge({ value }: { value: number }) {
  return <b>{value}</b>
}

// after
function Badge(props: { value: number }) {
  return <b>{props.value}</b>
}

export const Score = () => <p>{n() > 5 ? <Badge value={n()} /> : <span>low</span>}</p>
```

Not every shape is kept. A branch that reads a member while it is built (`id={row.id}`), a nested ternary, and `||` or `??` still build the branch again.

#### `usePayments` results name their operation

**Why.** A slow restore could clear the error of a newer purchase, because a result did not say which operation it belonged to.

**What changed.** Each purchase, restore and catalog load starts with a token, and its result is reported with that token. **An app that uses `connectStore()` needs no change.**

**By hand:** an app that wires its own store with `connect`:

```ts
import { usePayments } from '@pyreon/hooks'
import { store } from './store'

const pay = usePayments()

// before
pay.connect(() => ({
  purchase: (id) => store.buy(id).then(() => pay.purchaseSucceeded(id), (e) => pay.purchaseFailed(String(e))),
  restore: () => store.restorePurchases().then((ids) => pay.restored(ids), (e) => pay.purchaseFailed(String(e))),
}))
store.products().then((products) => pay.productsLoaded(products))

// after
pay.connect(() => ({
  purchase: (p) =>
    store.buy(p.productId).then(() => pay.purchaseSucceeded(p), (e) => pay.purchaseFailed(p, String(e))),
  restore: (r) =>
    store.restorePurchases().then((ids) => pay.restored(r, ids), (e) => pay.restoreFailed(r, String(e))),
}))
const load = pay.productsStarted()
store.products().then((products) => pay.productsLoaded(load, products), (e) => pay.productsFailed(load, String(e)))
```

Use `entitled(ids)` for ownership that nobody asked for just now, such as a check at app start. Swift and Kotlin code uses the same names. Details: [`usePayments`](/docs/hooks#usepayments).

### Native targets in 0.57

#### The native HTTP timeout covers the whole call

**Why.** On the web, `timeoutMs` in `@pyreon/http` limits the whole call. On iOS it only limited the time without any data, and on both platforms each retry started a new one.

**What changed.** The default of 30 seconds is now the limit for the whole call on iOS and Android, with every retry and every wait between them. A call that takes longer fails with `PyreonHttpTimeoutError`.

**By hand:** give long uploads and downloads their own limit, as a number written in the source, or `false` for none:

```ts
import { createHttp } from '@pyreon/http'

const api = createHttp({ baseUrl: 'https://api.example.com' })

// before: on iOS this could run for minutes
export const uploadVideo = api.endpoint('POST /videos')
// after
export const uploadVideo = api.endpoint('POST /videos', { timeoutMs: 300_000 }) // `timeout` before 0.60
```

Swift or Kotlin code that catches the platform's own timeout error for these calls catches `PyreonHttpTimeoutError` instead. Details: [timeouts](/docs/http#timeout-vs-cancellation-inside-a-middleware).

#### Native schemas treat `null` and a missing key as the web does

**Why.** The same schema accepted different JSON on the web and on a device.

**What changed on iOS and Android.**

- `.nullable()` accepts `null` and still needs the key. A **missing** key now fails.
- `.nullish()` and `.nullable().optional()` accept both.
- `.default(value)` fills in a missing key.
- On Android, a list with an element of the wrong type fails in `parse`, not later when you read it.

**By hand:** if your API leaves a key out instead of sending `null`, say so in the schema:

```ts
import { s } from '@pyreon/validate'

// before
export const Pet = s.object({ name: s.string(), tag: s.string().nullable() })
// after: `tag` may be null or missing
export const Pet = s.object({ name: s.string(), tag: s.string().nullish() })
```

Swift or Kotlin code that catches `PyreonSchemaError.missingOrWrongType` (`MissingOrWrongType`) catches `missing` and `wrongType` (`Missing`, `WrongType`).

### New in 0.57

- `currentRequest()` from `@pyreon/server` returns the request your server code runs in. Reading it while a page renders makes that page per-visitor. See [`currentRequest`](/docs/reference/server#currentrequest-function).
- `createApp`, `startClient` and `startClientLazy` take `onError`, which hears of every failed navigation. Without it, Zero logs them. See [the client entry](/docs/zero#special-files).
- `lazyValidateSearch()` loads a search validator together with its page, for a router you write yourself. In 0.60 it is named `lazySearch()`.
- `aiPlugin()` also writes `/.well-known/openapi.yaml` in a build. See [other build-time plugins](/docs/zero#other-build-time-plugins).
- `create-zero` writes an `AGENTS.md` by default, and `@pyreon/mcp` describes each of its tools to your assistant. See [AI tooling](/docs/create-zero#ai-tooling).

### Fixes in 0.57 that change output

- **Theme and locale on the server.** `setTheme`, `setSSRThemeDefault` and `setLocale` called during a request affect that request only. Called at startup, they set the default for every request.
- **Error handlers.** `registerErrorHandler` called during a server request hears only that request's errors and is removed when it ends. Register a handler for the whole server at startup.
- **Failed data requests.** When the data of a client navigation cannot be loaded, `push()` rejects, the target page does not appear, and `loading()` goes back to `false`. An answer that is a page instead of data loads as a document.
- **Back and Forward.** A step that throws is reported to `onError`, and the URL returns to the page on screen.
- **Compiler.** JSX in a parameter default, a decorator or a TypeScript `namespace` is compiled like any other JSX, so its signals stay live.

## Upgrading from 0.57 to 0.58

0.58 has no codemods. The two changes to check first are loaders that read the request, and server actions you call directly. No peer dependency and no minimum version changes. Upgrade the versions together:

```bash
npx @pyreon/cli@latest upgrade --to 0.58.0 --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to 0.58.0 --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

### 0.58 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [A loader that reads `ctx.request` makes its page per-visitor](#a-loader-that-reads-ctxrequest-makes-its-page-per-visitor) | router, runtime-server, zero, zero-content | ISR pages whose loader reads or destructures `request`; apps with a session in `cacheKey` |
| [A direct action call returns its failure](#a-direct-action-call-returns-its-failure) | zero | code that awaits an action in `try`/`catch`; callers on another origin; proxies in front of actions |
| [A repeated query key keeps its first value](#a-repeated-query-key-keeps-its-first-value) | router, native-router-swift, native-router-kotlin | apps that relied on the last value |
| [`useRoute()` waits for the guards](#useroute-waits-for-the-guards) | router | app shells that read `meta` or `matched` outside `<RouterView>` |
| [A guard returns a path instead of navigating](#a-guard-returns-a-path-instead-of-navigating) | router | guards that call `push()` or `replace()` |
| [`useStore()` is removed from `@pyreon/feature`](#usestore-is-removed-from-pyreonfeature) | feature | apps that use it; apps that import `@pyreon/store` without declaring it |
| [Store state has a new way to the browser](#store-state-has-a-new-way-to-the-browser) | server, store | custom clients that read `window.__PYREON_STORE_STATE__` |
| [Head tags get clearer keys](#head-tags-get-clearer-keys) | head | tests and scripts that read `data-pyreon-head`; layouts and pages that both set a canonical link |
| [The linter reports an `id` next to `register()`](#the-linter-reports-an-id-next-to-register) | lint, form | apps that run `pyreon lint` and set their own `id` on a registered field |

### Requests and actions in 0.58

#### A loader that reads `ctx.request` makes its page per-visitor

**Why.** What a loader reads from the request can differ for every visitor. So such a page is rendered for each request.

**What changed.** When a loader, a layout loader or a server loader reads `ctx.request` while a page renders, the response is `Cache-Control: private` and ISR never stores the page. This holds with your own `cacheKey` too. Every read counts:

- `new URL(ctx.request.url)`,
- destructuring it, `({ request }) => …`, even if you do not use it,
- spreading the context, `{ ...ctx }`,
- passing it on, as in `getSession({ request })`.

A page whose loaders never read it is cached as before.

**By hand:** read the URL through `params` and `query`:

```ts
import type { LoaderContext } from '@pyreon/router'
import { getPost } from '../posts'

// before: read the request only for its URL
export const loader = async ({ request }: LoaderContext) =>
  getPost(new URL(request!.url).searchParams.get('id') ?? '')

// after: the page stays cached
export const loader = async ({ query }: LoaderContext) => getPost(query.id ?? '')
```

Then check these four cases:

- **A redirect that depends on the visitor** (a sign-in check) belongs in route middleware. Middleware runs for every request, in front of the cache. The page stays cached as long as the middleware puts nothing about the visitor in `ctx.locals`. Zero's signed session counts as such: a visitor who has one gets a fresh page.
- **A page that really is personal** renders on each request. Give it `export const renderMode = 'ssr'`, or keep the page the same for everyone and put the personal part in a [server island](/docs/zero#server-islands). A `cacheKey` built from the session no longer caches such pages.
- **Preview mode:** pass the whole context, not the request. Public visitors then still get the cached page:

  ```ts
  import type { LoaderContext } from '@pyreon/router'
  import { getCollection } from '@pyreon/zero-content'

  // before
  export const loader = async ({ request }: LoaderContext) => getCollection('blog', { request })
  // after
  export const loader = async (ctx: LoaderContext) => getCollection('blog', ctx)
  ```

  `isPreview(ctx)` works the same way.
- **Code that copies a loader context** copies its property descriptors: `Object.defineProperties({}, Object.getOwnPropertyDescriptors(ctx))`.

Details: [`LoaderContext`](/docs/router#loadercontext), [server rendering and per-visitor data](/docs/ssr#server-rendering-and-per-visitor-data).

#### A direct action call returns its failure

**Why.** The type of an action says that it can return an `ActionFailure`. In the browser, the same call threw instead, and the field errors were lost.

**What changed.** For `await createPost(input)` in the browser:

| The action | The call |
| --- | --- |
| returns a value | resolves with it (`undefined` when it returns nothing; it was `null`) |
| returns `fail(status, data)`, or its schema refuses the input | resolves with an `ActionFailure` |
| redirects inside the app | starts the navigation, then rejects with the redirect error |
| throws, or middleware refuses the request | rejects; a refusal reads `[Pyreon] Action failed: HTTP <status>` |

**By hand:** check the result for a failure, and let a redirect pass:

```ts
import { isActionFailure, isRedirectError } from '@pyreon/zero/actions'
import { createPost } from './actions'
import { showError, showFieldErrors } from './messages'

// before
export async function save(title: string) {
  try {
    await createPost({ title })
  } catch (e) {
    showError((e as Error).message) // a failed validation ended here, without its fields
  }
}

// after
export async function save(title: string) {
  try {
    const result = await createPost({ title })
    if (isActionFailure(result)) showFieldErrors(result.data)
  } catch (e) {
    if (isRedirectError(e)) return // the router is already on its way
    showError((e as Error).message)
  }
}
```

Three more cases:

- **Files.** A direct call refuses an argument that holds a `File`, a `Blob` or `FormData`. Send files with `<Form>` or `useSubmission(action).submit(formData)`.
- **A proxy or host in front of `/_zero/actions/*`** must let the `X-Zero-Action-Answer` response header through.
- **A page on another origin** needs two more headers in your CORS setup:

  ```ts
  import { corsMiddleware } from '@pyreon/zero/cors'

  export const cors = corsMiddleware({
    origin: ['https://app.example.com'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Zero-Action'],
    exposedHeaders: ['X-Zero-Action-Answer'],
  })
  ```

Details: [calling an action directly](/docs/zero#calling-an-action-directly).

### Routing in 0.58

#### A repeated query key keeps its first value

**Why.** `URLSearchParams.get()` returns the first value of a repeated key, and the router returned the last. Two parts of an app could read the same URL differently.

**What changed.** For `/list?tag=a&tag=b`, `query.tag` is now `'a'` (it was `'b'`). This covers `parseQuery`, `useRoute().query`, the `query` of loaders and guards, and the input of `validateSearch`, on the web, iOS and Android.

**By hand:** only if your app sends a key more than once. To get every value, parse the query of the URL yourself:

```ts
import { parseQueryMulti } from '@pyreon/router'

// before: the router's query, which held the last ?tag=
export const tagOf = (query: Record<string, string>) => query.tag
// after: every ?tag= of a URL, for example ['a', 'b']
export const tagsOf = (url: URL) => parseQueryMulti(url.search.slice(1)).tag
```

In middleware the URL is `ctx.url`; in the browser it is `new URL(window.location.href)`. Details: [`parseQueryMulti`](/docs/router#parsequerymulti).

#### `useRoute()` waits for the guards

**Why.** What a page is about is known once its guards have let the visitor in.

**What changed.** Until the first navigation is approved, `useRoute()` and `router.currentRoute()` give the path, the params and the query, but an empty `meta` and no `matched` records.

**By hand:** a header or a breadcrumb outside `<RouterView>` needs a fallback for that moment:

```tsx
import { useRoute } from '@pyreon/router'

// before
export function AppHeader() {
  const route = useRoute()
  return <h1>{route().meta.title}</h1>
}

// after
export function AppHeader() {
  const route = useRoute()
  return <h1>{route().meta.title ?? 'My app'}</h1>
}
```

Details: [the initial navigation](/docs/router#the-initial-navigation).

#### A guard returns a path instead of navigating

**Why.** Two guards that called `push()` on each other ran forever on the server.

**What changed.** On the server, navigations that a guard, middleware, loader or `afterEach` starts now count towards the limit of 10 redirects. Past it, the request answers 500. (0.59 also stops such a loop in the browser.)

**By hand:** return the path:

```ts
import { router } from './router'
import { isSignedIn } from './session'

// before
router.beforeEach((to) => {
  if (to.meta.requiresAuth && !isSignedIn()) {
    router.push('/login')
    return false
  }
})

// after
router.beforeEach((to) => {
  if (to.meta.requiresAuth && !isSignedIn()) return '/login'
})
```

Details: [redirect loops](/docs/router#redirect-loops).

### Data, stores and forms in 0.58

#### `useStore()` is removed from `@pyreon/feature`

**Why.** Its `items` and `loading` were never filled, so `select(id)` found nothing. The rows are already in the query cache.

**By hand:** keep the selected id in a signal:

```tsx
import { computed, signal } from '@pyreon/reactivity'
import { posts } from './features'

// before
const { store } = posts.useStore()
store.select('42')
store.selected()?.title
store.clear()

// after
const list = posts.useList()
const selectedId = signal<string | null>(null)
const selected = computed(() => list.data()?.find((post) => post.id === selectedId()))
selectedId.set('42')
selected()?.title
selectedId.set(null)
```

`store.items()` becomes `list.data()`, and `store.loading()` becomes `list.isPending()`. For the full record, use `posts.useById(selectedId)`, which sends its own request. The `FeatureStore` type is gone as well. `@pyreon/feature` no longer installs `@pyreon/store`: if you import that package, add it to your `package.json`. Details: [selection](/docs/feature#selecting-a-record-from-a-list).

#### Store state has a new way to the browser

**Why.** Only pages rendered as a string sent their store state. A streamed page sent none, so its stores started empty in the browser.

**What changed.** The server sends store state in both modes, through scripts that `@pyreon/store` reads by itself. `renderPage` no longer writes `window.__PYREON_STORE_STATE__`.

**By hand:** only if your own client code read that variable. Delete these lines. A file that uses a store imports `@pyreon/store`, and that import picks up the state:

```ts
// before
import { hydrateStores } from '@pyreon/store'

declare global {
  interface Window {
    __PYREON_STORE_STATE__?: unknown
  }
}
hydrateStores(window.__PYREON_STORE_STATE__)
```

A fully custom server can still write the result of `dehydrateStores()` itself and call `hydrateStores()` in the browser. Streamed pages now carry the state of every store the request used, so check that a store with private values is defined with `{ ssr: false }`. Details: [sending store state to the browser](/docs/store#sending-store-state-to-the-browser), [keeping a store out of the page](/docs/store#keeping-a-store-out-of-the-page-ssr-false).

#### Head tags get clearer keys

**Why.** Some tags were matched by their position or by a name that another kind of tag used too, so one could replace the other.

**What changed.**

- A page has one canonical link: the page's replaces the layout's, whatever the URL. Both used to be written.
- Other links are the same tag only when `rel`, `href`, `hreflang`, `type`, `media` and `sizes` all match, so an `en-US` alternate and `x-default` can point to the same URL.
- `script`, `style`, `noscript`, `meta` and `link` entries take a `key`. It is never written to the page.
- The value of the `data-pyreon-head` attribute now starts with the kind of tag, for example `meta:description`.

**By hand:** a test or script that looks for `[data-pyreon-head="description"]` needs the new value; `meta[name="description"]` works in every version. If two components each register an inline script, give each one a `key`:

```ts
import { useHead } from '@pyreon/head'

// before: keyed by position, so two components could replace each other's script
useHead({ script: [{ children: 'window.consent = true' }] })
// after
useHead({ script: [{ key: 'consent', children: 'window.consent = true' }] })
```

Details: [key generation rules](/docs/head#key-generation-rules).

#### The linter reports an `id` next to `register()`

**Why.** `register()` returns the field's `id`. Your own `id` next to it breaks the link to the label, or the focus on the first error.

**By hand:** `pyreon/no-id-with-register-spread` is on in the `recommended` preset, as a warning. Remove your `id` and take the label's props from the form:

```tsx
// before
<label for="email">Email</label>
<input id="email" {...form.register('email')} />

// after
<label {...form.labelProps('email')}>Email</label>
<input {...form.register('email')} />
```

### New in 0.58

- `loadMore()` from `@pyreon/virtual` loads the next page of an infinite list: `more: loadMore(query)`. See [infinite scrolling](/docs/virtual#infinite-scrolling-pattern).
- Hot reload keeps the value of top-level signals in your `.ts` and `.js` modules, not only in component files. See [HMR](/docs/vite-plugin#signal-preserving-hmr).
- `create-zero` writes matching AI guidance for `--compat` projects, and at the repository root for the monorepo template. See [AI tooling](/docs/create-zero#ai-tooling).

### Fixes in 0.58 that change output

- **Cookies reach every answer.** A cookie that middleware, a loader or an action sets now also goes out with a redirect, a 401, an API route's answer and an action's answer. Such an answer becomes `private` and is not cached, unless it grants shared caching itself; then it goes out unchanged, without the cookie. Several `Set-Cookie` headers on one answer all arrive on Node.
- **A refused `revalidate()` reloads the page.** When the server no longer allows the page, for example after a sign-out, the old data does not stay on screen. When the loader itself fails, the data stays and `revalidate()` rejects.
- **Data requests** carry the page's query exactly as written. A target with a raw control character or a trailing space answers 400.
- **`loading()`** always goes back to `false`, also after a throw or while a lazy page loads.
- **Links and redirects** that fail are reported once to `onError`, not as an unhandled rejection.
- **Zero Content** renders a line break in the source next to a link or bold text as a space. Before, the words ran together.
- **Plain Mode** rewrites reads in parameter defaults, class fields and decorators too. It does not rewrite inside `namespace` bodies or `enum` values: write `count()` there.

## Upgrading from 0.58 to 0.59

0.59 has no codemods. The change to read first is `<ErrorBoundary>`, which now also works while the server renders. No peer dependency and no minimum version changes. Upgrade the versions together:

```bash
npx @pyreon/cli@latest upgrade --to 0.59.0 --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to 0.59.0 --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

### 0.59 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [`<ErrorBoundary>` works on the server](#errorboundary-works-on-the-server) | core, runtime-server, server, zero | fallbacks that use browser globals; monitoring that counts 500 answers; custom servers on `renderPage` |
| [`<ErrorBoundary>` lets `redirect()` and `notFound()` pass](#errorboundary-lets-redirect-and-notfound-pass) | core, router | fallbacks that handle either of them |
| [`lazy()` loads on first use](#lazy-loads-on-first-use) | core, react-compat, preact-compat | apps that relied on the early download |
| [`watch()` tracks only its source](#watch-tracks-only-its-source) | reactivity, hooks, vue-compat, solid-compat | callbacks that read a second signal and expected to run again for it |
| [Custom elements get attributes by default](#custom-elements-get-attributes-by-default) | runtime-dom, compiler | web components used through `h()` |
| [`corsMiddleware` with credentials needs its origins](#corsmiddleware-with-credentials-needs-its-origins) | zero | apps that pass `credentials: true` without `origin`, or with `'*'` |
| [Header middleware covers API routes](#header-middleware-covers-api-routes) | zero | API routes that are shown in a frame |
| [`retry()` repeats only network failures](#retry-repeats-only-network-failures) | http, feature | custom http middleware and custom `fetcher`s |
| [vue-compat reads the `props` option](#vue-compat-reads-the-props-option) | vue-compat | components with a `default` or a `Boolean` prop |
| [Native web view, audio and video code moved](#native-web-view-audio-and-video-code-moved) | primitives, hooks, native-cli | iOS and Android apps that list native source folders by path |
| [Rebuild libraries that ship compiled templates](#rebuild-libraries-that-ship-compiled-templates) | compiler, runtime-dom | library authors |

### Errors and loading in 0.59

#### `<ErrorBoundary>` works on the server

**Why.** With string rendering, the default, one component that threw on the server failed the whole page, even inside a boundary.

**What changed.** The server now renders the boundary's `fallback` in place of the failed children, and the rest of the page stays. In the browser, hydration keeps that fallback, and `reset()` renders the children again.

| What shows | Status of the page |
| --- | --- |
| the fallback of an `<ErrorBoundary>` | unchanged, usually 200 (it was 500) |
| the route's error page (`errorComponent`, Zero's `_error.tsx`, a page's `error` export) | 500 |
| the fallback of a `<NotFoundBoundary>` for a component's `notFound()` | 404 |

A page that shows an error fallback answers `Cache-Control: no-store`, ISR does not store it, and a prerender build records the path as failed. In stream mode, a failure after the headers went out cannot change the status or the headers any more.

**By hand:**

- **Fallbacks run on the server.** Keep `window`, `document` and the like out of them, or read them in `onMount`.
- **In production, the server's fallback gets a general error,** not the one that was thrown. Show your own text, and read the details in your error reports:

  ```tsx
  import { ErrorBoundary } from '@pyreon/core'
  import { Feed } from './Feed'

  // before
  export const SafeFeed = () => (
    <ErrorBoundary fallback={(err) => <p>{(err as Error).message} on {window.location.pathname}</p>}>
      <Feed />
    </ErrorBoundary>
  )

  // after
  export const SafeFeed = () => (
    <ErrorBoundary
      fallback={(_err, reset) => (
        <p>
          The feed did not load. <button onClick={reset}>Try again</button>
        </p>
      )}
    >
      <Feed />
    </ErrorBoundary>
  )
  ```

- **Monitoring.** A failed part of a page no longer shows up as a 500. Each error reaches `registerErrorHandler`, the `onError` of `createHandler` or `createServer`, and the server log once.
- **Custom servers.** The `status` of a `renderPage` result is now a `number` (it was `200 | 404`), and the result says `showedFallback`. Do not cache a page where that is `true`.

Details: [server rendering](/docs/core#errorboundary).

#### `<ErrorBoundary>` lets `redirect()` and `notFound()` pass

**Why.** They steer the navigation and are not errors, and a boundary in between used to swallow them.

**What changed.** A plain `<ErrorBoundary>` no longer catches them, in the browser or on the server. A `notFound()` from a component goes to the nearest `<NotFoundBoundary>`. A `redirect()` from a component that renders on the server becomes a real redirect; in stream mode, after the headers went out, the page redirects in the browser instead.

**By hand:** move the not-found case out of the fallback, and drop the redirect case:

```tsx
// before
import { ErrorBoundary } from '@pyreon/core'
import { isNotFoundError, isRedirectError, RouterView } from '@pyreon/router'

export const Main = () => (
  <ErrorBoundary
    fallback={(err) => {
      if (isRedirectError(err)) throw err
      return isNotFoundError(err) ? <h1>Not found</h1> : <h1>Something went wrong</h1>
    }}
  >
    <RouterView />
  </ErrorBoundary>
)
```

```tsx
// after
import { ErrorBoundary } from '@pyreon/core'
import { NotFoundBoundary, RouterView } from '@pyreon/router'

export const Main = () => (
  <NotFoundBoundary fallback={() => <h1>Not found</h1>}>
    <ErrorBoundary fallback={() => <h1>Something went wrong</h1>}>
      <RouterView />
    </ErrorBoundary>
  </NotFoundBoundary>
)
```

Details: [what a boundary does not catch](/docs/core#errorboundary).

#### `lazy()` loads on first use

**Why.** A `lazy()` at the top of a module downloaded its code even when the component never appeared. And one failed download broke the component until the next page load.

**What changed.** `lazy()` from `@pyreon/core` starts the download when the component first renders, and tries again after a failure. The same goes for `lazy` in `@pyreon/react-compat` and `@pyreon/preact-compat`. The router's `lazy()` for routes is a different function and does not change.

**By hand:** if you want the code early, ask for it:

```tsx
import { lazy } from '@pyreon/core'

// before: the download started here
const Settings = lazy(() => import('./Settings'))

// after: start it when the visitor is likely to need it
export const SettingsLink = () => (
  <a href="/settings" onPointerEnter={() => Settings.preload()}>
    Settings
  </a>
)
```

A `lazy()` component inside another one now starts to load only after the outer one has rendered. Call the inner one's `preload()` to load both together. Details: [how `lazy` works](/docs/core#lazy).

#### `watch()` tracks only its source

**Why.** The docs said so, but a signal that the callback read made the callback run again too.

**What changed.** Only the first argument of `watch()` is tracked. The same goes for `useUpdateEffect` from `@pyreon/hooks`, for `watch` with `flush: 'sync'` in `@pyreon/vue-compat`, and for `on()` in `@pyreon/solid-compat`.

**By hand:** put every value that should run the callback into the source:

```ts
import { signal, watch } from '@pyreon/reactivity'
import { load } from './api'

const query = signal('')
const page = signal(1)

// before: also ran when `page` changed, because the callback reads it
watch(() => query(), (q) => {
  load(q, page())
})

// after
watch(() => [query(), page()] as const, ([q, p]) => {
  load(q, p)
})
```

Details: [`watch`](/docs/reactivity#watch).

#### Custom elements get attributes by default

**Why.** The compiled path and `h()` disagreed. Through `h()`, `count={1}` on a custom element set a property, so an element that only watches its attributes never saw it.

**What changed.** Both paths follow one rule now. A value becomes a **property** when it is an object or a function, or when the element really has a property of that name. Everything else becomes an **attribute**. Names with a hyphen are always attributes.

**By hand:** check web components whose class is defined **after** they are on the page. Until then a string or number is written as an attribute, not as a property. Import the class before you render the element:

```ts
import { h } from '@pyreon/core'
import './my-counter' // customElements.define('my-counter', …) runs first

export const Counter = () => h('my-counter', { count: 1 })
```

Details: [custom elements](/docs/runtime-dom#custom-elements).

### HTTP and headers in 0.59

#### `corsMiddleware` with credentials needs its origins

**Why.** Browsers refuse `*` together with credentials, so such requests already failed.

**What changed.** `corsMiddleware({ credentials: true })` without an `origin`, or with `origin: '*'`, throws a `[Pyreon]` error when it is created.

**By hand:** name the origins, as a list or as a function `(origin) => boolean`:

```ts
import { corsMiddleware } from '@pyreon/zero/cors'

// before
export const cors = corsMiddleware({ credentials: true })
// after
export const cors = corsMiddleware({ credentials: true, origin: ['https://app.example.com'] })
```

#### Header middleware covers API routes

**Why.** `corsMiddleware`, `securityHeaders`, `varyEncoding` and `rateLimitMiddleware` only reached pages and Zero's own endpoints. A call to an API route from another origin was blocked by the browser, although CORS was set up.

**What changed.** Their headers go on every answer. A header the answer sets itself wins.

**By hand:** with `securityHeaders()`, API routes now answer `X-Frame-Options: DENY` too. A route that is shown in a frame sets its own value:

```ts
// src/routes/api/widget.ts

// before
export const GET = () =>
  new Response('<p>Widget</p>', { headers: { 'content-type': 'text/html' } })

// after
export const GET = () =>
  new Response('<p>Widget</p>', {
    headers: { 'content-type': 'text/html', 'x-frame-options': 'SAMEORIGIN' },
  })
```

If you set CORS headers by hand in an API route, you can keep them or remove them. Details: [Zero's middleware](/docs/zero#middleware).

#### `retry()` repeats only network failures

**Why.** `retry()` repeated every error without a status, also one your own code threw on purpose. And a custom `fetcher`'s own error reached the app wrapped in a `NetworkError`.

**What changed.** `retry()` repeats a call that never got an answer (a `NetworkError`), and the same status codes as before. Every other error passes through once, unchanged.

**By hand:** if a middleware or a `fetcher` of yours reports a lost connection with its own error, throw a `NetworkError`:

```ts
import { createHttp, NetworkError, type HttpMiddleware } from '@pyreon/http'
import { retry } from '@pyreon/http/middleware'
import { tunnel } from './tunnel'

const throughTunnel: HttpMiddleware = async (req, next) => {
  // before: throw new Error('tunnel closed')
  if (!tunnel.open) throw new NetworkError(new Error('tunnel closed'))
  return next(req)
}

export const api = createHttp({ baseUrl: 'https://api.example.com', use: [retry(), throughTunnel] })
```

With `defineFeature({ fetcher })`, code that looked for your error in `error.cause` checks the error itself: `error instanceof MyApiError`. Details: [http errors](/docs/http#errors).

### Compat and native targets in 0.59

#### vue-compat reads the `props` option

**Why.** `defineComponent({ props })` ignored defaults and types.

**What changed.** As in Vue, a `default` applies when a prop is missing or `undefined`, and a missing `Boolean` prop is `false` (it was `undefined`). In development, a missing `required` prop, a wrong type and a failed `validator` log a warning. The array form (`props: ['title']`) declares those names, so they are no longer in `attrs`.

**By hand:** check code that tests for `undefined`:

```tsx
import { defineComponent } from '@pyreon/vue-compat'

export const Tag = defineComponent<{ label?: string; closable?: boolean }>({
  props: { label: { type: String, default: 'New' }, closable: Boolean },
  setup(props) {
    // before: `props.closable === undefined` when the parent leaves it out
    // after: it is `false`, and `props.label` is 'New'
    return () => <span>{props.closable ? `${props.label} ×` : props.label}</span>
  },
})
```

Details: [vue-compat components](/docs/vue-compat#components).

#### Native web view, audio and video code moved

**Why.** `<WebView>`, `<Audio>` and `<Video>` belong to `@pyreon/primitives`, but their Swift and Kotlin code was in `@pyreon/hooks`. An app without that package did not build.

**An app that uses `pyreon-native wire` needs no step.** Every app made with `create-multiplatform` uses it. Upgrade `@pyreon/primitives`, `@pyreon/hooks` and `@pyreon/native-cli` together.

**By hand,** if you list native source folders yourself, add the ones for the components you use:

| Component | iOS | Android |
| --- | --- | --- |
| `<WebView>`, and Flow, Code or RichText in a web view | `native/swift-webview` | `native/kotlin-webview-host`, `native/kotlin-webview` |
| `<Audio>` | `native/swift-audio` | `native/kotlin-audio` |
| `<Video>` | `native/swift-video` | `native/kotlin-video` |

```yaml
# ios/project.yml: add this line; keep the @pyreon/hooks/native/swift folder if you use hooks
- path: ../node_modules/@pyreon/primitives/native/swift-webview
```

```kotlin
// android/app/build.gradle.kts, before
directories.add("../../node_modules/@pyreon/hooks/native/kotlin-webview")
// after
directories.add("../../node_modules/@pyreon/primitives/native/kotlin-webview-host")
directories.add("../../node_modules/@pyreon/primitives/native/kotlin-webview")
```

Without the new folders the build stops with "cannot find 'PyreonWebView' in scope" (Swift) or "unresolved reference 'PyreonWebView'" (Kotlin). The type names are the same as before.

#### Rebuild libraries that ship compiled templates

**Why.** The compiled code now hands its clean-up to the runtime in more places. Templates compiled with an older version do not, so a function they pass to an attribute keeps running after the component is gone.

**By hand,** for library authors: if your package publishes compiled Pyreon output, build it with `@pyreon/compiler` 0.59.0 and publish a new version. Apps need no step.

### New in 0.59

- `defineFeature` adapts to an existing API with `updateMethod: 'PATCH'`, `mapError`, `unwrapList` and `keyScope`. See [adapting an existing REST API](/docs/feature#adapting-an-existing-rest-api).
- `useSortable({ messages })` translates what a screen reader hears while sorting. See [translating the announcements](/docs/dnd#translating-the-announcements).
- `renderToStream` takes `onFlowControl`, which receives each `redirect()` or `notFound()` a component threw. It is for custom servers.
- On iOS and Android, an `@pyreon/http` endpoint can live in another file than the screen that uses it. See [http on native targets](/docs/http#multiplatform).
- On iOS, `pyreon-native check` names a `computed` whose type it cannot find. Such code did not build in Xcode before.
- `@pyreon/rx` operators accept `readonly` arrays.

### Fixes in 0.59 that change output

- **Functions in attributes.** `title={label}` with `const label = () => size()` now stays live in compiled code. It was set once. The same goes for `class`, `style` and `dangerouslySetInnerHTML`.
- **Hydration errors.** When a text or attribute throws while the page hydrates and no boundary catches it, the server's HTML stays as it is.
- **Clean-up code** that runs inside an effect no longer makes that effect depend on the signals it reads.
- **Guard loops in the browser.** Guards that `push()` each other synchronously are stopped, and that `push()` rejects with a `[Pyreon]` error.
- **Prefetching** a link no longer changes the page on screen.
- **`startClient` from `@pyreon/server/client`** waits for the route's code and guards before it hydrates, so the server's HTML is kept instead of built again.
- **Kinetic** keeps a reactive `class` or `style` live on an animated element.
- **solid-compat and svelte-compat:** a child that stays on screen keeps its effects and subscriptions when its parent renders again. A different component in the same place starts fresh.
- **`zero dev`** treats the middleware and the page as one request, as production does.
- **Plain Mode** also rewrites writes such as `count! = 1` and `(count as any) = 1`.

## Upgrading from 0.59.0 to 0.59.1

0.59.1 is a patch release with stricter checks, so it has more steps than a patch usually has. Every step is by hand. The two things to check first are your guards, and functions in `zero({ … })`, because the build can stop on those. Update all `@pyreon/*` packages together: a 0.59.0 renderer or compat package next to a 0.59.1 core shows some JSX as text.

```bash
npx @pyreon/cli@latest upgrade --to 0.59.1 --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to 0.59.1 --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

### 0.59.1 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [A guard answers with `true`, `false` or a path](#a-guard-answers-with-true-false-or-a-path) | router, zero | apps with a guard that returns something else, such as `null` |
| [A middleware answers with a `Response`](#a-middleware-answers-with-a-response) | server, zero | apps with a middleware that returns `false`, a string or an object |
| [Server functions belong in the server entry](#server-functions-belong-in-the-server-entry) | zero | apps with `middleware` or `isr` functions in `vite.config.ts` |
| [Middleware sees one canonical path, and can run for two](#middleware-sees-one-canonical-path-and-can-run-for-two) | server, zero | middleware that uses something up, such as a one-time link; proxies that rewrite paths |
| [Read the request body before you answer](#read-the-request-body-before-you-answer) | zero | Node servers with code that goes on after the answer, such as a webhook that answers `202` |
| [A prefetch loads code, not data](#a-prefetch-loads-code-not-data) | router, zero, testing | apps that want a page's data before the click; custom servers that call `preloadRoute` |
| [A guarded page is rendered for every request](#a-guarded-page-is-rendered-for-every-request) | zero, server | ISR apps with a `guard` on a cached page |
| [A cached page comes from your page handler](#a-cached-page-comes-from-your-page-handler) | zero, server | servers that pass `createISRHandler` a function of their own around the page handler |
| [`mode: 'auto'` looks at the layouts too](#mode-auto-looks-at-the-layouts-too) | zero | apps with `mode: 'auto'` that want such a page prerendered |
| [Purge cached HTML once](#purge-cached-html-once) | zero, server, router | sites behind a CDN or with an ISR store that survives a deploy |
| [Only JSX and `h()` create a VNode](#only-jsx-and-h-create-a-vnode) | core and every renderer | code that builds a VNode by hand, or sends JSX as data |
| [With several cookies of one name, the first one counts](#with-several-cookies-of-one-name-the-first-one-counts) | storage, zero | apps that changed the `domain` or `path` of a cookie |
| [`@pyreon/auth` checks its options](#pyreonauth-checks-its-options) | auth | `createGuard` with an async `session` or `allow`; options out of range |
| [`openUrl` opens web, mail, phone and text message links](#openurl-opens-web-mail-phone-and-text-message-links) | hooks, primitives | apps that open another app's own scheme |
| [The Deno runner reads the client folder only](#the-deno-runner-reads-the-client-folder-only) | zero | Deno deployments; public files that are symlinks |
| [Supabase and email in projects made with `create-zero`](#supabase-and-email-in-projects-made-with-create-zero) | create-zero | projects created with one of these integrations |
| [Fixes in 0.59.1 that change output](#fixes-in-0591-that-change-output) | several | code that passes `outerHTML` or `outerText`; a sync relay whose `allowedOrigins` function returns something other than `true` |

### Guards, middleware and rendering in 0.59.1

#### A guard answers with `true`, `false` or a path

**What changed.** `true` or nothing continues, `false` cancels, a string redirects. Any other value now cancels the navigation, and the router's `onError` receives an error that names the type. The rule is the same in the browser, in a server render and on a data request. A leave guard (`beforeLeave`, `onBeforeRouteLeave`) still continues, with a warning.

**By hand:** write the answer.

```ts
// before: returns the session itself
beforeEnter: async () => session()

// after
beforeEnter: async () => ((await session()) ? true : '/login')
```

More in [What a guard returns](/docs/router#what-a-guard-returns).

#### A middleware answers with a `Response`

**What changed.** A middleware stops a request by returning a `Response`, and continues by returning nothing. `false`, a string and an object with a `redirect` still continue, and the server log says so once per middleware. **From 0.60 on they refuse the request**, so change them now.

```ts
// before
const gate = (ctx) => isAdminPath(ctx) && new Response('Forbidden', { status: 403 })
const language = (ctx) => (ctx.locals.lang = 'en')

// after
const gate = (ctx) => {
  if (isAdminPath(ctx)) return new Response('Forbidden', { status: 403 })
}
const language = (ctx) => {
  ctx.locals.lang = 'en'
}
```

The rule also covers API route handlers and `onLimit` of `rateLimitMiddleware`. More in [What a middleware returns](/docs/server#what-a-middleware-returns).

#### Server functions belong in the server entry

**Why.** `vite.config.ts` is not part of the server, so a function you write there does not run in production.

**What changed.** When your `src/entry-server.ts` does not pass a `middleware`, `isr.cacheKey` or `isr.responseFilter` that `zero({ … })` has, the build stops and prints the lines to add. `isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest` give a warning, which becomes an error in 0.60.

**By hand:** pass the functions to `createServer`, as below. An app without its own server entry needs one now, if `zero({ … })` has one of these functions: create the file. Then remove the functions from `zero({ … })`.

```ts title="src/entry-server.ts"
import { createServer } from '@pyreon/zero/server'
import { apiRoutes } from 'virtual:zero/api-routes'
import { routeMiddleware } from 'virtual:zero/route-middleware'
import { routes } from 'virtual:zero/routes'
import { cacheKey, session } from './server-options'

export default createServer({
  routes,
  routeMiddleware,
  apiRoutes,
  config: {
    middleware: [session], // from zero({ middleware })
    isr: { revalidate: 60, cacheKey }, // from zero({ isr })
  },
})
```

The entry can now also be `.tsx` or `.js`. Keep one of them.

#### Middleware sees one canonical path, and can run for two

**What changed.** Middleware and the router read the same path. A `GET` or `HEAD` of a page under another spelling (`//about`, `/%61bout`) gets a `308` to `/about`, before any middleware runs. Some requests stand for two URLs: a server action, an Open Graph image and a server island also belong to a page, and a page can have a second URL behind a `base`. Your middleware then runs for each of them.

**By hand,** check three things:

- Middleware that uses something up, such as a one-time link, runs once when you wrap it:

  ```ts
  import { oncePerRequest } from '@pyreon/zero/middleware'

  export const middleware = oncePerRequest(async (ctx) => {
    if (!(await redeem(ctx.url.searchParams.get('token')))) {
      return new Response('This link was already used', { status: 410 })
    }
  })
  ```

  Do not wrap a rule that admits or refuses by path: it has to see every URL.
- A proxy in front of the app passes the path on as it came. One that adds a slash or encodes a character makes the browser redirect again and again.
- Write path rules and route paths with the character itself, `/files/R&D` or `/u/~x`, not with its escape.

More in [The path middleware sees](/docs/server#the-path-middleware-sees).

#### Read the request body before you answer

**What changed.** When the Node server has sent the answer and nobody reads the request body, it drops the rest of the body, so that the connection is free for the next request.

**By hand,** when your code goes on working after the answer, let it start reading the body first:

```ts title="src/routes/api/webhook.ts"
import type { ApiContext } from '@pyreon/zero/api-routes'
import { handleEvent } from '../../lib/events'

// before
export async function POST({ request }: ApiContext) {
  void handleEvent(request) // reads the body at some later point
  return new Response(null, { status: 202 })
}

// after
export async function POST({ request }: ApiContext) {
  const body = await request.text()
  void handleEvent(body)
  return new Response(null, { status: 202 })
}
```

#### A prefetch loads code, not data

**What changed.** `<Link>`, `<RouterLink prefetch>` and `prefetchRoute()` load the code of a page. Its loader runs at the navigation, after the guards.

**By hand,** when you want the data ahead as before, link to the page with `<RouterLink to="…">` from `@pyreon/router` (it takes `to`, not `href`), and say so in the route file. zero's `<Link>` and `prefetchRoute()` load only code, whatever the route file says.

```tsx title="src/routes/posts/[id].tsx"
export const prefetchLoader = true
```

It means that the loader is safe to run for someone who never opens the page: it changes nothing and checks access where the data is. In a route record it is `prefetchLoader: true`.

On a custom server, `preloadRoute(router, path)` throws when `path` is not the URL of the router. Create the router at the path you render:

```ts
const router = createRouter({ routes, url: path })
await preloadRoute(router, path, request)
```

To load only the code of another route, call `router.preloadComponents(path)`. More in [Prefetch strategies](/docs/router#prefetch-strategies).

#### A guarded page is rendered for every request

**What changed.** A server-rendered page with a `guard` on it or on a layout above it is not stored by ISR, and its response is private. A `Cache-Control: public` that your middleware sets on such a page becomes `private`.

**By hand,** when the guard only picks a language or redirects, move the check to the `middleware` export of the page or layout. It runs in front of the cache, so the page stays cached. The build names the `isr` routes that have a guard.

```tsx title="src/routes/shop/_layout.tsx"
// before: every page of the shop is now rendered for every request
export const guard = (to) => (to.path === '/shop/sale' ? '/shop/offers' : true)

// after: cached as before
export const middleware = (ctx) => {
  if (ctx.url.pathname === '/shop/sale') {
    return new Response(null, { status: 302, headers: { Location: '/shop/offers' } })
  }
}
```

#### A cached page comes from your page handler

**What changed.** `createISRHandler` stores a page when your page handler answered for the request and the page was rendered to its end. A page with a `<Suspense>` part that was not ready within `suspenseTimeoutMs` is sent, but not stored.

**By hand,** if you pass `createISRHandler` a function of your own that calls the page handler:

- Wrap it in `keepCacheFront`, so that the middleware of the handler still runs in front of the cache. In 0.60 it has [the new name `wrapServer`](#a-cache-around-a-function-needs-wrapserver).
- Call the handler with the same `Request` the function gets. The answer to another request is not stored.
- Compress in the middleware of the handler, or in front of `createISRHandler`. A page that your function returns compressed is not stored.

```ts
import { keepCacheFront } from '@pyreon/server'

// before: every request renders the page now
createISRHandler((request) => handler(new Request(request.url)), { revalidate: 60 })

// after
createISRHandler(keepCacheFront((request) => handler(request), handler), { revalidate: 60 })
```

In development, the console says when pages are not stored for one of these reasons.

#### `mode: 'auto'` looks at the layouts too

**What changed.** A page without its own mode is rendered per request when a layout above it has a `loader`, a `guard` or `middleware`.

**By hand,** when you want such a page prerendered, declare it: `export const renderMode = 'ssg'`, or a line in `routeRules`. A prerendered page is served as a file, so middleware does not run for it, and a guard runs once, during the build. Since 0.63 the build stops at such a page with middleware until `ssg.withoutMiddleware` names it, and prints a warning that names the pages with a guard.

#### Purge cached HTML once

**By hand,** clear the cached pages of your CDN, or of an ISR store that survives a deploy, once after the upgrade if one of these is true:

- a page has an island with `hydrate: 'never'`,
- you have a page with a guard,
- your client entry has no hash in its file name (`clientEntry: '/dist/client.js'`).

With `createServer` and its default store there is nothing to clear.

### Data, cookies and packages in 0.59.1

#### Only JSX and `h()` create a VNode

**What changed.** What JSX and `h()` create carries a mark. Every other object renders as text, whatever its keys are. In development, a warning says how to build a VNode.

```tsx
// before: a type error now, and shown as text
const title: VNode = { type: 'b', props: {}, children: ['Hello'], key: null }

// after
const title = <b>Hello</b>
```

**By hand,** check where JSX travels as data. It does not survive `JSON.stringify`, so JSX in the result of a route loader, in store state that the server writes or in the props of a `serverIsland()` does not reach the browser. `structuredClone` of a VNode throws. Send the data, and create the JSX where you render it:

```tsx
// before
export const loader = async () => ({ badge: <Badge kind="new" /> })

// after
export const loader = async () => ({ badge: 'new' as const })
export default function Page() {
  const data = useLoaderData<{ badge: 'new' }>()
  return <Badge kind={data().badge} />
}
```

Elements in the props of an `island()` still work. A component there becomes `null`, with an error in development.

#### With several cookies of one name, the first one counts

**What changed.** `useCookie` and zero's locale cookie read the first cookie of a name. They read the last one before. A cookie name is compared exactly as the browser has it.

**By hand,** if you once changed the `domain` or `path` of a cookie, delete the old one with the values it was set with. Otherwise the browser may send it first:

```ts
document.cookie = 'locale=; max-age=0; path=/; domain=example.com'
```

A project from the `dashboard` template of `create-zero` reads its session cookie in a file of its own. Change this line there:

```ts title="src/lib/session-cookie.ts"
// before
const raw = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookie)?.[1]

// after
const raw = new RegExp(`(?:^|;)[ \\t]*${SESSION_COOKIE}[ \\t]*=[ \\t]*((?:[^;]*[^; \\t])?)`).exec(cookie)?.[1]
```

More in [Which cookie a key reads](/docs/storage#which-cookie-a-key-reads).

#### `@pyreon/auth` checks its options

**What changed.** A value that an option does not allow throws an `AuthError` instead of being used:

- `session` and `allow` of `createGuard` are synchronous. A promise is a type error and throws `async_guard`. `allow` lets a user through only when it returns `true`.
- Numbers such as `skew`, `maxAge`, `windowMs` and `window` throw `invalid_option` for `NaN` or a value out of range.
- `verifyIdToken` accepts ID tokens only.

**By hand:** wait for the session first. Then turn the result of `createGuard` into an answer of the router: `true`, or the path in `redirect`.

```ts
// before
const guard = createGuard({ session: async () => loadSession(), loginPath: '/login' })

// after, in the route: the session is loaded for each navigation
beforeEnter: async (to) => {
  const user = await loadSession()
  const answer = createGuard({ session: () => user, loginPath: '/login' })(to.path)

  return answer === true ? true : answer.redirect
}
```

If your issuer is configured with a slash at the end, a sign-in that is in progress during the upgrade has to be started again.

#### `openUrl` opens web, mail, phone and text message links

**What changed.** `useLinking().openUrl` opens `http:`, `https:`, `mailto:`, `tel:` and `sms:` on the web, iOS and Android. It refuses any other scheme with a warning.

**By hand,** replace the own scheme of another app (`myapp://…`) with its web link, if it has one.

#### The Deno runner reads the client folder only

**What changed.** The `node`, `bun` and `deno` runners serve files by the same rules. The Deno runner needs less permission:

```bash
deno run --allow-net --allow-env --allow-read=dist/client dist/main.js
```

**By hand,** if a file in `public/` is a symlink to a file elsewhere, copy the file into `public/`. The records of the build (`_pyreon-*.json`) and the configuration files of hosts (`_headers`, `_redirects`) are not served.

#### Supabase and email in projects made with `create-zero`

**Who this is for.** Projects created before 0.59.1 with `--integrations supabase` or `--integrations email`. Their files are yours, so upgrading the packages does not change them.

**What changed.** A Supabase client now belongs to one visitor: `supabaseFor(request)` queries as the visitor who sent the request, and `supabaseAuth()` is for a single auth call. The dashboard's pages load their rows on the server. Signing out ends the session at Supabase and needs no service-role key. The welcome email route exists only in development, and links in emails use `APP_URL`.

**By hand.** **Upgrade the `@pyreon/*` packages of your app to this release first.** Then create a fresh project next to yours, with the template and integrations you used, and copy files from it. In a monorepo project the paths are under `apps/web/`.

```bash
npm create @pyreon/zero@latest reference -- --template dashboard --integrations supabase,email --yes
```

With Supabase:

1. Copy `src/lib/supabase.server.ts` and `src/lib/visitor-token.ts`, and delete your `src/lib/supabase.ts`. The shared `supabase` export is gone.
2. Change your own server code that imported it. `request` is `ctx.request` in a loader or an API route.

   ```ts
   // before
   const { data } = await supabase.from('invoices').select('*')
   await supabase.auth.signInWithPassword({ email, password })

   // after
   const { data } = await supabaseFor(request).from('invoices').select('*')
   await supabaseAuth().signInWithPassword({ email, password })
   ```

3. On the `dashboard` template, also copy the files below. If you edited one, carry your edits over.
   - `src/lib/auth.ts`, `src/lib/db.ts`, `src/lib/models.ts`
   - `src/routes/app/_layout.tsx`
   - `src/routes/app/dashboard.tsx`, `users.tsx`, `invoices/index.tsx`, `invoices/[id].tsx`, and the `.server.ts` file next to each
   - If you created the project before 0.54.0: `src/lib/session-cookie.ts`, `credentials.ts` and `post-credentials.ts`, `src/lib/demo-account.ts`, `src/routes/api/*.ts`, `src/routes/login.tsx` and `signup.tsx`
4. For a page of your own that reads from `lib/db.ts`, move the call into a `.server.ts` loader next to the page and read it with `useLoaderData()`.
5. Set up row-level security on `users` and `invoices`, in this order.

   First, give each invoice an owner. `on delete cascade` removes a visitor's invoices together with their account. Without it, an account that has invoices cannot be deleted.

   ```sql
   alter table public.invoices
     add column owner_id uuid default auth.uid()
       references auth.users (id) on delete cascade;
   -- set owner_id on the rows you already have, then:
   alter table public.invoices alter column owner_id set not null;
   ```

   Next, list the policies you already have, and drop the ones on these two tables that allow more than you want. Postgres allows a row if any one policy allows it, so a new policy does not narrow an old one.

   ```sql
   select tablename, policyname, roles, cmd, qual, with_check
   from pg_policies where schemaname = 'public';
   ```

   `qual` is the rule for reading and changing rows, `with_check` the rule for new values.

   Then run the statements from the comment in `src/lib/db.ts`, from the first `alter table … enable row level security` to the end. Skip the `create table` statements above them, because your tables exist.

   Visitors now see their own profile and their own invoices. `users.id` must be the visitor's id in `auth.users`. Write wider policies for anyone who should see more. Server code that uses the service role key must set `owner_id` itself when it inserts an invoice.

With email:

1. Copy `src/lib/email.server.ts` and `src/routes/api/email/welcome.ts`, and delete your `src/lib/email.ts`. Import `sendEmail` from `lib/email.server`.
2. Set `APP_URL` in production to the public address of the app.
3. If your production app called `/api/email/welcome`, call `sendEmail()` from your server code instead.

With either integration, copy the `loadEnv` import and the block below the imports from `vite.config.ts`. The dev server then gives server code the values in `.env.local`. Only the dev server loads that file. Since 0.62 the block is not needed any more: server code [has the values of the `.env` files](/docs/zero#env-files-processenv-in-server-code) without it.

In every project, add these lines to `.gitignore`. If a file with keys is already in git, run `git rm --cached` on it and replace the keys it holds.

```text
.env*
!.env.example
.dev.vars
```

### Fixes in 0.59.1 that change output

Most of these need no step. They are listed because the result differs from 0.59.0:

- **`@pyreon/router`**: each loader keeps its own data, also when a layout and its index page both have one. In zero, two routes that re-export one loader each load their own data, with one more request.
- **`@pyreon/zero`**: a redirect after a form post is a `303`, so the browser opens the new page with a `GET`. A redirect your middleware builds as a `Response` keeps its status.
- **`@pyreon/zero`**: once `revalidateNow`, `revalidateTag` or `revalidateAll` resolves, a render that started before leaves nothing in the cache.
- **`@pyreon/zero`**: the `node`, `bun` and `deno` runners all serve files without an extension, such as `/.well-known/apple-app-site-association`, and answer `HEAD` for a file.
- **`@pyreon/zero`, `@pyreon/server`**: on Node, `request.signal` always aborts when the visitor leaves before the answer is complete, also in a handler that does nothing but wait for it.
- **`@pyreon/runtime-server`**: in a streamed page, some elements are now sent in one piece: those that hold only text (such as `<title>`, `<textarea>`, `<script>` and `<style>`), and `<svg>`, `<math>`, `<select>`, `<colgroup>` and `<template>`. Such an element waits for the async components in it; a `<Suspense>` in it still sends its fallback first. Late content and a `redirect()` are written between elements. Text that a visitor types while the page still loads stays in its field.
- **`@pyreon/server`**: `prerender()` reports a streamed page as an error, with its path, when a `<Suspense>` part of it was not ready in time. It does not write that page.
- **`@pyreon/query`**: `useSubscription`, `useSSE` and `useStream` connect in the browser. The HTML from the server shows the status the browser starts with: `connecting`, or `disconnected` (`idle` for `useStream`) while `enabled` is false.
- **`@pyreon/core`** and every renderer: an attribute name made of `on` and letters is an event handler, in the browser and on the server. Pass a function (`onClick={save}`), a string is not written. Ordinary words such as `once` and `online` are attributes, and so is a name with a dash.
- **`@pyreon/runtime-dom`**: a list can move a row that shows nothing at first.
- **`@pyreon/runtime-dom`**: a condition inside another condition keeps updating (`{user() ? <p>{user().admin ? <A /> : <B />}</p> : null}`).
- **`@pyreon/core`, `@pyreon/runtime-dom`, `@pyreon/runtime-server`**: `outerHTML` and `outerText` are no longer written as props, because they replace the element itself. If you pass one, in JSX or in a spread, use `innerHTML` or children instead. In development the browser logs a warning.
- **`@pyreon/styler`**: a value stays in the CSS rule of its component. A declaration that would end the rule is left out, with a warning in development. `//` inside a `url()` or a string is kept.
- **`@pyreon/core`, `@pyreon/head`**: a URL that the guard refuses means no attribute, in the browser as on the server.
- **`@pyreon/core`**: a `lazy()` component that fails to load is loaded once for the whole page, and again only when an `<ErrorBoundary>` resets or `preload()` asks for it.
- **`@pyreon/reactivity`**: a `computed` at module level that reads the request has one value per request on the server.
- **`@pyreon/native-compiler`**: on iOS and Android, `const b = ++i` gives `b` the new value of `i`, as in the browser. The same goes for `--i`.
- **`@pyreon/sync`**: the relay closes a connection whose `authorize` gives no answer within 10 seconds (`authorizeTimeoutMs`), and drops a client that has more than 16 MiB waiting (`maxBufferedBytes`). `allowedOrigins` as a function returns exactly `true` to let an origin in.
- **`@pyreon/http`**: `@pyreon/validation` is a regular dependency now, so you no longer install it for the types.

## Upgrading from 0.59.1 to 0.60

Raise all `@pyreon/*` packages to the same version together, and let the command do it before you install the new versions: its codemods read the types of the version you come from. From 0.60 on, every package asks for the others in the exact version of the same release, so raising only one can stop the install or bring a second copy (see [one version for every package](#one-version-for-every-package)).

```bash
npx @pyreon/cli@latest upgrade --to {{@version:0.60}} --exact          # dry run: the version plan and every file the codemods would change
npx @pyreon/cli@latest upgrade --to {{@version:0.60}} --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

The command lists with file and line what it leaves to you, and ends with exit code 2 then. In a workspace with a version catalog, run it once, in the root. In any other workspace, run it in each package that it names: it ends with exit code 1 until all of them are raised. If your versions are at 0.60 already, see [The versions are raised already](#the-versions-are-raised-already).

After that, run the type checker. It finds most of the places that you change by hand. The table names the rest: the first groups concern most apps, the last ones only apps that use the package.

**Expect a larger bundle,** also when nothing in the table concerns you. Our small production builds grew by these amounts from 0.59.1 to 0.60.1, gzipped:

| | 0.59.1 | 0.60.1 |
| --- | ---: | ---: |
| an app that mounts | 14,665 B | 16,447 B |
| an app that hydrates | 20,564 B | 22,930 B |
| a small Zero app, what its first page loads | 34,002 B | 37,720 B |
| a counter in React mode | 15,731 B | 24,733 B |

An app that uses `@pyreon/url-state`, `@pyreon/form`, `@pyreon/i18n` and `@pyreon/query` grows more, because these packages grew too. If your CI has a size limit, raise it in the same change.

### 0.60 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [One name per concept](#one-name-per-concept) | most packages | every app: codemod `one-name-per-concept`, and by hand what it lists |
| [Hooks that returned plain values return accessors](#hooks-that-returned-plain-values-return-accessors) | hooks | apps with `useAuth`, `usePush`, `useGeolocation`, `useWebSocket`, `usePayments`, `useMap`, `useCrashReporter` or `useBackgroundTasks`: the same codemod |
| [A rate limit window is in milliseconds](#a-rate-limit-window-is-in-milliseconds) | zero | apps with `rateLimitMiddleware`: the same codemod |
| [A set of CSS variables colours every package](#a-set-of-css-variables-colours-every-package) | calendar, command, flow, toast, zero-content, kinetic | apps that set `--pcal-…`, `--pcmd-…`, `--stagger-…` or `--kinetic-…`: the same codemod |
| [One `<Link>`](#one-link) | router, zero | every app with a link: codemod `link-unify`; by hand for `createLink` and `prefetchRoute` |
| [One `search` for a route](#one-search-for-a-route) | router, zero | routes with `validateSearch`: codemod `router-search`; by hand for `useSearchParams`, `useTypedSearchParams` and loaders that read `query` |
| [A page that the next navigation overtakes is not shown](#a-page-that-the-next-navigation-overtakes-is-not-shown) | router | code and tests with two `push()` or `replace()` in a row, the first without `await` |
| [URL cells find the router](#url-cells-find-the-router) | url-state | code that calls `setUrlRouter` or `batchUrlUpdates`: codemod `url-state-own-router`; by hand for cells under a router in hash mode |
| [An object in the address has the shape of its default](#an-object-in-the-address-has-the-shape-of-its-default) | url-state | a `useUrlState` cell whose default is an object |
| [A redirect on the server leads to the path with the base](#a-redirect-on-the-server-leads-to-the-path-with-the-base) | router, server, zero | apps with a `base` other than `/` that write the base into `redirect()`, put it into the `Location` header themselves, or sign in at a page outside the app |
| [A refused page answers 403, an address without a route 404](#a-refused-page-answers-403-an-address-without-a-route-404) | server, zero | monitors and tests that expect status 200 there; a static site with a guard |
| [A guard's `notFound()` shows your not-found page](#a-guards-notfound-shows-your-not-found-page) | router, server, zero | apps that call `createRouter` themselves and throw `notFound()` in a guard |
| [`<Async>` is the one component for data that loads](#async-is-the-one-component-for-data-that-loads) | core, query | apps with `<Async>`, `<QuerySuspense>` or a `useSuspense…` hook: codemod `async-one-component`, and by hand what it lists |
| [A server-rendered page carries its query data](#a-server-rendered-page-carries-its-query-data) | query, server, zero | server-rendered apps with `@pyreon/query`: delete your own `dehydrate` and `hydrate`, and look at what your queries return |
| [A shared query client on a server fetches at once with `refetchType: 'all'`](#a-shared-query-client-on-a-server-fetches-at-once-with-refetchtype-all) | query | servers with `shareAcrossRequests` that call `invalidateQueries` |
| [Issue types have one name each: `FieldError`, `FieldIssue`](#issue-types-have-one-name-each-fielderror-fieldissue) | validation, form, store, meta | code that imports `ValidationError`, `ValidationIssue` or `SchemaIssue`: codemod `validation-field-issue-names` |
| [The form owns field errors](#the-form-owns-field-errors) | form, upload | code that writes `field.error`, calls `bindFileField`, or gives a registered input a `name`: codemods `form-field-error-writes` and `form-register-name-last` |
| [Server action failures carry `issues`, not `fields`](#server-action-failures-carry-issues-not-fields) | zero | apps that read `result.data.fields` of a server action |
| [An element that shows only signals waits for its mount](#an-element-that-shows-only-signals-waits-for-its-mount) | compiler, runtime-dom | code that reads a `ref` in the setup, calls a hook inside JSX, or uses a library compiled with 0.59 |
| [Content waits for the condition around it](#content-waits-for-the-condition-around-it) | reactivity, runtime-dom | an effect that relies on one last run when its content goes away, or that looks at the rows of a list |
| [Hooks do not go into a function between the tags of a provider](#hooks-do-not-go-into-a-function-between-the-tags-of-a-provider) | query, form, i18n, head | apps that call a hook in `{() => …}` directly inside a provider |
| [New content can read the old value in its setup](#new-content-can-read-the-old-value-in-its-setup) | reactivity, runtime-dom | a component that copies a signal into a `const`, when an effect writes that signal |
| [A write no longer throws the error of a reader](#a-write-no-longer-throws-the-error-of-a-reader) | reactivity, runtime-dom | a `try` around a signal write, tests that expect such a throw, and apps with monitoring |
| [A part that fails while the page hydrates shows its boundary's fallback](#a-part-that-fails-while-the-page-hydrates-shows-its-boundarys-fallback) | runtime-dom | server-rendered apps with an `<ErrorBoundary>`, if a fallback appears |
| [JSX knows every attribute of HTML and SVG](#jsx-knows-every-attribute-of-html-and-svg) | core | apps that declare JSX attributes themselves, or extend `SvgAttributes` and types like it |
| [Style names with a prefix start with a capital](#style-names-with-a-prefix-start-with-a-capital) | core | styles with `webkit…` names |
| [`<select defaultValue>` is not in the JSX types any more](#select-defaultvalue-is-not-in-the-jsx-types-any-more) | core | a `<select>` with `defaultValue` |
| [A computed resolves context where it was created](#a-computed-resolves-context-where-it-was-created) | reactivity, core | a `computed()` that reads a context and is created above its provider |
| [An effect that writes what it has read runs again after its first run](#an-effect-that-writes-what-it-has-read-runs-again-after-its-first-run) | reactivity | an effect that writes a signal it reads, when the order matters |
| [`EVENT_HANDLER_ATTRS` is removed](#event_handler_attrs-is-removed) | core | code that imports it |
| [`PortalSymbol` is gone, and a `<Portal>` renders on the server](#portalsymbol-is-gone-and-a-portal-renders-on-the-server) | core | code that imports `PortalSymbol`, and server-rendered apps with a `target` |
| [Security headers and compression are on by default](#security-headers-and-compression-are-on-by-default) | zero | apps that list `securityHeaders()` or `compressionMiddleware()`, are shown in a frame, or post a form to another origin: codemod `zero-security-defaults`, or by hand, see the table there |
| [A form post to an action must name its origin](#a-form-post-to-an-action-must-name-its-origin) | zero | something that is not a browser and posts forms to an action |
| [A middleware returns a `Response` or nothing](#a-middleware-returns-a-response-or-nothing) | server, zero | middleware that returns another value, above all an arrow function without braces: `(ctx) => (ctx.locals.lang = …)` |
| [Cache functions in `zero({ isr })` stop the build](#cache-functions-in-zero-isr-stop-the-build) | zero | apps with `isr.store`, `isr.tagsForRequest` or `isr.revalidateRequest` in `vite.config.ts` |
| [An app has one server entry](#an-app-has-one-server-entry) | zero | apps with a second server beside `src/entry-server.ts`: `src/entry-server.tsx` or `src/entry-server.js` |
| [One process runs one Pyreon server](#one-process-runs-one-pyreon-server) | runtime-server, reactivity | a process that starts two Pyreon servers, or loads two copies of `@pyreon/runtime-server` |
| [An answer that read the session is private](#an-answer-that-read-the-session-is-private) | server, zero | apps that let a browser or a CDN keep API answers without a `Cache-Control`, and read the session in a middleware for every request |
| [Only the server uses `middleware`, `getStaticPaths` and `og` of a route file](#only-the-server-uses-middleware-getstaticpaths-and-og-of-a-route-file) | zero | browser code that imports one of these from a route file |
| [An island gets data only, on the server too](#an-island-gets-data-only-on-the-server-too) | server | islands that get children, functions or elements as props |
| [`renderToStream` yields bytes](#rendertostream-yields-bytes) | runtime-server | code that reads the stream itself |
| [A streamed fallback has no element around it](#a-streamed-fallback-has-no-element-around-it) | runtime-server | apps in stream mode with CSS or tests for `pyreon-s-…`, or a `<Suspense>` in a table or a list |
| [Signing out clears the browser](#signing-out-clears-the-browser) | zero, auth, and every package that holds state | apps that sign out with `@pyreon/auth` or a `@pyreon/zero` session: mark what is not the user's |
| [A destroyed model ignores writes](#a-destroyed-model-ignores-writes) | state-tree | code that writes to a model after `destroy()` or `resetHook()` |
| [A static build fails when a page is missing](#a-static-build-fails-when-a-page-is-missing) | zero | apps with `mode: 'ssg'` and a page that cannot be prerendered; CI steps that read `_pyreon-ssg-errors.json` |
| [The `static` adapter needs every page as a file](#the-static-adapter-needs-every-page-as-a-file) | zero | apps with `adapter: 'static'` and `mode: 'ssr'`, `'isr'` or no `mode` |
| [A directory has each special file once](#a-directory-has-each-special-file-once) | zero | apps with two `_layout`, `_error`, `_loading` or `_404` files in one directory, such as `_layout.ts` beside `_layout.tsx` |
| [Images for a CDN have the address of your deployed app](#images-for-a-cdn-have-the-address-of-your-deployed-app) | zero | apps with `imagePlugin({ cdn })` |
| [Paths of images, icons and fonts have the base path](#paths-of-images-icons-and-fonts-have-the-base-path) | zero | apps with a `base` other than `/` that add it to `ogImagePath()`, `faviconLinks()` or `ogImageDir` |
| [The function for Vercel holds the packages your server imports](#the-function-for-vercel-holds-the-packages-your-server-imports) | zero | apps with `adapter: 'vercel'` that import packages of their own monorepo, or a package with a native addon |
| [A server has one page cache](#a-server-has-one-page-cache) | zero, server | apps that call `createISRHandler` around `createServer`, or `keepCacheFront`: codemod `zero-one-page-cache`, or by hand where the build stops |
| [A cache around a function needs `wrapServer`](#a-cache-around-a-function-needs-wrapserver) | zero, server | apps that call `createISRHandler` around a function of their own that calls a handler with middleware |
| [The webhook route is `revalidateHandler`](#the-webhook-route-is-revalidatehandler) | zero | apps with `vercelRevalidateHandler` or `VERCEL_REVALIDATE_TOKEN`: codemod `zero-revalidate-handler`, and by hand the variable where you deploy |
| [A `cacheKey` names every parameter the page shows](#a-cachekey-names-every-parameter-the-page-shows) | server, zero | apps with a `cacheKey` of their own |
| [`styled(Base)` is one component](#styledbase-is-one-component) | styler | apps that make a `styled()` component from another one |
| [A global style wins over a theme variable](#a-global-style-wins-over-a-theme-variable) | styler, unistyle | apps with `cssVariables: true` and a global style that sets a `--px-…` variable |
| [`useColorMode()` replaces `useMode()`](#usecolormode-replaces-usemode) | ui-core, core, vite-plugin | apps with `useMode()`: codemod `ui-core-use-color-mode`, and by hand what it lists |
| [`css` templates in a rocketstyle theme apply](#css-templates-in-a-rocketstyle-theme-apply) | rocketstyle | definitions with a `css` template in `.theme()` or a dimension |
| [rocketstyle's `Provider` reaches `styled()` components](#rocketstyles-provider-reaches-styled-components) | rocketstyle | apps with a nested `Provider` of `@pyreon/rocketstyle` |
| [A rocketstyle dimension takes one value, or a list if it says so](#a-rocketstyle-dimension-takes-one-value-or-a-list-if-it-says-so) | rocketstyle | components that get a list for a dimension, and `.attrs()` callbacks that read one |
| [`.config({ styled })` is removed from rocketstyle](#config-styled-is-removed-from-rocketstyle) | rocketstyle | `.config()` calls with `styled` |
| [`useStableValue` and `isEqual` are gone from `@pyreon/ui-core`](#usestablevalue-and-isequal-are-gone-from-pyreonui-core) | ui-core | code that imports one of the two |
| [`filterProps()` and `buildProps()` take the tag](#filterprops-and-buildprops-take-the-tag) | styler | code that calls one of the two, and `styled()` components with a prop such as `color` or `label` of their own |
| [zero: `switchLocale` replaces `setLocale`](#zero-switchlocale-replaces-setlocale) | zero | apps with `setLocale` or `i18nRouting()`: codemods `zero-switch-locale` and `zero-remove-i18n-routing` |
| [i18n provides the locale source; a module-level instance is per request](#i18n-provides-the-locale-source-a-module-level-instance-is-per-request) | i18n | apps that set the locale from a URL or a cookie, or keep `provideLocale` next to `<I18nProvider>` |
| [A bad provided locale or zone no longer throws](#a-bad-provided-locale-or-zone-no-longer-throws) | ambient, core | code that catches the error, or gives an empty time zone |
| [`i18n.exists()` follows the language](#i18nexists-follows-the-language) | i18n | an `effect` or a `computed` that calls `i18n.exists()` |
| [Test helpers wrap the tree](#test-helpers-wrap-the-tree) | testing | tests that call `renderWithRouter`, `renderWithQueryClient`, `renderWithI18n`, `renderWithTheme`, `installStoreReset`, `withFreshStore` or `clearToasts` |
| [Contexts you build by hand in a test](#contexts-you-build-by-hand-in-a-test) | router, zero | tests that call a loader or an action themselves |
| [Atlas compares with stored images only, and sends no requests](#atlas-compares-with-stored-images-only-and-sends-no-requests) | atlas | CI jobs with `atlas verify-browser`, and components that fetch in `atlas scan` or `atlas verify` |
| [`pyreon check` and `pyreon-lint` fail on a path that does not exist](#pyreon-check-and-pyreon-lint-fail-on-a-path-that-does-not-exist) | cli, lint | CI jobs that pass a list of files |
| [A project with a compat layer names its types](#a-project-with-a-compat-layer-names-its-types) | the compat layers | projects that were created before 0.60 |
| [Components keep their state when a parent renders](#components-keep-their-state-when-a-parent-renders) | react-compat, preact-compat | every app with one of the two layers |
| [Elements and events are React's](#elements-and-events-are-reacts) | react-compat, preact-compat | code that reads the props of an element, or checks an event with `instanceof` |
| [The types of the React and the Preact layer follow React's and Preact's](#the-types-of-the-react-and-the-preact-layer-follow-reacts-and-preacts) | react-compat, preact-compat | TypeScript apps with one of the two layers |
| [Pyreon's hooks run with the body of the component](#pyreons-hooks-run-with-the-body-of-the-component) | the compat layers | components that mix hooks of the layer and of Pyreon |
| [Effects do not run on a server](#effects-do-not-run-on-a-server) | the compat layers | server-rendered apps that prepare the HTML in an effect |
| [`useReducer()` of `@pyreon/react-compat` keeps a function as its state](#usereducer-of-pyreonreact-compat-keeps-a-function-as-its-state) | react-compat | `useReducer(reducer, fn)` with two arguments |
| [`useErrorBoundary()` of `@pyreon/preact-compat` returns the error and a reset](#useerrorboundary-of-pyreonpreact-compat-returns-the-error-and-a-reset) | preact-compat | components with `useErrorBoundary()` |
| [Solid components take what they take in Solid](#solid-components-take-what-they-take-in-solid) | solid-compat | apps with `splitProps()`, `createResource()` or `<For by>` |
| [`mergeProps()` and `from()` of `@pyreon/solid-compat`](#mergeprops-and-from-of-pyreonsolid-compat) | solid-compat | code that passes `undefined` to override a default, or a source of its own to `from()` |
| [`shallowReactive()` of `@pyreon/vue-compat` is shallow](#shallowreactive-of-pyreonvue-compat-is-shallow) | vue-compat | code that needs nested objects followed |
| [Uploads to S3: your server answers the `key`](#uploads-to-s3-your-server-answers-the-key) | upload | apps with `s3Transport`: change your server first |
| [`createResumeStore` comes from `@pyreon/upload`](#createresumestore-comes-from-pyreonupload) | upload | code that imports it from `@pyreon/upload/core` |
| [`useSearch()` has the status `'error'`](#usesearch-has-the-status-error) | zero-content | code that reads `search.status()` |
| [The nearest edge of a drop comes from Pyreon](#the-nearest-edge-of-a-drop-comes-from-pyreon) | dnd | code that calls `extractClosestEdge` itself |
| [Rebuild your iOS and Android apps](#rebuild-your-ios-and-android-apps) | native-compiler, native-cli | every app that builds for iOS or Android |
| [The Swift and Kotlin validators have their own entry](#the-swift-and-kotlin-validators-have-their-own-entry) | native-compiler | tools that run `swiftc` or `kotlinc` over emitted code: codemod `native-compiler-validators`, plus by hand for mocks and `validateSwift` |
| [Smaller changes](#smaller-changes-in-060) | compiler, runtime-dom, zero-content, hooks, i18n, router, upload, code, styler, ui-core, lint, cli, lathe | data attributes in camelCase, `useTimeAgo`, Latvian plurals, a `ref` in a spread, transitions, links in a `<foreignObject>`, older versions of Mermaid and KaTeX, generated class names, pages you cached yourself, guards added in a component |

### Names in 0.60

#### One name per concept

Two packages had two words for the same thing: a request was `isPending`, `isLoading`, `loading`, `isSubmitting`, `isUploading` or `busy`, and an object ended with `stop()`, `destroy()` or `remove()`. Now a concept has one name in every package:

| Concept | Name | It was |
| --- | --- | --- |
| something is on its way | `pending()` | `isPending` (`useFetch`), `loading` (router, `createResource`, `useInfiniteScroll`), `isLoading` (i18n), `isSubmitting` (form), `isUploading`, `busy` (upload), `isSigningIn` (`useAuth`) |
| what went wrong, `undefined` when nothing did | `error()` | `submitError` (form); `null` in a query, a mutation, `useSSE`, upload and auth |
| the record a feature form edits | `record.pending()`, `record.error()` | `isLoading`, `loadError` |
| a time in milliseconds | `…Ms` | `timeout`, `delay`, `maxDelay`, `debounce`, `interval`, `hoverDelay`, `throttleDelay`, `reconnectDelay`, `maxReconnectDelay`, `maxBackoffMs`, `clearAfter` (announcements), `maxAge` (resumable uploads), `retryAfter` and `remaining()` (uploads) |
| the end of an object | `dispose()` | `scope.stop()`, `blocker.remove()`, `doc.destroy()` (sync); a router still ends with `destroy()` |
| the identity of an item | `by` | `itemKey` (`<List>`, `<Iterator>`), `keyFn` (`<TransitionGroup>`) |
| to and from text | `serialize`, `deserialize` | `serializer`, `deserializer` (storage) |
| a feature switched on | `enabled` | `active` (`useFocusTrap`, `useInertOthers`) |
| the device can do it | `supported()` | `isAvailable()`, `available()` (camera, biometrics, file and image picker, Bluetooth) |
| light or dark | `colorMode`, `ColorMode`, `ColorModeInput` | `theme`, `ThemeMode`, `ThemeModeInput`, `ChartThemeMode`, and `@pyreon/zero/theme` |
| a cell, a cell you only read, a value or a getter | `Signal`, `ReadonlySignal`, `MaybeAccessor` (`@pyreon/reactivity`) | `SignalLike`, `ReactiveSource`, `ReadableSignal`, form's `Accessor`, `ValueOrSignal` |
| the request being served, for http | `getAmbientRequest()` | `getRequest()` |
| settings of a function | one options object, last | positional settings of `useIdle`, `useWindowResize`, `useEventListener`, `useIsActive`, `ogImagePath`, `loadSearchIndex` and the functions of `@pyreon/auth` |

`data()` of `useSSE` is `undefined` as well, not `null`, until the first message.

```tsx
// before
const form = useForm({ initialValues: { email: '' }, onSubmit: save })
const api = createHttp({ baseUrl: '/api', timeout: 5000 })
const idle = useIdle(30_000)

<button disabled={form.isSubmitting()}>Save</button>
<Show when={() => form.submitError()}>…</Show>

// after
const form = useForm({ initialValues: { email: '' }, onSubmit: save })
const api = createHttp({ baseUrl: '/api', timeoutMs: 5000 })
const idle = useIdle({ timeoutMs: 30_000 })

<button disabled={form.pending()}>Save</button>
<Show when={() => form.error()}>…</Show>
```

**Codemod `one-name-per-concept`** makes these edits. It asks TypeScript where a name was declared, so a `timeout` of your own code or of another library stays as it is. Run it before you install the new packages, because it reads the types of the old ones. When an import of a `@pyreon/*` package cannot be found, `pyreon upgrade` stops and changes nothing: install the project first. A tsconfig with `"moduleResolution": "node"` hides most of these packages from TypeScript, so set it to `bundler` or `nodenext`.

It changes only what the types prove. A name that your own file exports stays too: `export { theme } from '@pyreon/zero/theme'` becomes `export { colorMode as theme } from '@pyreon/zero/color-mode'`, so the files that import it from yours keep working.

**By hand**, listed by the codemod with file and line (`pyreon upgrade` ends with exit code 2 then):

- a value without a type (`any`, an untyped JavaScript file);
- an object that is built in one place and handed over in others: it is listed once, where the option is declared, with the number of places that hand it over. Rename it there. An object whose type comes from another package is listed where it is handed over;
- a comparison with `null` that an `error()` can reach through a variable, a function or a `computed`: it is `undefined` now. The list is by type, so it can name a comparison that needs no change. `== null` is right for both;
- a name in a string, such as `splitProps(props, ['timeout'])`;
- the names in the mock of a module, in `declare module`, and a function that is handed on (`const later = useIdle`);
- a result that goes into a type of your own with the old name, such as `<SaveBar form={form} />` where `SaveBar` takes `{ isSubmitting?: () => boolean }`: change that type and what reads it. It is listed once, at the member of that type. TypeScript reports nothing there when the member is optional, so an optional member with an old name is also listed when a result that the project uses fits the type;
- an import that TypeScript does not find, because what comes from it has no type.

And two that the codemod does not see:

- A name in a plain string, such as `read('isSubmitting')`. When `read` takes a `string`, the type checker does not report it either: search your code for the old names of the table above.
- The mock file that `lathe` generates takes `delayMs` instead of `delay`: generate it again, and rename the option where you pass it.

Names from a web standard or from TanStack stay: `timeout` of `useGeolocation`, `maxAge` of a cookie, `duration` of an animation, and `isPending`, `isLoading` and `isFetching` of a query, which also has `pending`.

#### Hooks that returned plain values return accessors

`useAuth`, `usePush`, `useGeolocation`, `useWebSocket`, `usePayments`, `useMap`, `useCrashReporter` and `useBackgroundTasks` returned getters: `auth.user` was live, but `const { user } = useAuth()` kept the value of the first moment. Every field that changes is an accessor now, as in all other hooks:

```tsx
// before
const auth = useAuth<{ name: string }>()
<Show when={() => auth.user !== null}>{() => auth.user?.name}</Show>

// after
const { user } = useAuth<{ name: string }>()
<Show when={() => user() !== null}>{() => user()?.name}</Show>
```

The codemod adds the calls, also for a destructured value whose every use is in the same function. A value it cannot follow is listed. TypeScript accepts `!user` and `user === null` for a function that is not called; the lint rule `pyreon/no-uncalled-hook-accessor` reports them.

#### A rate limit window is in milliseconds

```ts
// before: seconds
rateLimitMiddleware({ max: 100, window: 60 })

// after: milliseconds
rateLimitMiddleware({ max: 100, windowMs: 60_000 })
```

The codemod multiplies a number that is written there, such as `window: 60` or `window: 15 * 60`. A window that comes from a variable or the environment, and every place that reads or sets it, keeps its name and is listed: rename it and multiply by 1000. The option `keyFn`, which says whom a request counts for, is `key`.

The middleware does not start with `window` or `keyFn`, nor with a `max` or `windowMs` that is not a number in range; the message names the option. In development it warns about a `windowMs` below 1000.

Three other places stop with a message as well, because the setting would be lost without one: `serializer` and `deserializer` of `@pyreon/storage`, `maxAge` of `createResumeStore`, and a function or a number where `@pyreon/auth` takes an options object.

#### A set of CSS variables colours every package

A variable of a package starts with `--pyreon-<package>-`: `--pcal-accent` is `--pyreon-calendar-accent`, `--pcmd-width` is `--pyreon-command-width`, `--stagger-index` is `--pyreon-kinetic-index`. The codemod renames them in style sheets, strings and style objects of a project that uses the package; class names such as `.pcal` stay. A name that is put together (`'--stagger-' + part`) is listed.

The calendar, the command palette, flows, toasts and the blog styles also follow a set they share (`--pyreon-accent`, `--pyreon-bg`, …) when their own variable is not set. The [table is on the theming page](/docs/patterns/styler-theming#the-packages-that-bring-their-own-look).

### Routing in 0.60

#### One `<Link>`

**Why.** `@pyreon/router` had `<RouterLink to>` and `@pyreon/zero` had its own `<Link href>`, with different props and defaults. Now there is one.

**What changed.** `Link`, with `useLink`, is in `@pyreon/router`. `@pyreon/zero` and `@pyreon/zero/link` re-export it.

```tsx
// before
import { RouterLink } from '@pyreon/router'
import { Link } from '@pyreon/zero/link'

<RouterLink to="/users">Users</RouterLink>
<Link href="/about" prefetch="hover">About</Link>
// after
import { Link } from '@pyreon/router' // or '@pyreon/zero'

<Link to="/users">Users</Link>
<Link to="/about" prefetch="intent">About</Link>
```

**Codemod `link-unify`** makes these edits: `RouterLink` and `RouterLinkProps` become `Link` and `LinkProps` (when the file already has another `Link`, the import becomes `Link as RouterLink`), `href` becomes `to` on zero's `<Link>`, `prefetch="hover"` becomes `"intent"`, and `handleClick`, `handleMouseEnter` and `handleTouchStart` of `useLink()` become `navigate` and `prefetch`. A link whose props arrive in a spread (`<Link {...item} />` with an `href` inside) is not rewritten: rename the key where the object is built. In development a link without a `to` warns.

**By hand**, because the replacement depends on your code (the type checker reports each import):

- **`createLink(Component)`**: write the component and call `useLink`.

  ```tsx
  // before
  const ButtonLink = createLink((p) => <a ref={p.ref} href={p.href} class={p.class} onClick={p.onClick}>{p.children}</a>)
  // after
  const ButtonLink = (props: LinkProps) => {
    const link = useLink(props)

    return (
      <a ref={link.ref} href={link.href()} class={link.classes()} onClick={link.navigate} onMouseEnter={link.prefetch}>
        {props.children}
      </a>
    )
  }
  ```

  `LinkRenderProps` goes with it; the props type is `LinkProps`.
- **`prefetchRoute(path)`**: `useRouter().preloadComponents(path)` loads the route's code. For a page's data, set `prefetchLoader: true` on the route (zero: `export const prefetchLoader = true`) when its loader is safe to run for a visitor who may never open the page.
- **The document prefetch** of zero's link has no replacement on the link. For prerendered pages, `ssg: { speculationRules: … }` lets the browser prefetch them.

**What behaves differently on zero's `<Link>`:**

- It is active by whole path segments. A link to `/users` is not active on `/users-admin`.
- Without `activeClass` / `exactActiveClass` it gets the router's defaults, `router-link-active` and `router-link-exact-active`. Look at your CSS if you have rules with these names.
- In hash mode its `href` is `#/about`, so opening it in a new tab works.
- `prefetch="viewport"` also prefetches on hover, focus and touch start.
- Every other attribute reaches the `<a>` (`id`, `title`, `data-*`).

**On both:** a script URL such as `javascript:` renders an `<a>` without an `href` and never navigates. `classifyHref` returns `'unsafe'` for it.

#### One `search` for a route

**What changed.** There is one way to read the address, the `search` of a route, and one way to write a parameter of it, a URL cell. `validateSearch` is now called `search`, is made by `defineSearch` from a schema or a function, and also decides what the loader gets and how its data is cached.

```tsx
// before
export const validateSearch = (raw) => schema.parse(raw)
export const loader = ({ query }) => listOrders(Number(query.page ?? 1))
const current = useValidatedSearch<{ page: number }>()
// after
export const search = defineSearch(schema) // any synchronous Standard Schema, or a function
export const loader = (ctx: LoaderContext<typeof search>) => listOrders(ctx.search.page)
const current = useSearch<typeof search>()
```

That is a route file. `defineSearch` comes from `@pyreon/router`. A route table written by hand takes the same value:

```tsx
// before
{ path: '/orders', component: Orders, validateSearch: (raw) => schema.parse(raw) }
// after
{ path: '/orders', component: Orders, search: defineSearch(schema) }
```

**Codemod `router-search`** writes `search` and `defineSearch(…)` in route files and in the route tables of files that import `@pyreon/router`, and renames `useValidatedSearch` to `useSearch`, `lazyValidateSearch` to `lazySearch` and the type `SearchValidator` to `SearchReader`. A `validateSearch` that other code in the file uses keeps its name: `export const search = defineSearch(validateSearch)`. It prints the file and line of what it leaves to you: an async `validateSearch`, one with overloads, one that is re-exported or spread into an object, one that is `undefined` or may be (a parameter of a function that makes routes), a file where `search` already means something else, a table in a file without that import, a loader that reads `query` or hands its context on. It also names what it changed and you should look at: a layout and a page that both have a `search`, and every check that is not one of a few plain forms. Such a check may throw (`raw.tags.split(',')`, a function from another file), and then the page is there only when the check takes the empty search. No note is needed for an object of plain values, such as `(raw) => ({ page: Number(raw.page) || 1, q: raw.q ?? '' })`, and for a Zod, Valibot or `@pyreon/validate` schema that is written in the same file, without functions of your own, and with a default or `.optional()` for each key. The note asks for a look: many checks that have it can stay as they are.

**By hand:**

- **`useSearchParams` and `useTypedSearchParams`** are gone. Declare the keys on the route, read them with `useSearch()`, write them with a URL cell:

  ```tsx
  // before
  const [params, setParams] = useTypedSearchParams({ page: 'number', q: 'string' })
  setParams({ page: (params().page ?? 1) + 1 })
  // after
  export const search = defineSearch(s.object({ page: s.coerce.number().int().min(1).default(1), q: s.string().default('') }))
  const { page, q } = useUrlState(search) // @pyreon/url-state
  page.update((n) => n + 1)
  ```

- **The name `search` is special in a route file.** Only what `defineSearch` made is the search of the route. If a route file exports something else under that name, a signal for example, rename it: it is ignored, with a warning in development. A plain function there fails the build and a plain schema makes the page not found; the text says what to write.
- **The check is synchronous.** Move an async check, such as a question to a server, into the loader.
- **A loader on a route with a `search`** gets `search` and no `query`. Add a key it reads from `query` to the `search`. Its data is cached under the checked search, so `?utm_source=…` does not run it again.
- **A function that throws**, a `schema.parse` for example, refuses the whole search, and then every key counts as absent. Pass the schema itself: it names the key it refuses, and the others stay.
- **A required key without a default:** an address without that key is answered like a path without a route: by a catch-all page, else by the 404 page. Before, the page rendered. Give the keys of a list a default; keep a key required where the page is nothing without it.
- **`resolveRoute(path, routes)`** answers which records serve the path, whatever the query says.
- **ISR** stores one page per result of the `search`, and pages of addresses with a query take at most a fifth of `maxEntries` in any store. A `cacheKey` you wrote to drop `utm_*` from the key of such a route can go. Parameters a `cacheKey` does not tell apart are not in the address while the page renders.

#### A page that the next navigation overtakes is not shown

**Write `await` before a `push()` whose page must be shown.** `router.push('/')` directly followed by `router.push('/signin')` now goes only to the last page. In 0.59, `/` was shown for a moment and stayed in the history when the route had no loader and no async guard. Routes with one always worked as every route does now.

```ts
await router.push('/')
await router.push('/signin')
```

The `push()` that was overtaken resolves to `'superseded'`.

#### URL cells find the router

**What changed.** What `useUrlState` returns is a writable `Signal`. It finds the router above the component by itself, also on the server, where it now shows what the address of the request says; and all writes of one tick are one navigation. `setUrlRouter`, `batchUrlUpdates` and the types `UrlRouter` and `UrlNavigateOptions` are gone.

```tsx
// before
setUrlRouter(useRouter())
batchUrlUpdates(() => {
  q.set('tea')
  page.set(1)
})
// after
const { q, page } = useUrlState({ q: '', page: 1 }, { resets: 'page' })
q.set('tea') // ?q=tea, and the page is 1 again: one history entry
```

**Codemod `url-state-own-router`** removes `setUrlRouter(router)` and turns `batchUrlUpdates(fn)` into `batch(fn)` of `@pyreon/reactivity`. **By hand:** a router object you wrote yourself is not asked any more; use `createRouter`, or let the cells write `history`. Writes inside a batch now wait for `debounceMs` like any other write.

**Under a router in hash mode**, a cell reads and writes the parameters behind the `#`, where the router keeps them: `/#/products?q=tea`. Without `setUrlRouter` it used `location.search` before, so for an address such as `/?q=tea#/products` it shows its default now, without an error. If such links are in use, move their parameters before you create the router. The snippet moves all of them: if something else reads `location.search`, such as the page a sign-in returns to, move only those that your cells use.

```ts
const { pathname, search, hash } = location
if (search && !hash.includes('?')) history.replaceState(null, '', `${pathname}${hash || '#/'}${search}`)

const router = createRouter({ mode: 'hash', routes })
```

A server-rendered page shows the parameters of its address. If you rendered such a part in the browser only, to avoid a mismatch, you can render it normally now. A cell made at the top level of a module belongs to no request: on the server it shows its default, and a write to it is ignored. Make it in the component that needs it, or in a store.

#### An object in the address has the shape of its default

**Why.** The value of a cell has the type of its default. For an object, that holds only when the address has every key of the default.

**What changed.** A link whose object lacks a key of the default, or has another type for it, gives the whole default:

```ts
const range = useUrlState('range', { min: 0, max: 100 })
// ?range={"min":5}
// before: { min: 5 }
// after:  { min: 0, max: 100 }
```

**By hand**, when links with only some of the keys have to keep working:

- **An optional key:** leave it out of the default. A key that the default does not have is kept.
- **A key that can be `null`:** give it `null` as its default. It accepts any value.
- **Missing keys are filled in:** read the text yourself.

  ```ts
  const range = useUrlState('range', { min: 0, max: 100 }, {
    deserialize: (raw) => ({ min: 0, max: 100, ...JSON.parse(raw) }),
  })
  ```

In development `set()` warns about a value that a reload would not show again. More in [Type Coercion](/docs/url-state#type-coercion).

#### A redirect on the server leads to the path with the base

This concerns you when your app has a `base` other than `/`.

**What changed.** In an app under `/app`, `redirect('/login')` leads to `/app/login` everywhere: in a loader, a guard, a component, a route's `redirect` field and an action, on the server, in `vite dev`, in a static build and in the browser. Until 0.59.1 the server used the path as it was written. The same holds for `requireUser({ redirectTo: '/login' })` and for the `redirect` of `createPreviewHandler`. A target that is refused leads to the start page of the app, `/app/`.

**What to do.** Write the path without the base; it is the one form that is right everywhere.

```tsx
// before
if (!user) redirect('/app/login')
// after
if (!user) redirect('/login')
```

A redirect that runs on the server (the first page load, an action, a server loader, `requireUser`) leaves a path that has the base already as it is, so `/app/login` still works there. In a loader or a guard that runs in the browser it leads to `/app/app/login`, as before. If a proxy or your own middleware put the base in front of the `Location` header, take that out.

Your own middleware is not affected: `Location: '/app/login'` names the whole path, as before.

**If your sign-in page is outside the app**, `/login` of the site around an app under `/admin` for example: `requireUser({ redirectTo: '/login' })` led there in 0.59.1 and leads to `/admin/login` now. Write that middleware yourself, with the whole path. It works on every host, and it adds `?next=` itself if your sign-in page reads it:

```ts
export const middleware: Middleware = (ctx) => {
  if (getSession(ctx).has('userId')) return
  const next = encodeURIComponent(ctx.url.pathname + ctx.url.search) // if the sign-in page reads it

  // The whole path, on the host the visitor sees.
  return new Response(null, { status: 302, headers: { Location: `/login?next=${next}` } })
}
```

From a loader or an action, name the origin: `redirect('https://example.com/login')`.

#### A refused page answers 403, an address without a route 404

**Why.** Monitors, crawlers and caches read the status, so it says what happened to the page.

**What changed.** A page that a guard, or a middleware of the router, refuses with `false` answers `403`. An address without a route answers `404`, also in an app without a not-found page. Every rendering mode, `zero dev` and the static build follow the same rule.

**By hand:** change the monitors and tests that expect `200` there.

```ts
// before
expect((await fetch(`${origin}/no-such-page`)).status).toBe(200)
// after
expect((await fetch(`${origin}/no-such-page`)).status).toBe(404)
```

**With `mode: 'ssg'`**, a guard runs in the build without a visitor. A page that it does not let through is written without its content, and the browser asks the guard. When the answer is the same for every visitor, redirect in the loader:

```tsx
// before
export const guard = () => '/new-address'
// after
export const loader = () => redirect('/new-address')
```

**With a page cache**, a page whose loader answers `notFound()` or `redirect()` leaves the cache at its next background render. A `store` of your own needs a `delete` for that.

#### A guard's `notFound()` shows your not-found page

**Why.** A page that a guard hides looks like an address that does not exist.

**What changed.** When a guard, or a middleware of the router, throws `notFound()`, the visitor sees your `_404` page inside the layouts above it, with the status 404. Zero, `createHandler` and `startClient` do that for you.

**By hand**, only if you call `createRouter` yourself: pass the option `guardNotFound`. Without it, everything stays as it was.

```ts
// on the server
import { createRouter } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'

const router = createRouter({ routes, url, mode: 'history', guardNotFound: guardNotFoundPages() })
```

```ts
// in the browser: the code loads when a guard refuses a page for the first time
import { createRouter, lazyGuardNotFoundPages } from '@pyreon/router'

const router = createRouter({
  routes,
  mode: 'history',
  guardNotFound: lazyGuardNotFoundPages(() => import('@pyreon/router/guard-not-found')),
})
```

- A guard on a layout of the not-found page runs for that page too, with `to.isNotFound` set to `true`. An error that it throws there answers `500`.
- The page shows only when nothing but the steps of its own layouts ran before the refusal. Refuse in the first step of the route, and load data in its loader. [Navigation Guards](/docs/router#navigation-guards) has every case.
- The HTML and the browser code have to come from the same version. If a CDN keeps your files, publish both together.

### Data loading in 0.60

#### `<Async>` is the one component for data that loads

The content of `<Async>` gets an accessor instead of the data. It is built once and updates in place, so new data keeps the elements, the focus and what a person typed. `<QuerySuspense>` and the `useSuspense…` hooks are gone:

```tsx
// before
<Async of={todos}>{(rows) => <p>{rows.length} todos</p>}</Async>

const user = useSuspenseQuery(() => ({ queryKey: ['user'], queryFn: fetchUser }))
<QuerySuspense query={user} fallback={<Spinner />} error={(e) => <p>{String(e)}</p>}>
  {() => <h1>{user.data().name}</h1>}
</QuerySuspense>

// after
<Async of={todos}>{(rows) => <p>{rows().length} todos</p>}</Async>

const user = useQuery(() => ({ queryKey: ['user'], queryFn: fetchUser }))
<Async of={user} pending={<Spinner />} error={(e) => <p>{String(e)}</p>}>
  {(data) => <h1>{data().name}</h1>}
</Async>
```

The codemod `async-one-component` makes these changes. It lists with file and line what it leaves to you, such as a content function that is declared somewhere else.

Look at these by hand:

- **A failed or running reload.** `error` and `pending` now show only while there is no data. With data, the content stays. To mention a failed reload, read the source next to it: `{() => todos.error() ? <p>Not up to date.</p> : null}`.
- **`<QuerySuspense>` without `error`** has to say now what a failed load shows. `<Async>` without `error` shows nothing then, and warns once in development. Pass `error`.
- **A query that answers `null`** built the content of `<QuerySuspense>`. `<Async>` shows `empty` for it.
- **A source you wrote yourself** needs `pending()` instead of `isPending()`. `isError` is no longer read: `error()` returns `undefined` when nothing failed, and an `Error` for a failure that came without a reason.

See [`<Async>`](/docs/core#async) for one source, several sources and where to read the data.

#### A server-rendered page carries its query data

**Why.** The browser starts with the data that the server has fetched, so the first render shows it.

**What changed.** Zero, `createHandler` and `renderPage` put the data of each query that a component read into the page, and the `QueryClient` in the browser starts with it. `staleTime` counts from the moment the server fetched the data.

**By hand:**

- **Delete your own `dehydrate` script and `hydrate` call** if you use Zero or `createHandler`:

  ```tsx
  // before, in the entry of the browser
  hydrate(queryClient, window.__QUERY_STATE__)
  // after: nothing. The page brings the data by itself.
  ```

- **A loader that only fills a query** awaits it and ends with `return null`. When it returns the data, the page carries it twice, and development warns:

  ```ts
  // before
  export const loader = () => getQueryClient().ensureQueryData(postsQuery)
  // after
  export const loader = async () => {
    await getQueryClient().query({ ...postsQuery, staleTime: 'static' })

    return null
  }
  ```

- **Set a `staleTime`** where the browser should not ask again at once. The default is `0`.
- **Query keys and the whole result of the `queryFn` travel to the browser**, not only what `select` keeps. Put no token into a key, and return only the fields that the page needs. `transfer: false` keeps a query on the server.
- **Two clients in one app** each need a name, the same on both sides: `new QueryClient({ transferKey: 'admin' })`.

More in [Server-rendered data](/docs/query#server-rendered-data).

#### A shared query client on a server fetches at once with `refetchType: 'all'`

**Why.** On a server, the hooks of a page use a client with `shareAcrossRequests` until their request ends. Between two requests no query is in use, and `invalidateQueries` fetches only queries in use.

**By hand**, where your server tells such a client that something changed:

```ts
// before
await getCatalogClient().invalidateQueries({ queryKey: ['products'] })
// after
await getCatalogClient().invalidateQueries({ queryKey: ['products'], refetchType: 'all' })
```

A page that has to wait for the new data asks for it in its loader with a time as `staleTime`, such as `staleTime: 60_000`, not `'static'`.

A query leaves such a client when its `gcTime` is over. On a server the default is forever, so set one in the `defaultOptions` of the client when the keys vary.

### Forms in 0.60

#### Issue types have one name each: `FieldError`, `FieldIssue`

**Why.** `ValidationError` meant two things, and the shape of an issue had three names.

**What changed.**

- The error of a field, a text or `undefined`, is `FieldError`. `ValidationError` is only the class that `parseOrThrow` of `@pyreon/validate` throws.
- An issue is a `FieldIssue` in validation, validate, form, http and zero's server actions. `ValidationIssue` and `SchemaIssue` are gone, also from `@pyreon/store` and `@pyreon/meta`.
- The fields of an issue are read-only, and it can have a `code`, a `key` and `params`.

```ts
// before
import type { ValidationError, ValidationIssue } from '@pyreon/validation'
const err: ValidationError = undefined
const issues: ValidationIssue[] = []
// after
import type { FieldError, FieldIssue } from '@pyreon/validation'
const err: FieldError = undefined
const issues: FieldIssue[] = []
```

**Codemod `validation-field-issue-names`** renames the imports and every use of them, also through a namespace (`V.ValidationError`), in `import('@pyreon/form').ValidationError` and in `{@link ValidationError}`. It keeps an `as` alias, a type of your own with the same name, and the class of `@pyreon/validate`. A name that your module exports stays: `export type { ValidationError }` becomes `export type { FieldError as ValidationError }`, and `pyreon upgrade` prints a note, so you can rename it on purpose.

**By hand:**

- Code that writes to the `path` or the `message` of an issue gets a type error. Build a new issue instead.
- A `ValidationError` of `@pyreon/validate` and a zod error do not reach the fields of a form by themselves. Turn them into issues with `toFieldIssues(err.issues)`. `fieldIssuesOf` of `@pyreon/validation/issues` reads the failure of a zero action, and a `ClientError` of `@pyreon/http` with the status 400 or 422 and `{ issues }` in its body, once the app called `carryFieldIssues()` from `@pyreon/http/schema`.

#### The form owns field errors

**Why.** One place decides what the error of a field is: the form.

**What changed.** `form.fields.email.error`, and the `error` of `useField()`, can only be read. Write through the form:

| To write | Call |
| --- | --- |
| the error of one field | `form.setFieldError(name, message)` |
| several errors | `form.setErrors({ … })` |
| a list of `FieldIssue`s, each to the field of its path | `setIssues(form, issues)` from `@pyreon/form/issues` |

`bindFileField` of `@pyreon/upload` takes the form and the name of the field, because it writes an error too.

```ts
// before
form.fields.email.error.set('Taken')
bindFileField(uploader, form.fields.avatar)
// after
form.setFieldError('email', 'Taken')
bindFileField(uploader, form, 'avatar')
```

**Codemod `form-field-error-writes`** rewrites both. A write through a variable that holds the field (`const f = form.fields.email; f.error.set(…)`) is left to you, and the type checker names it.

**By hand**, a read that should not be tracked:

```ts
// before
const now = form.fields.email.error.peek()
// after
import { untrack } from '@pyreon/reactivity'
const now = untrack(() => form.fields.email.error())
```

**Errors of the server** can go to the fields by themselves: `useForm({ issues: fieldIssues() })`, with `fieldIssues` from `@pyreon/form/issues`, takes them from what `onSubmit` throws or returns, such as a zero `fail(422, { issues })`. Without the option, `onSubmit` behaves as before.

**The `name` of an input.** `<Form of={form}>` renders `method="post"`, and each input in it that spreads `register()` gets its `name`, so a form that is sent before the page hydrates posts its fields. In any other form `register()` sets no `name`, as before. Write a `name` of your own after the spread, because one in front of it is overwritten:

```tsx
// before
<input name="email" {...form.register('email')} />
// after
<input {...form.register('email')} name="email" />
```

**Codemod `form-register-name-last`** moves the `name` behind the spread. It leaves a file alone when it cannot follow a place in it, and lists that place: a form that comes from a prop or an import, another spread between the two, `register()` spread into an object. TypeScript and the lint rule `pyreon/no-id-with-register-spread` report what is left.

**By hand**, a component of your own that takes what `register()` returns, like `<TextField {...form.register('email')} />`: its `name` is an accessor now. Declare it as `name?: string | (() => string | undefined)` and pass it on to the input, or write `name` after the spread.

#### Server action failures carry `issues`, not `fields`

A failed input schema in `defineAction` answers `422` with `{ error: 'Invalid input', issues: FieldIssue[] }`. The `fields` record (path → first message) is gone, also from the type `ActionInputError`: `issues` has every message, with its path. Read a field's message from `issues`, or pass the whole failure to a form (`setIssues(form, result.data.issues)` from `@pyreon/form/issues`, or return the failure from `onSubmit` with `issues: fieldIssues()`).

```ts
// before
const message = result.data.fields?.email
// after
const message = result.data.issues.find((i) => i.path === 'email')?.message
```

By hand: the shape of the replacement depends on how the app read `fields`. An issue's `params` carry only what the schema declared itself (`min`, `max`, `length`, `expected`, …); `actual`, `received` and every other value computed from the input stay on the server, and a custom check sends its params only when marked `publicParams: true`.

### Components and JSX in 0.60

#### An element that shows only signals waits for its mount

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

- **Several children of a component, on the server.** An element among them is read where its JSX stands, before the component runs. So it does not see the context that the component provides, a `<Show>` around it has not decided yet, and what it throws does not reach an `<ErrorBoundary>` or a `<NotFoundBoundary>` around it: the server answers 500 (in stream mode 200, with content missing). Pass one function, which is right for all three:

  ```tsx
  <ErrorBoundary fallback={() => <p>No report today.</p>}>
    {() => (
      <>
        <h2>Sales</h2>
        <p>{report().total}</p>
      </>
    )}
  </ErrorBoundary>
  ```

- **A plain part next to a signal in one text** keeps its value in an element that is a `const`, a prop or a row without a `key`. Before, it was also read again when the signal beside it changed. `{state.count}` alone does not follow the store, before and after. Write an accessor, as [everywhere in JSX](/docs/reactivity#reading-a-store-in-jsx).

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

#### Content waits for the condition around it

**Why.** The condition runs first. So content that is about to go away does not read data that is gone already.

**What changed.** In `<Show when={signedIn}><p>{user().name}</p></Show>`, the text does not run any more when the same update signs the user out.

**By hand:**

- **An effect does not run one last time** in content that is being removed. Put what belongs to the end into `onCleanup()`:

  ```tsx
  function Editor() {
    // before: relied on a last run after `open` became false
    effect(() => {
      if (!open()) saveDraft()
    })
    // after
    onCleanup(saveDraft)

    return <DraftForm />
  }
  ```

- **A test with a minimum for `takeReactiveCoverage().percent`** can see a lower number, because the bindings of content that is being removed get no last update either. Show the content once more in the test, or lower the minimum.

- **An effect can find the new rows of a list** where it found the old ones before. This happens when one update writes the list and a signal that its rows read, in a `batch()` or in an event handler, which is one too. Read what you need from the old rows, such as the focus or the scroll position, before the write:

  ```tsx
  function showOrders(next: Order[], id: string) {
    const hadFocus = list?.contains(document.activeElement)

    selected.set(id) // the rows read it: class={selected() === order.id ? 'on' : ''}
    orders.set(next)

    if (hadFocus) queueMicrotask(() => list?.querySelector<HTMLElement>('.on')?.focus())
  }
  ```

#### Hooks do not go into a function between the tags of a provider

**What changed.** What stands between the tags of a provider follows its signals, like all content: `{user() ? <App /> : <Login />}` switches when `user` changes. A function there runs again for that, so it cannot hold hooks. This is about `<QueryClientProvider>`, `<PersistQueryClientProvider>`, `<HydrationBoundary>`, `<IsRestoringProvider>`, `<QueryErrorResetBoundary>`, `<FormProvider>`, `<I18nProvider>` and `<HeadProvider>`.

**By hand:** move the hooks into a component. Development warns where one is called.

```tsx
// before
<QueryClientProvider client={client}>
  {() => {
    const user = useQuery(options)
    return <p>{user.data()}</p>
  }}
</QueryClientProvider>

// after
const User = () => {
  const user = useQuery(options)
  return <p>{user.data()}</p>
}

<QueryClientProvider client={client}>
  <User />
</QueryClientProvider>
```

`<HydrationBoundary>` follows its `state` too: when a loader ran again, its data goes into the client. Data that the page has fetched since stays when it is newer. After a sign-out, give it what the server answers then.

#### New content can read the old value in its setup

**Why.** The condition runs before the effects of the same update, so new content can be built before an effect has written the value it needs.

**What changed.** `Review` below appears when `step` becomes 3, and `Hints`, further down on the page, writes `message` in the same update. A component that copies `message()` into a `const` can now keep the old text.

**By hand:** read the value in the JSX, or derive it with a `computed()` instead of writing it from an effect:

```tsx
// before
const message = signal('')

function Review() {
  const text = message() // read once, in the setup
  return <p>{text}</p>
}

function Hints() {
  effect(() => {
    if (step() === 3) message.set('Please check your order')
  })
  return null
}

// after: read it in the JSX
function Review() {
  return <p>{message()}</p>
}
```

```ts
// or derive it, and `Hints` is not needed
const message = computed(() => (step() === 3 ? 'Please check your order' : ''))
```

#### A write no longer throws the error of a reader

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

#### A part that fails while the page hydrates shows its boundary's fallback

While a page is hydrated, a part that throws or calls `notFound()` shows the fallback of its boundary, as on a fresh mount.

When several parts of one boundary fail, the boundary takes all of them, so neither `setErrorHandler()` nor `window` hears of them.

**In stream mode**, a `notFound()` inside a `<Suspense>`, with the `<NotFoundBoundary>` around it, answers 200: the server sends the fallback of the `<Suspense>`, and the not-found page appears in the browser. This goes for a call that stands directly in an element too, as it did for one in a component:

```tsx
<Suspense fallback={<Spinner />}>
  <p>{() => notFound()}</p>
</Suspense>
```

For a 404, call `notFound()` in the loader of the route. The fallback of an `<ErrorBoundary>` around a `<Suspense>` appears in the browser in the same way.

**By hand**, only if a fallback appears on a page after the upgrade: fix the part that throws. To hear of errors that a boundary takes, use `registerErrorHandler()`.

#### JSX knows every attribute of HTML and SVG

**Why.** Every attribute has its type, in the spelling of the standards (`tabindex`, `readonly`, `stroke-dasharray`). The camelCase spelling keeps working.

**By hand**, four things that do not compile any more. The type checker names each place:

```tsx
// 1. your own declaration of a name that was missing, with another type: delete it
declare module '@pyreon/core' {
  interface InputAttributes { readonly?: string }
}

// 2. props that give one of the names another type: leave the attribute out
interface TipProps extends SvgAttributes { side?: 'top' | 'bottom' } // before
interface TipProps extends Omit<SvgAttributes, 'side'> { side?: 'top' | 'bottom' } // after

// 3. a text for a number in an object that you spread
<li {...{ tabindex: '-1' }} /> // before
<li tabindex={-1} /> // after

// 4. an attribute read into a narrower type: it can be a function too
const size: string | number | undefined = props['font-size'] // before
const size: SvgAttributes['font-size'] = props['font-size'] // after
```

#### Style names with a prefix start with a capital

**Why.** Every capital in a style name becomes a dash and a small letter, so `WebkitLineClamp` is `-webkit-line-clamp`. TypeScript refuses the `webkit…` names in a `style` now, in every Pyreon app.

**By hand:** search your styles for `webkit`. TypeScript reports a name that is written in the `style` itself, but not one in an object of its own, as here. With the capital the style has its effect, so look at the page once:

```tsx
// before: webkitBoxOrient and webkitLineClamp
const threeLines = {
  display: '-webkit-box',
  overflow: 'hidden',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: '3',
}

export const Teaser = (props: { text: string }) => <p style={threeLines}>{props.text}</p>
```

The same goes for `MozOsxFontSmoothing` and the other names with a prefix. Only `ms` stays small, as in `msOverflowStyle`.

#### `<select defaultValue>` is not in the JSX types any more

**Why.** HTML has no such attribute, so it has no effect.

**By hand**: give the start as a plain `value`, `<select value="b">`. The user can change it, and only a signal moves it later. For a form with a reset button mark the option instead, `<option value="b" selected>`: `form.reset()` goes back to that one.

React's `defaultValue` still works with `@pyreon/react-compat` and `@pyreon/preact-compat`.

#### A computed resolves context where it was created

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

#### An effect that writes what it has read runs again after its first run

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

#### `EVENT_HANDLER_ATTRS` is removed

`@pyreon/core` no longer exports the list of event-handler names. Whether an attribute name is an event handler follows from its form (`on` and letters), so ask the function:

```ts
// before
EVENT_HANDLER_ATTRS.has(name.toLowerCase())
// after
isEventHandlerAttr(name)
```

#### `PortalSymbol` is gone, and a `<Portal>` renders on the server

**Why.** A page with an open `<Portal>` renders on the server. The server writes nothing for it, and the browser mounts it.

**By hand:** `import { PortalSymbol } from '@pyreon/core'` fails, because the export is gone. Use `<Portal>`, or `Portal({ target, children })` where there is no JSX.

In code that the server renders too, leave `target` out or make it a function, because a server has no `document`:

```tsx
// before
<Portal target={document.body}>…</Portal>
// after: `document.body` is the default
<Portal>…</Portal>
<Portal target={() => document.getElementById('messages')}>…</Portal>
```

### Servers in 0.60

#### Security headers and compression are on by default

**Why.** Both belong to the config, `zero({ security, compression })`, and apply to every answer: pages, API routes, redirects, errors, and the static files of each deploy adapter. One place decides, and an app has them without setting anything up.

**Codemod:** `zero-security-defaults` removes the two middleware from the `createServer` list and moves compression options to the config:

```ts
// before, src/entry-server.ts
export default createServer({
  routes,
  middleware: [securityHeaders(), compressionMiddleware({ threshold: 2048 }), authMiddleware],
})

// after
export default createServer({
  routes,
  config: { compression: { threshold: 2048 } },
  middleware: [authMiddleware],
})
```

Left in the list, they throw in `zero dev` with a message that names the config key; in production they take over from the config, so options such as a compression `filter` keep working until you move them. What the codemod leaves, it lists with file and line: a list built in another module, one inside `compose(...)`, one that your own middleware calls, a route's `middleware` export. A plain `createHandler` from `@pyreon/server` has no defaults and keeps its middleware.

**By hand, if one of these is your app:**

| Your app | What the default does | Setting |
| --- | --- | --- |
| shows its own pages or files in a frame (a PDF in an `<iframe>`) | `X-Frame-Options: DENY` blocks your own origin too | `security: { frame: 'same-origin' }`, or `routeRules` for some paths |
| is shown in a frame on another page (an embed, a web IDE's preview pane) | `X-Frame-Options: DENY` and `frame-ancestors 'none'` block it | `security.frame`, or `routeRules: { '/embed/**': { frame: … } }` for some paths |
| posts a form to another origin, or redirects a form post to another origin (sign-in with an external provider without JavaScript, a payment page) | `form-action 'self'` blocks it | `security: { csp: { directives: { formAction: ["'self'", 'https://idp.example'] } } }` |
| shows a PDF with `<object>` or `<embed>` | `object-src 'none'` blocks it | `security: { csp: { directives: { objectSrc: ["'self'"] } } }` |
| embeds a page of another origin that uses the camera, the microphone or the location (your own pages may) | `Permissions-Policy` refuses them, also with an `allow` attribute on the `<iframe>` | `security: { headers: { 'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self "https://maps.example")' } }` |
| has a `<base href>` with another origin | `base-uri 'self'` ignores it | `security: { csp: { directives: { baseUri: ['https://cdn.example'] } } }` |
| cannot promise https for a year | production answers over https send `Strict-Transport-Security` | `security: { hsts: false }` |
| has answers that must not be compressed, such as a page with a token next to text from the request | they are compressed | `compression.filter` in `createServer({ config })` |
| compresses in its own proxy | the server sends compressed answers already | `compression: false` |
| calls `cspMiddleware` or `buildCspHeader` with header names (`'script-src'`) as keys | it throws at startup | the camelCase key, `scriptSrc` |
| sends these headers from its own proxy | they are sent twice, and different values conflict | remove one: your proxy's lines, or `security: false` |
| receives form posts from something that is not a browser | an action answers `403` when the post names no origin | see [the next section](#a-form-post-to-an-action-must-name-its-origin) |

`X-XSS-Protection` is not among the headers: current browsers have no filter it could switch.

The node and bun builds write `.br` and `.gz` files next to static text files, so the client output grows and the build takes longer; `nodeAdapter({ precompress: false })` turns that off. A build also writes `_headers` into the output of a static host, and `mode: 'spa'` on Vercel prints the block for your `vercel.json`. Behind a proxy that ends TLS, set `ORIGIN=https://…` (or `TRUST_PROXY=1`) so the server knows the request was https.

`security: false` and `compression: false` turn them off. Details: [Security Headers](/docs/zero#security-headers), [Compression](/docs/zero#compression).

#### A form post to an action must name its origin

**Why.** A server action answers posts of the app's own pages. A form post with no `Origin`, `Referer` or `Sec-Fetch-Site` header does not show where it came from, so it is answered with `403`, on `/_zero/actions/*` and on pages.

**By hand**, only if something that is not a browser posts **forms** to your actions (a script, a webhook, a test that uses `fetch` with a form body). Current browsers send the headers, and JSON calls are accepted without them.

```ts
// a client that is not a browser: name the app's own origin
await fetch('https://app.example/new?_action=…', {
  method: 'POST',
  headers: { Origin: 'https://app.example' },
  body: new URLSearchParams({ title: 'Hello' }),
})
```

A form on another subdomain of the app counts as another origin, as before: name that origin in `actions.corsOrigins`, and the app that gets the post in the `formAction` of the page with the form (see the table above).

If you cannot change the client, `createServer({ actions: { allowMissingOrigin: true } })` accepts such posts for every action, from anyone. In `zero dev`, a refused post logs a `[Pyreon]` warning that names the headers and the option.

#### A middleware returns a `Response` or nothing

A middleware answers with a `Response` and continues with nothing (`undefined` or `null`). Any other value now refuses the request with a 500, and the server log names the middleware. The rule holds for app and route middleware and for API route handlers, in `zero dev` and in production.

The form to look for is an arrow function without braces, because it returns its expression:

```ts
// before: returns the user, so every request of a signed-in visitor now gets a 500
export const middleware = async (ctx) => (ctx.locals.user = await load(ctx.req))
// after: with braces it returns nothing
export const middleware = async (ctx) => {
  ctx.locals.user = await load(ctx.req)
}

// before: returns `false` for every other path
const gate = (ctx) => isAdminPath(ctx) && new Response('Sign in', { status: 401 })
// after
const gate: Middleware = (ctx) => {
  if (isAdminPath(ctx)) return new Response('Sign in', { status: 401 })
}
```

By hand: add the braces. Where the value was meant as an answer, return `new Response('Forbidden', { status: 403 })` or `new Response(null, { status: 302, headers: { Location: '/login' } })`, with your `base` in the path if you set one. The type `Middleware` finds these functions in the type check, so give it to middleware that has none. See [What a middleware returns](/docs/server#what-a-middleware-returns).

`onLimit` of `rateLimitMiddleware`: the request gets the default 429 when it returns no `Response`.

#### Cache functions in `zero({ isr })` stop the build

`vite.config.ts` is not part of the server, so `isr.store`, `isr.tagsForRequest` and `isr.revalidateRequest` belong in the server entry. In an app with an ISR cache they now stop the build, or the server's start when the build cannot see the entry's options, as `isr.cacheKey` and `isr.responseFilter` do. By hand: move them to `createServer({ config: { isr: { … } } })` in `src/entry-server.ts`. The error shows the lines to add.

#### An app has one server entry

`src/entry-server.ts` with a second server beside it, `src/entry-server.tsx` or `src/entry-server.js`, stops the build and `zero dev`. By hand: keep the `.ts` file, which is the one in use so far, and remove the other. With `mode: 'ssg'` or `'spa'` it stays a warning.

#### One process runs one Pyreon server

**What changed.** A second copy of `@pyreon/runtime-server` does not load on a server. The start ends with "A second copy of @pyreon/runtime-server was loaded in this process". `PYREON_SINGLE_INSTANCE` works for every other package, and in development and tests for this one too.

**By hand**, only if one process starts two Pyreon servers: start each in a process of its own, or give them one copy of the package, in the bundle or in `node_modules`. If you see the message with a single server, two copies are installed: `npm ls @pyreon/runtime-server` shows where the second one comes from.

#### An answer that read the session is private

**Why.** The session belongs to one visitor, so an answer that read or wrote the `@pyreon/zero` session carries `Cache-Control: private, no-store` and `Vary: Cookie`. An answer for a preview does too.

**By hand:** when a middleware reads the session for every request, give the API answers that a cache may keep a `Cache-Control` of their own. An answer that has one goes out as it is.

#### Only the server uses `middleware`, `getStaticPaths` and `og` of a route file

**Why.** They are server code, so they may import other server code, and browser code cannot import them.

**By hand**, only if other browser code imports one of them from a route file. Move the value to a file of its own, and import it from there in both places:

```ts
// before, in a component
import { getStaticPaths } from '../routes/blog/[slug]'

// after, src/lib/posts.ts, read by the route file and by the component
export const posts = ['hello', 'second-post']
```

In a component, import `useRequestLocals` from `@pyreon/server/client`, not from `@pyreon/server`.

#### An island gets data only, on the server too

**Why.** The server renders an island with exactly the props that the browser gets, so both show the same.

**What changed.** Children, functions and elements with a component do not travel to the browser, so the server leaves them out as well. In development, `island()` names each prop that does not travel.

**By hand:** pass data, and make the function inside the island.

```tsx
// before
<LikeButton label={() => t('like')} />
// after
<LikeButton label={t('like')} />
```

An island with `hydrate: 'never'` keeps every prop. Use it when the browser has nothing to do there.

#### `renderToStream` yields bytes

**Why.** The body of a `Response` is a stream of bytes on every runtime.

**What changed.** `renderToStream` returned a stream of strings. It returns a `ReadableStream<Uint8Array>` of UTF-8 now, so `new Response(renderToStream(<App />))` is the whole answer. Apps that render through `createHandler`, `createServer` or Zero have nothing to do.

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

- **A `TextEncoderStream` behind it.** Remove it, because the stream is encoded already. TypeScript rejects it; JavaScript does not:

  ```ts
  // before
  new Response(renderToStream(<App />).pipeThrough(new TextEncoderStream()))
  // after
  new Response(renderToStream(<App />))
  ```

- **Strings of your own around the stream**, such as a document shell: encode them with a `TextEncoder`, as in [Streaming SSR with Document Shell](/docs/runtime-server#streaming-ssr-with-document-shell).

#### A streamed fallback has no element around it

**Why.** The fallback stands where the content will stand, so a `<Suspense>` works in a table, a list or an `<svg>` too.

**By hand**, for pages in stream mode:

- **CSS or a test that names `<div id="pyreon-s-…">`** finds nothing any more. Give the fallback an element of its own.
- **The fallback has to be markup that is allowed in its place:**

  ```tsx
  // before
  <tbody>
    <Suspense fallback={<div>Loading…</div>}><Rows /></Suspense>
  </tbody>
  // after
  <tbody>
    <Suspense fallback={<tr><td>Loading…</td></tr>}><Rows /></Suspense>
  </tbody>
  ```

### State in 0.60

#### Signing out clears the browser

**What it does.** `resetScope('user')` from `@pyreon/reactivity` clears everything that belongs to the signed-in user, in every Pyreon package, and `auth.signOut()` and the end of a zero session call it. That includes what the app stored: `useStorage`, `useSessionStorage`, `useCookie` and `useIndexedDB` values, the persisted query cache and `useDatabase`. An app that never signs anybody out behaves as before. An app that does gets about 8 KB of JavaScript for it, gzipped.

**By hand:**

1. Mark what every user of the browser shares, such as a theme or a sidebar. Zero's own theme and locale stay without a mark.

   ```ts
   // before
   const theme = useStorage('theme', 'light')

   // after
   const theme = useStorage('theme', 'light', { perUser: false })
   ```

2. Await `auth.signOut()` before you navigate. It resolves when the page is cleared.
3. Delete your own list of resets at sign-out. For state the packages cannot know about, a module-level signal or a cache of your own, write `registerReset(() => recentDocs.set([]))` next to it.
4. An app with a sign-out of its own calls `await resetScope('user')` after the server has ended the session, and before it navigates. With `useMutation`, do all three inside the `mutationFn`:

   ```ts
   const signOut = useMutation({
     mutationFn: async () => {
       await http.delete('/api/session')
       await resetScope('user')
       await router.replace('/login')
     },
   })
   ```

   A reset ends every mutation of the user, the one that signs out too. One that navigates in `onSuccess` needs `perUser: false`.
5. A session that names the user by another key than `userId`: pass `userKey` to `sessionMiddleware`.
6. A build that stops with an error that names the `users` option found a sign-out in the finished files and none in your source, or a file that loads a `@pyreon/*` package from a URL. Set `zero({ users: true })`, or `pyreon({ users: true })` without zero. [An app without users](/docs/guides/signing-out#an-app-without-users) builds without the code for a sign-out.

After you deploy, a tab takes part once it has loaded the new version. For a cookie from before the upgrade with another `path` or `domain` than the page's, read it once with the same `useCookie` options, or let the server delete it.

More in [Signing out](/docs/guides/signing-out).

#### A destroyed model ignores writes

**What changed.** A write to a field of a destroyed model (`self.count.set(1)`) does nothing and warns in development, as actions already did. `resetHook(id)` and `resetAllHooks()` destroy the instance they remove, so its `beforeDestroy` runs and its listeners end.

**By hand:** call the hook again after a reset instead of keeping the old instance.

### Builds in 0.60

#### A static build fails when a page is missing

With `mode: 'ssg'`, `zero build` now ends with a non-zero exit code when a page could not be prerendered. It still writes the other pages and prints every error first. Before, it ended with exit code 0. By hand:

- **A page fails:** fix the page the build names, or return the HTML to publish in its place from `ssg.onPathError`.
- **`getStaticPaths` throws:** fix it, or catch the error inside it and return the pages you can build. `onPathError` is not called for it.
- **A component throws `notFound()`:** put a `<NotFoundBoundary>` above it, or throw it from the route's loader. A `notFound()` from a loader or a guard, and any `redirect()`, does not fail the build.
- **`ssg.paths` is empty or not an array:** return at least one path, or remove the option to prerender every static route. An app in `mode: 'ssr'` or `'isr'` without a prerendered page never reads the option.

Two cases still pass without a page: a dynamic route without `getStaticPaths` (a warning) and a `getStaticPaths` that returns `[]` (a printed line).

The error report moved out of the output folder, to `node_modules/.cache/pyreon-zero/ssg-errors.json`. By hand: remove a CI step that looked for `dist/_pyreon-ssg-errors.json`; the exit code replaces it.

#### The `static` adapter needs every page as a file

`zero({ adapter: 'static' })` with `mode: 'ssr'` or `'isr'` now fails when a page needs a server. A page with `renderMode = 'spa'` gets the client shell, as in `mode: 'ssg'`. By hand: set `mode: 'ssg'`, export `renderMode = 'ssg'` from the pages the build names, or choose an adapter with a server. `mode` is `'ssr'` when you do not set it.

#### A directory has each special file once

A directory has one `_layout`, `_error`, `_loading` and `_404` file, whatever the extension (`_not-found` is another name for `_404`). A second one, such as `_layout.ts` beside `_layout.tsx`, stops the build and shows as an error in `zero dev`.

By hand: 0.59.1 names the one it uses in a warning, and the error names it too. Keep that one, move the other's `middleware` into it, and delete the other. See [Special Files](/docs/zero#special-files).

#### Images for a CDN have the address of your deployed app

**Why.** A CDN fetches the original image from your site, so it needs the address there.

**What changed.** `src` in `imagePlugin({ cdn })` is the path of the image in the deployed app, for example `/assets/img/hero-1a2b3c4d.jpg` for an imported image and `/photos/a.jpg` for one in `public/`. It starts with `/` and has no base path; that is in `opts.base`.

**By hand:** let the CDN fetch from your site, and take out what a provider of your own did to turn a path on your disk into an address:

```ts
// before
imagePlugin({ cdn: (src, { width }) => `https://img.example.com${src.replace('/src/assets', '')}?w=${width}` })
// after
imagePlugin({ cdn: (src, { width }) => `https://img.example.com${src}?w=${width}` })
```

`src` and `srcset` use the last of your `formats`, and `zero dev` shows the image itself.

#### Paths of images, icons and fonts have the base path

**Why.** One place adds the `base` of the app, so you never write it.

**By hand**, only in an app with a `base` other than `/`: take out a base that you added yourself, in front of `ogImagePath()` and `faviconLinks()`, or in `ogImageDir`.

```tsx
// before
useHead({ link: faviconLinks(locale, icons).map((l) => ({ ...l, href: `/app${l.href}` })) })
// after: a function, so the icon follows a change of light and dark
useHead(() => ({ link: faviconLinks(locale, icons) }))
```

An `origin` that ends with the base stays as it is.

#### The function for Vercel holds the packages your server imports

**Why.** Vercel gets no `node_modules`, so the build puts the npm packages that your server imports into the function. A package with a native addon (a `.node` file), or one that reads its own files at run time, does not work there.

**By hand**, only up to 0.60, with `adapter: 'vercel'` and packages of your own monorepo: build these packages before the app. The function takes their built files (`import` in their `exports`), not the sources behind a `bun` entry. Without built files the build stops with `failed to resolve import`. Build them again after every change: with an old build the server runs the old code while the browser gets the new. From 0.61 on, the function takes the sources, as the browser does.

### Caching in 0.60

#### A server has one page cache

`createISRHandler(createServer({ … }), options)` stops the build, or the server's start when the build cannot see it. `createServer` keeps pages itself, takes the same options in `config.isr`, and has the purges:

```ts
// before
const ssr = createServer({ routes, routeMiddleware, apiRoutes })
export const isrHandler = createISRHandler(ssr, { revalidate: 60, tagsForRequest })
await isrHandler.revalidateTag('posts')

// after, with `mode: 'isr'` in vite.config.ts or `renderMode = 'isr'` in a page
export const server = createServer({ routes, routeMiddleware, apiRoutes, config: { isr: { revalidate: 60, tagsForRequest } } })
await server.revalidateTag('posts')
```

The codemod `zero-one-page-cache` does this where the entry spells both calls out, and puts `mode: 'isr'` in the same `config`, so every page stays cached as before. A page with `export const renderMode = 'ssr'` of its own is then rendered for every request.

`keepCacheFront(fn, server)` of `@pyreon/server` is now `wrapServer(server, fn)`, which the codemod rewrites too. See [A function around the server](/docs/ssr#a-function-around-the-server).

#### A cache around a function needs `wrapServer`

`createISRHandler` works with the handler itself, so a function of your own around it goes in through `wrapServer`. With a plain function around a handler that has middleware, it stores no page and prints how to change it. By hand:

```ts
// before
createISRHandler((req) => tracker.wrapRequest(req, () => handler(req)), { revalidate: 60 })

// after
createISRHandler(wrapServer(handler, (req) => tracker.wrapRequest(req, () => handler(req))), { revalidate: 60 })
```

A handler without middleware needs no change.

#### The webhook route is `revalidateHandler`

`vercelRevalidateHandler` is now `revalidateHandler`, and works on every host with a server. `onRevalidate` is required and returns what happened, and the handler takes the context of the API route:

```ts title="src/routes/api/_pyreon-revalidate.ts"
// before
const handler = vercelRevalidateHandler()
export const POST = (ctx: ApiContext) => handler(ctx.request)

// after, with `export const server = createServer({ … })` in src/entry-server.ts
export const POST = revalidateHandler({ onRevalidate: (path) => server.revalidateNow(path) })
```

The codemod `zero-revalidate-handler` renames the import, and the type checker names the rest. The answer has `accepted` where it had `revalidated`, and `Adapter.revalidate(path)` has it where it had `regenerated`. Remove `manifestPath`: the build writes no `_pyreon-revalidate.json` any more.

By hand: rename the environment variable `VERCEL_REVALIDATE_TOKEN` to `PYREON_REVALIDATE_SECRET` where you deploy. The handler and `vercelAdapter().revalidate(path)` read only the new name. With the former name alone every call is refused with 500, and the server log says so. An app that sets `secretEnvVar` keeps its own name.

The build now names prerendered pages that export a `revalidate` time, which has no effect on a file. See [Keeping prerendered pages fresh](/docs/ssg#keeping-prerendered-pages-fresh).

#### A `cacheKey` names every parameter the page shows

**Why.** A stored page is rendered from exactly what its key says. A parameter that your `cacheKey` leaves out is not in the address while the page renders.

**By hand**, only if you wrote a `cacheKey`:

```ts
// before: the page also reads `?page=`
cacheKey: (req) => new URL(req.url).pathname
// after
cacheKey: (req) => {
  const { pathname, searchParams } = new URL(req.url)

  return `${pathname}?page=${searchParams.get('page') ?? '1'}`
}
```

- A route with a [`search`](#one-search-for-a-route) needs no `cacheKey`: its checked search is the key.
- **A store that several servers share:** give its entries a lifetime. Each server counts only the pages that it stored or served itself.
- **`@pyreon/server` without Zero:** pass `storedPages` of `@pyreon/server/client` when you write pages with `prerender()` or keep them in a cache, `startClient({ App, routes, storedPages })`. Then a stored page that is opened with another query keeps its markup.

### Styles in 0.60

#### `styled(Base)` is one component

**Why.** A `styled()` component around another one is one element with the class of both, and the outer rule always wins.

**By hand:** look at the components made with `styled(Base)`, where `Base` is a `styled()` component too.

```tsx
const Base = styled('button')`border: ${(p) => (p.$active ? '4px solid red' : '0')};`
const Wide = styled(Base)`width: 100%;`

<Wide $active>Save</Wide> // now has the red border
<Wide as="a" href="/start">Start</Wide> // an <a> that keeps the CSS of Base
```

- **`$` props** of the outer component reach the CSS of `Base`.
- **`as`** changes the element and keeps the CSS of `Base`. Use a component of its own where the styles have to go.
- **`shouldForwardProp`** of the outer component has an effect. A prop has to pass the filter of each level.

More in [Restyling a Component](/docs/styler#restyling-a-component-styledbase).

#### A global style wins over a theme variable

**Why.** With `init({ cssVariables: true })`, the variables of the theme stand in front of every other rule, on every page.

**By hand**, only if a global style sets a `--px-*` variable at `:root`. It has an effect on every page now:

```tsx
const Global = createGlobalStyle`
  :root { --px-color-primary: teal; }
`
```

To let the theme decide, take the line out and put the value into the theme.

If you write the style tag of a server page yourself, use `sheet.getStyleTag()`. It writes the variables in a tag of their own; `sheet.getStyles()` has only the text of the rules.

#### `useColorMode()` replaces `useMode()`

**Why.** Light or dark has one hook for every package. It returns an accessor, like the other hooks.

```tsx
// before
import { useMode } from '@pyreon/ui-core'

const mode = useMode()
const icon = mode === 'dark' ? 'moon' : 'sun'

// after
import { useColorMode } from '@pyreon/core'

const mode = useColorMode()
const icon = () => (mode() === 'dark' ? 'moon' : 'sun')
```

**Codemod `ui-core-use-color-mode`** rewrites the calls directly in a component's body, its JSX, its `effect` and its `onMount`, and lists every other use with file and line. **By hand:** call `useColorMode()` in the setup of the component, and `mode()` where you need the value, for example in a handler.

Without a provider the mode follows the page and the system. It was always `'light'`. Put a `ColorModeProvider` or a `PyreonUI` with a `mode` around the app when the first render has to be the same everywhere.

`collapse.mode` of the Vite plugin is gone: remove it. If you call the compiler yourself, `collapseRocketstyle.mode` is `modeContext`, the context that holds the mode.

#### `css` templates in a rocketstyle theme apply

**Why.** A `css` template inside `.theme()` or a dimension (``extendCss: css`…` ``) applies in every mode, with and without CSS variables.

**By hand**: look at the definitions that have one. Styles that did not show without CSS variables show now. Delete the template where the look without it is the one you want.

#### rocketstyle's `Provider` reaches `styled()` components

**Why.** The `theme` of the `Provider` from `@pyreon/rocketstyle` reaches every component inside, also those made with `styled()`.

**By hand**: look at `styled()` components inside such a nested `Provider`. They see its theme now, added to the one around it: a key that both have comes from the nearer one, except that with CSS variables `styled()` keeps the outer variable.

#### A rocketstyle dimension takes one value, or a list if it says so

**Why.** Only a dimension that declares `multi` combines values: `multiple` and `modifier`, and your own with `multi: true`.

**By hand:**

```tsx
// a list on another dimension does not compile
<Badge state={['on', 'off']} /> // before: the list had no effect
<Badge state="on" /> // after
```

- **`multiple={['b', 'a']}`** applies the looks in this order, so the last one wins. Put the one that has to win at the end.
- **In `.attrs((props) => …)`** a prop with the name of a dimension can also be a function that returns the value: `typeof props.size === 'function' ? props.size() : props.size`.
- **A dimension has a prop after its values are declared.** To read `props.state` in `.attrs()`, call `.states()` earlier in the chain.

#### `.config({ styled })` is removed from rocketstyle

**Why.** The option has no effect, so the component looks the same without it.

**By hand**: delete it from the `.config()` calls that have it. TypeScript names them.

#### `useStableValue` and `isEqual` are gone from `@pyreon/ui-core`

**Why.** A component runs once, so `useStableValue(value)` always returned `value`.

```ts
// before
const options = useStableValue(props.options)
const same = isEqual(a, b)
// after
const options = props.options
const same = a.id === b.id && a.name === b.name // the fields that matter to you
```

For an object that you derive, and that should stay the same while its content is the same, use `computed(() => …, { equals })`.

#### `filterProps()` and `buildProps()` take the tag

**Why.** `styled()` passes on every attribute that the element has. Which ones these are depends on the element.

**By hand**, only if you call one of the two:

```ts
// before
filterProps(props)
// after
filterProps(props, 'option') // keeps `label`, which an <option> has
buildProps(props, className, 'option')
```

Without the tag, attributes that only some elements have are dropped. A prop of your own that has the name of an attribute of the element, such as `color` or `label`, reaches the page there: start its name with `$`.

### Languages in 0.60

#### zero: `switchLocale` replaces `setLocale`

**Why.** With `zero({ i18n })`, the locale in the address is the one locale of the app, and zero writes `<html lang dir>` from it.

**Codemod `zero-switch-locale`** turns `setLocale(locale, config)` of `@pyreon/zero` into `switchLocale(locale)`, which knows your config. A re-export keeps its name: `export { switchLocale as setLocale }`.

**Codemod `zero-remove-i18n-routing`** removes `i18nRouting()` of `@pyreon/zero/server`, which is gone, and leaves its options in a comment. Move them into `zero({ i18n })`.

**By hand:**

- **Calls the codemod does not see:** `const { setLocale } = zero` from a namespace import, `zero['setLocale']` and `import('@pyreon/zero')`.
- **A locale from a form, an address or a header:** check it first, or handle the rejection. `switchLocale` returns a promise. It rejects for a locale that you have not configured, and without `zero({ i18n })`.
- **Code that waits for the change:** the promise settles with the navigation, and the cookie is stored when the page has arrived. When a guard refuses the navigation, or it fails, the promise resolves and nothing is stored. When another navigation replaces it, the page that arrives decides. A slash at the end of the address stays.
- **On the server,** `switchLocale` does nothing and warns in development, because the address decides. To set the locale that `useLocale()` reads without locales in the address, write `localeSignal.set(tag)`.
- **`<html lang dir>`** follows the address on every page and replaces the `lang` of your `index.html`. A `useHead({ htmlAttrs: { lang } })` of your own still wins. If your `RootLayout` wrote it, remove that code. A server entry of your own that renders without zero's `createApp` writes no `lang`: [the locale of the route](/docs/zero#the-routed-locale-is-the-apps-locale) shows a root component for it.
- **On an islands-only page,** islands read the locale of the address, and `switchLocale` loads the page in the other language.
- **`<Meta origin>`** without `i18n` writes the `hreflang` links from `zero({ i18n })`. It does not when you pass `alternateLocales`, when the canonical address is on another site, or when `autoCanonical` is off.
- **In a route loader,** take the locale from `ctx.path`: `extractLocaleFromPath(path).locale`. `useLocale()` and `routeLocale` answer for the page on screen.
- **`effect(() => i18n.locale.set(useLocale()))`** is not needed. Give `createI18n` the locale of the route:

```ts
// before
const i18n = createI18n({ locale: useLocale(), messages })
effect(() => i18n.locale.set(useLocale()))
// after: once, at module level
export const i18n = createI18n({ locale: routeLocale, messages })
```

`routeLocale` is a `Signal<string>` (its `set` is `switchLocale`), so `i18n.locale` on a bound instance is `routeLocale` itself.

#### i18n provides the locale source; a module-level instance is per request

- `<I18nProvider>` now provides the app's one locale source, so `@pyreon/format`, `@pyreon/time` and `@pyreon/calendar` below it follow `i18n.locale`. Delete a `provideLocale(() => i18n.locale())` you wrote next to the provider (it is harmless). An app that kept ambient's `setLocale` on a different locale than i18n now formats in the i18n locale below the provider.
- An instance created with a tag keeps its locale per request on a server: `i18n.locale.set()` during a request sets it for that request. Outside a request, `set` changes the default.
- `loadedNamespaces` is an accessor, `() => Set<string>`, instead of a `Computed`. Calls are unchanged; only a type annotation that names `Computed<Set<string>>` needs editing.
- A locale for a `loader` has letters, digits, `-` and `_`. `loadNamespace` rejects any other with a `[Pyreon]` error. Take the locale from your own list with `matchLocale`:

```ts
// before
i18n.locale.set(params.locale)
// after
i18n.locale.set(matchLocale([params.locale], ['en', 'de', 'cs'], 'en'))
```

#### A bad provided locale or zone no longer throws

The active locale and time zone now have one source for every package (`provideLocaleSource` / `useLocaleSource` in `@pyreon/core`, see [ambient](/docs/ambient#locale-and-time-zone)). `provideLocale` and `provideTimeZone` provide it, and core checks the value there, for a string and for an accessor alike. By hand, only if you relied on the old behaviour:

- `provideLocale('not a tag')` and `provideTimeZone('Nope/Zone')` read as `en` and `UTC`, with a warning in development. They threw before. `de_DE` reads as `de-DE`.
- An accessor that returned `''` from `provideTimeZone(() => …)` used to mean the runtime's own zone, which differs between the server and the browser. It now reads as `UTC` on both. To use the runtime's zone, do not provide one.
- `setLocale` and `setTimeZone` still throw on a bad value.

#### `i18n.exists()` follows the language

**Why.** `exists()` is reactive like `t()`, so a text that loads later appears by itself.

**By hand**, only where an `effect` or a `computed` calls it and should not run again:

```ts
import { untrack } from '@pyreon/reactivity'

const hasBanner = untrack(() => i18n.exists('promo.banner'))
```

### Tests and tools in 0.60

#### Test helpers wrap the tree

**What changed.** `render` and `renderHook` take a list of wrappers, so a test can combine a router, a query client, a locale and a theme. The four `renderWith…` functions are gone.

```tsx
// before
const { router, navigate, getByText } = await renderWithRouter(<App />, { routes, route: '/posts/1' })
renderWithQueryClient(<Todos />, { client })
renderWithI18n(<Greeting />, { locale: 'de', messages })
renderWithTheme(<Card />, { theme, mode: 'dark' })

// after
const app = await withRouter({ routes, route: '/posts/1' })
const { getByText } = render(<App />, { wrap: [app] })                          // app.router, app.navigate('/posts/2')
render(<Todos />, { wrap: [withQueryClient(client)] })
render(<Greeting />, { wrap: [withI18n({ locale: 'de', messages })] })
render(<Card />, { wrap: [withTheme({ theme, mode: 'dark' })] })
render(<App />, { wrap: [app, withQueryClient(), withTheme({ mode: 'dark' })] }) // the first one is the outermost
```

The setup file `@pyreon/testing/vitest` now also clears the state of every loaded package after each test. Delete `installStoreReset()`, `clearToasts()` and your own resets. Without the setup file, write `afterEach(() => resetScope('test'))`. For `withFreshStore(useCart, fn)`, call `resetStore('cart')` from `@pyreon/store` before `useCart()`.

A test that relies on what an earlier test left in a store, in storage or in a query client has to set it up itself.

#### Contexts you build by hand in a test

**Why.** A loader and an action get two more fields, so an object that a test builds itself needs them too.

```ts
// before
await loader({ params: { id: '1' }, query: {}, signal })
await action({ request, formData, json: null, headers })
// after
await loader({ path: '/posts/1', params: { id: '1' }, query: {}, signal })
await action({ request, formData, json: null, headers, invalidate: () => {} })
```

**By hand:** `path` is the path of the page without the base. A route with a `search` gets `search` in place of `query`. `invalidate` is what the action calls to name the queries that it changed, so a mock can record its calls.

#### Atlas compares with stored images only, and sends no requests

**Why.** A run in CI gives the same result each time, whatever a server answers and whatever ran before it.

**By hand:**

- **Record the images first.** `atlas verify-browser` compares, and writes them only when you ask for it:

  ```bash
  atlas verify-browser --update-snapshots # records
  atlas verify-browser                    # compares
  ```

  Images differ between two machines, so record on the machine that compares. In CI, record on `main` and compare a pull request with those: [CI wiring](/docs/atlas#ci-wiring). A scenario without a stored image is skipped as `baseline-missing`. When there is nothing at all to compare, the run ends with exit code 1. `--no-snapshots` runs the other checks alone.
- **Record the images of 0.59.1 again**, once, on a state you trust. One differing pixel fails a scenario now, also at the smoothed edge of a letter, and 0.59.1 accepted small differences without storing the new image. Where you have measured noise, `--max-diff-pixels <n>` allows that many pixels. If your components load fonts or images from another origin, allow the requests first (see below), or the images show the components without them.
- **A run that finds no scenario** ends with exit code 1, as `atlas verify` does.
- **Code that reads the result:** `BrowserVerifySummary` has `snapshotsCompared`, `snapshotsRecorded` and `snapshotsMissing` in place of `snapshotsCreated`, and the status `baseline-created` is gone.
- **Requests of your components are closed**, in `atlas scan`, `atlas verify` and `atlas verify-browser`. Give the component its data in the scenario. Where a request has to go out, name its origin:

  ```ts title="atlas.config.ts"
  export const allowRequests = ['https://api.example.com']
  ```

  or pass `--allow-requests https://api.example.com` for one run. More in [Requests while verifying](/docs/atlas#requests-while-verifying).
- `playwright-core` has to be 1.48 or newer.

#### `pyreon check` and `pyreon-lint` fail on a path that does not exist

**What changed.** `pyreon check` and `pyreon-lint` end with exit code 1 when a path you pass does not exist, so a CI job with a mistyped or removed path turns red.

**By hand:** correct the path, or remove it from the command. A list from `git diff --name-only` also contains deleted files. Leave them out with `--diff-filter=d`, and add `--relative` in a subfolder of the repository:

```bash
pyreon check $(git diff --name-only --diff-filter=d --relative main)
```

### React, Preact, Vue, Solid and Svelte in 0.60

Only for apps that use a compat layer, such as `@pyreon/react-compat`.

#### A project with a compat layer names its types

**Why.** Each layer has its own JSX types, and TypeScript takes them from the project.

**By hand**, in a project that exists already. A new one from `create-zero` has both:

```jsonc title="tsconfig.json"
{ "compilerOptions": { "jsxImportSource": "@pyreon/react-compat" } }
```

When your code or a library imports from the framework itself, `react` for example, add `src/compat.d.ts` as in [Compat Layers](/docs/typescript#compat-layers).

A CommonJS package of your own workspace belongs in `ssr.optimizeDeps.include`, as in any Vite app.

A function of your own that takes any context is generic: `<T>(context: CompatContext<T>) => …`, with `SolidContext<T>` in the Solid layer. `CompatContext<unknown>` does not take every context any more.

#### Components keep their state when a parent renders

**Why.** With `@pyreon/react-compat` and `@pyreon/preact-compat`, a component keeps its state, refs, effects and DOM as long as the same component with the same `key` stands at the same place, as in React and Preact.

**By hand:**

- **To start a component new**, change its `key`. A render of its parent does not do that any more:

  ```tsx
  // before: the form was empty again after each render of the parent
  <EditForm user={user} />
  // after
  <EditForm key={user.id} user={user} />
  ```

- **`useEffect(…, [])`** of a child runs once. Name in its list what it has to follow.
- State that you moved up, or a `key` that you set, only to keep it over a render of the parent is not needed any more. Inside `Element` and `Text` of `@pyreon/elements`, or a component built on one of them, you still need it: [What a re-render keeps](/docs/react-compat#what-a-re-render-keeps).

#### Elements and events are React's

**Why.** An element keeps its props as you wrote them, so component libraries that merge the props of a child work.

**By hand:**

```tsx
// before
child.props.class
event instanceof KeyboardEvent
// after
child.props.className // htmlFor and onChange too, with the Preact layer as well
event.nativeEvent instanceof KeyboardEvent // @pyreon/react-compat
```

`mapCompatDomProps` of `@pyreon/core/compat` is gone, and nothing replaces it.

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

#### Pyreon's hooks run with the body of the component

**Why.** A hook of a `@pyreon/*` package works in a component of each layer. It belongs to one run of the body, and starts new with the next one.

**By hand**, in a component that uses both:

- For something that has to happen once, use the mount hook of the layer (`useEffect(…, [])`, `onMounted`), not `onMount()` of `@pyreon/core`.
- Give `useQuery()` a `staleTime`, so that a new run of the body does not ask the server again.
- Keep a `signal()` that you make in a component in the state of the layer: `const [count] = useState(() => signal(0))`.

#### Effects do not run on a server

**Why.** In React, Preact, Vue, Solid and Svelte an effect belongs to the browser. The layers do the same now.

**By hand**, for a server-rendered app: what the HTML needs belongs in the render, or in the loader of the route.

```tsx
// before
const [title, setTitle] = useState('')
useEffect(() => setTitle(format(post)), [post])
// after
const title = useMemo(() => format(post), [post])
```

#### `useReducer()` of `@pyreon/react-compat` keeps a function as its state

**Why.** React calls only the third argument to make the first state. Here a function as the second argument was called too, so a reducer whose state is a function started with its result.

**By hand**, where the second argument is a function that makes the state:

```ts
// was: useReducer(reducer, loadCart)
const [cart, dispatch] = useReducer(reducer, undefined, loadCart)
```

`useState(loadCart)` still calls the function, and so does `useReducer()` of `@pyreon/preact-compat`, as in Preact.

#### `useErrorBoundary()` of `@pyreon/preact-compat` returns the error and a reset

**Why.** It has the form of `preact/hooks`.

```tsx
// before
useErrorBoundary((error) => {
  report(error)

  return true
})
// after
const [error, resetError] = useErrorBoundary((error) => report(error))

if (error) return <button onClick={resetError}>Try again</button>
```

What the callback returns has no meaning. Two more places to look at in a Preact app: a context gets its value from `<Theme.Provider value={…}>`, not from `provide()` of `@pyreon/core`, and a write to the `value` of a `computed()` throws.

#### Solid components take what they take in Solid

**Why.** `<For>`, `<Show>`, `splitProps()` and resources of `@pyreon/solid-compat` follow Solid.

```tsx
// before
const [own, rest] = splitProps(props, 'size', 'tone')
<h1>{user().name}</h1> // `user` comes from createResource()
// after
const [own, rest] = splitProps(props, ['size', 'tone'])
<h1>{user()?.name}</h1> // `undefined` while it loads
```

- **Keep `by` on a `<For>`** whose items are new objects each time, for example those of a `createStore` list. Without it, their rows are made again after every change.
- **An error in a memo, a render effect or the source of a resource** fails the server page, unless an `<ErrorBoundary>` takes it.
- **`disabled=""` written in the JSX** is off, in Solid and in Svelte. Write `disabled`.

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

### Single packages in 0.60

#### Uploads to S3: your server answers the `key`

**Why.** The key is what your app saves after an upload, so `file.result()` is `{ key, size }` for a small file and for a big one.

**By hand, on your server first.** The answer that your `presign` function returns needs the `key` next to the `url`, and `multipart.complete` answers `{ key, size }`. The type check can miss both.

If you copied the server from the upload guide, the answer to `sign` changes:

```ts
// before
return json({ url: await ops.signPutObject(objectKey(user, extension), type, size), headers: { 'content-type': type } })

// after
const key = objectKey(user, extension)
return json({ url: await ops.signPutObject(key, type, size), key, headers: { 'content-type': type } })
```

`complete` answers `{ key, size }`. Change it if yours still builds a `url`:

```ts
// before
return json({ url: (await ops.signUploadPart(key, uploadId, 1, size)).split('?')[0], size })

// after
return json({ key, size })
```

**Deploy the server before the browser code.** An older browser build ignores the new field in `sign`. A new build with an old server refuses every small file before anything is sent, and `file.error()` says why. Big files still upload, but their result has no key while `complete` answers a `url`.

**Then in the browser,** where your app reads the result:

```ts
import type { S3Result } from '@pyreon/upload/transport-s3'

const { key } = file.result() as S3Result
```

- Upload one small and one big file after the change. The type check does not find an old answer when the helper that asks your server is generic, like `api<T>()` in the guide.
- `file.result().url` is gone. Build an address from the key where you show the file, and encode it when your keys hold spaces or other special characters. An older browser build that shows `url` for big files needs it until people have the new one: answer `{ key, size, url }` from `complete` for that time.
- Accept only a key that belongs to the signed-in user: it comes back to your server through the browser.

[Direct to S3 with presigned URLs](/docs/upload#direct-to-s3-with-presigned-urls) shows both sides.

#### `createResumeStore` comes from `@pyreon/upload`

**Why.** `@pyreon/upload/core` holds only what works without an uploader.

```ts
// before
import { createResumeStore, type ResumeStore } from '@pyreon/upload/core'
// after
import { createResumeStore, type ResumeStore } from '@pyreon/upload'
```

The main entry had them before too, so only an import from `@pyreon/upload/core` changes. The types `ResumeStorage` and `ResumeStoreOptions` go the same way, and TypeScript names each import.

#### `useSearch()` has the status `'error'`

**Why.** Your page can say that the search index did not load, and the next search loads it again.

**By hand**: a `switch` over `search.status()` needs a case for `'error'`. `<Search>` shows a message by itself; set your own with `errorText`.

#### The nearest edge of a drop comes from Pyreon

**Why.** `@pyreon/dnd` works out the nearest edge itself.

**By hand**, only if you call `extractClosestEdge` of `@atlaskit/pragmatic-drag-and-drop-hitbox` on the data of a Pyreon drop. It returns `null` now:

```ts
// before
const edge = extractClosestEdge(location.current.dropTargets[0].data)
// after
useDroppable({ element: () => row, edges: ['top', 'bottom'], onDrop: (source, location) => insert(source, location.edge) })
```

While something is dragged over the target, `overEdge()` of the same hook has the edge.

### iOS and Android in 0.60

Only for apps that also build for iOS or Android, and for tools around the native compiler.

#### Rebuild your iOS and Android apps

**Why.** The compiler stops at more places where the native app would do something else than the web app. So a screen that built before can need an edit, and the message names the line.

**By hand**, run `pyreon-native check` and go through what it lists:

- **A guard of a route** is a plain check that can run on the phone. These are errors: a guard that waits for something, a named `async` function, a returned path, `throw redirect(…)`, and reads of `to.params`, `to.query` and `from`. So is `middleware` on a route or on the router: write a `beforeEnter`.
- **A component of your own with the name of a built-in element**, such as `Heading`, `Stack`, `Tabs`, `Select` or `Show`, is an error where a screen uses it. For Android the same goes for `Text`, `Button`, `Spacer`, `Gesture`, `Canvas` and `RouterView`. Give the component another name, for example `AppHeading`.
- **`redirect()`, `notFound()` and `throw`** in the body of a component or in a loader are errors: guard the route instead.
- **`if (!signedIn()) router.replace('/login')`** directly in the body of a component is an error. Move it into `onMount` or `effect`.
- **`router.beforeEach(…)`** on a router that exists already is an error. Pass the guards when you make the router. Make it in the component that renders it, and write the routes in the call:

  ```tsx
  // before
  router.beforeEach((to) => canOpen(to.path))

  // after
  export function App() {
    const router = createRouter({
      routes: [{ path: '/', component: Home }],
      beforeEach: [(to) => canOpen(to.path)],
    })
    return <RouterProvider router={router}><RouterView /></RouterProvider>
  }
  ```

- **The start page is a route like any other,** so a guard for every route runs for it. Send a visitor who is not signed in to the sign-in page from there: `onMount(() => { if (!signedIn()) router.replace('/login') })`.
- **A value whose declaration has no native form**, a hook call for example, fails the `check` when a screen reads it. Move that read into `<Web>`.
- **What was only a warning fails the `check` too**, where the native app would not do what the code says: a `mutate`, an `upload` or an endpoint whose request has no native form, an import that native code cannot reach, and a plain function that calls a hook. Use a URL and a middleware that have a native form, import the declaration under its own name, and give the function a name with `use`.
- **Compare with `== null`** where a value can be missing. The error of a query is `null` when nothing failed, so write `query.error() == null` or `=== null`. `=== undefined` is an error.

More in [Native routing](/docs/multiplatform#native-routing).

#### The Swift and Kotlin validators have their own entry

The functions that run `swiftc` and `kotlinc` over emitted code come from `@pyreon/native-compiler/validators`: `validateSwiftWithStubs`, `validateSwiftFilesWithStubs`, `validateSwiftTypecheck`, `validateKotlin`, `validateKotlinFiles`, `isSwiftcAvailable`, `isSwiftUIAvailable`, `isKotlincAvailable`, `typecheckSwiftAppModule`, `swiftSourcesIn` and their types. The main entry no longer exports them, so it no longer carries the Swift and Kotlin stubs they compile against. The commands of `pyreon-native` need no change.

`validateSwift` is gone. Use `validateSwiftWithStubs`, which also checks the types, with the same toolchain. The types `AppModuleTypecheckEnv` and `SwiftRunResult` are no longer exported.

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

### Smaller changes in 0.60

- **Lists in Markdown** have a `<p>` in their items only when there are blank lines between the items, as CommonMark says. If your stylesheet sets the space between items through `li p`, set it on `li` too, or the items move closer together.
- **Data attributes** need their dashes: `dataTestId` is `datatestid` in the HTML of the server, as in the browser. Write `data-test-id`.
- **`false` is written out as the text `"false"`** on `aria-*`, `draggable`, `spellcheck` and `contenteditable`. A selector such as `[aria-expanded]` matches it too: write `[aria-expanded='true']`.
- **An empty string switches a boolean attribute on**, as in HTML: `disabled={''}` disables. Pass `false` or `undefined` where it has to be off.
- **`useTimeAgo`** writes in the language of the app when a locale source is there. Pass a `formatter` to keep words of your own.
- **Latvian texts of `@pyreon/i18n`:** `key_zero` is the text for every count that Latvian counts as zero, so for 10 to 20 and 30 too. Put the count into it.
- **An inline `ref` in a spread call** is a function that runs again with every change of the spread. If your code corrects what someone types, pass the value as a function: `value: () => digits(text())`.
- **A `type: 'range'` input in a spread, in `h()` or with a compat layer:** call `trackInputLimits()` of `@pyreon/runtime-dom` once. A warning in development says when.
- **Transitions:** `onBeforeEnter` runs as soon as the element is added. An enter or a leave that is stopped gets no `onAfterEnter` or `onAfterLeave`. A hydrated element does not enter, also with `appear`. A `transitionend` that a test dispatches does not end one.
- **A link or a `<title>` in a `<foreignObject>`:** when a component inside an `<svg>` keeps one of them for its own `<foreignObject>`, it can now be an SVG element, which a browser does not show there. The development build warns about it. This needs two things: the element shows more than fixed text and signals made in the same file, and it gets there on a detour. It comes from a helper called before, is set later with `let`, gets a second name, stands in another kept element such as a `<section>` or a `<button>`, or is also read elsewhere, for example in a handler. Write the element inside the `<foreignObject>`, or keep a function, `const link = () => <a href={url(1)}>Home</a>`, and use it as `{link}`. See [Tags that HTML and SVG share](/docs/runtime-dom#tags-that-html-and-svg-share).
- **Diagrams and formulas in content:** `mermaid` and `katex` are optional peer dependencies of `@pyreon/zero-content`, Mermaid in version 10 or newer and KaTeX in 0.15 or newer. If your project has an older one, raise it first: npm refuses to install a version outside the range. Without the libraries a page shows the source, and in development the console says what to install.
- **Generated class names** (`pyr-…`) are new. Do not put them into your own CSS or a test.
- **Pages that you cached yourself** from `renderToString(() => <App />)` have to be rendered again.
- **`router.beforeEach()` and `router.afterEach()` in the setup of a component:** each returns a function that removes the guard. Call it in `onUnmount()`.
- **`clear()` of an uploader** does not start the files that wait any more.
- **`lathe diff`** reports the fields of inline types that are nested deeper than six levels as changed, once, when the surface comes from an older version. Run `lathe generate` and commit the new surface before a job with `--fail-on-breaking`.
- **`vim: true` of `@pyreon/code`** works in the browser. An editor that sets it starts in Vim's normal mode when `@replit/codemirror-vim` is installed. `emacs: true` has no effect for now, because the Emacs package loses its key bindings in a production bundle.
- **`<Toaster max={0}>`** shows no toasts on the web. Leave `max` out for the default of 5, or give a high number to show all of them.
- **Tabs** of `@pyreon/primitives`: two `<Tab>` with the same `value` count as one on the web, as on iOS and Android. Give each tab its own `value`.
- **`pyreon-lint` and `pyreon doctor`** read `src/lib/`, which they skipped before, so they may report code there that runs only on the server, for example `pyreon/no-secret-in-shared-module` in a `src/lib/db.ts` that reads `process.env.DATABASE_URL`. Mark such a file: name it `db.server.ts`, or put it into a `server/` folder. `pyreon check` and `pyreon upgrade` read `src/lib/` too.
- **A click on a page with `middleware`**, its own or that of a layout, makes one request to the server. Middleware that counts or logs page views counts it. An app with route middleware and no loader loads about 3.6 KB more JavaScript (gzip); with a loader in the browser it is about 1.5 KB. Other apps do not change.

## Upgrading from 0.60 to 0.61

Every step of 0.61 is by hand, and most apps have few. Read the first four rows of the table in any case, because they are about code that many apps have. The rest concerns only apps that use the package.

```bash
npx @pyreon/cli@latest upgrade --to {{@version:0.61}} --exact          # dry run: the version plan
npx @pyreon/cli@latest upgrade --to {{@version:0.61}} --exact --write  # apply
npm update                                                   # or bun install / pnpm install / yarn install
```

### 0.61 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [Every way to read a prop follows the prop](#every-way-to-read-a-prop-follows-the-prop) | compiler | code that copies a prop into a `const` to keep its first value; components inside a call, such as `withFrame((props) => …)`, that spread another call |
| [An element without children is empty after hydration](#an-element-without-children-is-empty-after-hydration) | runtime-dom | server-rendered apps where a script fills an element before the page is hydrated, or where a component leaves out in the browser what the server rendered |
| [The first page runs its loaders](#the-first-page-runs-its-loaders) | router, server, zero | apps without a server whose first page has a `loader`; tests that mount such a route |
| [`router.revalidate()` can reject](#routerrevalidate-can-reject) | router | every call of `router.revalidate()` |
| [Plain Mode: a default is made once](#plain-mode-a-default-is-made-once) | compiler | components in Plain Mode with a default such as `items = []`, or with one that calls a function which reads a later prop |
| [Plain Mode: a state above its declaration](#plain-mode-a-state-above-its-declaration) | compiler | files in Plain Mode where a function above a state uses it as a signal |
| [Getters in a store follow their data](#getters-in-a-store-follow-their-data) | reactivity | stores that hold instances of a class that is not yours |
| [`whenSynced` can reject](#whensynced-can-reject) | sync | apps that await `whenSynced` of `persistViaIndexedDB` |
| [The relay needs `authorize`](#the-relay-needs-authorize) | sync | every server with `createSyncServer`; clients with `reconnect: false` |
| [A total in a group row uses `aggregatedCell`](#a-total-in-a-group-row-uses-aggregatedcell) | table | grouped tables with an `aggregationFn` and a `cell` that formats the value |
| [A create form sends no blank `id`](#a-create-form-sends-no-blank-id) | feature | servers that need an `id` in the body of a new record |
| [A refused field that is not on the page sets `form.error()`](#a-refused-field-that-is-not-on-the-page-sets-formerror) | form | forms that show the error of a field only through `form.errors()` |
| [What a hook started ends with its component](#what-a-hook-started-ends-with-its-component) | hooks | apps where push, a recording or a socket goes on after a page or a dialog closes |
| [`useElementSize` gives the content box](#useelementsize-gives-the-content-box) | hooks | code that needs the size of the whole element |
| [`useInertOthers` disables what is added later](#useinertothers-disables-what-is-added-later) | hooks | dialogs with the popup of another library in them, such as a date picker |
| [Content types come from `include`](#content-types-come-from-include) | zero-content | projects whose `tsconfig.json` extends `./.pyreon/tsconfig.json`; code that casts the `data` of an entry |
| [The browser gets no files for the Bun runtime](#the-browser-gets-no-files-for-the-bun-runtime) | vite-plugin, zero | apps that want the `bun` files of installed packages in the browser; workspace packages with a build for the Bun runtime |
| [The Vercel folders hold only the last build](#the-vercel-folders-hold-only-the-last-build) | zero | scripts that put their own files into `.vercel/output/static` or `.vercel/output/functions` |
| [A theme without `breakpoints` uses the default ones](#a-theme-without-breakpoints-uses-the-default-ones) | unistyle, rocketstyle | apps whose theme has no `breakpoints` |
| [`setStore('key', undefined)` takes the key away](#setstorekey-undefined-takes-the-key-away) | solid-compat | code that looks for such a key with `in` or `Object.keys()` |
| [An effect starts for what it reads itself](#an-effect-starts-for-what-it-reads-itself) | native-compiler | iOS and Android apps with an `effect()` that reads a value only later, in a timer for example |
| [Smaller changes](#smaller-changes-in-061) | head, hooks, zero-content | titles of pages that call `useHead()` without a `HeadProvider`, wide tables in Markdown |

### Components and JSX in 0.61

#### Every way to read a prop follows the prop

**What changed.** `{props.title}` was always live. `{props['data-id']}`, `{(props as CardProps).title}`, `const p = props` and a `const` that a function in JSX reads kept the first value in some places. They follow the prop now, so a page can change where it stood still.

**By hand:**

- Look for a `const` from the props that a function in JSX reads, such as a row callback. If it should keep its first value, read the prop into a `let`:

  ```tsx
  // follows the prop
  const tag = props.tag

  // keeps the first value
  let firstTag = props.tag
  ```

- Look for components inside a call, such as `const Card = withFrame((props) => …)`. They are compiled like any other component now. If one makes a signal and hands it bare to a call that it spreads, that call gets the value of the signal, read once. Pass a function where the result has to follow:

  ```tsx
  // before
  <Child {...toProps(count)} />

  // after
  <Child {...toProps(() => count())} />
  ```

#### An element without children is empty after hydration

**What changed.** Hydration corrects each place where the server's HTML differs from what the browser renders, and leaves what stands beside it alone. An element that the browser renders without children is empty afterwards, as it is after a navigation in the browser. In development a warning names the element.

**By hand,** in two cases.

A script fills an element **before** the page is hydrated, with a chart for example. Fill it in a `ref`, or in the `onMount` of the component that renders it:

```tsx
// before: a script outside the app fills it while the page loads
<div id="chart" />

// after: filled when the element is there
<div ref={(el) => el && drawChart(el)} />
```

If the script has to run earlier, tell hydration to keep what the element holds:

```tsx
<div id="chart" dangerouslySetInnerHTML={{ __html: '' }} />
```

Or a component leaves out in the browser, on purpose, what the server rendered, for example so that the browser does not load the code for a drawing. Tell hydration to keep it in the same way:

```tsx
// before
if (!import.meta.env.SSR) return <div class="figure" />

return <div class="figure"><Drawing /></div>

// after
if (!import.meta.env.SSR) return <div class="figure" dangerouslySetInnerHTML={{ __html: '' }} />

return <div class="figure"><Drawing /></div>
```

A visitor who comes to such a page by a link inside the app has no HTML from the server, so the element is empty for them, as before.

Custom elements, `<textarea>` and elements with `contenteditable` keep their content without this.

#### Plain Mode: a default is made once

This is only for components in [Plain Mode](/docs/plain-mode).

- **A default such as `items = []` or `id = createId()` is one value for each component.** Before, every place that read the prop made its own. If a component counts on a new array or object at each read, take a copy there: `[...items]`.
- **A default that reaches a prop declared after it through a function**, `{ f = () => b, a = f(), b }`, throws a `ReferenceError`, as in JavaScript. The compiler warns. Declare that prop first: `{ b, f = () => b, a = f() }`.

#### Plain Mode: a state above its declaration

A function above `let count = state(0)` uses the state as one below it does. Before, it got the signal itself. If you worked with the signal there, write the state:

```tsx
// before
const add = () => count.set(count() + 1)
let count = state(0)

// after
const add = () => { count++ }
let count = state(0)
```

Where an API wants the signal itself, pass `signalOf(count)`.

### Routing and data loading in 0.61

#### The first page runs its loaders

**What changed.** The page an app opens on is loaded like every other one: guards, then loaders, then the page. In an app without a server these loaders now run by themselves, once. A page from the server that came with its data loads nothing again.

**By hand:**

- **A loading state in the component:** a component with a `loader` is not rendered before its first data. Move what it showed while `data()` was missing into the `pendingComponent` of the route.
- **Tests:** a test that mounts a route with a `loader` awaits `router.isReady()` before it looks at the page.
- **`router.isReady()` in a guard or a loader:** take the `await` out. It also waits for the loaders of the first page, so there it would wait for itself.
- **An `await router.replace(location.pathname)` at the start**, there only to run the first loaders, can go. If it stays, they still run once.
- **Page views counted in `afterEach`:** `startClient` of `@pyreon/server` in an empty container does not call it for the first page any more. Count that one yourself.

A loader that returns nothing has loaded: the route shows its page, and not the `errorComponent`.

#### `router.revalidate()` can reject

When a loader fails in a refresh, the page keeps its data and the loaders that worked bring theirs. The call then rejects with the first error. Before, the page lost its data.

**By hand:** handle the error. A call that nobody awaits needs a `.catch()`:

```ts
router.revalidate().catch(() => toast('The list could not be refreshed'))
```

An `onError` that returns `false` does not cancel a refresh: the call rejects all the same, and the page keeps its data.

### State and sync in 0.61

#### Getters in a store follow their data

A getter in `createStore` or `shallowReactive` runs with the store as `this`. `cart.total` updates when `cart.items` changes, also when it is the getter of a class. Only a getter that uses a private field (`#count`) is not followed, and a warning in development says so.

So a getter that returns a part of the store returns the store of that part, and not the bare object. **By hand,** only for an instance of a class that is not yours and that compares its parts by identity: store it as `markRaw(instance)`.

#### `whenSynced` can reject

`whenSynced` of `persistViaIndexedDB` rejects with a `[Pyreon]` error when IndexedDB cannot be opened, or when `dispose()` or a sign-out comes before the stored data was loaded. Before, it stayed pending. The document keeps working in memory. **By hand,** in code that awaits it:

```ts
// an app that also starts without stored data
await persist.whenSynced.catch(() => {})
```

The stored data stays where it is: the layout of the database is the same.

#### The relay needs `authorize`

`createSyncServer` does not start without `authorize`. Pass the function that decides who may join a room, or `'everyone'` for local development and for a relay that is meant to be public:

```ts
// before
await createSyncServer({ port: 1234 })

// after
await createSyncServer({ port: 1234, authorize: 'everyone' })
```

- **To refuse somebody, return `false`.** An `authorize` that throws or rejects closes the connection, and the client tries again.
- **A frame can be 16 MiB**, before 100 MiB. A client can send a whole document in one frame, so set `maxPayload` if yours are larger.
- **With `reconnect: false`,** `whenSynced()` of the client rejects when its one attempt ends before it synced. Handle that.

### Tables, forms and content in 0.61

#### A total in a group row uses `aggregatedCell`

`flexRenderCell` renders grouped tables as TanStack Table does: a total in a group row comes from `aggregatedCell`, and the column that you group by is empty in the rows of a group. **By hand:** a column that formats its value in `cell` needs the format in `aggregatedCell` too.

```tsx
// before
columnHelper.accessor('salary', {
  aggregationFn: 'sum',
  cell: (info) => money(info.getValue()),
})

// after
columnHelper.accessor('salary', {
  aggregationFn: 'sum',
  cell: (info) => money(info.getValue()),
  aggregatedCell: (info) => money(info.getValue()),
})
```

#### A create form sends no blank `id`

The create form of a feature leaves the `id` out, because the server makes it, and a schema with `id: z.uuid()` works as it is. **By hand,** only if your server needs the `id` in the body: give the form one.

```ts
const form = users.useForm({ initialValues: { id: crypto.randomUUID() } })
```

#### A refused field that is not on the page sets `form.error()`

When a submit is refused because of a field that is not on the page, `form.error()` is set and `formMessage(form, failed)` returns your text. In development the console names the field.

**By hand:** a form that shows the error of a field only through `form.errors()` now shows the message of the form too. Bind the element with `errorProps()`, and only the error of the field is left:

```tsx
// before
<p>{() => form.errors().tags}</p>

// after
<p {...form.errorProps('tags')}>{() => form.errors().tags}</p>
```

#### Content types come from `include`

`dev` and `build` do not write `.pyreon/tsconfig.json` any more. **By hand:**

- If your `tsconfig.json` extends that file, remove the `extends` entry and add `.pyreon/**/*` to `include`.
- The `data` of an entry has the type of its collection's schema; it was `unknown`. A cast that contradicts the schema is a type error now: correct it or delete it.
- A config that you annotate as `ContentConfig` keeps `unknown`. Remove the annotation to get the types.

### Hooks in 0.61

#### What a hook started ends with its component

**What changed.** `usePush()` disconnects when its component is removed; before, the push service stayed connected until you called `push.stop()`. And a start that comes after the component is removed, behind an `await` for example, does nothing:

| Hook | Call |
| --- | --- |
| `usePush`, `useCrashReporter`, `useGeolocation`, `useDeviceMotion`, `useAudioRecorder` | `start()` |
| `useWebSocket` | `connect()` |
| `useBluetooth` | `scan()` |
| `useSpeech` | `speak()` |
| `useWakeLock` | `request()` |
| `useBackgroundTasks` | `schedule()`, `schedulePeriodic()` |
| `useScrollLock` | `lock()` |

**By hand,** only if push, a recording or a socket should go on when a page or a dialog closes: call the hook in your top component and pass the result down, with props or [context](/docs/core#context).

#### `useElementSize` gives the content box

The size is the room for the children, without padding and border, from the first value on. Before, the first value was the size of the whole element and later ones were not. **By hand,** where you need the whole element:

```ts
// before
const size = useElementSize(panel)

// after
const size = useElementSize(panel, { box: 'border-box' })
```

#### `useInertOthers` disables what is added later

It also disables what is added to the page while the panel is open. Messages for a screen reader, such as a toast, and the portals of the panel stay active. **By hand:** the popup of another library that adds itself to `<body>`, such as a date picker in a dialog, needs its name, a CSS selector. In development a warning names the element.

```ts
useInertOthers(() => dialog(), { keep: '.flatpickr-calendar' })
```

### Builds in 0.61

#### The browser gets no files for the Bun runtime

**What changed.** The plugins do not add `bun` to `resolve.conditions` any more, so an installed package gives the browser its `browser` file, or the one under `import`. A package that is linked from your workspace still gives its source under `bun`, now to the server bundle as well.

**By hand:**

- **A package of your workspace with a real build for the Bun runtime under `bun`**, one that imports `bun:sqlite` for example: give it a `node` entry beside that one. Each place then takes the file for the runtime it is built for.

  ```json
  "exports": { "bun": "./dist/bun.js", "node": "./dist/node.js" }
  ```

- **An app that wants the `bun` files of installed packages in the browser** sets the condition in its own Vite config: `resolve: { conditions: ['bun'] }`.

#### The Vercel folders hold only the last build

`vercelAdapter()` removes `.vercel/output/static` and `.vercel/output/functions` before it writes them, so a page or a function that is no longer part of the app is not deployed. The rest of `.vercel/output` stays.

**By hand:** a script that puts its own files into one of these two folders has to run after the build. Files that belong to every build go into `public/`.

### Styles in 0.61

#### A theme without `breakpoints` uses the default ones

Only an app whose theme has no `breakpoints` changes.

- **A value per breakpoint works there**: `contentDirection={{ xs: 'rows', md: 'inline' }}`, or `columns={[1, 2]}` of a rocketstyle component. The sizes are those of the `breakpoints` export. If you left such values out, or wrote media queries by hand because of it, you can use them now.
- **A list is a value per breakpoint there too**, in `.theme()` and as the value of a param, as it always was in a theme with `breakpoints`. The same holds for an object with `xs`, `sm`, `md`, `lg`, `xl` or `xxl` in it. If a component of yours keeps other data in one and reads it in `.styles()`, for example the two colors of a gradient, put the parts under names of their own: `gradientFrom` and `gradientTo`.
- In development a warning says once that `breakpoints` is missing. Spread them into the theme and it is gone: `<PyreonUI theme={{ ...breakpoints, … }}>`, with `breakpoints` from `@pyreon/unistyle`.

### Solid in 0.61

#### `setStore('key', undefined)` takes the key away

As in Solid, a key that you set to `undefined` is gone from the store. **By hand:** search for `in state` and `Object.keys(state)` where you set one to `undefined`.

### iOS and Android in 0.61

#### An effect starts for what it reads itself

An `effect()` on iOS and Android has the rule of the web now: it runs again when something changes that it reads while it runs. That includes a value it reads inside a function it calls, so some effects run where they did not before.

A value that is only read later, in a timer, after an `await` or in `.then(…)`, does not start it again. **By hand:** if an effect relied on that, read the value in the effect itself:

```tsx
effect(() => {
  const now = count()
  setTimeout(() => send(now), 100)
})
```

### Smaller changes in 0.61

- **Titles:** `useHead()` works below a `<RouterProvider>` without a `<HeadProvider>`. A call that did nothing until now sets the title and its tags, so look at the titles of such pages once. In a test, what a mounted app wrote stays until you unmount it.
- **Wide tables in Markdown** stand in a `<div class="table-scroll">`. If your stylesheet gives `table` itself `display: block` and `overflow-x: auto`, move the two to that box.
- **`useInfiniteScroll`** reports a load that fails to `registerErrorHandler`, once, and tries again on the next scroll. Before, the error was lost.

## Upgrading from 0.61 to 0.62

Every step of 0.62 is by hand, and most apps have few. Read what the table says about `onMount`, error boundaries, guards and lazy pages in any case, because many apps have them. The type check finds each `useUrlState` that needs a change. The rest concerns only apps that use what the row names, and the last section names what you can remove.

Raise the versions first, with the command in [How to upgrade](#how-to-upgrade).

### 0.62 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [`onMount` runs when the content is in the page](#onmount-runs-when-the-content-is-in-the-page) | core, runtime-dom | components that read what another one sets in `onMount`; components that start something in their body and end it in the function `onMount` returns |
| [An error in an update reaches the `<ErrorBoundary>`](#an-error-in-an-update-reaches-the-errorboundary) | core, runtime-dom | apps with an `<ErrorBoundary>` or an `errorComponent`, where a part of the page fails in an update |
| [`onUpdate()` and `onErrorCaptured()` leave `@pyreon/core`](#onupdate-and-onerrorcaptured-leave-pyreoncore) | core, reactivity | code that uses one of the two: codemod `core-update-hooks` lists each place |
| [A lazy page and its data arrive together](#a-lazy-page-and-its-data-arrive-together) | router, zero | apps that show something of their own while the place of a page is empty; routers whose `onError` returns `false` |
| [Guards and middleware run in one order](#guards-and-middleware-run-in-one-order) | router | apps with a global guard, with a `beforeEnter` above a route that has `middleware`, with `beforeLeave` on a layout, or with two `<RouterView>` in one component: codemod `router-guard-order` lists each place |
| [The state groups of a theme give CSS](#the-state-groups-of-a-theme-give-css) | rocketstyle | components with a `hover`, `focus`, `active`, `disabled` or `readOnly` group and no `.styles()` |
| [Every CSS property has a theme key](#every-css-property-has-a-theme-key) | unistyle, rocketstyle | components with a value of their own in the theme that has the name of a CSS property, such as `mask`, `fill`, `stroke` or `zoom` |
| [Content that leaves with an animation rests](#content-that-leaves-with-an-animation-rests) | runtime-dom, kinetic | content of a `<Transition>`, a `<TransitionGroup>` or `kinetic()` with an `effect()` that has to run while it leaves, or with a reactive class that sets the direction |
| [`useUrlState` takes what `defineSearch` made](#useurlstate-takes-what-definesearch-made) | url-state | every `useUrlState(…)` with a schema or a function |
| [The key of a query has the body in it](#the-key-of-a-query-has-the-body-in-it) | http, lathe | `.query()` and `.key()` with a body; clients that Lathe generated |
| [`throwOnError` gives the error to a boundary](#throwonerror-gives-the-error-to-a-boundary) | query | apps that set `throwOnError` |
| [A graph spreads over its chart](#a-graph-spreads-over-its-chart) | charts | apps with a `<GraphChart>` whose `graph` sets `repulsion` or `gravity` |
| [Server code has the values of the `.env` files](#server-code-has-the-values-of-the-env-files) | zero, zero-cli | Zero apps with an `.env` file |
| [An app that only mounts takes over no query data](#an-app-that-only-mounts-takes-over-no-query-data) | query, vite-plugin | apps that call `mount()` on pages rendered by `@pyreon/server` in another project |
| [Each part of a page needs a place in `index.html`](#each-part-of-a-page-needs-a-place-in-indexhtml) | server, zero | apps whose `index.html` or `template` differs from the default one |
| [Libraries with compiled output are built again](#libraries-with-compiled-output-are-built-again) | compiler, runtime-dom | authors of component libraries that publish compiled Pyreon output |
| [A value in a native text is `null` or `undefined`](#a-value-in-a-native-text-is-null-or-undefined) | i18n, native-compiler | iOS and Android apps that hand `t()` a value which can be both |
| [Smaller changes](#smaller-changes-in-062) | each line names its own | apps that use what a line names |

### Components in 0.62

#### `onMount` runs when the content is in the page

**What changed.** First all components of the new content are set up, then the content is inserted, then the hooks run, children before their parents. So an element can take the focus in `onMount`, and it has its size:

```tsx
onMount(() => {
  input.current?.focus()
  width.set(box.current!.getBoundingClientRect().width)
})
```

There is no timer in between. The hooks run before the browser paints and before `mount()` returns, so tests with fake timers need no change. The hooks of an async component run when it has loaded, and those inside `<Suspense>` when the content is shown. On iOS and Android nothing changes.

**By hand:**

- **A component that reads what another one sets in `onMount`.** The body of every new component runs before the first hook now. Set the value in the body, or keep it in a signal and read that in the JSX:

  ```tsx
  const names: string[] = []

  function Summary() {
    return <p>{names.length} fields</p>
  }

  // before: a Summary behind two fields says "0 fields"
  function Field(props: { name: string }) {
    onMount(() => {
      names.push(props.name)
    })

    return <input name={props.name} />
  }

  // after
  function Field(props: { name: string }) {
    names.push(props.name)

    return <input name={props.name} />
  }
  ```

- **A component that starts something in its body and ends it in the function that `onMount` returns.** Content can be removed before its hooks have run, for example when the hook of a component before it hides it. Then `onMount` does not run, and nothing is returned. `onUnmount` runs in every case:

  ```tsx
  const feed = openFeed()

  // before
  onMount(() => () => feed.close())

  // after
  onUnmount(() => feed.close())
  ```

#### An error in an update reaches the `<ErrorBoundary>`

**What changed.** An `<ErrorBoundary>` shows its `fallback` also when a text, a condition, an attribute, a list or an `effect()` below it fails in a later update, and so does the `errorComponent` of a route. In a compat layer, a class component with `getDerivedStateFromError` or `componentDidCatch`, `useErrorBoundary()` and `onErrorCaptured()` hear of these errors, too. Without a boundary nothing changes.

**By hand:** look at what your error monitoring lists with the phase `effect`. These are the places that show a fallback now. Ask for the value first there, or put a smaller `<ErrorBoundary>` around the part:

```tsx
// before: after user.set(null) the boundary shows its fallback
<h1>{user().name}</h1>

// after
<h1>{user()?.name}</h1>
```

The handler of `setErrorHandler()` does not get an error that a boundary shows. `registerErrorHandler()` gets it, with the component `ErrorBoundary` and the phase `render`.

#### `onUpdate()` and `onErrorCaptured()` leave `@pyreon/core`

The codemod `core-update-hooks` lists each use with the file, the line and what takes its place. It rewrites nothing, because only you know what the callback is for. **By hand:**

- **`onUpdate()`** ran after an `effect()` of the component had run again. Do the work in the `effect()` itself. What needs the page as it is after the change waits for `nextTick()` of `@pyreon/reactivity`:

  ```tsx
  // before
  effect(() => {
    messages()
  })
  onUpdate(() => list.current?.lastElementChild?.scrollIntoView())

  // after
  onMount(() => {
    effect(() => {
      messages()
      nextTick().then(() => list.current?.lastElementChild?.scrollIntoView())
    })
  })
  ```

- **`onErrorCaptured()`** heard of errors while a component was created. Put an `<ErrorBoundary>` around the part, which also takes the errors of an update. To report errors and show nothing, use `registerErrorHandler()`.
- **`addUpdateHook()` and `notifyEffectRan()`** of a scope from `effectScope()` are gone too. Use an `effect()` in the scope. The type check finds these places.

`onUpdated()` and `onErrorCaptured()` of `@pyreon/vue-compat` stay. The type `LifecycleHooks` has no `update` and no `error` now.

### Routing in 0.62

#### A lazy page and its data arrive together

**What changed.** On the first visit to a page made with `lazy()`, its code loads beside its data, and the page you are on stays until both are there. Then the address, the title and the page change together, and `await router.push(…)` resolves.

When the code does not load, the page shows the `error` of `lazy()`, else the nearest `errorComponent`, else a short text.

**By hand,** in two cases:

- **Your app shows something of its own while the place of a page is empty.** Pass it as `loading`, or put it into `_loading.tsx` in a Zero app. The page then opens when its data is there, and `loading` shows until the code arrives:

  ```tsx
  lazy(() => import('./pages/BookPage'), { loading: Spinner })
  ```

  Or show in the layout that a page is on its way: [`useTransition()`](/docs/router#route-transitions) is `true` until it is there.
- **The `onError` of your router returns `false`.** It is called for code that does not load too, and `false` keeps the visitor on the page they are on, as it does for a loader.

#### Guards and middleware run in one order

**What changed.** Every navigation runs its steps in this order: `beforeLeave` of the routes that are left, the global guards, then each matched route from the parent down, first its `middleware` and then its `beforeEnter`. The first step that refuses ends the navigation. It is the same for a link, Back, the first page and the server, and on iOS and Android.

The codemod `router-guard-order` changes nothing and lists the places to read. **By hand:**

- **A global guard that reads what a step of a route loads.** It finds nothing on the first navigation, so one that refuses only when it finds something lets the visitor through. Load the value in a global guard in front of it. It gets `(to, from)` there, not a context:

  ```ts
  // before
  createRouter({
    routes: [{ path: '/app', component: App, middleware: loadTeam }],
    beforeEach: [() => (team()?.isLocked ? '/locked' : true)],
  })

  // after
  createRouter({
    routes: [{ path: '/app', component: App }],
    beforeEach: [loadTeam, () => (team()?.isLocked ? '/locked' : true)],
  })
  ```

- **A `beforeEnter` of a parent that checks what a child loads.** Move the check into the child, behind the step that loads: `middleware: [loadTeam, () => !team()?.isLocked]`.
- **A global guard that counts visits** also runs for a page that the route then refuses. Count in `afterEach`, and count the first page when the app starts, because `afterEach` does not run for it.
- **`beforeLeave` of a layout, and `onBeforeRouteLeave()` in one,** ask when the layout is left, not for another page inside it. A new value of a path param of the layout leaves it too: `/teams/1` to `/teams/2` ([every case](/docs/router#guard-execution-order)). To ask for every page, use a global guard:

  ```ts
  createRouter({
    routes,
    beforeEach: [(to, from) => (from.path.startsWith('/edit') && isDirty() ? confirmLeave() : true)],
  })
  ```

- **Two `<RouterView>` in one component** show the same page. To put a list and one of its entries beside each other, give the second view to the component of the list:

  ```tsx
  // routes: { path: '/mail', component: List, children: [{ path: ':id', component: Message }] }

  // before
  const App = () => <div class="columns"><RouterView /><RouterView /></div>

  // after
  const App = () => <RouterView />
  const List = () => <div class="columns"><MailList /><RouterView /></div>
  ```

- **A test of `beforeLeave` without a `<RouterView>`** goes to the page first: `await router.push('/form')`.

### Styles in 0.62

#### The state groups of a theme give CSS

**What changed.** A rocketstyle component without a `.styles()` writes the `hover`, `focus`, `active`, `disabled` and `readOnly` groups of its theme as rules for [these states](/docs/rocketstyle#pseudo-states). A component with a `.styles()` of its own, or on a base with one, keeps the CSS it has.

**By hand:** look for these groups in components without a `.styles()`, and remove a group whose look you do not want. A `.styles()` that you wrote only for the groups can stay: the result looks the same.

#### Every CSS property has a theme key

**What changed.** A theme writes every CSS property, about 200 more than in 0.61, such as `scrollMarginTop`, `mask`, `fill` and `zoom`. A plain number for `letterSpacing`, `textIndent`, `flexBasis`, `outlineOffset` and other lengths gets a unit. A key with a hyphen is written as it is, so a theme can set a CSS variable: `'--gap': '8px'`.

**By hand:**

- **A value of your own that has the name of a CSS property,** for example `mask`, `fill`, `stroke`, `marker`, `offset`, `page` or `zoom`, is written as CSS, too. Give it a name that is no property:

  ```ts
  // before
  base.theme({ marker: 'red' }).styles((css) => css`li::before { color: ${({ $rocketstyle }) => $rocketstyle.marker}; }`)

  // after
  base.theme({ markerColor: 'red' }).styles((css) => css`li::before { color: ${({ $rocketstyle }) => $rocketstyle.markerColor}; }`)
  ```

- **A theme that already sets one of the new properties, or a plain number for one of these lengths,** has this look on the page now. Remove what you do not want.
- **A look in `.states()`, `.multiple()` or `.params()` that has only values of your own** is a type error if you [connected the list of names](/docs/rocketstyle#check-the-property-names). Add the names of these values to `StylesDefault`.

### Animations in 0.62

#### Content that leaves with an animation rests

**What changed.** From the start of a leave to its end, nothing runs in the content of a `<Transition>`, a `<TransitionGroup>` or `kinetic()`. A card whose user is gone fades out with the name on it. When the leave is cancelled, what has missed a change runs once.

**By hand:**

- **An `effect()` that has to run while its content leaves:** move it out of that content, or do the work in `onBeforeLeave` of `<Transition>`, in kinetic `onLeave`.
- **A reactive class on the child that sets the direction of the animation:** put it into `name`, which is read when a phase starts.

  ```tsx
  // before
  <Transition name="slide" show={() => open()}>
    <div class={isForward() ? 'to-left' : 'to-right'}>…</div>
  </Transition>

  // after
  <Transition name={isForward() ? 'slide-left' : 'slide-right'} show={() => open()}>
    <div>…</div>
  </Transition>
  ```

### State and data in 0.62

#### `useUrlState` takes what `defineSearch` made

A plain schema or function is a type error now, and an error in development. **By hand:** write `defineSearch(…)` around it. The type check finds every place.

```ts
// before
const { q, page } = useUrlState(z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }))

// after
const search = defineSearch(z.object({ q: z.string().default(''), page: z.coerce.number().default(1) }))
const { q, page } = useUrlState(search)
```

`defineSearch` comes from `@pyreon/router`, or from `@pyreon/url-state` in an app without a router. `useUrlState('page', 1)` and `useUrlState({ page: 1 })` stay as they are, and so does a call that already gets the `search` of a route.

#### The key of a query has the body in it

**What changed.** Two `.query()` calls of `@pyreon/http` that send different bodies each keep their own answer, and a search whose body reads a signal is sent again when the signal changes. On iOS and Android the key is the method and the URL.

**By hand,** only if you use `.query()` or `.key()` with `json`, `form`, `multipart` or a text as `body`:

- **A value that is new each time,** such as `Date.now()`, gives a new key each time, and no stored answer is found. Send it as a header, or give the key yourself:

  ```ts
  search.query({ json: { text, sentAt: Date.now() } }, { key: () => [...search.key.prefix, { text }] })
  ```

- **A secret or a very large body:** the key goes where the answer goes, into the devtools, a persisted cache and the HTML of a page from the server. Send it with a mutation, or give the key yourself.
- **A key that you write or compare by hand:** use `search.key({ json })`. `search.key.prefix` still matches every search.
- **Answers that a browser keeps between visits:** those of a query with a body are loaded once more.
- **A client that Lathe generated:** run `lathe generate` again.

#### `throwOnError` gives the error to a boundary

**What changed.** With this option in `useQuery`, `useInfiniteQuery`, `useQueries` or `useMutation`, the nearest `<ErrorBoundary>` shows the error, and its `reset` loads again: [Errors for a Boundary](/docs/query#errors-for-a-boundary).

**By hand:** look for `throwOnError`, also in the `defaultOptions` of your `QueryClient`. Remove it where a component should stay on the page when its request fails. To give up the page only while there is nothing to show, pass a function:

```tsx
useQuery(() => ({
  queryKey: ['orders'],
  queryFn: fetchOrders,
  throwOnError: (error, query) => query.state.data === undefined,
}))
```

### Charts in 0.62

#### A graph spreads over its chart

The nodes of a `<GraphChart>` with the force layout take about half of the chart or more, whatever its size, on the web, iOS and Android.

**By hand,** only if the `graph` of a chart sets `repulsion` or `gravity`. With a `repulsion` left in, the graph is smaller than before, unless it reaches the edges. The middle of the chart pulls more strongly now: in a chart of 600 px, five times as strongly.

- If the two are there to spread the nodes, remove them.
- To keep the nodes about as close together as you set them with `repulsion`, set `gravity` too: the value you had, or `0.05` if you had none, times the side of the chart in px, divided by 3,000. `repulsion` keeps its value:

  ```tsx
  // before, in a chart of 600 × 600 px
  <GraphChart nodes={nodes} links={links} graph={{ layout: 'force', repulsion: 1_000_000 }} />

  // after
  <GraphChart nodes={nodes} links={links} graph={{ layout: 'force', repulsion: 1_000_000, gravity: 0.01 }} />
  ```

### Builds in 0.62

#### Server code has the values of the `.env` files

**What changed.** On your machine, loaders, API routes, actions, middleware and prerendered pages read the values of `.env`, `.env.local`, `.env.[mode]` and `.env.[mode].local` from `process.env`, with `zero dev`, `zero build`, `zero preview` and `vite`. A variable of your shell wins. A deployed server has what its host sets.

**By hand:**

- Look at what these files set, `.env.production` too: a page that `zero build` prerenders has these values now.
- If your `vite.config.ts` has the block `Object.assign(process.env, loadEnv(…))`, remove it with its import. With the block, a changed value needs a new start of the dev server.

#### An app that only mounts takes over no query data

An app that never calls `hydrateRoot` leaves out the code that takes over the query data of a page from the server. Every app with `@pyreon/server` or `@pyreon/zero` among its dependencies keeps it.

**By hand,** only if your app calls `mount()` on pages that `@pyreon/server` renders in another project: add `@pyreon/server` to the `package.json` of the app, or start it with `hydrateRoot`. Otherwise the page loads its queries again.

#### Each part of a page needs a place in `index.html`

**What changed.** Dev, the build and the server follow one rule for a comment of Pyreon that is missing. The head tags go before `</head>`, the page inside the element with `id="app"`, in place of what it holds, and the scripts before `</body>`. When a part has no place, the build or `createHandler` stops with an error that names the comment to add.

**By hand,** only if your `index.html`, or the `template` of `createHandler`, differs from the default one:

- With neither `<!--pyreon-app-->` nor an element with `id="app"`, add `<div id="app"><!--pyreon-app--></div>`.
- With neither `<!--pyreon-head-->` nor a `<head>` or `<body>` tag, add `<head></head>`.
- Move a comment inside the `<html>` or `<body>` tag behind the tag. The attributes come from `useHead({ htmlAttrs, bodyAttrs })`.
- Without `<!--pyreon-app-->`, the page takes the place of a loading text inside `#app`. Only an app with `mode: 'spa'` keeps the text.

#### Libraries with compiled output are built again

This is only for authors of a library that publishes compiled Pyreon output. **By hand:** build it with the `@pyreon/compiler` of this release and publish a new version. A library that publishes its JSX source needs no step.

In an app on 0.62, older output of a component that is a part of a drawing, such as `<g>` or `<path>`, throws "Compiled by an older @pyreon/compiler". One that is a link in an `<svg>` becomes an HTML link, which a browser does not draw there, and the development build warns. If you meet one of the two in an app, raise the library that the component comes from.

### iOS and Android in 0.62

#### A value in a native text is `null` or `undefined`

`t()` fills a text on iOS and Android as on the web: `null` reads `null`, and a placeholder without a value stays. Swift and Kotlin have one word for both, so a value that can be `null` and `undefined` is a compile error in the native build. **By hand:** give it one of the two.

```tsx
// before
t('hello', { nick: user.nick })

// after
t('hello', { nick: user.nick ?? null })
```

### Smaller changes in 0.62

- **Sortable lists:** an item that is picked up with the keyboard goes back to its place when the focus leaves it, as it does with Escape.
- **A form in a component of a compat layer** (React, Preact, Vue, Solid, Svelte) lasts as long as the component, and keeps its first `initialValues`. Where they come from a state that changes, give the component a `key`, or call `form.reset(values)`. The edit form of a feature does it by itself.
- **Tests that compare images of charts** need new images of areas with negative values, of bars with only negative values, of bars with `showValues`, of heatmaps, of charts with slanted names, of graphs with the force layout, and of graphs and maps with names.
- **Calendars and toasts on a small screen:** in a month narrower than 560 px a week is 16 px higher, so that the "+N more" line has the height of its text. The variable `--pyreon-calendar-more-size` sets the height of this line. A toast shows its whole text, and its buttons are larger. If you compare images of them, take new ones.
- **A rocketstyle component with `provider: true`** follows its own mouse and focus in its `.styles()`. If yours reads `$rocketstate.pseudo.hover`, `focus` or `pressed`, this CSS appears now. `focus` is also on after a click, so write a focus ring with `&:focus-visible`, or in the `focus` group of the theme.
- **CSS files of your own beside styled components:** this is about a page from the server, or prerendered, that links the stylesheet of its route, a layout or an island and comes without a rule of `@pyreon/styler`. The rules that the styler adds there in the browser stand in front of the linked stylesheets now, and no longer at the end of the head. Where one of them and a rule of yours have the same specificity, yours wins, as on a page that comes with rules from the server. If a component looks different, give one of the two rules a more specific selector.
- **`extendCss()` of `@pyreon/unistyle` with a callback** returns the result of the `css` tag. Inside a template nothing changes. Where your code reads it as text, write `String(extendCss(…))`.
- **`value()` of `@pyreon/unistyle`** writes the unit that you name: `value(32, 16, 'em')` is `2em`, and `value(50, 16, '%')` is `50%`. If you pass a unit other than `rem` or `px`, look at the result.
- **`<Container>`, `<Row>` and `<Col>`:** a layout prop that is `undefined` counts as not set, and the value from above is used. To switch a value off, pass one: `gap={0}`.
- **`onPress` of a `<Button>` from `@pyreon/primitives`** is called without an argument on the web, as its type says. Use a plain `<button onClick={…}>` where you need the event.
- **The pattern of a flow `<Background>`** has an id of its own for each background. If your CSS selects `#flow-bg-dots`, set `gap`, `size` and `color`, or the variable `--pyreon-flow-bg-pattern`.
- **What a visitor typed or chose before the page was hydrated** stays, and the field gets its `input` and `change` events then. The compiler takes care of it. An app without the compiler, or one whose only fields have a tag that is known when it runs, such as `<Dynamic component={kind} />`, calls `trackVisitorChanges()` of `@pyreon/runtime-dom` once before `hydrateRoot()`. A library built without the compiler calls it at the top of the module that holds the field.
- **`useSearch()` of a feature** follows `page`, `pageSize` and `enabled`, as `useList()` does. If you pass one of them, check that its value is the one you want.
- **`columnOverrides` in `useTable()` of a feature:** an option that the table does not know is a type error. Write a `size` for your own markup as `meta: { size: 120 }`, and read `column.columnDef.meta`. To resize columns, build the table with [`useTable` of `@pyreon/table`](/docs/table#column-sizing-and-resizing).
- **A type made from `RouteRecord`:** it is a type alias, and its `component` can be `undefined`, because [a route can be a group](/docs/router#a-group-of-routes). Write `type AdminRoute = RouteRecord & { … }` in place of `interface AdminRoute extends RouteRecord { … }`.
- **`useHead()` in a `<Suspense>` that a page hands to its layout:** in stream mode this content is sent later, and so are the head tags it sets after an `await`. Set the title of the page outside the `<Suspense>`.
- **A project made with `create-zero`:** if the "GitHub" button on its start page leads to `github.com/pyreon/zero`, change the link in `src/routes/index.tsx` to `https://github.com/pyreon/pyreon`.
- **The import of a font file with `?font`** gives a descriptor. Code that reads the import as an address, `url(${display})`, reads `display.src`. A `@font-face` rule that you wrote for this file can go.
- **Scripts that call `create-zero` with `--preset`:** the preset sets the mode and the deployment target, too. `--preset minimal` makes a client-only app for a static host. For an app with a server, add `--mode ssr-stream --adapter vercel`.
- **`mode: 'auto'`** builds a server when something in `src/` needs one: an API route, a server action or a server island. To get files only, write `mode: 'ssg'`. With `adapter: 'static'` the pages alone decide, as before.
- **Numbers in translated texts** on iOS and Android read as on the web: `5 m` for 20 / 4, without `.0`.
- **A server entry of your own, `pyreon({ ssr: { entry } })`, in an app with a Vite `base`:** in dev the URL of a request starts with the base, as in production. Give the handler the same one: `createHandler({ base: '/app' })`. `appType: 'custom'` in the Vite config can go.
- **A component library of your own on `@pyreon/ui-core`, `elements`, `rocketstyle`, `attrs`, `unistyle` or `coolgrid`:** `@pyreon/ui-core` needs `@pyreon/runtime-dom` beside it. Add it to the peer dependencies of your library, next to `@pyreon/core`. An app has it already.
- **Tools that call `migrateToPlain`:** `'forward-reference'` is no longer one of the reasons to leave a signal as it is, so remove a comparison with it. A signal that one function declares twice with `var` is left as it is: give the second one its own name.
- **Plugins of the native compiler** that return IR of their own make identifiers and elements with `madeIdentifier()` and `madeElement()`, and copy IR with `cloneIr()` in place of `structuredClone()`.

### What you can remove in 0.62

Parts of a project that are not needed any more:

- A layout that only returns `<RouterView />`, there to give several pages one guard, loader or error page. A route with `children` [needs no `component`](/docs/router#a-group-of-routes).
- An import of the stylesheet of a page in the client entry, there to style the page from the first paint. Import it in the page or its layout: the HTML of a page links what they import.
- A `useHead()` in an island that only repeats the description or a link of the page around it. An island changes only the tags that it sets itself.
- An import of the stylesheet of an island in a page, there to style the island before its script runs. A page links the stylesheets of the islands that it shows.

Your app works with these lines, and also without them:

- A function as the `trigger` of an `<Overlay>` that only hands its props to a button. `trigger={<button>Open</button>}` gets them, too.
- A `queueMicrotask()` in `onMount` that waited until the content was in the page.
- Styles in the layout that are only there for the time in which the code of a `lazy()` part loads. The part of a page from the server keeps its own.
- A function around a `<Row>`, a `<Col>` or the `<Controls>` of a flow that is only there to make a prop follow a signal. `<Col size={wide() ? 12 : 6}>` follows it.
- A cast that you needed because a type is an `interface`, as in `useForm<User>()`, or for `mergeProps(defaults, props)`, `ref={box.set}` and the result of `keyframes` in `css`.

## Upgrading from 0.62 to 0.63

`pyreon upgrade` does one step of 0.63: it renames the style keys for the sides of a border. The others are by hand, and most apps have few. Read what the table says about layouts, guards and the colour mode in any case, because many apps have them. The build of a Zero app stops at a key of `routeRules` that it cannot read and at a prerendered page with middleware, and says what to write. The rest concerns only apps that use what the row names.

Raise the versions first, with the command in [How to upgrade](#how-to-upgrade).

### 0.63 summary

| Change | Packages | Who has to act |
| --- | --- | --- |
| [A folder with a layout needs a page of its own](#a-folder-with-a-layout-needs-a-page-of-its-own) | router, zero | Zero apps with a folder that has a `_layout.tsx` and no `index.tsx` |
| [A guard that throws `redirect()` redirects in the browser](#a-guard-that-throws-redirect-redirects-in-the-browser) | router | apps where a guard or route middleware throws `redirect()` |
| [The path of a route is as you read it](#the-path-of-a-route-is-as-you-read-it) | router | code that compares the path of a route with an escaped name, such as `/caf%C3%A9`, or writes it into a header |
| [Which not-found page is shown](#which-not-found-page-is-shown) | router, zero | apps with a `_404.tsx` in a route group, or in a folder with a parameter such as `[lang]` |
| [The exports of `_404.tsx` count](#the-exports-of-_404tsx-count) | router, server, zero | a `_404.tsx` that exports `hydrate` or `meta`, or that stands below a layout with `hydrate`; servers of your own that set `lazy.always` in `clientStyles` |
| [A key of `routeRules` is an address](#a-key-of-routerules-is-an-address) | zero | keys with a parameter (`'/shop/:id'`), with a `*` inside a name, or with a folder in parentheses. The build names them |
| [An exact key of `routeRules` wins](#an-exact-key-of-routerules-wins) | zero | apps where two keys of `routeRules` are for the same page |
| [A prerendered page with middleware stops the build](#a-prerendered-page-with-middleware-stops-the-build) | zero | prerendered pages with a `middleware` of their own or in a layout. The build names them |
| [A page hydrates in the colour mode of the server](#a-page-hydrates-in-the-colour-mode-of-the-server) | core, ui-core, server, zero | components that read the colour mode once, in their body; Zero apps without dark styles |
| [The sides of a border have the names of CSS](#the-sides-of-a-border-have-the-names-of-css) | unistyle, rocketstyle | themes with keys such as `borderWidthTop`: codemod `unistyle-css-names`. By hand: what it lists |
| [More CSS properties have a theme key](#more-css-properties-have-a-theme-key) | unistyle, rocketstyle | components with a value of their own in the theme that has one of the new names, such as `strokeColor` |
| [The options of hooks count on iOS and Android](#the-options-of-hooks-count-on-ios-and-android) | hooks | iOS and Android apps whose `useFetch` takes its `method`, `headers` or `body` from a constant, or whose build stops at an option |
| [Names in Swift and Kotlin](#names-in-swift-and-kotlin) | native-compiler | apps with `type Double = number` in more than one file; apps with Swift or Kotlin files of their own; elements that reach the web build through `jsxAutoImport.mappings` |
| [Plugins of the native compiler](#plugins-of-the-native-compiler) | native-compiler | authors of such plugins |
| [Clients from Lathe are generated again](#clients-from-lathe-are-generated-again) | lathe | every project with a generated client |
| [Smaller changes](#smaller-changes-in-063) | each line names its own | apps that use what a line names |

### Routing in 0.63

#### A folder with a layout needs a page of its own

**What changed.** The address of a folder that has a `_layout.tsx` and no `index.tsx` is not found: status 404 and the not-found page, on the server, in the browser, in a static build and in development. In 0.62 it showed the empty layout with status 200, and with a layout at `[lang]/_layout.tsx` so did every unknown address of one part. Where another route matches the address, such as `[page].tsx`, that route is shown now.

**By hand:** add an `index.tsx` to each such folder whose address is a page. It can stand in a route group of the folder as well. In development the console names the missing file once.

```tsx
// src/routes/docs/index.tsx, new beside src/routes/docs/_layout.tsx: shows the layout alone, as before
export default function DocsIndex() {
  return null
}
```

Or send the visitor on to one of the pages:

```tsx
// src/routes/docs/index.tsx
import { redirect } from '@pyreon/router'

export function loader(): never {
  redirect('/docs/start')
}

export default function DocsIndex() {
  return null
}
```

A project from the dashboard template of `create-zero` has such a folder, `src/routes/app`. Its address leads to `/app/dashboard` in the new template.

In a route table that you write by hand nothing changes.

#### A guard that throws `redirect()` redirects in the browser

**What changed.** In a guard and in route middleware, `redirect('/login')` does the same as `return '/login'`, on every navigation in the browser as well. `push()` then resolves to `'committed'`.

**By hand:** read each guard that throws `redirect()`. The browser goes to that page now. To stay on the page, return `false`:

```ts
// before
beforeEnter: () => {
  if (!hasPlan()) redirect('/plans')

  return true
}

// after, when a click should leave the visitor where they are
beforeEnter: () => hasPlan()
```

On the first page there is [no page to stay on](/docs/router#a-first-page-that-is-refused), so a path is the better answer there.

#### The path of a route is as you read it

**What changed.** `to.path`, `from.path`, `useRoute().path` and the `path` in a loader have one form for every way to write an address: `/café` for `/caf%C3%A9`, and `/about` for `/%61bout`. A space and signs such as `/`, `?`, `%`, `<` and `"` in a name stay escapes, as in `/a%20b`. Params are as before.

**By hand,** where you compare the path with an escaped name, or write it into an HTTP header:

```ts
// before
if (to.path === '/caf%C3%A9') openMenu()
headers.set('X-Page', to.path)

// after
if (to.path === '/café') openMenu()
headers.set('X-Page', new URL(to.path, 'http://localhost').pathname)
```

#### Which not-found page is shown

**What changed.** A `notFound()` from a loader shows the nearest `_404.tsx` of the layouts that the page itself stands in. An address without a page shows the nearest one on its way down the folders, and that way goes through parameters too: with `routes/[lang]/_404.tsx`, `/de/unknown` shows the page of the language. In a route table this is the `notFoundComponent`.

**By hand:**

- **A loader that calls `notFound()` in a route group.** `(open)/admin/export.tsx` stands in the root layout and not in `(app)/admin/_layout.tsx`, so it shows the `_404.tsx` of the root and no longer that of `(app)/admin`. When the page has no `_404.tsx` in its own folders, put one beside its `_layout.tsx` or beside the root layout.
- **A `_404.tsx` in a folder with a parameter.** An address that begins with an unknown part, such as `/unknown/page`, shows it too, with `lang: 'unknown'`. To show the page of the site for the values you do not know, call `notFound()` in the guard of the layout:

  ```tsx
  // src/routes/[lang]/_layout.tsx
  import { notFound, type NavigationGuard } from '@pyreon/router'

  const LANGUAGES = ['en', 'de']

  // shows the _404.tsx above this folder
  export const guard: NavigationGuard = (to) => LANGUAGES.includes(to.params.lang ?? '') || notFound()
  ```

  The layouts of the not-found page count as for any page: their guards, their loaders and their `meta`.

#### The exports of `_404.tsx` count

**What changed.** The `hydrate` and `meta` exports of a `_404.tsx` count as those of a page, and so does the `hydrate` of a layout above it. With `hydrate = 'islands'` the not-found page is static HTML with its islands, and a link in the app to such a page loads its document.

**By hand:**

- **A `_404.tsx` that needs the app:** one with a handler outside an island, or one that shows pages of a dynamic route that were not prerendered. Remove `export const hydrate = 'islands'` from it. When a layout above it says `'islands'`, write `'app'` in the `_404.tsx`:

  ```tsx
  // src/routes/_404.tsx
  export const hydrate = 'app'
  ```

- **An app with `mode: 'spa'`:** the build refuses `hydrate = 'islands'` on the not-found page, as on every other page.
- **A server of your own with `lazy.always` in `clientStyles`:** the option is gone. Write `notFoundMeta: { hydrate: 'islands' }` beside the `notFoundComponent` of the route instead. In TypeScript, add `hydrate` to the [`RouteMeta`](/docs/router#route-metadata) type first.

### Zero builds in 0.63

#### A key of `routeRules` is an address

**What changed.** A key has names, `*` for any one segment and `**` for any number, and it has the same meaning in the build and on the server. A key with a route parameter, or with a `*` inside a name, stops the build, `zero dev` and the server. The message has the key to write.

**By hand:**

```ts
// before
zero({
  routeRules: {
    '/shop/:id': { renderMode: 'isr' },
    '/files/[...path]': { renderMode: 'spa' },
    '/(admin)/users': { frame: 'deny' },
  },
})

// after
zero({
  routeRules: {
    '/shop/*': { renderMode: 'isr' },
    '/files/**': { renderMode: 'spa' },
    '/users': { frame: 'deny' },
  },
})
```

- **A folder in parentheses** is no part of an address. With such a key the build and `zero dev` stop when it sets `frame`, and otherwise they print a warning.
- **Two keys for the same pages,** such as `'/docs'` and `'/docs/'`: keep one.
- **When a build stops with lines for `_headers` or `netlify.toml`,** add each line it prints to that file.
- **In `exclude` of `rateLimitMiddleware`,** write a `%` of a name as `%25`. `'/50%'` excludes nothing, `'/50%25'` is that name.

Write a name as you read it: `'/café'` and `'/a b'`.

#### An exact key of `routeRules` wins

**What changed.** For `renderMode`, `hydrate` and `frame`, an exact key wins over a pattern. Between patterns, the one with more segments that are a name or `*` wins. With the same number, the one with more names wins, and then the one with fewer `**`: `'/*'` wins over `'/*/**'`.

```ts
routeRules: {
  '/docs': { renderMode: 'ssr' }, // decides about /docs now
  '/docs/**': { renderMode: 'ssg' }, // decided about /docs, too
}
```

**By hand:** look for pages that two keys are for. Where the other key should decide, write the exact address of the page, or remove the key.

Two patterns can share some of their pages. When they have a different `frame`, the build and `zero dev` stop and name the key to add:

```ts
// before: both patterns are for /embed/admin
routeRules: {
  '/embed/*': { frame: ['https://partner.example'] },
  '/**/admin/**': { frame: 'deny' },
}

// after
routeRules: {
  '/embed/*': { frame: ['https://partner.example'] },
  '/**/admin/**': { frame: 'deny' },
  '/embed/admin': { frame: 'deny' },
}
```

For `renderMode` and `hydrate` they print a warning that names the key that decides.

#### A prerendered page with middleware stops the build

**What changed.** In an app with a server, a prerendered page comes from its file on every host. `vercelAdapter()`, `netlifyAdapter({ edge: true })` and `denoAdapter()` send the file now too. So the loader of the page runs in the build and not at each request, and no middleware runs for it. The build stops at a prerendered page with a `middleware` in its own file or in a `_layout` above it, with every adapter, and names both.

**By hand:** say for each page which one it is.

- **The middleware has to run.** Render the page for each request:

  ```tsx
  // in the file of the page
  export const renderMode = 'ssr'
  ```

  An app with `mode: 'ssg'` has no server. It needs `mode: 'ssr'` and an adapter that deploys one.
- **The page is for everybody and needs no middleware.** Name it, by its address or by its folder:

  ```ts
  // vite.config.ts
  zero({ mode: 'ssr', ssg: { withoutMiddleware: ['/help', '/docs/**'] } })
  ```

The build also stops at an address in `ssg.paths` that has such a `_layout` and no page. Add the page, or take the address out of the list.

### Colour mode in 0.63

#### A page hydrates in the colour mode of the server

**What changed.** While a page hydrates, `useColorMode()`, `<PyreonUI mode="system">` and zero's `resolvedColorMode()` give the mode that the server used, and the mode of the browser before the next paint. So on a dark system the first render agrees with the HTML, and the elements of the page stay. On a server `useColorMode()` and `<PyreonUI mode="system">` follow zero's theme of the request.

**By hand:**

- **A component that reads the mode in its body.** Such a read runs once. It has the mode of the browser, as before, and can differ from the HTML of the server. Read the mode where it can follow:

  ```tsx
  const mode = useColorMode()

  // before
  const icon = mode() === 'dark' ? 'moon' : 'sun'

  // after
  const icon = () => (mode() === 'dark' ? 'moon' : 'sun')
  ```

- **A Zero app without dark styles.** `resolvedColorMode()` follows the system without `initColorMode()` or a `<ColorModeToggle>` too, where it was `'light'` before. Set the mode when the app starts:

  ```ts
  // src/entry-client.ts
  import { colorMode } from '@pyreon/zero'
  import { startClient } from '@pyreon/zero/client'
  import { routes } from 'virtual:zero/routes'

  colorMode.set('light')
  startClient({ routes })
  ```

### Styles in 0.63

#### The sides of a border have the names of CSS

**What changed.** The sides of a border and the corners of a radius have one name each, the one of CSS. The old names draw nothing. In development the console names the right key. So does the type check, if you [connected the list of names](/docs/rocketstyle#check-the-property-names).

| Before | Now |
| --- | --- |
| `borderWidthTop`, `borderStyleTop`, `borderColorTop`, and the other sides | `borderTopWidth`, `borderTopStyle`, `borderTopColor` |
| `borderWidthX`, `borderWidthY`, and the same for style and colour | `borderXWidth`, `borderYWidth` |
| `borderRadiusTopLeft`, and the other corners | `borderTopLeftRadius` |
| `borderRadiusTop`, and the other sides | `borderTopRadius` |

The codemod `unistyle-css-names` renames the keys in the styles of your components:

```ts
// before
base.theme({ borderWidthTop: 1, borderColorTop: 'red', borderRadiusTopLeft: 8 })

// after
base.theme({ borderTopWidth: 1, borderTopColor: 'red', borderTopLeftRadius: 8 })
```

**By hand:** it lists three kinds of places for you to read.

- **An old name that may be something else,** for example a key in another object.
- **A style with both names of one side.** Keep the new name, with the value that the list names.
- **A side that is written before the whole.** A side wins over the whole in any order now, as `paddingTop` does with `padding`:

  ```ts
  // before: a line on all four sides, because `borderWidth` comes later
  base.theme({ borderTopWidth: 0, borderWidth: 1 })

  // after, for the same look
  base.theme({ borderWidth: 1 })
  ```

It does not list these two:

- **A physical side beside a logical one.** The later key wins: `{ paddingTop: 1, paddingInlineStart: 5, paddingLeft: 8 }` has 8 on the left, and had 5.
- **`WebkitLineClamp`, `MozAppearance`, `lineClamp`, `boxOrient` and `fontSmooth`** never drew anything, and the same type check finds them now. In development the console names such a key and says what to write, here `'-webkit-line-clamp'`.

#### More CSS properties have a theme key

**What changed.** About 55 more CSS properties have a key. A value that a component keeps in its theme for its own styles is written as CSS too if it has one of these names.

**By hand:** search your themes for them, and give a value of your own another name.

```ts
// before
base
  .theme({ strokeColor: 'red' })
  .styles((css) => css`
    li::marker {
      color: ${({ $rocketstyle }) =>
        $rocketstyle.strokeColor};
    }
  `)

// after
base
  .theme({ markerStrokeColor: 'red' })
  .styles((css) => css`
    li::marker {
      color: ${({ $rocketstyle }) =>
        $rocketstyle.markerStrokeColor};
    }
  `)
```

The new names are:

- **Borders:** `borderShape`, `borderBlockStartRadius`, `borderBlockEndRadius`, `borderInlineStartRadius`, `borderInlineEndRadius`, and for more than one side `borderXWidth`, `borderYWidth`, `borderXStyle`, `borderYStyle`, `borderXColor`, `borderYColor`, `borderTopRadius`, `borderBottomRadius`, `borderLeftRadius`, `borderRightRadius`.
- **Text and lists:** `fontSynthesisPosition`, `hangingPunctuation`, `speakAs`, `textFit`, `textSpacingTrim`.
- **Masks and drawings:** `colorRendering`, `strokeColor`, and `maskBorder` with `Outset`, `Repeat`, `Slice`, `Source` and `Width`.
- **Layout and pages:** `columnHeight`, `columnWrap`, `flexLineCount`, `frameSizing`, `pageBreakBefore`, `pageBreakAfter`, `pageBreakInside`, `readingFlow`, `readingOrder`.
- **Scrolling:** `scrollAxisLock`, `scrollInitialTarget`, `scrollMarkerGroup`, `scrollTargetGroup`.
- **Animation:** `animationTrigger`, `triggerScope`, `viewTransitionScope`, and `timelineTrigger` with `Name`, `Source`, `ActivationRange` and `ActiveRange`, the last two also with `Start` and `End`.
- **Interaction:** `caretAnimation`, `caretShape`, `interactivity`, `linkParameters`, `windowDrag`, and `interestDelay` with `Start` and `End`.

### iOS and Android in 0.63

#### The options of hooks count on iOS and Android

**What changed.** A `method`, `headers` or `body` that `useFetch` takes from a constant of the file is sent as you wrote it. In 0.62 iOS and Android sent such a request as a `GET`, and without headers that came from a constant. When a native build cannot keep an option of a hook, it stops and names the hook and the option.

**By hand:**

- **Look at each `useFetch` that takes an option from a constant.** iOS and Android send this as a `POST` with its header now:

  ```ts
  const POST = { method: 'POST', headers: { 'X-App': 'notes' } } as const

  const saved = useFetch<Saved>('https://api.example.com/notes', POST)
  ```

- **If the native build stops at an option,** write it in the call, as a constant of the file, or as a prop:

  ```tsx
  // before: a signal of the component is no option
  const socket = useWebSocket('wss://example.com/feed', {
    maxMessages: limit(),
  })

  // after
  const socket = useWebSocket('wss://example.com/feed', {
    maxMessages: props.limit,
  })
  ```

- **The `method` and the `headers` of `useFetch`** have to be in the call or in a constant. A value in the `headers` can be a prop or a signal: `headers: { authorization: props.token }`. For a method that changes, call `useFetch` once for each.
- **A `body` of `useFetch` that is no string** needs `JSON.stringify(…)`, and a `method` other than `GET`, `POST`, `PUT`, `PATCH` and `DELETE`, such as `HEAD`, has no native form. A constant or a prop does not help there: use one of these methods, or send the request only on the web.
- **The `accessibility` of `useSecureStorage`** has to be known to the build, too. `perUser` of `useDatabase` stops the build, unless it is `false`. The message says what to do instead.

[Options in an app for iOS or Android](/docs/hooks#options-in-an-app-for-ios-or-android) has the whole rule.

#### Names in Swift and Kotlin

**First of all, look for `type Double = number` in more than one file of your app.** With 0.63.0, `Double` loses its meaning on iOS and Android as soon as a second file declares it too, and its fields are whole numbers there. An answer of the server with a fraction in such a field cannot be read, and the whole answer is lost with it. `pyreon-native check` warns about the fields of an answer: "lowers to an INTEGER". See [#5931](https://github.com/pyreon/pyreon/issues/5931).

**By hand:**

- **In files of your own,** declare it once and import it everywhere else:

  ```ts
  // src/numbers.ts
  export type Double = number

  // each other file, not `type Double = number`
  import type { Double } from './numbers'
  ```

- **In clients from Lathe** you cannot change it: each `.native.tsx` file for an API with fractional numbers has its own declaration. Keep the iOS and Android build of an app with two such files on 0.62 until 0.64.

**What changed.** Your app can have a function, a constant or a type with the name of something in Pyreon, in the platform or in another file. Each type of the app has one name in Swift and Kotlin. [The supported TypeScript surface](/docs/multiplatform#the-supported-typescript-surface) has every case.

**By hand,** if you have Swift or Kotlin files of your own that use something from the generated code:

- **A function or a constant with the name of a function that a native runtime or the platform has,** such as `compact`, `step`, `max`, `print` or `run`, has a `_` at its end: `compact_`.
- **A type that shares its name** with a component, a function or another type gets the name of its file at the end, such as `Props_Card` or `Row_models`. A sign that no native name can have becomes a `_`: `Mode$` is `Mode_`. The code generated for a `.tsx` file says it in a comment at its top.
- **An object model that two `.native.tsx` modules of a client from Lathe use** is a type in each of them, so both get the name of their file: `Person` is `Person_ordernative` in `order.native.tsx` and `Person_personnative` in `person.native.tsx`. Write the one of the module whose data you read. A model that only one module uses keeps its name, so look again when a change of the spec brings it into a second one.

**By hand,** if the native build stops at one of these names:

- **An element that is neither imported nor declared.** A native build does not read `jsxAutoImport.mappings` of your Vite config, so import the component:

  ```tsx
  // before: Badge comes from `jsxAutoImport.mappings`
  export const Title = () => <Badge>New</Badge>

  // after
  import { Badge } from './ui'

  export const Title = () => <Badge>New</Badge>
  ```

- **An element of another package with the name of a built-in one,** such as `import { Text } from '@acme/kit'`, or a component of another file under another name, such as `import { Badge as Tag } from './Badge'`. On Android also a built-in element under another name, `import { Text as Label }`, in a file that has a component of its own called `Text`. The message says what to write.
- **A prop, or a key of a store or a model, with the name of a function of a Pyreon package that the same component, store or model uses,** such as a prop `compact` beside `compact()` of `@pyreon/charts`. Rename the prop or the key. Android stops only where the prop or the key is a function too.

#### Plugins of the native compiler

This is only for authors of such plugins. **By hand:**

- An element is claimed by the package and the export it stands for. Remove `ElementLowering.aliasable` and `ElementClaimGuard`.
- `ElementRegistry.find` takes the element and not its tag, and `hasTag` is gone. `rewriteElement` sees the name of the export in `el.tag`, and `namedTag` reads `P.Stack` too.
- `calls`, `identifiers` and `tier2Calls` mean the exports of the plugin's own `modules`.
- `items[type].bindings`, `exprs[type].rename` and `decls[type].rename` are gone. A plugin reads each constant under its native name. To compare a declaration of the app with a key that the app wrote, use `authorsNames(name)` from `@pyreon/native-compiler/plugin-api`.
- `retag` has to return a built-in element, such as `<Stack>`. To hand over to an element that a plugin claims, use `emit` and give that element to `ctx.emit`.

### Generated clients in 0.63

#### Clients from Lathe are generated again

**What changed.** A value has to satisfy every part of an `allOf`, a limit beside an `allOf` or a `$ref` applies, and an `allOf` that adds nothing to one `$ref` keeps the name of that model. Objects inside models that lead back to each other can have a name of their own, with the same fields. With `target: 'multiplatform'`, a web app accepts free-form JSON in an answer.

**By hand:** run `lathe generate` again, read its notes, and commit the new files. Until then `lathe check` ends with exit code 1, and a job with `--fail-on-breaking` is red if a type that was written out has the name of its model now.

Then look at these:

- **An answer that breaks a limit of your spec** is refused by the client. A new `unsupported-schema` note names a place where the spec contradicts itself.
- **A field that only a child model declares as `nullable`** refuses `null`, because the base model does. Write it in both:

  ```yaml
  # before
  Person:
    type: object
    properties:
      name: { type: string }
  Guest:
    allOf:
      - $ref: '#/components/schemas/Person'
      - type: object
        properties:
          name: { type: string, nullable: true }

  # after
  Person:
    type: object
    properties:
      name: { type: string, nullable: true }
  ```

- **A bare `type: object` in an `allOf`, beside a `$ref` to an object,** no longer makes the model open to other keys. The client takes such keys out of the answer, without an error. If the model is open, write `additionalProperties: true` there, and they stay.
- **Swift and Kotlin code that names the type of a field.** For a field `status` of `Order` with `allOf: [{ $ref: Status }]` the type is `Status`, and `OrderStatus` is gone. The same holds for an object: `owner` with `allOf: [{ $ref: Person }]` has the type `Person`, and `OrderOwner` is gone. In code built from `.native.tsx` modules, `Person` can have [the name of its module at the end](#names-in-swift-and-kotlin).
- **A job with `--strict-native`** can be red at such a field of an object, `owner` in this example. With the default validator the check on iOS and Android leaves the field out, as it does for a plain `$ref`, and `--strict-native` does not accept that. With `validator: 'zod'` the field is checked.
- **With `target: 'multiplatform'`,** `lathe generate` stops at a model or an operation that would be written out with more than 100,000 types. That happens where unions, lists and maps refer to each other many times. The message names the model or the operation and says what you can do.
- **With `validator: 'zod'` as well,** a note `native-large-schema` lists the native schemas that name their models because they would be too large written out.

### Smaller changes in 0.63

- **The `key` in a `.map()` is in the HTML of the server,** as it is for a `<For>`, and everybody who gets the page can read it. Use an id and nothing private. The expression in `key` runs on the server now, too. A test that compares the exact HTML of such a list sees two more comments around its rows.
- **A guard or middleware that says `false` on the first page** shows the `errorComponent` of the route, or a short message, in a client-only app. A page from the server stays as the server sent it. Return a path instead, such as `'/login'`. Development names the page in the console.
- **An app that takes its last `<RouterProvider>` off the page and shows the same router again later:** when a `push()` beside it fails because its guard throws, the page that the router was on loads, and no longer the error page of the target. `onError` hears of it as before.
- **Names with an accent, a space or a sign:** an API route has one address, the one that a URL writes. `routes/api/café.ts` is `/api/caf%C3%A9`. In the path of a route, write a slash or a percent sign that belongs to a name as `%2F` or `%25`.
- **Two apps on one page that both set a title:** the tab shows the title of the app that started later, and no longer the one that was written last.
- **Tests with `useHead()`:** unmount each app at the end. A test that only removes the `[data-pyreon-head]` elements finds them again at the next change.
- **Tests that compare images of charts,** on the web, iOS or Android, need new images of charts with long names.
- **`reportWebVitals()`** gives the first page the path of its route, without the `base`.
- **Addresses in `ssg.paths` with a slash at the end:** `/about/` is the page `/about`, also in a `sitemap.xml` with `useSsgPaths`. To have the slash there, set `trailingSlash: 'always'` of the sitemap.
- **A layout that reads the path in `404.html`:** `useRoute()` has the path `/404.html` there, and `/de/404.html` for a language. Where the guard of a layout refuses or redirects, the file has the page without layouts.
- **A policy with `style-src 'self'` and no nonce:** the styler works there now. On a page where it has no linked CSS file to write into, a rule without a layer comes after your own CSS files, a `:root { --px-… }` in your own CSS file wins over the theme variables, and `@import` in `createGlobalStyle` does not work, so use a `<link>`. See [without a nonce](/docs/styler#without-a-nonce-style-src-self).
- **`pyreon/no-window-in-ssr`** can report a line that it missed before: `location` after a loop that declares its own, `window` in a file with `declare const window`, and a browser global in the callback of `watch(source, callback, { immediate: true })`. Guard the read, or move it into `onMount`.
- **Props taken apart in `nativeCompat(({ label }) => …)`** are reported by the linter and by `pyreon check`. Read `props.label` where you use it.
- **`consistent-signal-read`** reports `<For each={rows}>` and `<Show when={open}>` and leaves the change to you, also with `--fix`.
- **`optimizeDeps.rolldownOptions.transform.jsx`** in your Vite config is replaced by the plugin, so the setting can go.
- **An `effect()` on iOS and Android that reads a prop taken apart in the parameter,** as in `({ label: title })`, runs once, as on the web. To follow the prop, read `props.label` in the effect.
- **`updateEasing` of a chart** shapes a movement that starts from rest. One that goes on from a running movement takes the default.

### New in 0.63

- **Lists that stay.** The rows of a keyed `.map()` from the server stay in the page when it hydrates, with what a visitor typed into them. In a `<For>`, when one row differs, the other rows stay.
- **React, Preact, Vue, Solid and Svelte code.** The linter, `pyreon check` and `pyreon doctor` go by `pyreon({ compat })`, so ordinary code of these libraries is no finding, and `--fix` does not rewrite it. Atlas shows such components [on the layer of your app](/docs/atlas).
- **`layout: true`** on a record of a route table: the component is only the frame of its children. See [Route Records](/docs/router#route-records).
- **Not-found pages.** When the guard of a route group throws `notFound()`, the `_404.tsx` above the group is shown. The `404.html` of a static build is the not-found page in every app.
- **Head tags.** When a dialog with a head of its own closes, the title and the description of the page are there again. See [several heads in one document](/docs/head#several-heads-in-one-document).
- **Options on iOS and Android.** Those of `useGeolocation`, `useMap`, `useWebSocket` and `useClipboard` work there, and you can spread a constant: `useFetch(url, { ...POST, body })`.
- **Code that builds for iOS and Android:** two files with an `interface Props` each, `import { Container as Grid }`, `<P.Stack>`, a component on one line that calls a hook, and a component that starts its state with a prop and takes a function. On iOS a list of words reads in a text as on the web.
- **Style keys.** A side stands beside a value with several parts: `{ padding: '4px 8px', paddingTop: 2 }`.
- **Charts** move while their data changes in every frame, and follow a finger, the mouse or the wheel at once. Long names no longer lie over each other.
- **Flow** updates only the node that is dragged, selected or measured, and its edges.
- **Zero Content.** The body of an RSS item has the same text as the page. Links and images by name work, `[text][id]` with `[id]: /url` below, and `:::caution` and `:::important` are callouts.
- **Plain Mode.** A variable of your own can have the name `signal`, `computed`, `effect` or `createStore`.
