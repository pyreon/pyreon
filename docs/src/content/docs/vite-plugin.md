---
title: '@pyreon/vite-plugin'
description: Vite integration that applies Pyreon's JSX reactive transform and configures SSR dev middleware.
---

`@pyreon/vite-plugin` integrates Pyreon with Vite. It applies the Pyreon JSX reactive transform to `.tsx`, `.jsx`, and `.pyreon` files, configures the JSX runtime, and optionally provides SSR dev middleware for server-rendered applications.

<PackageBadge name="@pyreon/vite-plugin" href="/docs/vite-plugin" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/vite-plugin
```

:::

The plugin needs Vite 8 or newer, and `"type": "module"` in your `package.json`. Without that line Vite reports that `@pyreon/vite-plugin` "is ESM only". The compiler comes with the plugin.

---

## Basic Usage (SPA)

For a client-side single-page application, the plugin requires no options:

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon()],
})
```

This is all you need. The plugin automatically:

1. Sets `@pyreon/core` as the JSX import source, with the automatic JSX transform
2. Transforms `.tsx`, `.jsx`, and `.pyreon` files through the Pyreon compiler (`@pyreon/compiler`)
3. Applies reactive wrapping, static hoisting, and template emission optimizations
4. Reads a package that is linked from your workspace from its source, when the package exports it under `bun` (see [Packages of your workspace](#packages-of-your-workspace))

### Minimal SPA Project

Here is a complete minimal SPA setup:

**Project structure:**

```
my-app/
  src/
    App.tsx
    main.tsx
  index.html
  vite.config.ts
  package.json
  tsconfig.json
```

**vite.config.ts:**

```ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon()],
})
```

**index.html:**

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>My Pyreon App</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

**src/main.tsx:**

```tsx
import { mount } from '@pyreon/runtime-dom'
import { App } from './App'

mount(<App />, document.getElementById('app')!)
```

**src/App.tsx:**

```tsx
import { signal } from '@pyreon/reactivity'

export function App() {
  const count = signal(0)

  return (
    <div>
      <h1>Hello Pyreon</h1>
      <p>{`Count: ${count()}`}</p>
      <button onClick={() => count.update((c) => c + 1)}>Increment</button>
    </div>
  )
}
```

Run the dev server:

```bash
npx vite
```

Build for production:

```bash
npx vite build
```

---

## Plugin Options

### PyreonPluginOptions

```ts
interface PyreonPluginOptions {
  /** Compile every app module as Plain Mode (no 'use plain' needed; 'use classic' opts a module out). Default: false. */
  plain?: boolean
  /** Restrict which modules the JSX transform runs on (picomatch globs, regexes, or arrays). */
  include?: FilterPattern
  /** Modules the transform must never touch. */
  exclude?: FilterPattern
  /** Alias imports from an existing framework to Pyreon's compat layer. */
  compat?: 'react' | 'vue' | 'solid' | 'svelte' | 'preact'
  ssr?: {
    /** Server entry file path (e.g. "./src/entry-server.ts") */
    entry: string
  }
  /** Enable island auto-discovery + virtual registry. Default: true. */
  islands?: boolean
  /** LPIH auto-bridge (dev-only Live Program Inlay Hints wiring). Default: true in dev. */
  lpih?: boolean | PyreonLpihOptions
  /** Dev throw-time fix printer for known-foot-gun error messages. Default: true in dev. */
  devErrorPrinter?: boolean
  /** Dev-server `.pyreon/context.json` project map for AI assistants. Default: true in dev. */
  projectContext?: boolean
  /** Always keep what signing a user out needs. Unset: the build decides from the sources. */
  users?: true
  /**
   * Compile-time rocketstyle wrapper collapse. OFF by default (zero
   * behaviour change). `true` enables it with defaults; pass an object
   * to scope which sources/components participate. Build-only today —
   * dev keeps the normal mount.
   */
  collapse?: boolean | PyreonCollapseOptions
  /**
   * Compile-to-string SSR fast path (see `@pyreon/compiler`'s
   * `ssrTemplate` option). Default (`undefined`): auto-detected — on
   * when `@pyreon/runtime-server` is resolvable from the app, else the
   * plugin gracefully falls back to the h() SSR path.
   */
  ssrTemplate?: boolean
  /**
   * Absorb COMPONENT children into the enclosing `_tpl()` template
   * instead of bailing that element to `h()` (client build only).
   * Default: true.
   */
  templatizeComponentChildren?: boolean
  /** Emit an inlined compiled verdict for `@pyreon/validate` schemas. OFF by default — currently measures SLOWER than the runtime JIT; see the source JSDoc before enabling. */
  compileValidators?: boolean
  /** Rewrite `@pyreon/validate` chainable schemas to the tree-shakeable `@pyreon/validate/mini` form at build time. OFF by default. */
  optimizeValidators?: boolean
  /** Auto-import canonical primitives (`Stack`/`Inline`/`Text`/`Button`/`Press`/`Field`/`Toggle`/`For`/`Show`) used bare in JSX. Default: true. */
  jsxAutoImport?: boolean | PyreonJsxAutoImportOptions
}

interface PyreonCollapseOptions {
  /** Import sources whose components may collapse. Default: `['@pyreon/ui-components']`. */
  sources?: string[]
  /** Component local-name allowlist applied after the source scan. Omit to collapse every eligible component. */
  components?: string[]
  /** Override the theme/mode provider. Default: `{ name: 'PyreonUI', source: '@pyreon/ui-core' }`. */
  provider?: { name: string; source: string }
  /** Override the theme object. Default: `{ name: 'theme', source: '@pyreon/ui-theme' }`. */
  theme?: { name: string; source: string }
}
```

| Option      | Type      | Required              | Description                                                                                                                                                                             |
| ----------- | --------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plain`     | `boolean` | No                    | Compile every app module (outside `node_modules`) as Plain Mode — no `'use plain'` directive needed; a module opts out with `'use classic'`. Default `false`. See [Plain Mode](/docs/plain-mode). |
| `include` / `exclude` | `FilterPattern` | No | Restrict/exclude which modules the JSX transform runs on. Default: every JSX-bearing module except `node_modules` (where only `@pyreon/*` packages are transformed). |
| `compat`    | `'react' \| 'vue' \| 'solid' \| 'svelte' \| 'preact'` | No | Alias an existing framework's imports (`react`, `react-dom`, `vue`, …) to Pyreon's matching compat layer, so JS / TSX code that imports them runs on Pyreon. Not a zero-change migration: templates and single-file components (`.vue`, `.svelte`) are not compiled and must be rewritten as JSX, and each layer documents the APIs it does not support (see the compat pages). |
| `ssr`       | `object`  | No                    | Enable SSR dev middleware. When provided, the plugin adds middleware to Vite's dev server that handles server-rendered requests.                                                        |
| `ssr.entry` | `string`  | Yes (if `ssr` is set) | Path to the server entry file, relative to the project root. This file must export a `handler` function (or a default export) with the signature `(req: Request) => Promise<Response>`. |
| `islands`   | `boolean` | No                    | Auto-discover `island()` declarations + emit a virtual registry. Default: `true`. Set `false` to opt out of auto-registration (e.g., when using `hydrateIslands({ ... })` manually).    |
| `lpih`      | `boolean \| object` | No          | Zero-config Live Program Inlay Hints dev-server bridge. Default: `true` in dev, no-op in production builds. See [Live Program Inlay Hints](/docs/lpih). |
| `devErrorPrinter` | `boolean` | No               | Print a foot-gun's cause + fix at throw time in dev, matched against the `@pyreon/compiler/diagnose` catalog. Default: `true` in dev; zero cost in production. |
| `projectContext` | `boolean` | No                | Write `<root>/.pyreon/context.json` (a project map for AI coding assistants) when the dev server starts, and refresh it on save. Default: `true` in dev; never in a build. Set `false` for a dev server whose root is not the user's project (a tool that ships its own app). |
| `users` | `boolean` | No | Whether the browser build carries what [signing a user out](/docs/guides/signing-out#an-app-without-users) needs. Unset, it does when the app's source or a package it depends on uses `resetScope`, `<UserScope>`, `perUser` or a sign-in of `@pyreon/auth` (`createAuth`, `useOidc`), when a module federation shares a `@pyreon/*` package, and whenever the build [cannot tell](/docs/guides/signing-out#when-the-build-cannot-tell), and then the build log names the file; otherwise it is compiled out. `false` says that nobody signs out (since 0.62), and `true` keeps the code in any case. It is about 7.5 KB gzipped with a call of `resetScope`, 8.2 KB with a zero session, and about 1.9 KB when only `perUser` or this option keeps it. The build fails with an error naming this option when `resetScope` or `<UserScope>` is in the finished files all the same, or, without `users: false`, when a file loads a `@pyreon/*` package from outside the build. A library build always leaves the choice to the app that uses it. In an app with `@pyreon/zero`, set `users` in the options of `zero()`. |
| `collapse`  | `boolean \| object` | No          | Compile-time rocketstyle wrapper collapse. Default: `false` (off — zero behaviour change). `true` enables with defaults; an object scopes `sources` / `components` / `provider` / `theme` / `mode`. See [Compile-time rocketstyle collapse](#compile-time-rocketstyle-collapse).                                       |
| `ssrTemplate` | `boolean` | No                 | Compile-to-string SSR fast path. Default: auto-detected (on when `@pyreon/runtime-server` is resolvable). See [`@pyreon/runtime-server`'s Compile-to-String SSR Fast Path](/docs/runtime-server#compile-to-string-ssr-fast-path-ssrtemplate). |
| `templatizeComponentChildren` | `boolean` | No     | Absorb component children into the enclosing `_tpl()` template (client build only). Default: `true`. |
| `compileValidators` | `boolean` | No           | Emit an inlined compiled verdict for `@pyreon/validate` schemas. Default: `false` — measured slower than the runtime JIT today; only useful under a CSP that blocks `unsafe-eval`. |
| `optimizeValidators` | `boolean` | No          | Rewrite chainable `@pyreon/validate` schemas to the tree-shakeable `/mini` form at build time. Default: `false`. |
| `jsxAutoImport` | `boolean \| object` | No       | Auto-import canonical `@pyreon/primitives`/`@pyreon/core` components used bare in JSX (keeps one `.tsx` source working across web + native). Default: `true`. |

### Usage

```ts
// SPA mode (no options)
pyreon()

// SSR mode
pyreon({
  ssr: { entry: './src/entry-server.ts' },
})

// Disable island auto-registry (opt out)
pyreon({ islands: false })

// Opt into compile-time rocketstyle collapse (build only)
pyreon({ collapse: true })
```

### Auto-discovered island registry

When `islands: true` (default), the plugin pre-scans the source tree at `buildStart` for `island(() => import('PATH'), { name, hydrate })` calls and emits a virtual module at `virtual:pyreon/islands-registry`. This eliminates the manual sync between every `island()` declaration and the client `hydrateIslands({ ... })` call — typo / forgotten entry / registry drift was the #1 author foot-gun.

Use it from `entry-client.ts`:

```ts
/// <reference types="@pyreon/server/islands-registry" />
import { hydrateIslandsAuto } from '@pyreon/server/client'
import * as islandsRegistry from 'virtual:pyreon/islands-registry'

hydrateIslandsAuto(islandsRegistry)
```

Why the user passes the import explicitly rather than `hydrateIslandsAuto()` resolving the virtual module itself: Rolldown's static-import analysis runs before plugin `resolveId` hooks for workspace package sources, so an `import 'virtual:...'` inside `@pyreon/server/client` would fail to resolve at build time. Putting the import in the user's `entry-client.ts` (where the plugin's `resolveId` fires natively) is the clean shape.

`hydrate: 'never'` islands are deliberately omitted from the auto-registry so their components stay out of the client bundle. The manual `hydrateIslands({ ... })` API is still public for non-Vite consumers.

### Compile-time rocketstyle collapse

**Opt-in, off by default.** Enable with `pyreon({ collapse: true })`.

A `@pyreon/rocketstyle` component normally mounts through five layers — rocketstyle → the attrs HOC → `Element` → `Wrapper` → `styled`. For a call site where _every_ dimension prop is a string literal and the children are static text, all of that resolves to the same DOM + the same CSS on every mount. The compile-time collapse recognises that shape and replaces it with **one `cloneNode`** of a pre-resolved template plus a once-per-module CSS injection — no per-instance wrapper chain, no per-instance style resolution.

```tsx
// Eligible — every dimension prop is a string literal, children are static text:
<Button state="primary" size="medium">Save</Button>

// NOT eligible (kept on the normal 5-layer mount):
<Button state={kind()}>…</Button>          // signal / expression prop
<Button {...rest}>…</Button>                // spread
<Button onClick={save}>{<Icon />}</Button>  // element / expression children
```

Measured on the E2 micro-benchmark: **~44× wall-clock** for the eligible shape, `mountChild` 9 → 1, `styler.resolve` 22 → 0.

**Parity by construction.** The plugin SSR-renders the real component once per mode (light/dark) through the exact `renderToString` + `@pyreon/styler` path the app uses, captures the resolved root class + rule text, and bakes that into the template. `@pyreon/styler`'s FNV-1a class hash is identical between SSR and the DOM (its hydration contract), so the collapsed node's class is byte-for-byte the class the normal mount would have produced — including under `hydrateRoot`, where the collapsed template binds to the server's own element: no mismatch, the element stays in the document, and a light/dark mode flip patches its class in place (no remount).

**Conservative — uncertain ⇒ no collapse.** Any non-literal prop, spread, non-text child, or a class the resolver can't pin down keeps the call site on the normal mount. Collapse never changes behaviour; with `collapse: false` (the default) the plugin emits exactly what it always did.

```ts
// Scope which sources / components participate (all fields optional):
pyreon({
  collapse: {
    sources: ['@pyreon/ui-components'], // import sources eligible components come from
    components: ['Button', 'Card'],     // local-name allowlist, applied after the source scan
    provider: { name: 'PyreonUI', source: '@pyreon/ui-core' },
    theme: { name: 'theme', source: '@pyreon/ui-theme' },
  },
})
```

**Build-only today.** Dev mode keeps the normal mount (graceful — same output, just not collapsed); the optimisation applies to the production `vite build` client graph. The SSR graph is never collapsed (it needs the real VNode tree, and the resolver itself SSR-renders).

---

## What the Plugin Does

### JSX Transform

The plugin runs `@pyreon/compiler`'s `transformJSX` on every `.tsx`, `.jsx`, and `.pyreon` file during Vite's transform phase. The plugin is registered with `enforce: "pre"`, meaning it runs before other plugins.

The Pyreon compiler transform does three things:

1. **Reactive wrapping** -- Dynamic JSX expressions (those that read reactive signals) are wrapped in `() =>` arrow functions for fine-grained reactivity. This is what makes Pyreon reactive without a virtual DOM diff.

2. **Static hoisting** -- DOM elements and fragments that are completely static (no dynamic props, no reactive children, no components) are hoisted to module scope. This avoids re-creating the same VNode objects on every render, reducing GC pressure.

3. **Template emission** -- A JSX tree of DOM elements (no components) is compiled into a `_tpl()` call — including a SINGLE element like `<div>{x()}</div>`, not just multi-element trees. Templates use `cloneNode` internally, which is faster than creating elements one by one.

   Within templates, the compiler emits `_bindText` (an O(1) direct-dispatch binding) for a **bare identifier call** (`count()`, `name()`) or a bare `props.x` read passed through `_bindProp`. A property-access method call (`value.toLocaleString()`, `row.label()`) also reaches `_bindText`, but as a 4-argument call carrying the receiver object (`_bindText(row.label, node, undefined, row)`) so `this` resolves correctly WITHOUT building a wrapping closure eagerly — the receiver-bound caller is constructed lazily, only on the binding's slow path. Any more complex expression (a formatter chain, a ternary, string concatenation, `??`) falls back to the general `bindPolymorphicText`, which also handles the case where the bound value turns out to be a VNode rather than text. See [`@pyreon/compiler`'s Reactive Text Nodes](/docs/compiler#reactive-text-nodes) for the full picture, including TEXT FUSION (adjacent static text + expressions collapse into one binding).

Compiler warnings are surfaced in the terminal via Vite's warning system, including the file path, line, and column number.

### Source maps

The plugin returns **one V3 source map** per module, from the text Vite handed it to the text it returns, so runtime stack traces, `server.ssrFixStacktrace` and debugger breakpoints in Pyreon components resolve to the original line and column, in dev and build, client and SSR. This matters because the transform moves code: a one-line JSX element can expand into a multi-line `_tpl(...)` factory, and imports and hoisted statics land on top.

The map covers every pass, not only the compiler's: the JSX auto-import (which can add an import line), island auto-naming, the inline-`<Defer>` rewrite (which removes import lines), the compat `className` rename, the validator rewrite, and in dev the HMR signal rewrite and signal debug names. Signal debug names (`__sourceLocation`) also report the source position, traced back through the compile.

- Text appended at the end of a module (the HMR footer, the sanitizer import, compiled validator verdicts) moves nothing and needs no mapping.
- A file with nothing to transform produces no map (the code is byte-identical to the source, so no remapping is needed).
- Vite's own JSX transform runs after this plugin: the `lineNumber` it writes into dev-mode `jsxDEV(...)` calls is computed from this plugin's output, not your source. Stack frames are unaffected (they go through the map).

### File Extensions

The plugin transforms files with these extensions:

| Extension | Description                         |
| --------- | ----------------------------------- |
| `.tsx`    | TypeScript JSX                      |
| `.jsx`    | JavaScript JSX                      |
| `.pyreon` | Pyreon single-file component format |

Files with query strings (e.g., `file.tsx?v=123`) are handled correctly -- the extension is extracted from the path before the `?`.

### Vite Configuration

The plugin automatically configures Vite with these settings:

```ts
{
  resolve: {
    dedupe: ["@pyreon/core"],  // And every other installed @pyreon/* package: one copy of each
  },
  esbuild: {
    jsx: "automatic",             // Use automatic JSX transform (no manual imports needed)
    jsxImportSource: "@pyreon/core",  // Import JSX factory from @pyreon/core
  },
}
```

This means you do not need to configure JSX settings manually in your `tsconfig.json` or `vite.config.ts` -- the plugin handles it.

### Packages of your workspace

A package of your own monorepo can export its source under `bun`, beside the built files that it publishes:

```json
{
  "name": "@acme/ui",
  "exports": { "bun": "./src/index.ts", "import": "./dist/index.js" }
}
```

The plugin reads such a package from `src/` when it is linked into your app, so an edit shows without a build of the package. The browser, the server and web workers all read the same file, and `new URL('@acme/ui/work', import.meta.url)` in browser code leads to it too. The `url()` and `@import` of a stylesheet take the built file, so build a package that gives a stylesheet something: without that file, a picture or a font is missing. A package that is installed in `node_modules` gives its `browser` or `import` file, never its `bun` file, which may need the Bun runtime.

If a package of yours keeps a real build for the Bun runtime under `bun`, one that imports `bun:sqlite` for example, put a `node` entry beside it:

```json
{
  "name": "@acme/db",
  "exports": { "bun": "./dist/bun.js", "node": "./dist/node.js" }
}
```

Then `bun` is a choice of the runtime and not the source: a server that runs in Node takes the file for Node, and one that runs in Bun takes the one for Bun. The names that a package gives itself in `imports` work in the same way, for example `"#driver": { "bun": "bun:sqlite", "node": "better-sqlite3" }`. The package that is itself the root of the build is never read with `bun` under such a name, with or without a `node` beside it, even if it is a library.

When a package names a file under `bun` that does not exist, the app gets the built file, and the plugin warns with the path.

The real path of a package decides: one is linked when that path has no `node_modules` in it. A package that the package manager copies there counts as installed, as pnpm does it for an injected or a `file:` dependency. In a workspace that lies below a folder of that name, each package counts as installed.

Do not run `vite optimize` by hand. The dev server bundles your dependencies ahead by itself, and after that command a page can have two copies of a linked package, one of them from its built file. If you have run it, delete `node_modules/.vite` and start the dev server again. A browser that has opened the page since then needs its cache cleared too.

On the dev server, every `@pyreon/*` package that is installed for your app is left out of Vite's dependency pre-bundling (`optimizeDeps.exclude`), also one that your `package.json` does not list or that another package brought. Vite then does not convert a CommonJS library that such a package brings to the browser, so the plugin names those in `optimizeDeps.include`: the event library behind `@pyreon/dnd`, Testing Library behind `@pyreon/testing` (for Vitest's browser mode), and, when you installed them, `exceljs`, `pdfmake` and `pptxgenjs` for `@pyreon/document` and `mermaid` for `@pyreon/zero-content`. Your own entries in both lists are kept. A package that you install while the server runs counts after a restart.

Two libraries can bring different versions of a `@pyreon/*` package that your app does not have itself. The dev server then gives the nearest one to every library that it bundled ahead and that does not find the package from there, while a build gives each library its own. List the package in your `package.json`, and the app has one version everywhere.

For SSR builds (when `env.isSsrBuild` is true and SSR config is provided), the plugin additionally configures:

```ts
{
  build: {
    ssr: true,
    rollupOptions: {
      input: ssrConfig.entry,  // Your server entry file
    },
  },
}
```

---

## The .pyreon File Format

Pyreon single-file components use the `.pyreon` extension. These files are processed by the same `transformJSX` pipeline as `.tsx` and `.jsx` files.

The `.pyreon` format allows you to write components in a single file that is transformed by the Pyreon compiler. The compiler handles reactive wrapping, static hoisting, and template emission the same way it does for regular `.tsx` files.

---

## SSR Mode

For server-side rendered applications, pass an `ssr` option with the path to your server entry file.

### Setup

```ts
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    pyreon({
      ssr: { entry: './src/entry-server.ts' },
    }),
  ],
})
```

In `vite dev` your server entry then answers every page, also when there is an `index.html` beside it. Since 0.62 you no longer need `appType: 'custom'` for that. The plugin sets it in dev, unless you or another plugin set an `appType`.

### Server Entry Requirements

Your SSR entry file must export a `handler` function (or a default export) that:

1. Accepts a Web-standard `Request` object
2. Returns a `Promise<Response>` (or `Response`)

```ts
// src/entry-server.ts
export async function handler(req: Request): Promise<Response> {
  // Render your app to HTML
  // Return a Response with the HTML
}
```

The plugin looks for `handler` first, then falls back to `default`:

```ts
const handler = mod.handler ?? mod.default
```

If neither is found, the plugin logs a warning that names the file, and passes the request to the next middleware.

### SSR Dev Middleware

When SSR mode is enabled, the plugin adds middleware to Vite's dev server. The middleware is configured to run **after** Vite's built-in middleware (static files, HMR, etc.), so it only handles requests that Vite does not serve.

Here is what happens for each request:

1. **Skip non-GET requests** -- POST, PUT, DELETE, etc. are passed through to the next middleware.

2. **Skip asset requests** -- The plugin checks if the URL is an asset request and passes it through. Asset requests include:
   - URLs starting with `/@` (Vite internals: `@vite/client`, `@id/`, `@fs/`, etc.)
   - URLs starting with `/__` (`__open-in-editor`, etc.)
   - URLs containing `/node_modules/`
   - URLs ending with known asset extensions: `.css`, `.js`, `.ts`, `.tsx`, `.jsx`, `.json`, `.ico`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.map`

3. **Load the server entry** -- The entry module is loaded through Vite's `ssrLoadModule`, which is HMR-aware. When you edit the server entry or any of its dependencies, changes are reflected immediately without restarting the server.

4. **Construct a Web-standard Request** -- The Node.js `IncomingMessage` is converted to a Web-standard `Request` object, including headers. Its URL is the address the browser asked for, with the query and, since 0.62, with Vite's `base`, as on your production server. An app under a `base` gives the same one to its handler: `createHandler({ base: '/app' })`.

5. **Call the handler** -- The exported `handler` function is called with the `Request`.

6. **Transform the HTML** -- A `text/html` response is passed through `server.transformIndexHtml`, which injects Vite's HMR client script and applies any dev-time HTML transforms. Any other response, such as JSON or an image, is sent as it is.

7. **Return the response** -- The response is sent back with the handler's status code and headers.

If the handler throws an error, Vite's `ssrFixStacktrace` is called to map the error back to original source locations, the error is logged, and it is passed to the next middleware (which triggers Vite's error overlay in the browser).

### SSR Dev Middleware Request Flow

```
Browser Request
  |
  v
Vite Static/HMR Middleware
  |
  |--> Asset request? --> Serve static file
  |
  v
Pyreon SSR Middleware
  |
  |--> Non-GET? --> Pass through
  |--> Asset URL pattern? --> Pass through
  |
  v
ssrLoadModule(entry)
  |
  v
handler(Request) --> Response
  |
  v
transformIndexHtml(html)  // HTML only: inject HMR client
  |
  v
Send Response to Browser
```

---

## Production SSR Build

For production, you need to build two bundles: the client bundle and the server bundle.

### Build Commands

```bash
# The client build: everything a browser may download
npx vite build --outDir dist/client

# The server build: only your server loads this
npx vite build --ssr src/entry-server.ts --outDir dist/server
```

Keep the two folders separate, and let your web server hand out files from `dist/client` only.

When `--ssr` is passed to `vite build`, the plugin detects `env.isSsrBuild === true` and configures:

- `build.ssr: true` -- Tells Vite to build for the server instead of the browser
- `build.rollupOptions.input` -- Uses your server entry as the input

**Libraries built on Pyreon.** Since 0.64 an installed component library needs no setting on a server. The plugin finds every package that has an `@pyreon/*` package under `dependencies` or `peerDependencies`, and every ES module package that needs one of those, and takes it through Vite in the dev server and in the server bundle. It starts from `dependencies` and `devDependencies` of your app's `package.json`, so list the library there. What the library itself needs stays an import that Node loads, when your app can find the same version. Another version than your app's, or a package that only the library can find (as with pnpm), is bundled. Two kinds of package do not work in a bundle. For one with a native addon the build stops and names the version to install in your app, and Node then loads it from there. One that reads files beside its own code (`__dirname`, `import.meta.url`) is not found out by the build: install the version that the library needs in your app as well.

Every `@pyreon/*` package is bundled into the server (`ssr.noExternal`), and so is the drag library of `@pyreon/dnd`, whose folder imports Node cannot load. The optional peer dependencies of the `@pyreon/*` packages (`docx`, `exceljs`, `pdfmake` and `pptxgenjs` for `@pyreon/document`, `ws` for `@pyreon/sync`, the `@codemirror/lang-*` packages of further languages for `@pyreon/code`, `sharp` for `@pyreon/zero`) follow Vite's usual rules: one you installed in your app stays an external import that Node loads at runtime, one you did not install becomes a stub that throws when it is used, and one your `ssr.noExternal` names is bundled. A peer imported lazily (`await import(...)`) is needed only when its feature runs; one imported statically (`@pyreon/sync/server` imports `ws`) is needed when the server starts. The plugin adds one rule: in a production node SSR build, a peer that resolves only from inside the `@pyreon/*` package (a workspace or linked install, where the peer is that package's devDependency) also stays external instead of being bundled. Edge builds (`ssr.noExternal: true`, `ssr.target: 'webworker'`) are unchanged.

### Production Server

A production server does two things: it hands out the files in `dist/client`, and it passes every other request to your handler. The three examples below work with the [full SSR example](#full-ssr-example) on this page. Save one of them as `server.js` in the project root and start it from there:

```bash
NODE_ENV=production node server.js
```

On Windows, set `NODE_ENV` to `production` in your terminal first, then run `node server.js`.

If you copied a server from an earlier version of this page, replace it with one of these.

### Production with Hono

```bash
npm install hono @hono/node-server
```

```js title="server.js"
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'

const { handler } = await import('./dist/server/entry-server.js')

const app = new Hono()

app.use('/assets/*', serveStatic({ root: './dist/client' }))
app.all('*', (c) => handler(c.req.raw))

serve({ fetch: app.fetch, port: Number(process.env.PORT ?? 3000) }, (info) => {
  console.log(`Server running at http://localhost:${info.port}`)
})
```

Vite writes your scripts and styles to `dist/client/assets`. A file from your `public/` folder lands next to that folder, so give it its own line above `app.all`: `app.get('/favicon.svg', serveStatic({ path: './dist/client/favicon.svg' }))`.

### Production with Node

No framework, only Node's own HTTP server. [`serve-static`](https://github.com/expressjs/serve-static) hands out the files, and `getRequestListener` turns Node's request into the standard `Request` that your handler expects:

```bash
npm install serve-static @hono/node-server
```

```js title="server.js"
import { createServer } from 'node:http'
import { getRequestListener } from '@hono/node-server'
import serveStatic from 'serve-static'

const { handler } = await import('./dist/server/entry-server.js')

const files = serveStatic('dist/client', { index: false })
const page = getRequestListener(handler)
const port = Number(process.env.PORT ?? 3000)

createServer((req, res) => {
  try {
    files(req, res, () => page(req, res))
  } catch {
    res.writeHead(400).end()
  }
}).listen(port, () => {
  console.log(`Server running at http://localhost:${port}`)
})
```

The server answers 400 to a request it cannot read.

### Production with Express

```bash
npm install express @hono/node-server
```

```js title="server.js"
import { getRequestListener } from '@hono/node-server'
import express from 'express'

const { handler } = await import('./dist/server/entry-server.js')

const app = express()
const port = Number(process.env.PORT ?? 3000)

app.use(express.static('dist/client', { index: false }))
app.use(getRequestListener(handler))

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`)
})
```

`index: false` matters in both examples: `dist/client/index.html` is the template that your handler fills in, not a finished page. With this setting, `/` goes to your handler. The address `/index.html` still returns the empty template, which contains nothing private.

---

## HMR Behavior

The plugin provides hot module replacement (HMR) behavior through Vite's built-in HMR system:

### What Gets Hot-Reloaded

- **Component files** (`.tsx`, `.jsx`, `.pyreon`) -- When you edit a component or its JSX, the edited subtree is re-rendered **in place** without a page reload (see [Component-Level Fast Refresh](#component-level-fast-refresh) below). Module-scope signal values are preserved.
- **SSR entry and its dependencies** -- In SSR mode, changes to the server entry or any module it imports are reflected immediately via `ssrLoadModule`, which always loads the latest version of each module.
- **CSS and styles** -- Handled by Vite's built-in CSS HMR.
- **Static assets** -- Handled by Vite's built-in asset handling.

### Component-Level Fast Refresh

For router-driven and `@pyreon/zero` apps, editing a component re-renders **only that subtree in place** — no full page reload, no lost state. This is the default behavior; no configuration is needed.

Earlier versions emitted a bare `import.meta.hot.accept()` (no callback). Vite re-evaluated the edited module, but nothing re-rendered the mounted tree, **and** the self-accept suppressed Vite's full-reload fallback — so a component/JSX edit produced a silently-stale UI until a manual browser refresh, with no error or console output.

The plugin now emits an accept callback that hands the **fresh module namespace Vite already re-evaluated** to a global coordinator:

```ts
if (import.meta.hot) {
  import.meta.hot.accept((__m) => {
    const __s = globalThis.__pyreon_hmr_swap__
    if (typeof __s === 'function' && __m && __s(moduleId, __m)) return
    import.meta.hot.invalidate()
  })
}
```

**How it works:**

1. `@pyreon/router` registers the coordinator (`globalThis.__pyreon_hmr_swap__`) in a dev browser — **zero import coupling** (the same global-sink pattern as the perf-harness counters; tree-shaken from production).
2. The coordinator walks the active matched route chain for any lazy record whose `_hmrId` matches the edited module's id, swaps in the fresh component, and bumps the loading signal. `RouterView`'s `depthEntry` computed re-emits and re-renders **only that subtree in place** — layout and sibling subtrees stay mounted, signals untouched.
3. Because there is no page reload, `globalThis.__pyreon_hmr_registry__` survives, so `__hmr_signal` restores the edited module's module-scope signal values (see [Signal-Preserving HMR](#signal-preserving-hmr)).
4. `@pyreon/zero`'s fs-router tags every lazy route with its `hmrId` (`lazy(() => import('/abs/X'), { hmrId: '/abs/X' })`) so the coordinator can match edits to records. This is inert in production.

The plugin hands the callback the namespace **Vite passes in**, not a re-run of the lazy import thunk. Zero's lazy thunk lives in the virtual routes module, which is *not* invalidated when a leaf route self-accepts — re-importing it would return the old (stale `?t=`) module.

**Automatic full-reload fallback:** when the edit is outside the active route tree (a nested non-route component, an unrelated route, a signal-only module) or no coordinator is registered (a plain `@pyreon/runtime-dom` app, or a module loaded before any router mounted), `__pyreon_hmr_swap__` returns falsy and the callback calls `import.meta.hot.invalidate()` — Vite then propagates and triggers an automatic full reload. Either way, you never refresh by hand.

HMR is only injected for modules that export a component-like function (uppercase-first-letter convention) or have module-scope `signal()` calls — pure utility modules are left untouched. Your app's `.ts` / `.mts` / `.js` / `.mjs` modules (stores) get it only for a top-level `signal(…)` whose `signal` is imported (not renamed) from a Pyreon package; dependencies, tests (`*.test.*`, `*.spec.*`, `tests/`, `__tests__/`), config files (`*.config.*`), files outside the Vite root and compat projects are left untouched. Such a module self-accepts so its values are saved, then invalidates, so every module that imports it re-executes against the new module and sees one signal.

### HMR Client Injection

In SSR mode, the plugin injects Vite's HMR client into the HTML response via `server.transformIndexHtml`. This adds:

- The `/@vite/client` script for WebSocket-based HMR communication
- Dev-time CSS injection
- Error overlay support

This happens transparently -- you do not need to add any HMR scripts to your HTML template.

### Signal-Preserving HMR

In development mode, the plugin rewrites top-level `signal()` calls to preserve their values across hot module reloads, in components (`.tsx`, `.jsx`, `.pyreon`) and in your app's `.ts` / `.js` stores alike (`export const cart = signal([])` in `src/stores/cart.ts`). Without this, every HMR update would reset all signal state to initial values.

What is kept: every top-level `const` / `let` declarator initialised with `signal(…)`, exported or not, with or without a type annotation or type arguments, several per statement (`export const user: Signal<User | null> = signal(null), theme = signal('light')`). What resets when its module is edited: a signal inside an object (`const cart = { items: signal([]) }`; declare `const cartItems = signal([])` at the top level to keep it), a signal created inside a component, function or block, and a `signal` imported under another name.

**How it works:**

1. Top-level `signal()` calls are rewritten to `__hmr_signal(moduleId, name, signal, initialValue)`.
2. On `import.meta.hot.dispose`, signal values are saved to `globalThis.__pyreon_hmr_registry__`.
3. When the module reloads, signals restore their previous values instead of reinitializing.

This means you can edit a component's rendering logic while keeping your application state intact -- counters keep their count, forms keep their input, and lists keep their items.

The HMR helpers are served from a virtual module `virtual:pyreon/hmr-runtime`. This is handled automatically by the plugin; no configuration is needed.

### Auto Signal Debug Naming

In development mode, the plugin automatically injects debug names into `signal()` calls based on the variable name. This makes signals easier to identify in devtools and debug output.

```tsx
// Your source code
const count = signal(0)
const userName = signal('Alice')

// What the plugin transforms it to (dev only)
const count = signal(0, { name: 'count' })
const userName = signal('Alice', { name: 'userName' })
```

This applies to all `signal()` calls -- both module-scope and function-scope. Signals that already have an options argument are skipped. Module-scope signals get their names via the `__hmr_signal` rewrite; function-scope signals get names via an injected options argument.

Auto signal naming is not applied in production builds -- the options arguments are tree-shaken away.

---

## Full SSR Example

A small app with two pages and a not-found page, rendered on the server and made interactive in the browser. If you would rather not wire this yourself, [`@pyreon/zero`](/docs/zero) does all of it for you.

### Project Structure

```
package.json
tsconfig.json
vite.config.ts
index.html
server.js
src/
  App.tsx
  Layout.tsx
  entry-client.ts
  entry-server.ts
  routes.ts
  pages/
    Home.tsx
    About.tsx
```

### package.json

```json title="package.json"
{
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build --outDir dist/client && vite build --ssr src/entry-server.ts --outDir dist/server",
    "start": "NODE_ENV=production node server.js"
  }
}
```

In the Windows command prompt, write the `start` script as `set NODE_ENV=production&& node server.js`.

With this file in place, install the packages. npm adds them to it:

```bash
npm install @pyreon/core @pyreon/reactivity @pyreon/router @pyreon/head @pyreon/server @pyreon/runtime-dom @pyreon/runtime-server
npm install --save-dev vite @pyreon/vite-plugin typescript @types/node
```

### tsconfig.json

The two `jsx` lines tell Vite and your editor that the JSX is Pyreon's:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "types": ["vite/client", "node"],
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/core",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src", "vite.config.ts"]
}
```

### index.html

The page around your app. The handler replaces the three comments, and the client build replaces the script tag with the built file:

```html title="index.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <!--pyreon-head-->
  </head>
  <body>
    <div id="app"><!--pyreon-app--></div>
    <!--pyreon-scripts-->
    <script type="module" src="/src/entry-client.ts"></script>
  </body>
</html>
```

### vite.config.ts

```ts title="vite.config.ts"
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    pyreon({
      ssr: { entry: './src/entry-server.ts' },
    }),
  ],
})
```

### src/entry-server.ts

```ts title="src/entry-server.ts"
import { readFileSync } from 'node:fs'
import { createHandler } from '@pyreon/server'
import { App } from './App'
import { routes } from './routes'

// In production, the built page with the final script and style tags.
const page = import.meta.env.PROD ? 'dist/client/index.html' : 'index.html'

export const handler = createHandler({
  App,
  routes,
  template: readFileSync(page, 'utf8'),
  clientEntry: false, // index.html already loads the client entry
})
```

[`createHandler`](/docs/server#ssr-handler-createhandler) matches the route, runs its loaders, renders the app and fills in the page.

### src/entry-client.ts

```ts title="src/entry-client.ts"
import { startClient } from '@pyreon/server/client'
import { App } from './App'
import { routes } from './routes'

startClient({ App, routes })
```

### src/routes.ts

```ts title="src/routes.ts"
import { lazy } from '@pyreon/router'
import { Layout, NotFound } from './Layout'

export const routes = [
  {
    path: '/',
    component: Layout,
    notFoundComponent: NotFound,
    children: [
      { path: '/', component: lazy(() => import('./pages/Home')) },
      { path: '/about', component: lazy(() => import('./pages/About')) },
    ],
  },
]
```

Keep `notFoundComponent`. With it, an unknown address gets the not-found page and status 404. Without it, the server answers 404 with an empty page.

### src/App.tsx

```tsx title="src/App.tsx"
import { RouterView } from '@pyreon/router'

export function App() {
  return <RouterView />
}
```

### src/Layout.tsx

```tsx title="src/Layout.tsx"
import { useHead } from '@pyreon/head'
import { Link, RouterView } from '@pyreon/router'

export function Layout() {
  return (
    <div class="app">
      <nav>
        <Link to="/">Home</Link>
        <Link to="/about">About</Link>
      </nav>
      <RouterView />
    </div>
  )
}

export function NotFound() {
  useHead({ title: 'Page not found' })

  return <h1>Page not found</h1>
}
```

### src/pages

```tsx title="src/pages/Home.tsx"
import { useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'

export default function Home() {
  const count = signal(0)

  useHead({ title: 'Home' })

  return <button onClick={() => count.update((n) => n + 1)}>Clicked {count()} times</button>
}
```

```tsx title="src/pages/About.tsx"
import { useHead } from '@pyreon/head'

export default function About() {
  useHead({ title: 'About' })

  return <h1>About</h1>
}
```

Add one of the [production servers](#production-server) as `server.js`, then run `npm run build` and `npm start`.

### Simple SSR (Without Router)

For a single page, the server entry can render the app directly. The entry contains JSX, so the file ends in `.tsx`. Use that name in `vite.config.ts` and in the build command as well:

```tsx title="src/entry-server.tsx"
import { readFileSync } from 'node:fs'
import { renderToString } from '@pyreon/runtime-server'
import { App } from './App'

const page = import.meta.env.PROD ? 'dist/client/index.html' : 'index.html'
const template = readFileSync(page, 'utf8')

export async function handler(request: Request): Promise<Response> {
  if (new URL(request.url).pathname !== '/') return new Response('Not found', { status: 404 })

  const html = await renderToString(<App />)

  return new Response(
    template.replace('<!--app-->', () => html),
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}
```

```tsx title="src/entry-client.tsx"
import { hydrateRoot } from '@pyreon/runtime-dom'
import { App } from './App'

hydrateRoot(document.getElementById('app')!, <App />)
```

`index.html` needs `<div id="app"><!--app--></div>` and a script tag for `/src/entry-client.tsx`.

---

## Environment Variable Handling

Vite's built-in environment variable system works with Pyreon out of the box. Variables prefixed with `VITE_` are exposed to client-side code:

```bash
# .env
VITE_API_URL=https://api.example.com
VITE_APP_TITLE=My App
```

Access them in your code:

```ts
const apiUrl = import.meta.env.VITE_API_URL
const title = import.meta.env.VITE_APP_TITLE
const isDev = import.meta.env.DEV
const isProd = import.meta.env.PROD
const mode = import.meta.env.MODE
```

In SSR mode, the server entry reads what your shell or host sets from `process.env`, with any name. The `.env` files are not in there: load them with Vite's `loadEnv`, or start the server with `node --env-file`. An app on `@pyreon/zero` [has them there on your machine](/docs/zero#env-files-processenv-in-server-code).

```ts
// src/entry-server.ts -- server-only env vars
const dbUrl = process.env.DATABASE_URL // Available
const secret = process.env.SESSION_SECRET // Available

// Client-exposed env vars
const apiUrl = import.meta.env.VITE_API_URL // Also available in SSR
```

---

## Dev Server Proxy Configuration

Vite's proxy configuration works normally with the Pyreon plugin. Configure API proxies in `vite.config.ts`:

```ts
import pyreon from '@pyreon/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [pyreon()],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:8080',
        ws: true,
      },
    },
  },
})
```

In SSR mode, the proxy runs before the SSR middleware (since Vite's built-in middleware runs first), so API requests are proxied as expected.

---

## Troubleshooting

### "SSR entry must export a handler or default export"

This error appears when the plugin loads your SSR entry but cannot find a `handler` named export or a `default` export.

**Fix:** Ensure your entry file exports one of:

```ts
// Named export (preferred)
export async function handler(req: Request): Promise<Response> { ... }

// Or default export
export default async function(req: Request): Promise<Response> { ... }
```

### JSX Transform Not Applied

If JSX is not being transformed (you see raw JSX in the browser), check:

1. Your file has a `.tsx`, `.jsx`, or `.pyreon` extension
2. The Pyreon plugin is listed in the `plugins` array
3. No other plugin is conflicting (e.g., a React plugin)

### Compiler Warnings in Terminal

The Pyreon compiler may emit warnings during transformation. These appear in the terminal as:

```
[pyreon] Warning message (path/to/file.tsx:line:column)
```

These are informational and usually indicate patterns that could be optimized.

### SSR Hydration Mismatch

If you see hydration warnings in the browser console, the server-rendered HTML does not match what the client would render. Common causes:

1. **Using `Date.now()` or `Math.random()` in render** -- These produce different values on server vs. client. Move them to effects or signals.
2. **Browser-only APIs in render** -- `window`, `document`, etc. are not available during SSR. Guard them with environment checks.
3. **Different data on server vs. client** -- Ensure loader data is serialized and hydrated correctly.

### Module Resolution Issues

If imports fail to resolve, check:

1. The package lists the path you import in its `exports`, with an `import` or `default` entry
2. Your `tsconfig.json` has the correct `moduleResolution` setting
3. Pyreon packages are installed and accessible in `node_modules`

The message `"." is not exported under the conditions ["module", "browser", …]` names a package that has no file for the browser, only one for Node or Bun. Import it in server code only. If its file for Bun does run in a browser, let the app take it:

```ts
export default defineConfig({
  plugins: [pyreon()],
  resolve: { conditions: ['bun'] },
})
```

### Asset Requests Hitting SSR Handler

If static assets are incorrectly handled by the SSR middleware, the URL may not match the built-in asset detection patterns. The plugin skips URLs that:

- Start with `/@` or `/__`
- Contain `/node_modules/`
- Match common asset extensions (`.css`, `.js`, `.ts`, `.tsx`, `.jsx`, `.json`, `.ico`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.map`)

If you have custom asset types, ensure they are served by Vite's static middleware (which runs before the SSR middleware) by placing them in the `public/` directory.

---

## Exports Summary

| Export                   | Description                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `default` (pyreonPlugin) | The Vite plugin factory function. Call it with optional `PyreonPluginOptions` and pass the result to Vite's `plugins` array. |
| `PyreonPluginOptions`    | TypeScript type for the plugin options object.                                                                               |
