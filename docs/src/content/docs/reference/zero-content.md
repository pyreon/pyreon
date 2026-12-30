---
title: "@pyreon/zero-content — API Reference"
description: "Compile-time .md/.mdx → Pyreon JSX, typed content collections, convention-scanned MDX components"
---

> **Generated** from `zero-content`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [zero-content](/docs/zero-content).

Pyreon Zero's content layer. Tight coupling to zero (no standalone use) — that integration is the value: markdown pages route through zero's fs-router, theme + dark mode flow through zero's theme system. Markdown is parsed via the unified+remark ecosystem (battle-tested by Astro/Next/Nuxt) and walked into Pyreon JSX (not `dangerouslySetInnerHTML` — full reactivity + tree-shaking preserved). Content collections give Astro-style typed queries via Standard Schema inference (use zod / valibot / arktype — the package itself ships no validator runtime): `getCollection('docs')` returns fully-typed entries. MDX components resolve via three tiers: built-ins (`<Callout>`, `<CodeGroup>`, `<CodeBlock>`) → convention-scanned `src/mdx/**/*.tsx` (PascalCase exports, drop a file and use it) → per-`.md` `import` statements (one-offs) → escape-hatch `defineComponents` wrappers for per-collection overrides.

## Multiplatform

**Tier:** Web-only — the browser package; the native story is stated below

markdown/MDX content pipeline and blog module for zero's web rendering: a Vite plugin, SSG/SSR pages and document head tags — nothing here has a native target

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Compile-time .md/.mdx → Pyreon JSX (no dangerouslySetInnerHTML — full reactivity + tree-shaking preserved)
- MDX support: JSX-in-markdown + top-of-file `import` statements hoisted to the compiled .tsx
- src/mdx/ convention scan — drop a PascalCase .tsx file, use the component in any .md by name (no wiring)
- Virtual module `virtual:zero-content/components` re-exports the scanned set + the built-ins
- Astro-style typed content collections via Standard Schema inference + emitted .pyreon/content-types.d.ts
- getCollection&lt;K&gt;(name) / getEntry&lt;K, S&gt;(...) / getEntries&lt;K&gt;(...) runtime queries with full type inference
- Standard Schema-compatible frontmatter validation — BYO validator (zod, valibot, arktype, typia; all work via duck-typing, no validator runtime in this package)
- Three-tier MDX component resolution: built-ins → src/mdx/ convention scan → per-.md imports → escape-hatch defineComponents
- Built-in components: Callout, CodeGroup, CodeBlock (more candidates — Playground, PackageBadge, Tabs — live in `docs/src/mdx/` and are author-side until promoted)
- Shiki syntax highlighting with shared instance + dual light/dark theme baked into one emit (no runtime cost)
- Custom markdown blocks: ::&#58;tip / ::&#58;warning / ::&#58;note / ::&#58;danger / ::&#58;info / ::&#58;code-group via remark-directive
- Build-time validation: frontmatter (zod) + component props (TS) + unknown component name (with "did you mean...?")
- HMR for src/mdx/ changes + content.config.ts edits — invalidates virtual modules, re-renders dependent .md pages without reload
- Built-in search — minisearch-backed `<Search>` component with Cmd+K + debounced query + SPA navigation + lazy index loading; a collection index over `searchChunkWarnBytes` (300 KiB) warns and over `searchChunkErrorBytes` (1 MiB) fails the build — both `content()` options
- Built-in layout components — `<Sidebar>` with groups + active highlighting, `<Toc>` with scroll-spy via IntersectionObserver
- Frontmatter JSON Schema + .vscode-settings emission — autocomplete + validation in any .md file via the YAML extension
- Inherits zero's perf stack — image/font auto-wire, script defer default, resource hints
- `@pyreon/zero-content/blog` — a production blog in five one-line routes: `blogCollection()` (frontmatter schema + publish dates), `defineBlog()` (paginated index, post, tag pages, `getStaticPaths`), queries (tags + counts, previous/next, related, reading time counted at build), SEO (Open Graph, `article:*`, Twitter, JSON-LD `BlogPosting`/`Blog`), restylable components; drafts and future-dated posts reach no surface
- Every compiled content module exports `wordCount` (prose + code) and `excerpt` (first paragraph), surfaced on `CollectionEntry` — reading time and teasers without walking the page in the browser
- `getCollection` reads one metadata chunk per collection (`virtual:zero-content/meta/<name>`: frontmatter, slug, headings, word count, excerpt — no bodies); an entry body loads only when `render()` is called
- Entries ship the collection schema's PARSED frontmatter — defaults applied, values typed as the schema outputs them (a `Date` stays a `Date`) — so runtime data matches the generated `CollectionSchemas` types

## Complete example

A full, end-to-end usage of the package:

```tsx
// vite.config.ts
import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import content from '@pyreon/zero-content/plugin'

export default { plugins: [pyreon(), zero(), content()] }

// content.config.ts — Standard Schema-compatible validators only; the
// package itself does NOT re-export zod. Bring your own (zod / valibot /
// arktype / typia). See @pyreon/validation for the curated adapters.
import { defineConfig, defineCollection } from '@pyreon/zero-content'
import { z } from 'zod'

export default defineConfig({
  collections: {
    docs: defineCollection({
      type: 'pages',
      path: 'src/content/docs',
      schema: z.object({
        title: z.string(),
        description: z.string(),
        sidebar: z.object({ order: z.number(), group: z.string() }).optional(),
      }),
    }),
  },
})

// User code anywhere — typed via Standard Schema inference
import { getCollection } from '@pyreon/zero-content'

const docs = await getCollection('docs')
//    ^? Array<{ slug: string; data: { title: string; description: string; ... }; render: () => Promise<ComponentFn> }>
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`defineConfig`](#defineconfig-function) | function | Top-level configuration helper. |
| [`defineCollection`](#definecollection-function) | function | Per-collection definition. |
| [`defineComponents`](#definecomponents-function) | function | Wrap a map of MDX components. |
| [`getCollection`](#getcollection-function) | function | Runtime query — returns every entry in a collection. |
| [`getEntry`](#getentry-function) | function | Sibling of `getCollection` for a SINGLE known slug instead of the whole collection — returns `undefined` (never throws)… |
| [`getEntries`](#getentries-function) | function | Batch sibling of `getEntry` — resolves multiple entries by slug in parallel. |
| [`Callout`](#callout-component) | component | Built-in callout box. |
| [`CodeGroup`](#codegroup-component) | component | Tabbed code blocks. |
| [`CodeBlock`](#codeblock-component) | component | Wrapper around a Shiki-rendered code block. |
| [`Example`](#example-component) | component | The Pyreon-native replacement for iframe-sandboxed `<Playground>`. |
| [`registerExamples`](#registerexamples-function) | function | Register the consumer's example files for `<Example file="./...">` lookups. |
| [`getOrCreateSharedSignal`](#getorcreatesharedsignal-function) | function | Module-level registry of `Signal<T>` instances keyed by string. |
| [`resolvePageLayout`](#resolvepagelayout-function) | function | Pick the layout for one content page from its `layout:` frontmatter field. |
| [`Details`](#details-component) | component | Thin wrapper around native `<details>`/`<summary>` for a collapsible disclosure section. |
| [`Tabs`](#tabs-component) | component | A generic tab strip with one active panel at a time — distinct from `<CodeGroup>` in that labels can be any string and… |
| [`PropTable`](#proptable-component) | component | Renders a Markdown-style props reference table from a STATIC, author-supplied row list — no runtime introspection, so… |
| [`APICard`](#apicard-component) | component | Renders a heading + signature + short description block for ONE API surface entry — the inline structural block authors… |
| [`CompatMatrix`](#compatmatrix-component) | component | Renders a feature × platform compatibility table — one status cell per intersection: ✓ supported, ✗ unsupported, 🚧… |
| [`PackageBadge`](#packagebadge-component) | component | A static panel showing a package name, optional version, and one or more per-package-manager install commands. |
| [`Mermaid`](#mermaid-component) | component | Renders a mermaid diagram source string as an SVG. |
| [`Math`](#math-component) | component | Renders a LaTeX expression via KaTeX. |
| [`Sidebar`](#sidebar-component) | component | Collection-driven navigation. |
| [`Breadcrumbs`](#breadcrumbs-component) | component | Renders a `Home › Section › Page` crumb trail derived from the current URL. |
| [`PrevNext`](#prevnext-component) | component | Renders "← Previous" / "Next →" links derived from a flattened entry list and the current path — `entries` is typically… |
| [`Toc`](#toc-component) | component | Page table-of-contents with scroll-spy: renders a flat list of headings (level 2–3 by default) and tracks which is… |
| [`Playground`](#playground-component) | component | DEPRECATED in favor of `<Example>` — flagged by the `pyreon/no-playground-in-docs` lint rule. |
| [`Search / useSearch`](#search-usesearch-hook) | hook | `useSearch` is the headless search state — build a custom search UI on top of it. |
| [`blogCollection / defineBlog (@pyreon/zero-content/blog)`](#blogcollection-defineblog-pyreonzero-contentblog-function) | function | A production blog on a content collection. |

## API

### `defineConfig` `function`

```ts
defineConfig<TSchemas>(config: Omit<ContentConfig, 'collections'> & { collections?: { [K in keyof TSchemas]: CollectionDefinition<TSchemas[K]> } }): ContentConfig & { collections: { [K in keyof TSchemas]: CollectionDefinition<TSchemas[K]> } }
```

Top-level configuration helper. Pass-through factory that preserves the literal type of `collections` so downstream type inference works. Lives in `content.config.ts` at the project root; the plugin auto-discovers it. `collections` may be omitted (a config that only sets `components` / `mdxDir` for markdown rendering); it then defaults to `{}`. A config that fails to load stops a build with a `[Pyreon] zero-content: Failed to load content config …` error carrying the original error's message and stack.

**Example**

```tsx
// content.config.ts — BYO validator (zod / valibot / arktype / typia)
import { defineConfig, defineCollection } from '@pyreon/zero-content'
import { z } from 'zod'

export default defineConfig({
  collections: {
    docs: defineCollection({
      type: 'pages',
      schema: z.object({ title: z.string() }),
    }),
  },
})
```

**Common mistakes**

- Importing `z` from `@pyreon/zero-content` — the package does NOT re-export zod. Bring your own validator (zod, valibot, arktype, typia all duck-type onto Standard Schema). See @pyreon/validation for curated adapters.
- Adding components in `vite.config.ts` instead of `content.config.ts`. The vite config is build orchestration; content components live in user space.
- Forgetting the `default export`. The plugin loads `content.config.ts` through Vite (imports resolve like the app: extensionless, index files, aliases) and reads the default export. A config that fails to load fails the build with the file and the cause.
- Putting collections under a path that doesn't exist. Default `path` is `src/content/<collection-name>`; either create that directory or override with `path:`.
- Using `/`, `\` or a control character in a collection name — the name becomes a file name (`search-index-<name>.json`). Any other string works (`docs-en`, `2024`), and it is the key `getCollection()` takes.

---

### `defineCollection` `function`

```ts
defineCollection<TSchema>({ type, path?, schema, components?, searchable?, publishDate?, unpublished?: 'runtime' | 'omit' }): CollectionDefinition<TSchema>
```

Per-collection definition. `type: 'pages'` marks renderable markdown pages, included in the search index by default (route them with your own catch-all route and `defineContentRoute`; no route is generated); `type: 'data'` is queryable via `getCollection`/`getEntry` and not searched by default. Schema is a zod schema — frontmatter is validated against it at build with file&#58;line errors on mismatch. `publishDate: '<field>'` makes a future-dated entry unpublished until that date (like `draft: true`); production builds never list unpublished entries in the search index, sitemap, RSS or llms.txt, and `unpublished: 'omit'` also leaves them out of the bundle entirely (not routable — the right choice for a static site; the default `'runtime'` keeps them bundled for preview mode). A static build decides at BUILD time, so a scheduled entry appears with the first build on or after its date; `PYREON_CONTENT_NOW` overrides the build's clock.

**Example**

```tsx
defineCollection({
  type: 'pages',
  path: 'src/content/docs',
  schema: z.object({
    title: z.string(),
    description: z.string(),
    sidebar: z.object({ order: z.number(), group: z.string() }).optional(),
  }),
})
```

**Common mistakes**

- Returning raw `z.object(...)` schemas without wrapping in `defineCollection`. The plugin needs the wrapper to know the collection name + type.
- Setting `type: "pages"` for a collection that should not be routed (e.g. blog posts queried via `getCollection` for an index page). Use `type: "data"`.
- Expecting a scheduled (`publishDate` in the future) entry on a static site to appear AT its date — it appears with the first build on or after that date; schedule or trigger a deploy
- Leaving `unpublished` at the default `'runtime'` on an SSG site — the draft/scheduled entry is still bundled (its text ships in a public JS chunk) and `getEntry` resolves it; use `'omit'`
- Schema mismatches that surface only at build time. Use `pyreon doctor --only content-audit` (PR 9) at edit time, or watch the dev server output during `bun run dev`.

---

### `defineComponents` `function`

```ts
defineComponents<T extends Record<string, ComponentFn>>(components: T): T & ComponentsRegistry
```

Wrap a map of MDX components. The brand symbol distinguishes user bundles from accidentally raw objects (which fail the build). Dev-mode validates each value is a function — catches `{ Playground: undefined }` typos. Compose with `mergeComponents`.

**Example**

```tsx
import { defineComponents } from '@pyreon/zero-content'
import { Playground, APIReference } from './components'

export default defineComponents({ Playground, APIReference })
```

**Common mistakes**

- Passing a raw `{...}` object to a `components:` field. The plugin refuses raw objects with a build error pointing at the call site.
- Mixing component imports inside `vite.config.ts`. Imports live in user-space files (content.config.ts or _-prefixed files under src/mdx/), never in build orchestration.

---

### `getCollection` `function`

```ts
getCollection<K extends keyof CollectionSchemas>(name: K, options?: { includeDrafts?: boolean; request?: Request; filter?: (entry) => boolean } | LoaderContext): Promise<CollectionEntry<CollectionSchemas[K]>[]>
```

Runtime query — returns every entry in a collection. `data` is the collection schema's PARSED output (defaults applied, values typed as the schema outputs them — a `Date` stays a `Date`), matching the generated `.pyreon/content-types.d.ts`. Entries come from the collection's metadata chunk (frontmatter, headings, `wordCount`, `excerpt` — no bodies); `render()` loads the entry's page component on demand, so a listing never pulls in bodies. Drafts (and future-dated entries) are left out in production; `includeDrafts` overrides, and a request in verified preview mode (`@pyreon/zero/preview`) includes them. In a loader, pass the loader's context itself (`getCollection('blog', ctx)`): preview is checked without reading `ctx.request`, so the page stays ISR-cached for public visitors.

**Example**

```tsx
import { getCollection } from '@pyreon/zero-content'

const posts = await getCollection('blog')
//    ^? Array<{ slug: string; data: { title: string; author: string; date: Date; ... }; render(); headings }>

for (const post of posts) {
  console.log(post.data.title, post.slug)
}
```

**Common mistakes**

- Calling `getCollection` in a component body without `await`. It returns a Promise. Wrap in an async setup function, use a loader, or await it during SSG render.
- Prefixing the collection to `entry.slug` twice — `slug` is collection-relative (`'hello'` for `src/content/blog/hello.md`), the same key `getEntry` takes
- Passing `{ request }` from a destructured loader parameter for preview (`({ request }) => getCollection('blog', { request })`) — it works, but reading `request` makes the page per-visitor (never ISR-cached). Pass the context itself: `(ctx) => getCollection('blog', ctx)`
- Passing a string that isn't a defined collection. TypeScript catches this once `.pyreon/content-types.d.ts` is generated; without it, you'd get a runtime error.

**See also:** `getEntry` · `getEntries`

---

### `getEntry` `function`

```ts
getEntry<K>(name: K, slug: string): Promise<CollectionEntry<CollectionSchemas[K]> | undefined>
```

Sibling of `getCollection` for a SINGLE known slug instead of the whole collection — returns `undefined` (never throws) when the collection name or the slug is not found. Slug match is EXACT (case-sensitive, no trailing-slash normalization).

**Example**

```tsx
const post = await getEntry('blog', 'my-first-post')
if (post) console.log(post.data.title)
```

**Common mistakes**

- Assuming a trailing-slash or case-insensitive match — the slug lookup is exact; normalize your slug before calling if the source can vary
- Not handling `undefined` — the function never throws on a miss, it resolves `undefined`

**See also:** `getCollection` · `getEntries`

---

### `getEntries` `function`

```ts
getEntries<K>(name: K, slugs: string[]): Promise<CollectionEntry<CollectionSchemas[K]>[]>
```

Batch sibling of `getEntry` — resolves multiple entries by slug in parallel. Missing slugs are SILENTLY FILTERED from the result (never throw, never produce a hole) — useful for "related content" widgets where a stale/renamed slug in the data should degrade gracefully rather than break the page.

**Example**

```tsx
const related = await getEntries('blog', ['post-a', 'post-b', 'post-c'])
// Length may be < 3 if any slug is missing — no error, no gap markers.
```

**Common mistakes**

- Assuming the result array preserves a 1:1 index correspondence with the input `slugs` — a missing slug is DROPPED, not represented as `null`, so the output can be shorter than the input

**See also:** `getEntry` · `getCollection`

---

### `Callout` `component`

```ts
<Callout type="tip"|"warning"|"note"|"danger"|"info" title? children?>
```

Built-in callout box. Emitted automatically by the `:::tip` / `:::warning` / `:::note` / `:::danger` / `:::info` container syntax in markdown. Each type carries a default icon + title; write another one in brackets or as `title`. Since 0.63 `:::caution` is a `warning` and `:::important` an `info` callout. A block with any other name shows its content, and the build names it. Body content renders through the full markdown pipeline (bold, links, code, lists all work inside).

**Example**

```tsx
// In markdown:
:::tip{title="Pro tip"}
Use **signals** for fine-grained reactivity. See [reactivity rules](/docs/reactivity).
:::

// In JSX (when used directly):
<Callout type="warning" title="Breaking change">…</Callout>
```

**Common mistakes**

- Forgetting the closing `:::` line — the rest of the markdown file becomes part of the callout silently.
- Using `:::tip` to highlight code — Shiki + dual themes already make code blocks visually distinct; callouts are for prose context (warnings, tips, side-notes).
- Putting a `:::code-group` inside a `:::tip` — directives don't nest reliably; refactor to sibling blocks.

---

### `CodeGroup` `component`

```ts
<CodeGroup labels={["npm","bun","pnpm"]} initial? children>
```

Tabbed code blocks. Emitted by the `:::code-group` container syntax — each child code fence carries `[label]` in its meta string. The active tab is a signal; SSR ships tab 0 visible, client-side hydration enables tab switching with zero per-mount cost (tabs are CSS class swaps, not VNode reconciliation).

**Example**

```tsx
// In markdown:
:::code-group
\`\`\`bash [npm]
npm install @pyreon/zero
\`\`\`
\`\`\`bash [bun]
bun add @pyreon/zero
\`\`\`
:::
```

**Common mistakes**

- Omitting the `[label]` on a code fence inside `:::code-group` — the unlabelled block is silently dropped from the group (consistent with the prototype, but easy to miss). Always label every fence.
- Mixing languages without labels — `:::code-group` is for the same task in different syntaxes (npm vs bun vs pnpm), not arbitrary unrelated code.
- Hand-writing `<CodeGroup>` JSX with mismatched labels-to-children count — write markdown instead so the codegroup plugin keeps them in sync.

---

### `CodeBlock` `component`

```ts
<CodeBlock lang? filename? dangerouslySetInnerHTML={{ __html }}>
```

Wrapper around a Shiki-rendered code block. Emitted automatically when highlighting is enabled — Shiki produces a full `<pre><code>` with per-token coloring + dual light/dark themes baked into one `<span>` tree, and CodeBlock wraps it for filename labels + copy buttons (future) without forcing the markdown pipeline to know about them. The `dangerouslySetInnerHTML` here is safe because Shiki output is build-time HTML, not user input — round-tripping it through the JSX emitter would throw away the precomputed coloring.

**Example**

```tsx
// Output from \`\`\`ts\nconst x = 1\n\`\`\` becomes:
<CodeBlock lang="ts" dangerouslySetInnerHTML={{ __html: "<pre class=\"shiki\">…</pre>" }} />

// Hand-using is rare; the pipeline emits it for you.
<CodeBlock lang="ts" filename="signal.ts" dangerouslySetInnerHTML={{ __html: shikiOutput }} />
```

**Common mistakes**

- Hand-emitting CodeBlock without Shiki-shaped HTML in `__html` — you lose dual-theme support; just write a code fence in markdown.
- Trying to read or mutate the rendered HTML at runtime — it's baked at build time. To customize coloring, swap themes via the plugin's `highlighter` option.
- Building a copy-to-clipboard button by parsing the `__html` — use the original code value before highlighting (PR 4 will expose the raw value alongside the rendered HTML).

---

### `Example` `component`

```ts
<Example file="./path/to/example" share?="key" shareInitial?={value} title?="…" class?="…">
```

The Pyreon-native replacement for iframe-sandboxed `<Playground>`. Loads a real `.tsx` file inline (NOT iframe) — no escape passes, no srcdoc string-blob, no SyntaxError when a string contains a backslash. Two `<Example>` calls with the same `share` key receive the SAME signal instance via a module-level registry, so a click in one example reactively updates the rendered output of another mounted example on the same page. Build-time-resolved via `import.meta.glob` registered at startup with `registerExamples()` — no runtime overhead beyond the dynamic `import()` of the resolved chunk.

**Example**

```tsx
// In markdown:
<Example file="./examples/counter" share="cnt" />
<Example file="./examples/readout" share="cnt" />

// examples/counter.tsx — a real Pyreon component file
import { signal, type Signal } from '@pyreon/reactivity'
export default function Counter(props: { shared?: Signal<number> }) {
  const count = props.shared ?? signal(0)
  return (
    <div>
      <button onClick={() => count.update(n => n + 1)}>+</button>
      <span>{count()}</span>
    </div>
  )
}

// entry-client.ts — one-time consumer-side registration
import { registerExamples } from '@pyreon/zero-content'
registerExamples(import.meta.glob('./examples/⁎⁎/⁎.tsx'))
```

**Common mistakes**

- Forgetting `registerExamples(import.meta.glob(...))` in `entry-client.ts` — the registry stays empty and every `<Example>` renders the "not found" error message. `import.meta.glob` is resolved at COMPILE TIME relative to the file it's called in, so the registration MUST live in the consumer's source tree (this package can't do it for you).
- Passing children to an example: `<Example file="./x">content</Example>` — children are dropped during JSON serialization of props. Render content inside the example file itself.
- Using `share="key"` with a value the receiving component can't consume — the example component must accept `{ shared?: Signal<T> }` and fall back to a local signal when undefined. Without that fallback, the example breaks when used WITHOUT `share`.

---

### `registerExamples` `function`

```ts
registerExamples(glob: Record<string, () => Promise<unknown>>): void
```

Register the consumer's example files for `<Example file="./...">` lookups. Call once at app boot from `entry-client.ts` (or equivalent), passing the result of `import.meta.glob('./examples/**/*.tsx')`. Idempotent: re-registering replaces the previous registry (useful for hot-reload scenarios).

**Example**

```tsx
// entry-client.ts
import { registerExamples } from '@pyreon/zero-content'
registerExamples(
  import.meta.glob('./examples/⁎⁎/⁎.tsx') as Record<
    string,
    () => Promise<unknown>
  >,
)
```

**Common mistakes**

- Calling `registerExamples` at module scope of a server-only file — the glob must be evaluated in the client bundle. Put it in `entry-client.ts`, not `entry-server.ts`.
- Passing the wrong glob shape (resolved path strings instead of loaders) — `import.meta.glob` returns `Record<path, lazy loader>`. Don't wrap it.
- Forgetting that the glob is COMPILE-TIME-RESOLVED relative to the file. If you `registerExamples(import.meta.glob('./x/**/*.tsx'))` in `src/foo/entry.ts`, the glob walks `src/foo/x/`, NOT `src/x/`.

---

### `getOrCreateSharedSignal` `function`

```ts
getOrCreateSharedSignal<T>(key: string, initial: T): Signal<T>
```

Module-level registry of `Signal<T>` instances keyed by string. First lookup for a key creates a signal with the supplied initial value; subsequent lookups return the SAME instance (ignoring `initial` after the first). Powers the `share="key"` prop on `<Example>` but can be used directly for cross-component shared state without a context. Companion `clearAllSharedSignals()` resets the whole registry (test-helper / page-nav use case).

**Example**

```tsx
import { getOrCreateSharedSignal } from '@pyreon/zero-content'

// Two components on the same page receive the SAME signal:
const a = getOrCreateSharedSignal<number>('cnt', 0)
const b = getOrCreateSharedSignal<number>('cnt', 99)
console.log(a === b) // true
console.log(a()) // 0 (initial from FIRST lookup; second arg ignored)
b.set(5)
console.log(a()) // 5
```

**Common mistakes**

- Disagreeing on `T` across two callers with the same key — both get the same runtime signal but mismatched compile-time types (author error, no runtime safeguard).
- Calling `clearAllSharedSignals()` in production (default-page-nav handler etc.) — signals are normally session-scoped; clearing wipes intentional app-wide state (theme/locale/...).
- Re-implementing the registry per-feature instead of reusing this — the registry is the canonical home for module-level shared signals across mount boundaries.

---

### `resolvePageLayout` `function`

```ts
resolvePageLayout(args: { frontmatter: Record<string, unknown>; registry: ContentLayoutRegistry; defaultLayout: ContentLayout }): { layout: ContentLayout; fellBack: boolean; missingName?: string }
```

Pick the layout for one content page from its `layout:` frontmatter field. Pure and runtime-agnostic: call it from the route that renders the page, with a `registry` you build (usually from `import.meta.glob('./layouts/*.tsx', { eager: true })`) and the route's default layout. No `layout` field (or an empty one) returns `defaultLayout`; a name missing from the registry also returns `defaultLayout`, with `fellBack: true` and the requested name in `missingName` so the route can warn. The plugin does not call it for you: per-page `layout:` only takes effect when the route does.

**Example**

```tsx
import { resolvePageLayout } from '@pyreon/zero-content'
import DocsLayout from './layouts/docs'
import LandingLayout from './layouts/landing'

const { layout: Layout, fellBack, missingName } = resolvePageLayout({
  frontmatter: page.frontmatter,          // e.g. { title: 'Home', layout: 'landing' }
  registry: { landing: LandingLayout },
  defaultLayout: DocsLayout,
})
if (fellBack) console.warn(`[content] unknown layout "${missingName}"`)

return <Layout>{page.content}</Layout>
```

**Common mistakes**

- Expecting `layout:` frontmatter to switch layouts on its own — nothing calls `resolvePageLayout` automatically; the rendering route must
- Ignoring `fellBack` — a typo in `layout:` silently renders the default layout unless the route reports `missingName`

---

### `Details` `component`

```ts
<Details summary?="…" open? class? children>
```

Thin wrapper around native `<details>`/`<summary>` for a collapsible disclosure section. `summary` renders the always-visible label; children render inside the collapsible body. Authored via the `:::details Label` block directive in markdown, or used directly in JSX.

**Example**

```tsx
// In markdown:
:::details Why?
The full explanation goes here.
:::

// In JSX:
<Details summary="Why?">The full explanation goes here.</Details>
```

**Common mistakes**

- Expecting JS-driven animation — it is the native `<details>` toggle, no transition by default

**See also:** `Callout`

---

### `Tabs` `component`

```ts
<Tabs labels={string[]} children? | items={{ label, content }[]} initial?=0 class?>
```

A generic tab strip with one active panel at a time — distinct from `<CodeGroup>` in that labels can be any string and panel content is arbitrary children, not just code. Used for "Install / Use / Configure"-style flows. Two mutually-exclusive shapes: the CHILDREN API (`labels` + parallel `children` array — simple to author from MDX) or the PROPS API (`items: Array<{ label, content }>` — for programmatic tabs from a config/data source).

**Example**

```tsx
<Tabs labels={['npm', 'bun']}>
  <CodeBlock lang="bash">npm install @pyreon/zero</CodeBlock>
  <CodeBlock lang="bash">bun add @pyreon/zero</CodeBlock>
</Tabs>

// Programmatic:
<Tabs items={[{ label: 'A', content: <div>a</div> }, { label: 'B', content: <div>b</div> }]} />
```

**Common mistakes**

- Passing BOTH `items` AND `labels`/`children` — they are mutually exclusive; `items` (when present) is authoritative
- A `labels` array longer than `children` — the extra labels render with `null` panel content rather than erroring

**See also:** `CodeGroup`

---

### `PropTable` `component`

```ts
<PropTable rows={PropRow[]} class?> — PropRow: { name, type, default?, required?, description? }
```

Renders a Markdown-style props reference table from a STATIC, author-supplied row list — no runtime introspection, so the table renders identically regardless of environment. Used in API documentation pages, typically paired with `<APICard>`.

**Example**

```tsx
<PropTable rows={[
  { name: 'children', type: 'VNodeChild', required: true, description: 'The button content.' },
  { name: 'onClick', type: '(e: MouseEvent) => void', description: 'Click handler.' },
  { name: 'disabled', type: 'boolean', default: 'false', description: 'Non-interactive when true.' },
]} />
```

**Common mistakes**

- Expecting it to introspect a real component's types — rows are hand-authored; keep them in sync with the actual prop interface manually

**See also:** `APICard`

---

### `APICard` `component`

```ts
<APICard name="…" signature?="…" summary?="…" stability?="stable"|"experimental"|"deprecated" since?="…" id?="…" children?>
```

Renders a heading + signature + short description block for ONE API surface entry — the inline structural block authors drop alongside a `<PropTable>` to lock a public API in docs. `id` derives from `name` by default (lowercase, non-alphanumeric → hyphen) for deep-linking; `stability` renders as a badge next to the name.

**Example**

```tsx
<APICard
  name="getCollection"
  signature="getCollection<K>(name: K, options?: GetCollectionOptions): Promise<Entry[]>"
  summary="Read all entries from a content collection."
>
  <PropTable rows={[/* … */]} />
</APICard>
```

**Common mistakes**

- Omitting `id` on two API cards that derive the SAME anchor slug from similarly-named `name`s — deep links collide; pass an explicit `id` to disambiguate

**See also:** `PropTable`

---

### `CompatMatrix` `component`

```ts
<CompatMatrix features={string[]} platforms={string[]} cells={Record<feature, Record<platform, CompatCellValue>>}>
```

Renders a feature × platform compatibility table — one status cell per intersection: ✓ supported, ✗ unsupported, 🚧 partial, ⏳ planned. `CompatCellValue` accepts `true`/`false`/`'partial'`/`'planned'`/any custom string (normalized for display); a missing key at `[feature][platform]` renders an empty cell. Used on adapter/runtime pages to surface what works where.

**Example**

```tsx
<CompatMatrix
  features={['SSR', 'SSG', 'ISR']}
  platforms={['Node', 'Bun', 'Cloudflare', 'Vercel']}
  cells={{
    SSR: { Node: true, Bun: true, Cloudflare: 'partial', Vercel: true },
    SSG: { Node: true, Bun: true, Cloudflare: true, Vercel: true },
    ISR: { Node: true, Bun: true, Cloudflare: 'planned', Vercel: true },
  }}
/>
```

**Common mistakes**

- Keying `cells` by `[platform][feature]` (swapped) — the lookup is `cells[feature][platform]`, matching the `features`/`platforms` argument order

---

### `PackageBadge` `component`

```ts
<PackageBadge name="…" version?="…" description?="…" managers?={Partial<Record<"bun"|"npm"|"pnpm"|"yarn"|"deno", string>>} hideInstall?>
```

A static panel showing a package name, optional version, and one or more per-package-manager install commands. No network calls, no runtime resolution — authors typically place it at the top of an integration/migration page. Omit a manager key to hide its row; defaults cover bun/npm/pnpm/yarn/deno with their conventional verbs (`add`/`install`).

**Example**

```tsx
<PackageBadge
  name="@pyreon/zero-content"
  version="0.2.0"
  managers={{ bun: 'add', npm: 'install' }}
/>
```

**Common mistakes**

- Expecting `version` to be resolved automatically from a registry — it is a plain string prop the author supplies

---

### `Mermaid` `component`

```ts
<Mermaid class? id?>{diagramSource}</Mermaid>
```

Renders a mermaid diagram source string as an SVG. `mermaid` is an OPTIONAL peer dependency — when it is absent (or on the server, before the client-side render completes) the component falls back to a `<pre>` block showing the raw source, so SSR / no-mermaid builds still surface the diagram content instead of a blank area. Authored via the `:::mermaid` block directive in markdown.

**Example**

```tsx
// In markdown:
:::mermaid
graph TD
  A --> B
:::

// In JSX:
<Mermaid>{`graph TD\n  A --> B`}</Mermaid>
```

**Common mistakes**

- Not installing the `mermaid` peer dependency and expecting a rendered diagram — without it, every `<Mermaid>` falls back to plain source text, and the browser console says in development what to install

**See also:** `Math`

---

### `Math` `component`

```ts
<Math inline? class?>{latexSource}</Math>
```

Renders a LaTeX expression via KaTeX. `katex` is an OPTIONAL peer dependency — when absent, falls back to a `<code>` element with the raw source so SSR / no-KaTeX builds still surface the formula text. `inline={true}` renders in `display: inline` mode (KaTeX `displayMode: false`); default is block/display mode. Authored via the `:::math` block directive in markdown.

**Example**

```tsx
// In markdown:
:::math
E = mc^2
:::

// In JSX, inline:
<Math inline>x^2 + y^2 = r^2</Math>
```

**Common mistakes**

- Not installing the `katex` peer dependency and expecting a rendered formula — without it, every `<Math>` falls back to a plain `<code>` element, and the browser console says in development what to install

**See also:** `Mermaid`

---

### `Sidebar` `component`

```ts
<Sidebar entries?={SidebarEntry[]} config?={SidebarConfig} currentPath={() => string}> — SidebarEntry: { title, url, group?, order?, badge? }
```

Collection-driven navigation. In the default (auto-grouping) mode, reads each entry's `group`/`order` (typically sourced from frontmatter `sidebar.group`/`sidebar.order`) to build a grouped tree — entries with no `group` fall under an empty-string bucket rendered before the named groups. In CONFIG-DRIVEN mode (`config` prop, takes precedence over `entries`), pinned groups with explicit order skip the auto-grouping pass entirely — useful when navigation structure should be decoupled from per-file frontmatter. Active-link highlighting is automatic and REACTIVE: pass `currentPath` as an accessor so router navigation flips the active item.

**Example**

```tsx
<Sidebar
  entries={[
    { title: 'Getting Started', url: '/docs/start', group: 'Guides', order: 0 },
    { title: 'API', url: '/docs/api', group: 'Reference', order: 0 },
  ]}
  currentPath={() => router.currentRoute().path}
/>
```

**Common mistakes**

- Passing `currentPath` as a called value (`currentPath={router.currentRoute().path}`) instead of an accessor — active-link highlighting then freezes at the value captured on first render
- Mixing `entries` and `config` expecting them to merge — `config` takes precedence outright and skips the frontmatter-derived auto-grouping entirely

**See also:** `Breadcrumbs` · `PrevNext`

---

### `Breadcrumbs` `component`

```ts
<Breadcrumbs currentPath={() => string} homeLabel?="Home" homeUrl?="/" entries?={SidebarEntry[]}>
```

Renders a `Home › Section › Page` crumb trail derived from the current URL. Two modes: AUTO (default, no `entries`) derives each segment's label by title-casing the URL path segment (`/docs/getting-started` → `Home › Docs › Getting Started`); LOOKUP (pass `entries` — typically the SAME array given to `<Sidebar>`) resolves each parent segment's title from the matching entry, falling back to auto title-casing for segments with no match. The final segment always renders as plain text (current page, not a link).

**Example**

```tsx
<Breadcrumbs currentPath={() => router.currentRoute().path} entries={sidebarEntries} />
```

**Common mistakes**

- Expecting every crumb to be clickable — the LAST segment (current page) is deliberately plain text, not a link

**See also:** `Sidebar` · `PrevNext`

---

### `PrevNext` `component`

```ts
<PrevNext entries={SidebarEntry[]} currentPath={() => string} labels?={{ previous?, next? }}>
```

Renders "← Previous" / "Next →" links derived from a flattened entry list and the current path — `entries` is typically the SAME array supplied to `<Sidebar>`, so prev/next order matches the sidebar's rendered order. Renders empty when the current page is not found in the list. The pure resolution logic is exported separately as `resolvePrevNext(entries, currentPath)` for testing or building a custom prev/next UI.

**Example**

```tsx
<PrevNext entries={sidebarEntries} currentPath={() => router.currentRoute().path} />
```

**Common mistakes**

- Passing an entries array in a DIFFERENT order than `<Sidebar>` — prev/next then disagrees with the sidebar's visual order, confusing readers

**See also:** `Sidebar` · `Breadcrumbs`

---

### `Toc` `component`

```ts
<Toc headings={Heading[]} class? minLevel?=2 maxLevel?=3 activeSlug?={() => string | null} smoothScroll?=true scrollOffset?=0>
```

Page table-of-contents with scroll-spy: renders a flat list of headings (level 2–3 by default) and tracks which is currently in view via `IntersectionObserver`, flipping `aria-current` + a `.pyreon-toc__link--active` class on the active link. SSR-safe — when `IntersectionObserver` is undefined (no window), the heading list still renders, just without active-tracking (the reactive active-id signal is client-only). `smoothScroll` (default true) makes a click smooth-scroll to the section and update the URL hash instead of a full jump, falling back to native jump when `scrollIntoView` isn't supported; `scrollOffset` compensates for a sticky header.

**Example**

```tsx
<Toc headings={page.headings} scrollOffset={64} />
```

**Common mistakes**

- Passing a hand-built headings array instead of the one the compiled markdown module exports — the compiler already extracts `headings` with the right slugs; a hand-rolled list can drift from the actual `id` attributes in the rendered page

---

### `Playground` `component`

```ts
<Playground title? html? css? js? tabs?=false height?=240 class?>
```

DEPRECATED in favor of `<Example>` — flagged by the `pyreon/no-playground-in-docs` lint rule. A minimal sandboxed code playground: renders a `<textarea>` next to a sandboxed `<iframe srcdoc>` that re-renders its body on input. Deliberately narrow scope — no CodeMirror, no Babel/esbuild runtime, just literal HTML/JS/CSS in a sandbox. `<Example>` (type-checked, refactor-safe, cross-mount signal sharing via `share`) structurally supersedes the value this component offered; for richer interactivity (syntax highlighting, autocomplete, multi-file demos) reach for `@pyreon/code` directly instead of either.

**Example**

```tsx
// Legacy usage — prefer <Example> for new docs:
<Playground title="Hello world" html={'<button id="b">Click</button>'} js={'b.onclick = () => alert("hi")'} />
```

**Common mistakes**

- Authoring NEW docs pages with `<Playground>` — use `<Example file="./examples/…">` instead; `no-playground-in-docs` lints against new usage
- Expecting type-checking or a shared signal store — those are `<Example>`-only capabilities this component never had

**See also:** `Example`

---

### `Search / useSearch` `hook`

```ts
useSearch(options?: UseSearchOptions) => UseSearchResult · <Search catalogUrl? debounceMs?=150 maxResults?=8 minQueryLength?=2 noResultsText? errorText?> — UseSearchResult: { open, query, results, status: 'idle'|'searching'|'ready'|'error', toggle, close }
```

`useSearch` is the headless search state — build a custom search UI on top of it. `<Search />` wraps it with default styling + keyboard shortcuts (⌘K-style open). Both load a MiniSearch index lazily via `loadSearchIndex` (a module-level cache per `catalogUrl` and `fetch`, reference-counted across mounts so it is not re-fetched per component instance; a failed load is not kept) and debounce the query (`debounceMs`, default 150ms) before searching. `status` exists specifically to avoid a "No results" flash: `'idle'` (query empty or below `minQueryLength`), `'searching'` (in flight), `'ready'` (a search COMPLETED for the current query — only then is an empty `results` a genuine "no matches"), `'error'` (the index could not be loaded; the next search or the next opening loads it again, and the cause is logged to the console). `<Search />` shows `noResultsText(query)` when nothing matches and `errorText(query)` on `'error'`. `minQueryLength` defaults to 2 (single letters hit too broad a result set on docs-sized corpora).

**Example**

```tsx
const search = useSearch({ maxResults: 5 })
search.query.set('signal')
<Show when={() => search.status() === 'ready' && search.results().length === 0}>
  <p>No results.</p>
</Show>
<Show when={() => search.status() === 'error'}>
  <p>Search could not load. Please try again.</p>
</Show>

// Or the ready-made overlay:
<Search />
```

**Common mistakes**

- Gating the empty state on `results().length === 0` alone — during the debounce/index-load window results are momentarily empty for a query that WILL match; gate on `status() === 'ready'` too, as shown above
- Showing "Searching…" for every status but `'ready'` — after a failed load the status is `'error'`, and a UI that does not handle it looks as if it still searched
- Keeping the promise of `loadSearchIndex()` in a variable of your own — a failed load stays failed there; call `loadSearchIndex()` again, it returns the cached index or loads a new one
- Building a search index yourself instead of calling `loadSearchIndex` — the module-level cache is what keeps the ~200 KB index from being fetched/parsed once per mounted search UI

---

### `blogCollection / defineBlog (@pyreon/zero-content/blog)` `function`

```ts
blogCollection(options?: { path?: string; unpublished?: 'omit' | 'runtime' }): CollectionDefinition · defineBlog(config: BlogConfig): Blog
```

A production blog on a content collection. `blogCollection()` is a `pages` collection with a dependency-free Standard Schema for post frontmatter (title, description, date, updated?, slug?, tags?, cover?, coverAlt?, author?, canonical?, draft? — unknown fields are a build error), `date` as the publish date, and `unpublished: 'omit'` by default. `defineBlog({ siteUrl, title, description, … })` returns the queries (`getPosts()` — published, newest first; `getPost`, `getTags` with counts), four route components (`IndexPage` for `/blog` and `/blog/page/[page]`, `PostPage`, `TagPage` for `/blog/tags/[tag]` and `/blog/tags/[tag]/page/[page]`, paginated like the index) and their `getStaticPaths` (`pagePaths`, `postPaths`, `tagPaths`, `tagPagePaths`). Listings read the collection's metadata chunk, so no listing loads a post body. Every listing, count, page count, previous/next and related list derives from the published posts only, and `PostPage` renders an unpublished entry only in development (with a Draft/Scheduled notice), whatever the `unpublished` mode bundled. Each page sets its head through `blogPostHead`/`blogListHead`: title, description, canonical, Open Graph + `article:*`, Twitter card, JSON-LD `BlogPosting` (post), `Blog` (index) or `CollectionPage` (tag). After every post `postEnd` renders a call-to-action box (`cta`, off unless given — turn it off when posts carry their own closing), share links (`share`, on), a feed link (`feed`, on with `feedPath`) and a newsletter form (`newsletter`, renders nothing while its action is empty). Components (`PostList`, `PostCard`, `PostHeader`, `PostMeta`, `TagList`, `Pagination`, `PostNav`, `RelatedPosts`, `PostEnd`, `CallToAction`, `ShareLinks`, `NewsletterForm`) are exported for custom pages, and `views: { index, tag, post }` replaces a page type's markup with the site's own component, which receives the computed page data (`BlogListView`: posts, page, page count, total, pager URLs, top tags, the tag; `BlogPostView`: post, body component, headings for a table of contents, previous/next, related, absolute URL, preview status) while the blog keeps the queries, not-found handling, head tags and static paths. The optional stylesheet `@pyreon/zero-content/blog.css` has one-class specificity and takes its colours from the host via `--pyreon-blog-*` variables. RSS stays in the content plugin's `seo.rss`.

**Example**

```tsx
// content.config.ts
import { defineConfig } from '@pyreon/zero-content'
import { blogCollection } from '@pyreon/zero-content/blog'
export default defineConfig({ collections: { blog: blogCollection() } })

// src/blog.ts
import 'virtual:zero-content/collections'
import { defineBlog } from '@pyreon/zero-content/blog'
export const blog = defineBlog({
  siteUrl: 'https://example.com',
  title: 'Example blog',
  description: 'Notes from the team.',
  feedPath: '/blog/rss.xml',
})

// src/routes/blog/index.tsx          export default blog.IndexPage
// src/routes/blog/page/[page].tsx    export const getStaticPaths = blog.pagePaths; export default blog.IndexPage
// src/routes/blog/[slug].tsx         export const getStaticPaths = blog.postPaths; export default blog.PostPage
// src/routes/blog/tags/[tag]/index.tsx        export const getStaticPaths = blog.tagPaths;     export default blog.TagPage
// src/routes/blog/tags/[tag]/page/[page].tsx  export const getStaticPaths = blog.tagPagePaths; export default blog.TagPage
```

**Common mistakes**

- Forgetting `import 'virtual:zero-content/collections'` in the file that calls `defineBlog` — the SSG render and `getStaticPaths` read the collection registry it populates; without it `getPosts()` throws `No content collection registry available`
- Expecting `/blog/page/1` to exist — page 1 is `/blog`; `pagePaths` lists pages 2..n and the index route treats `1` as not found (no duplicate URL)
- A frontmatter `slug` that differs from the file name — the URL comes from the file; `postPaths` fails the build naming both
- Importing `@pyreon/zero-content/blog.css` AFTER the site stylesheet — it has one-class specificity, so it must come first for the site's class rules to win
- Treating `entry.data.date` as a string — the schema outputs `BlogPostData` (dates as `Date`, `tags`/`author` as lists, `draft` boolean) and that parsed output is what ships

**See also:** `defineCollection` · `getCollection`

---
