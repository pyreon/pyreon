---
title: '@pyreon/runtime-server'
description: SSR and SSG renderer that walks VNode trees and produces HTML strings or streams.
---

`@pyreon/runtime-server` is Pyreon's server-side rendering (SSR) and static site generation (SSG) renderer. It walks VNode trees and produces HTML strings or streams. Signals are read once, while the page renders. Async components are fully supported.

The four functions you call directly:

- **`renderToString`** -- render a VNode tree to a complete HTML string
- **`renderToStream`** -- render a VNode tree to a `ReadableStream<Uint8Array>` with progressive streaming and out-of-order Suspense
- **`runWithRequestContext`** -- run an async function with a fresh, isolated context and store registry
- **`configureStoreIsolation`** -- kept for existing callers; store isolation per request is automatic

The package also exports a family of `_ssr*`/`_esc*` helpers the compiler emits for eligible components (the `ssrTemplate` compile-to-string SSR fast path — default-on under `@pyreon/vite-plugin`). You never call these by hand; see [Compile-to-String SSR Fast Path](#compile-to-string-ssr-fast-path-ssrtemplate) below.

<PackageBadge name="@pyreon/runtime-server" href="/docs/runtime-server" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/runtime-server
```

```bash [bun]
bun add @pyreon/runtime-server
```

```bash [pnpm]
pnpm add @pyreon/runtime-server
```

```bash [yarn]
yarn add @pyreon/runtime-server
```

:::

You will also need `@pyreon/core` for creating VNodes:

:::code-group

```bash [npm]
npm install @pyreon/core
```

```bash [bun]
bun add @pyreon/core
```

```bash [pnpm]
pnpm add @pyreon/core
```

```bash [yarn]
yarn add @pyreon/core
```

:::

---

## renderToString

Render a VNode tree to a complete HTML string. Returns a `Promise<string>` because it supports async component functions -- the renderer will `await` them before continuing the tree walk.

### Basic Usage

```tsx
import { renderToString } from '@pyreon/runtime-server'

const html = await renderToString(<div class="greeting">Hello, world!</div>)
// => '<div class="greeting">Hello, world!</div>'
```

### Rendering a Component Tree

```tsx
import { renderToString } from '@pyreon/runtime-server'
import { App } from './App'

const html = await renderToString(<App />)

res.setHeader('Content-Type', 'text/html')
res.end(`
  <!DOCTYPE html>
  <html>
    <head><meta charset="UTF-8" /><title>My App</title></head>
    <body><div id="app">${html}</div></body>
  </html>
`)
```

### Rendering null

Passing `null` returns an empty string immediately:

```ts
const html = await renderToString(null)
// => ''
```

### How renderToString Works

The renderer walks the VNode tree recursively and handles each node type:

| Node Type                       | Behavior                                                    |
| ------------------------------- | ----------------------------------------------------------- |
| `null`, `false`                 | Returns empty string                                        |
| `string`                        | HTML-escaped and output directly                            |
| `number`, `boolean`             | Converted to string via `String()`                          |
| `Array`                         | Each child rendered in parallel via `Promise.all`           |
| `Fragment`                      | Children rendered directly (no wrapper element)             |
| DOM element                     | Opening tag with attributes, children, closing tag          |
| Component function              | Called with props, output rendered recursively              |
| Async component                 | Awaited, then rendered recursively                          |
| `For` list                      | Items rendered with hydration markers (`<!--pyreon-for-->`) |
| Reactive accessor `() => value` | Called once for the current value; a keyed list as a `For`   |

### Context Isolation

Each `renderToString` call runs in its own `AsyncLocalStorage` store with a fresh context stack. Concurrent requests never share context frames, making it safe for multi-request server environments.

A call made while a request renders or loads (an e-mail in a loader, a preview in a component) joins that request: it sees the context provided so far, the stores and the `Request`, on a context stack of its own. Such a render is not the page, so a [query](/docs/query#what-is-sent) only it reads is not sent to the browser.

```tsx
// These two renders run concurrently -- their contexts are completely isolated
app.get('/page-a', async (req, res) => {
  const html = await renderToString(<PageA />)
  res.end(html)
})

app.get('/page-b', async (req, res) => {
  const html = await renderToString(<PageB />)
  res.end(html)
})
```

Even with 50+ concurrent requests and async components that resolve in unpredictable order, each render sees only its own context values:

```tsx
import { createContext, provide, useContext } from '@pyreon/core'

const RequestIdCtx = createContext('none')

async function AsyncReader(props: { delay: number }) {
  await new Promise((r) => setTimeout(r, props.delay))
  const id = useContext(RequestIdCtx)
  return <span>{id}</span>
}

function RequestWrapper(props: { reqId: string; delay: number }) {
  provide(RequestIdCtx, props.reqId)
  return <AsyncReader delay={props.delay} />
}

// All 50 renders see their own reqId, even with random delays
const results = await Promise.all(
  Array.from({ length: 50 }, (_, i) =>
    renderToString(<RequestWrapper reqId={`req-${i}`} delay={Math.random() * 20} />),
  ),
)
// results[0] contains "req-0", results[1] contains "req-1", etc.
```

### Async Component Support

Async components (components that return a `Promise<VNode>`) are fully supported. The renderer awaits each async component before continuing:

```tsx
async function UserProfile(props: { userId: string }) {
  const user = await fetchUser(props.userId)
  return (
    <div class="profile">
      <h1>{user.name}</h1>
      <p>{user.bio}</p>
    </div>
  )
}

const html = await renderToString(<UserProfile userId="123" />)
```

The HTML of an async component stands between two comments, `<!--$pas-->` and `<!--$pae-->`, so hydration can find it. A number in the first one (`<!--$pas2-->`) says how many components were rendered at the same place before it, for example the components it is the root of. The browser counts the same components, so render the same tree on both sides: a wrapper component that only one entry has changes the count. `HeadProvider` and the `root` of `hydrateIslands` are not counted.

### For List Rendering

The `For` component renders list items with hydration markers so the client can claim existing DOM nodes during hydration:

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const items = signal(['apple', 'banana', 'cherry'])

const vnode = (
  <For each={() => items()} by={(item) => item}>
    {(item) => <li>{item}</li>}
  </For>
)

const html = await renderToString(vnode)
// => '<!--pyreon-for--><li>apple</li><li>banana</li><li>cherry</li><!--/pyreon-for:apple banana cherry-->'
```

The `<!--pyreon-for-->` and `<!--/pyreon-for…-->` markers bracket the list, and the item keys on the closing marker let the client-side hydrator match server-rendered items with their reactive counterparts (see [For List Key Markers](#for-list-key-markers)).

### Fragment Rendering

Fragments render their children without any wrapper element:

```tsx
const html = await renderToString(
  <>
    <span>a</span>
    <span>b</span>
  </>,
)
// => '<span>a</span><span>b</span>'
```

### Children Merging

When children are passed via `h(Component, props, child1, child2)`, they are merged into `props.children` automatically, matching the behavior of the client-side mount and hydrate functions:

```tsx
function Wrapper(props: { children: VNode }) {
  return <div class="wrapper">{props.children}</div>
}

const html = await renderToString(
  <Wrapper>
    <span>child content</span>
  </Wrapper>,
)
// => '<div class="wrapper"><span>child content</span></div>'
```

Multiple children are passed as an array:

```tsx
function Layout(props: { children: VNode[] }) {
  return <div>{...props.children}</div>
}

const html = await renderToString(
  <Layout>
    <header>Header</header>
    <main>Content</main>
  </Layout>,
)
```

If `props.children` is explicitly provided, it is not overridden by positional children.

---

## renderToStream

Render a VNode tree to a Web-standard `ReadableStream<Uint8Array>` for progressive streaming. The chunks are UTF-8 bytes, so the stream is the body of a `Response` in Node, Bun, Deno and edge runtimes. The server sends what is ready before each part that waits, and sends a large page in batches.

### Basic Usage

```tsx
import { renderToStream } from '@pyreon/runtime-server'
import { App } from './App'

export function handler(_req: Request): Response {
  return new Response(renderToStream(<App />), {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
```

### Streaming Behavior

The streaming renderer has three distinct behaviors depending on the node type:

1. **Synchronous subtrees** -- opening tags, text and attributes are collected and sent in batches of about 4 KB, and always before a part that waits
2. **Async component boundaries** -- awaited in document order; their output is enqueued as it resolves
3. **Suspense boundaries** -- streamed out-of-order; the fallback is emitted immediately, and the resolved children are sent later without blocking the rest of the page

The key advantage of streaming is that the browser can start parsing and rendering HTML before the entire page is ready. Opening tags are flushed before their children resolve:

```tsx
async function SlowChild() {
  await new Promise((r) => setTimeout(r, 1000))
  return <span>loaded</span>
}

const stream = renderToStream(
  <div>
    <SlowChild />
  </div>,
)

// Stream chunks arrive as:
// 1. "<div>"        -- immediate
// 2. "<span>loaded</span>" -- after 1 second
// 3. "</div>"       -- after children complete
```

### Progressive Chunk Delivery

Each chunk is enqueued to the stream independently, as UTF-8 bytes. The browser receives and renders content progressively. Decoded, the chunks are:

```ts
const chunks: string[] = []
const reader = stream.pipeThrough(new TextDecoderStream()).getReader()

while (true) {
  const { done, value } = await reader.read()
  if (done) break
  chunks.push(value)
}

// chunks[0] === "<div>"
// chunks[1] === "<span>loaded</span>"
// chunks[2] === "</div>"
```

### Streaming null

Streaming `null` produces an empty stream that closes immediately:

```ts
const stream = renderToStream(null)
// Stream closes with no chunks
```

### Out-of-Order Suspense Streaming

This is the most powerful feature of `renderToStream`. When a `Suspense` boundary is encountered during streaming, the following sequence occurs:

**Step 1: Emit the swap helper script (once per stream)**

The first time a Suspense boundary is encountered, a small inline `<script>` is emitted that defines the `__NS` (Node Swap) function. This function moves the styles that came with the content into the `<head>`, puts the content of a `<template>` element in place of the fallback, and removes the script that called it. In short:

```html
<script>
  function __NS(s, t) {
    var place = document.getElementById(s),
      late = document.getElementById(t),
      script = document.currentScript
    // … move every `<style data-pyreon-stream>` of the body into the head …
    if (place && late) {
      // … remove `place` and the fallback, up to the `<!--/$-->` of the boundary …
      // … and put `late.content` there …
    }
    late && late.remove()
    script && script.remove()
  }
  __NS()
</script>
```

**Step 2: Emit the fallback in its place**

The fallback UI is emitted immediately, between the same two comments that mark the boundary in `string` mode. An empty `<template>` with a unique ID comes first:

```html
<!--$--><template id="pyreon-s-0"></template>
<p>Loading...</p>
<!--/$-->
```

No element is put around the fallback, so a boundary can stand wherever its content can: between the rows of a `<table>`, the items of a list, the options of a `<select>` or the shapes of an `<svg>`. The fallback has to be markup that is allowed there too. In a `<tbody>` that is a row: the browser moves a `<div>` or a text out of the table, and it stays there when the content arrives.

**Step 3: Continue streaming the rest of the page**

Sibling and parent content continues streaming without waiting for the Suspense children to resolve. This means the user sees the rest of the page immediately.

**Step 4: Emit the resolved content as a template + swap**

Once the async children resolve, their HTML is buffered and then emitted as a `<template>` element followed by an inline script that performs the swap:

```html
<template id="pyreon-t-0"><div class="actual-content">Data loaded!</div></template>
<script>
  __NS('pyreon-s-0', 'pyreon-t-0')
</script>
```

The browser executes the swap script immediately, replacing the fallback with the real content. The page is then the one that `string` mode sends. No client-side JavaScript framework is needed for this swap -- it is pure DOM manipulation. Inside an `<svg>` or a `<math>` the content comes in an element of that name, which the script takes off.

### Suspense Through a Layout

A page can hand a boundary to its layout, as children or in another prop. It streams like one that is written inside the layout (since 0.62; before, the layout waited for the content):

```tsx
import { Suspense } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'

function Layout(props: { children?: VNodeChild; sidebar?: VNodeChild }) {
  return (
    <main>
      <h1>Orders</h1>
      <section>{props.children}</section>
      <aside>{props.sidebar}</aside>
    </main>
  )
}

function Page() {
  return (
    <Layout sidebar={<p>Help</p>}>
      <Suspense fallback={<p>Loading orders...</p>}>
        <Orders />
      </Suspense>
    </Layout>
  )
}

async function Orders() {
  const orders = await loadOrders()
  return <p>{orders.length} orders</p>
}
```

- The heading, the fallback and the sidebar go out first, the orders follow.
- If the orders fail or take longer than `suspenseTimeoutMs`, the layout stays and shows the fallback.
- Content that waits for nothing is written in its place, without the fallback.
- A `redirect()` or `notFound()` in another prop of the layout, also behind the children, still decides the status of the page. If the layout is not sent, the content is not sent either.
- A `redirect()`, a `notFound()` or a `useHead()` that the content comes to after an `await` is too late for the status and for the first `<head>`. Put such a check in a loader or a guard, and the page's title outside of the boundary.

### Suspense in a Title, a Textarea or a Template

Some elements hold only text for the browser (`<title>`, `<textarea>`, `<iframe>`, `<noscript>`), and the content of a `<template>` is not part of the page. Nothing that arrives later could find its place in there. So the stream waits at a boundary in such an element and sends the element complete, as in `string` mode. If the content fails or takes longer than `suspenseTimeoutMs`, the fallback is sent instead.

### Styles in a Stream

With `@pyreon/styler`, the stream carries the styles of each part together with the part that uses them, as `<style data-pyreon-stream="…">`. For a boundary they come in front of its content, and the swap script moves them into the `<head>` before the content shows, so it keeps them until the code of its components has loaded. For the page itself they come before each wait of the server (an async component, a `lazy()` that is loading), so nothing stands there without them in the meantime. A large page goes out in batches while it renders, and the styles of a batch follow with the next of these points. Without JavaScript they apply where they are.

The server does not put them inside an element that cannot hold a `<style>`, such as `<select>` or `<svg>`. If it waits there, they come with the next wait behind that element.

`createHandler({ mode: 'stream' })` writes the styles that the page used up to its first flush straight into the `<head>`, at the place where a page in `string` mode has them. Your own stylesheet therefore wins or loses against a component's rule in the same way in both modes. If you call `renderToStream` yourself, all styles come in the body and move to the end of the `<head>`.

### Suspense Streaming Example

```tsx
import { renderToStream } from '@pyreon/runtime-server'
import { Suspense } from '@pyreon/core'

async function UserData() {
  const user = await fetchUser() // takes 500ms
  return <div class="user">{user.name}</div>
}

const stream = renderToStream(
  <div>
    <h1>Dashboard</h1>
    <Suspense fallback={<p>Loading user...</p>}>
      <UserData />
    </Suspense>
    <p>Footer content</p>
  </div>,
)
```

The stream produces chunks in this order:

1. `<div><h1>Dashboard</h1>` -- immediate
2. `<script>function __NS(s,t){...}</script>` -- swap helper (first Suspense)
3. `<!--$--><template id="pyreon-s-0"></template><p>Loading user...</p><!--/$-->` -- the fallback in its place
4. `<p>Footer content</p></div>` -- sibling content (not blocked!)
5. `<template id="pyreon-t-0"><div class="user">Alice</div></template>` -- resolved content
6. `<script>__NS("pyreon-s-0","pyreon-t-0")</script>` -- swap execution

The user sees "Dashboard", "Loading user...", and "Footer content" immediately. After 500ms, "Loading user..." is replaced with "Alice" -- all without a full-page JavaScript framework.

### Multiple Suspense Boundaries

Each Suspense boundary gets an incrementing ID. They resolve independently and in any order:

```tsx
const stream = renderToStream(
  <div>
    <Suspense fallback={<p>Loading A...</p>}>
      <SlowComponentA />
      {/* resolves in 200ms */}
    </Suspense>
    <Suspense fallback={<p>Loading B...</p>}>
      <SlowComponentB />
      {/* resolves in 100ms */}
    </Suspense>
  </div>,
)
```

- Places: `pyreon-s-0` and `pyreon-s-1`
- Templates: `pyreon-t-0` and `pyreon-t-1`
- The `__NS` swap script is emitted only once (before the first place)
- B may resolve before A -- each swap is independent

### Suspense in renderToString

When `Suspense` boundaries are encountered in `renderToString` (non-streaming), children are rendered synchronously through the Suspense component's normal resolution path. No placeholder/template/swap mechanism is used -- the result is a single complete HTML string.

### Context Inheritance in Suspense

Suspense boundary resolutions inherit the context stack from their parent scope. This means `useContext` calls inside async Suspense children see the correct per-request context values:

```tsx
const ThemeCtx = createContext('light')

function App() {
  provide(ThemeCtx, 'dark')
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <AsyncContent />
      {/* useContext(ThemeCtx) returns "dark" */}
    </Suspense>
  )
}
```

---

## Compile-to-String SSR Fast Path (`ssrTemplate`)

Everything above describes the general-purpose `h()`-tree walk — `renderToString`/`renderToStream` recursively call `renderNode` on every VNode. For an **eligible static-skeleton subtree** (the same eligibility class `@pyreon/compiler` uses for the client-side [`_tpl()` template-emission optimization](/docs/compiler#pass-3-template-emission) — a lowercase-DOM-element tree with no components), the compiler instead lowers the WHOLE server render of that subtree into ONE lean string-concatenation call, `_ssr(statics, ...holes)`, bypassing the per-node `renderNode` dispatch entirely:

```tsx
// Input
function Card(props) {
  return <div class="box"><span>{props.name}</span></div>
}

// Compiled output (ssrTemplate: true):
import { _ssr, _escSole } from '@pyreon/runtime-server'
function Card(props) {
  return _ssr(
    ['<div class="box"><span>', '</span></div>'],
    _escSole(props.name),
  )
}
```

`statics` is the array of literal HTML chunks (`statics.length === holes.length + 1`); each hole is PRE-STRINGIFIED by `_esc`/`_escSole`/`_ssrAttr` before `_ssr` ever sees it, so the concatenation itself does one type check per hole rather than a full `renderNode` dispatch. The whole family — `_esc` (a text-position value), `_escSole` (the same, for an element's SOLE child, which additionally elides the `<!--$-->…<!--/$-->` hydration-range markers the general path would add — see [Runtime-DOM's hydration adoption](/docs/runtime-dom#reactive-children-adopt-the-server-dom-they-dont-rebuild-it)), `_ssrAttr`/`_ssrAttrGen`/`_ssrAttrUrl` (a dynamic attribute fragment), `_ssrChildren`/`_ssrItem`/`_ssrForKeyed` (list rendering), `_ssrNode` (a nested VNode), `_ssrDeferred` (an element that is rendered where it is placed) — is engineered to be **byte-identical** to what the general `h()`-path renderer would have produced for the same input: `_esc` matches `renderNode`'s per-value output exactly, and `_ssrAttr` is `renderProp` called verbatim (the very same function the general element-attribute path uses), including its URL-injection guard, `cx()`/style-object normalization, and boolean/aria rules.

This is default-on in `@pyreon/vite-plugin` and requires no application code changes — you'll see the `_ssr*` imports if you read compiled server output or a server-side stack trace, but you never call them directly. A subtree that doesn't qualify (contains a component, a spread on a non-root element, etc.) falls back to the ordinary `h()` render path exactly as on the client, with identical output either way.

---

## runWithRequestContext

Run an async function with a fresh, isolated context stack and store registry. This is useful when you need to call Pyreon APIs (such as `useHead` or `preloadRoute`) outside of `renderToString` but still want per-request isolation.

### Basic Usage

```tsx
import { runWithRequestContext } from '@pyreon/runtime-server'

app.get('/page', async (req, res) => {
  const html = await runWithRequestContext(async () => {
    // The router is created at the URL it renders
    const router = createRouter({ routes, url: req.url })
    await preloadRoute(router, req.url)
    return renderToString(<App router={router} />)
  })
  res.end(html)
})
```

### Why Use runWithRequestContext?

`renderToString` already creates its own isolated context. However, there are cases where you need the isolation to begin before the render:

1. **Prefetching data** -- loader data must be prefetched in the same context that the render uses
2. **Setting up context providers** -- pushing context values before render
3. **Head management** -- collecting `<head>` tags across the render lifecycle

```tsx
import { createRouter, preloadRoute, RouterProvider } from '@pyreon/router'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { App } from './App'
import { routes } from './routes'

app.use(async (req, res) => {
  const html = await runWithRequestContext(async () => {
    const router = createRouter({ routes, url: req.url })

    // Guards, lazy components and loaders, in the same context as the render
    await preloadRoute(router, req.url)

    return renderToString(
      <RouterProvider router={router}>
        <App />
      </RouterProvider>,
    )
  })

  res.send(`<!DOCTYPE html><html><body>${html}</body></html>`)
})
```

### Concurrent Isolation

Two concurrent `runWithRequestContext` calls are fully isolated, even with async operations and delays:

```ts
const [r1, r2] = await Promise.all([
  runWithRequestContext(async () => {
    pushContext(new Map([[Ctx.id, 'ctx-A']]))
    await new Promise((r) => setTimeout(r, 100))
    return useContext(Ctx) // "ctx-A"
  }),
  runWithRequestContext(async () => {
    pushContext(new Map([[Ctx.id, 'ctx-B']]))
    await new Promise((r) => setTimeout(r, 50))
    return useContext(Ctx) // "ctx-B"
  }),
])
// r1 === "ctx-A", r2 === "ctx-B"
```

### Nesting with renderToString

You can nest `renderToString` inside `runWithRequestContext`. The render will use the outer context scope rather than creating a new one, since it is already running inside an `AsyncLocalStorage` context:

```tsx
const html = await runWithRequestContext(async () => {
  // Push context before render
  pushContext(new Map([[ThemeCtx.id, 'dark']]))

  // renderToString runs inside the existing context
  return renderToString(<App />)
})
```

---

## configureStoreIsolation

You do not need it. Every `renderToString` / `renderToStream` / `runWithRequestContext` call gets its own `@pyreon/store` registry automatically: the renderer publishes a per-request registry resolver on `globalThis`, and the store asks it on every access, so the order in which the two packages load does not matter. When the request ends, its stores are disposed. `@pyreon/storage` and `@pyreon/state-tree` are isolated the same way.

`configureStoreIsolation(setStoreRegistryProvider)` is kept for code that still calls it: it installs a provider that returns the same per-request registry, so it changes nothing. To scope stores to a context of your own, call `setStoreRegistryProvider` from `@pyreon/store` directly: the map your provider returns wins, and where it returns `undefined` the store falls back to the renderer's request registry, then to the process default. See [Store → A custom provider](/docs/store#a-custom-provider-setstoreregistryprovider).

---

## Attribute Handling

The SSR renderer handles HTML attributes with specific rules for safety and correctness.

### Skipped Attributes (Client-Only)

These attributes are never emitted in server-rendered HTML:

| Attribute                | Reason                                         |
| ------------------------ | ---------------------------------------------- |
| `key`                    | Used by the client-side diffing algorithm only |
| `ref`                    | DOM element reference, client-only             |
| `onXxx` (event handlers) | Event listeners are attached on the client     |

### Reactive Props (Signal Snapshots)

When a prop value is a function (a reactive getter), it is called synchronously to snapshot the current value:

```tsx
import { signal } from '@pyreon/reactivity'

const count = signal(42)

const html = await renderToString(<span data-count={count()} />)
// => '<span data-count="42"></span>'
```

The same applies to reactive children:

```tsx
const name = signal('world')
const html = await renderToString(<p>{name()}</p>)
// => '<p>world</p>'
```

### Class Normalization

The `class` attribute accepts three formats:

**String:**

```tsx
<div class="foo bar" />
// => '<div class="foo bar"></div>'
```

**Array (falsy values filtered):**

```tsx
<div class={['foo', null, 'bar', false, 'baz']} />
// => '<div class="foo bar baz"></div>'
```

**Object (truthy keys included):**

```tsx
<div class={{ active: true, hidden: false, bold: true }} />
// => '<div class="active bold"></div>'
```

An empty or non-matching class value results in no `class` attribute:

```tsx
<div class="" />
// => '<div></div>'
```

### Style Normalization

The `style` attribute accepts two formats:

**String:**

```tsx
<div style="color: red; font-size: 16px" />
// => '<div style="color: red; font-size: 16px"></div>'
```

**Object (camelCase keys converted to kebab-case):**

```tsx
<div style={{ color: 'red', fontSize: '16px' }} />
// => '<div style="color: red; font-size: 16px"></div>'
```

### Prop Name Conversion

A prop is written under the attribute's name in the standard, see [HTML & SVG Attribute Mapping](#html-svg-attribute-mapping):

```tsx
<label className="lbl" htmlFor="inp" />
// => '<label class="lbl" for="inp"></label>'

<td colSpan={2} />
// => '<td colspan="2"></td>'
```

### Boolean and Null Props

| Value       | Behavior                                            |
| ----------- | --------------------------------------------------- |
| `true`      | Rendered as bare attribute name: `<input disabled>` |
| `false`     | Attribute omitted                                   |
| `null`      | Attribute omitted                                   |
| `undefined` | Attribute omitted                                   |

On `aria-*`, `draggable`, `spellcheck`, `contenteditable`, `writingsuggestions` and SVG's `preserveAlpha` a boolean is a word: `aria-checked={true}` renders `aria-checked="true"`, `draggable={false}` renders `draggable="false"`. The client follows the same rule, see [`@pyreon/runtime-dom`](/docs/runtime-dom#true-and-false-as-words).

### URL Injection Protection

URL-bearing attributes (`href`, `src`, `action`, `formaction`, `poster`, `cite`, `data`, and SVG's `xlink:href`) are checked for `javascript:` and `vbscript:` URI schemes (after the URL parser's own control-character normalisation), and for `data:` schemes that aren't a safe image payload. If detected, the attribute is silently omitted to prevent XSS. The value is converted to a string once and the guard decides on that string, so an array or an object is judged by the text it becomes. This guard is the exact same logic the client `h()` path and the compiled-template path use (one shared module), so a URL blocked on one is blocked everywhere — an SSR page can never emit raw markup that the client would have refused to render:

```tsx
<a href="javascript:alert(1)" />
// => '<a></a>'  (href omitted)

<img src="data:text/html,<h1>hi</h1>" />
// => '<img />'  (src omitted -- data:text/html is never a safe image payload)

<img src="data:image/png;base64,iVBORw0KGgo=" />
// => '<img src="data:image/png;base64,iVBORw0KGgo=" />'  (raster data: URI on an
//     image-context src is allowed through -- this is what makes @pyreon/zero's
//     own <Image> blur/color placeholders work)
```

### Void Elements

HTML void elements are rendered as self-closing tags:

```tsx
<br />             // => '<br />'
<img src="/pic.png" />  // => '<img src="/pic.png" />'
<input type="text" />   // => '<input type="text" />'
```

The complete list of recognized void elements: `area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track`, `wbr`.

### HTML Escaping

All text content and attribute values are HTML-escaped. The following characters are replaced:

| Character | Replacement |
| --------- | ----------- |
| `&`       | `&amp;`     |
| `<`       | `&lt;`      |
| `>`       | `&gt;`      |
| `"`       | `&quot;`    |
| `'`       | `&#39;`     |

```tsx
<p>{'<script>alert("xss")</script>'}</p>
// => '<p>&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;</p>'
```

---

## SSR Patterns

For an app with routes, start with [`createHandler`](/docs/server#ssr-handler-createhandler) from `@pyreon/server`. It runs guards and loaders, answers redirects and unknown addresses, collects your head tags and fills in the page. The patterns below are for the times you want to put the page together yourself.

In all of them, `/client.js` stands for your built client script.

### Basic SSR with Web Standard Request/Response

Bun, Deno, Cloudflare Workers and Hono all take a function like this one:

```tsx
import { renderToString } from '@pyreon/runtime-server'
import { App } from './App'

export async function handler(_req: Request): Promise<Response> {
  const html = await renderToString(<App />)

  return new Response(
    `<!DOCTYPE html>
    <html lang="en">
      <head><meta charset="UTF-8" /><title>My App</title></head>
      <body>
        <div id="app">${html}</div>
        <script type="module" src="/client.js"></script>
      </body>
    </html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}
```

### SSR with Express

`express.static` hands out the files in `public`. Every other address gets the page:

```tsx
import express from 'express'
import { renderToString } from '@pyreon/runtime-server'
import { App } from './App'

const app = express()

app.use(express.static('public'))

app.use(async (_req, res) => {
  try {
    const html = await renderToString(<App />)

    res.send(`<!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>My App</title>
          <link rel="stylesheet" href="/styles.css" />
        </head>
        <body>
          <div id="app">${html}</div>
          <script type="module" src="/client.js"></script>
        </body>
      </html>`)
  } catch (err) {
    console.error('SSR error:', err)
    res.status(500).send('Internal Server Error')
  }
})

app.listen(3000, () => console.log('Server running at http://localhost:3000'))
```

### SSR with Hono

```tsx
import { Hono } from 'hono'
import { renderToString } from '@pyreon/runtime-server'
import { App } from './App'

const app = new Hono()

app.get('*', async (c) => {
  try {
    const html = await renderToString(<App />)

    return c.html(`<!DOCTYPE html>
      <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <title>My App</title>
        </head>
        <body>
          <div id="app">${html}</div>
          <script type="module" src="/client.js"></script>
        </body>
      </html>`)
  } catch (err) {
    console.error('SSR error:', err)
    return c.text('Internal Server Error', 500)
  }
})

export default app
```

Hono serves files too: see [the Hono server](/docs/vite-plugin#production-with-hono) for a complete one.

### SSR with Node.js HTTP

```tsx
import { createServer } from 'node:http'
import { renderToString } from '@pyreon/runtime-server'
import { App } from './App'

const server = createServer(async (_req, res) => {
  try {
    const html = await renderToString(<App />)

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!DOCTYPE html>
      <html lang="en">
        <head><meta charset="UTF-8" /><title>My App</title></head>
        <body><div id="app">${html}</div></body>
      </html>`)
  } catch (err) {
    console.error('SSR error:', err)
    res.writeHead(500)
    res.end('Internal Server Error')
  }
})

server.listen(3000)
```

### Streaming SSR with Document Shell

The browser gets the top of the page at once and can start loading your styles while the app still renders:

```tsx
import { renderToStream } from '@pyreon/runtime-server'
import { App } from './App'

const shellStart = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My App</title>
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <div id="app">`

const shellEnd = `</div>
    <script type="module" src="/client.js"></script>
  </body>
</html>`

// The app comes as bytes, so the HTML around it is encoded too.
const encoder = new TextEncoder()

export function handler(_req: Request): Response {
  const page = renderToStream(<App />).pipeThrough(
    new TransformStream({
      start: (controller) => controller.enqueue(encoder.encode(shellStart)),
      flush: (controller) => controller.enqueue(encoder.encode(shellEnd)),
    }),
  )

  return new Response(page, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
```

### SSR with Router Integration

Create the router for the address that was asked for, let `preloadRoute` get the route ready, then render. The loader data travels along with the page, so the browser does not load it a second time:

```tsx
import {
  createRouter,
  preloadRoute,
  RouterProvider,
  serializeLoaderData,
  stringifyLoaderDataForScript,
} from '@pyreon/router'
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { App } from './App'
import { routes } from './routes'

export async function handler(req: Request): Promise<Response> {
  const { pathname, search } = new URL(req.url)

  const { html, data } = await runWithRequestContext(async () => {
    const router = createRouter({ routes, url: pathname + search })

    // Run the route's guards, load its lazy components and run its loaders
    await preloadRoute(router, pathname + search, req)

    const html = await renderToString(
      <RouterProvider router={router}>
        <App />
      </RouterProvider>,
    )

    return { html, data: stringifyLoaderDataForScript(serializeLoaderData(router)) }
  })

  return new Response(
    `<!DOCTYPE html>
    <html lang="en">
      <head><meta charset="UTF-8" /><title>My App</title></head>
      <body>
        <div id="app">${html}</div>
        <script>window.__PYREON_LOADER_DATA__=${data}</script>
        <script type="module" src="/client.js"></script>
      </body>
    </html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}
```

[`startClient`](/docs/server#startclient-full-app-hydration) reads that data in the browser. Redirects, the 404 status and errors are yours to answer in a handler like this one; `createHandler` answers them for you.

### SSR with Head Management

`renderWithHead` renders the app and collects what your components pass to `useHead()`:

```tsx
import { applyDocumentAttrs, renderWithHead } from '@pyreon/head/ssr'
import { App } from './App'

const template = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <!--head-->
  </head>
  <body>
    <div id="app"><!--app--></div>
    <script type="module" src="/client.js"></script>
  </body>
</html>`

export async function handler(_req: Request): Promise<Response> {
  const { html, head, htmlAttrs, bodyAttrs } = await renderWithHead(<App />)

  // Attributes from useHead() go into the template's own <html> and <body> tags
  const page = applyDocumentAttrs(template, htmlAttrs, bodyAttrs)
    .replace('<!--head-->', () => head)
    .replace('<!--app-->', () => html)

  return new Response(page, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
```

---

## Error Handling During SSR

### Try/Catch Around Renders

Always wrap render calls in try/catch to handle errors from components, data fetching, or invalid VNode trees:

```tsx
app.use(async (_req, res) => {
  try {
    const html = await renderToString(<App />)
    res.status(200).end(wrapHtml(html))
  } catch (err) {
    console.error('SSR render error:', err)

    // Option 1: Return error page
    res.status(500).end(`<!DOCTYPE html>
      <html><body><h1>500 Server Error</h1></body></html>`)

    // Option 2: Fall back to client-side rendering
    // res.status(200).end(`<!DOCTYPE html>
    //   <html><body>
    //     <div id="app"></div>
    //     <script type="module" src="/client.js"></script>
    //   </body></html>`)
  }
})
```

### Reading the Stream as Text

To work with the HTML as strings, for example in a test, pipe the stream through a `TextDecoderStream`, or let a `Response` collect it:

```ts
const text = renderToStream(<App />).pipeThrough(new TextDecoderStream())
for await (const html of text) process.stdout.write(html)

const page = await new Response(renderToStream(<App />)).text()
```

Before 0.60 the chunks were strings, which `Response` accepts in Bun but not in Node. Code written for them can fail without an error: see [the upgrade note](/docs/upgrading-to-v1#rendertostream-yields-bytes).

### Stream Error Handling

`renderToStream` propagates errors through the stream's error channel. The `ReadableStream` will call `controller.error(err)` if any part of the render throws:

```tsx
const stream = renderToStream(<App />)

const reader = stream.getReader()
try {
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    // process chunk
  }
} catch (err) {
  console.error('Stream error:', err)
}
```

When using `new Response(stream)`, the connection will be aborted if an error occurs during streaming. Since partial HTML has already been sent, you cannot change the status code. Consider wrapping risky components in Suspense boundaries with error-safe fallbacks.

---

## Performance Optimization Tips

### 1. Use renderToStream for Large Pages

For pages with multiple async data sources, `renderToStream` with Suspense boundaries provides a significantly better Time to First Byte (TTFB) than `renderToString`:

```tsx
// Slower: waits for everything before sending any HTML
const html = await renderToString(<App />)

// Faster: starts sending HTML immediately
const stream = renderToStream(<App />)
```

### 2. Avoid Deep Component Nesting

Each component call requires a function invocation and potential `await`. Flatten deeply nested component trees where possible to reduce the render call stack depth.

### 3. Prefetch Data Before Render

Use `runWithRequestContext` to prefetch all necessary data before calling `renderToString`, rather than having each component independently fetch:

```tsx
const html = await runWithRequestContext(async () => {
  // One prefetch call, not N component-level fetches
  const router = createRouter({ routes, url: path })
  await preloadRoute(router, path)
  return renderToString(<App router={router} />)
})
```

### 4. Parallelize Array Children

The renderer already uses `Promise.all` for array children, meaning sibling async components render in parallel automatically. Structure your component tree to take advantage of this.

---

## Suspense Streaming Timeout

Each Suspense boundary in `renderToStream` waits `suspenseTimeoutMs` (default `30_000`). If async children do not resolve within that window, the fallback HTML remains in the output and the stream continues without the resolved content. This prevents a single slow data source from blocking the entire page indefinitely. Pass `Infinity` to disable the timeout; values `<= 0` or `NaN` fall back to the default.

A page with a part that timed out is not whole: ISR does not store it, and `prerender()` reports its path as an error instead of writing it.

The timeout is per-boundary -- other Suspense boundaries that resolve faster are unaffected.

`renderToStream(root, options?)` accepts:

| Option | Type | Description |
| --- | --- | --- |
| `suspenseTimeoutMs` | `number` | Per-boundary Suspense timeout in ms. Default `30_000`. |
| `signal` | `AbortSignal` | Abandons pending Suspense boundaries when aborted (pass the incoming `Request.signal` to stop waiting when the client disconnects). The async work itself is not killed; the stream just stops awaiting it. |
| `nonce` | `string` | CSP nonce stamped on every inline `<script>`/`<style>` the stream emits (the Suspense swap helper and calls, styler flushes). |
| `onFlowControl` | `(thrown: unknown) => void` | Called with each `redirect()` / `notFound()` a component threw that the stream contained (the component is left out, or a late Suspense boundary keeps its fallback). Once the response has started the stream cannot answer it with a status, so the host decides. `@pyreon/server` answers a `redirect()` with its 3xx before the headers and with a client-side redirect after. A throwing callback is logged and the stream goes on. |

```ts
const stream = renderToStream(<App />, {
  signal: request.signal,
  suspenseTimeoutMs: 10_000,
  nonce,
})
```

## XSS Protection in Suspense Templates

The Suspense swap mechanism (`<template>` + inline `<script>`) properly escapes all content in the template elements. This prevents XSS attacks where user-generated content inside a Suspense boundary could break out of the template and inject scripts.

All text content and attribute values within Suspense templates go through the same HTML escaping as regular SSR output (`&`, `<`, `>`, `"`, `'` replaced with their HTML entities).

## For List Key Markers

The HTML of a `<For>` carries the key of every item, so hydration finds the rows of the server by their keys and keeps their elements instead of building them again. A `.map()` whose rows have a `key` is written in the same way when its list can change (`{items().map(…)}`).

:::warning{title="Keys are in the HTML"}
Everybody who gets the page can read the keys. Use an id, and nothing private.
:::

When the rows render a single element each — the common case, such as a table or a list, whether the row is written as an element or as a component that renders one — the keys travel once, space-separated, on the closing marker:

```html
<!--pyreon-for-->
<li>apple</li>
<li>banana</li>
<li>cherry</li>
<!--/pyreon-for:apple banana cherry-->
```

A row of any other shape (a fragment, an accessor such as the `() => cond() ? <A/> : <B/>` component return, text, or an async component) can render a variable number of nodes, so from the first such row on, every row gets its own `<!--k:key-->` marker:

```html
<!--pyreon-for-->
<li>apple</li>
<!--k:banana--><span>ban</span><span>ana</span>
<!--k:cherry--><li>cherry</li>
<!--/pyreon-for:apple-->
```

Keys are URL-encoded (and `-` is escaped), so a user-supplied key can never close the comment or contain the space that separates the list. Hydration keeps every row whose key is in the browser's list, with its elements and what a visitor typed into them, also when the browser has the rows in another order, a new one, or one less. Rows that the server did not send are built, and those that the browser does not have are removed. It also still accepts the older format, with a marker before every row.

A `.map()` gets no markers, and its rows are built again in the browser, when one of its keys is neither a string nor a number, or a row has no key.

---

## Exports Summary

**Hand-written-code API:**

| Export                            | Type                                                           | Description                                           |
| --------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------- |
| `renderToString(root)`            | `(VNode \| null) => Promise<string>`                           | Render VNode tree to complete HTML string             |
| `renderToStream(root, options?)`  | `(VNode \| null, RenderToStreamOptions?) => ReadableStream<Uint8Array>` | Render VNode tree to progressive HTML stream          |
| `runWithRequestContext(fn)`       | `<T>(fn: () => Promise<T>) => Promise<T>`                      | Run function with isolated context and store registry |
| `configureStoreIsolation(setter)` | `(setter: (provider: () => Map<string, unknown> \| undefined) => void) => void` | Kept for existing callers; per-request store isolation is automatic |

**Compiler-facing API** (the `ssrTemplate` compile-to-string fast path — see [above](#compile-to-string-ssr-fast-path-ssrtemplate)), not meant for hand-written calls:

| Export                                          | Description                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| `_ssr`                                          | Concatenate static HTML chunks with pre-stringified holes into a `RawHtml` fragment |
| `_esc` / `_escSole`                             | Serialize ONE text-position hole value; `_escSole` additionally elides hydration-range markers for a sole-child hole |
| `_ssrAttr` / `_ssrAttrGen` / `_ssrAttrUrl`      | Serialize ONE dynamic attribute fragment (name-tag-aware / generic / URL-guarded variants) |
| `_ssrChildren` / `_ssrItem` / `_ssrForKeyed`    | List-rendering fast paths (a `.map()`/`<For>` row, and the keyed-`<For>` marker variant) |
| `_ssrMapKeyed` / `_ssrRows`                     | The same for a keyed `.map()`: as a template, and for the value of an accessor (a list whose rows all have a key is written as a `<For>`) |
| `_ssrNode`                                      | Render a nested VNode from within a fast-path hole                              |
| `_ssrDeferred`                                  | An element that is rendered where it is placed: it holds a component, or is the only child of one |
| `decodeKeyFromMarker`                           | Decode a `<For>` key back out of its SSR marker comment                         |

## HTML & SVG Attribute Mapping

The renderer writes every attribute under the name that the standard gives it, however the prop is spelled in JSX. A prop without a capital letter is written as it is, so names in the spelling of the standard (`srcset`, `stroke-width`) need nothing.

### HTML Attributes

HTML attributes have no dash between their words, so the camelCase spelling becomes lower case. The same goes for a name that is in no standard, on a custom element for example: `<my-upload acceptTypes="image/*" />` writes `accepttypes`, which is also what the browser makes of it.

```tsx
<img
  srcSet="/a.jpg 1x, /b.jpg 2x"
  fetchPriority="high"
  crossOrigin="anonymous"
/>
// => <img srcset="/a.jpg 1x, /b.jpg 2x" fetchpriority="high" crossorigin="anonymous" />
```

Four props have an attribute with another name: `className` is `class`, `htmlFor` is `for`, `acceptCharset` is `accept-charset` and `httpEquiv` is `http-equiv`. ARIA's property names work too: `ariaExpanded` is `aria-expanded`.

### SVG Attributes

SVG keeps the capital letters of some names, and browsers ignore any other spelling. `viewBox`, `preserveAspectRatio`, `gradientUnits`, `refX`, `stdDeviation` and the rest of the list in the HTML standard ("adjust SVG attributes") are written as they are:

```tsx
<svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet" />
// => <svg viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet"></svg>
```

SVG's presentation attributes are named like CSS properties, with dashes. Write them that way (`stroke-width`), as the JSX types do. The server also takes the camelCase spelling, except on a custom element, where `strokeWidth` is a name like any other:

```tsx
h('path', { strokeWidth: 2, strokeLinecap: 'round', textAnchor: 'middle' })
// => <path stroke-width="2" stroke-linecap="round" text-anchor="middle"></path>
```

### Data Attributes

Write a data attribute with its dashes: `<div data-test-id="val" />`.

### Single-Word SVG Attrs

Lowercase SVG attributes (`cx`, `cy`, `r`, `fill`, `stroke`) have no uppercase characters and pass through unchanged:

```tsx
<circle cx={12} cy={12} r={5} fill="red" stroke="blue" />
// => <circle cx="12" cy="12" r="5" fill="red" stroke="blue" />
```