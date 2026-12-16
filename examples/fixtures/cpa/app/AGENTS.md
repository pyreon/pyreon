# AGENTS.md

This is a Pyreon Zero project: a signal-based, full-stack framework. It is not React — follow the rules below rather than React habits. Codex, Cursor, Copilot, Gemini, Aider and other agents read this file.

## Pyreon is not React

1. There are no React hooks. State is `signal()`, derived values are `computed()`, side effects are `effect()` (or `onMount(() => { …; return cleanup })` for DOM work). `useState`, `useEffect`, `useMemo`, `useCallback` and `useRef` do not exist.

2. Read a signal by calling it, `count()`. Write it with `count.set(v)` or `count.update((n) => n + 1)`. `count(5)` is a read that ignores its argument, not a write.

   ```tsx
   // ✗ count(5)
   import { signal } from '@pyreon/reactivity'

   const count = signal(0)
   count.set(5)
   count.update((n) => n + 1)
   ```

3. **Components run once.** The body is setup code, not a render function; nothing re-runs it. A value is live only where it is read inside JSX, `computed()`, `effect()` or an accessor `() => …`. So an early `if (loading()) return …` is evaluated once and pins the component to that branch: use `<Show>` or return an accessor.

   ```tsx
   // ✗ if (loading()) return <p>Loading…</p>
   import { Show } from '@pyreon/core'
   import { signal } from '@pyreon/reactivity'

   export function Profile() {
     const loading = signal(true)

     return (
       <Show
         when={() => !loading()}
         fallback={<p>Loading…</p>}
       >
         <h1>Profile</h1>
       </Show>
     )
   }
   ```

4. Never destructure props: `const { name } = props` (or a destructured parameter) captures the value once. Read `props.name` where you use it. To split or default props use `splitProps` / `mergeProps` from `@pyreon/core`; `<Comp {...rest}>` keeps reactivity, but a hand-made copy (`{ ...props }`, `Object.assign`) does not.

   ```tsx
   // ✗ export function Greeting({ name }: { name: string }) {
   export function Greeting(props: { name: string }) {
     return <p>Hello {props.name}</p>
   }
   ```

5. Reading a signal into a local captures it once: after `const v = count()`, `{v}` never updates. Read `count()` where the value is used.

   ```tsx
   // ✗ const v = count()
   import { signal } from '@pyreon/reactivity'

   export function Counter() {
     const count = signal(0)

     return <p>{count()}</p>
   }
   ```

6. A reactive condition needs an accessor: `<Show when={() => open()}>`. Lists use `<For>` with a `by` key function (not `key`), and the child of `<For>` is a render function — the one place children are a function.

   ```tsx
   // ✗ key={(t) => t.id}
   import { For } from '@pyreon/core'
   import { signal } from '@pyreon/reactivity'

   export function TodoList() {
     const todos = signal([{ id: 1, title: 'Ship it' }])

     return (
       <ul>
         <For
           each={todos()}
           by={(t) => t.id}
         >
           {(t) => <li>{t.title}</li>}
         </For>
       </ul>
     )
   }
   ```

7. Context: a provider component calls `provide(Ctx, value)` in its setup, before it returns its children; there is no `<Ctx.Provider>`. `useContext` of a `createContext(defaultValue)` context returns the value itself; for a value that changes (theme, locale, user) use `createReactiveContext(defaultValue)`, provide an accessor, and `useContext` returns `() => T`.

8. Plain Mode: a file that imports from `@pyreon/core/plain` writes state as ordinary variables — `let count = state(0)`, `count++`, `count = 0`, `{count}` in JSX, `derived(count * 2)` — and the compiler turns them into signals. Inside such a file never call `count()` or `count.set()`; in every other file the rules above apply.

## Routes and data

- `src/routes/index.tsx` → `/`, `about.tsx` → `/about`, `[id].tsx` → `/:id`, `_layout.tsx` wraps its folder, `(group)/` adds no URL segment, `_404.tsx` is the not-found page.
- A route file exports `default` (the component) and optionally `loader`, `guard`, `middleware`, `meta` and `renderMode`.

1. JSX uses DOM names: `class` (not `className`), `for` (not `htmlFor`), and `onInput` for per-keystroke updates (`onChange` fires on commit).

2. Load route data in the route's `loader` export, not with `fetch` in `onMount`: the loader runs on the server for SSR and before a client navigation commits, while `onMount` runs only in the browser after an empty first paint. `useLoaderData()` returns an **accessor**: read `data().post`, inside JSX or an effect.

   ```tsx
   import { type LoaderData, notFound, useLoaderData } from '@pyreon/router'
   import type { LoaderContext } from '@pyreon/zero'

   const POSTS: Record<string, { title: string }> = { '1': { title: 'Hello' } }

   export async function loader(ctx: LoaderContext) {
     const post = POSTS[ctx.params.id ?? '']
     if (!post) throw notFound()

     return { post }
   }

   export default function Post() {
     const data = useLoaderData<LoaderData<typeof loader>>()

     return <h1>{data().post.title}</h1>
   }
   ```

3. A missing record is `throw notFound()` (from `@pyreon/router`): it renders the nearest `_404.tsx` with HTTP 404. `throw new Error(…)` is reported as a server error instead.

4. Import `island` from `@pyreon/server/client` in code that reaches the browser. The `@pyreon/server` barrel pulls server-only code into the client bundle.

   ```tsx
   // ✗ import { island } from '@pyreon/server'
   import { island } from '@pyreon/server/client'
   ```

5. Hot reload keeps the value of every top-level `const` / `let` declared with `signal(…)` (typed or not, several per statement; Plain Mode `let x = state(…)` too), in components (`.tsx`, `.jsx`, `.pyreon`) and in your app's `.ts` / `.js` modules, such as stores, that import `signal` from a Pyreon package. These reset when their module is edited: a signal inside an object (`const cart = { items: signal([]) }`; declare `const cartItems = signal([])` at the top level to keep it), state created inside a component or function, and signals in tests, config files and dependencies.

## Check your work with the Pyreon MCP server

`.mcp.json` starts `@pyreon/mcp`. Use its tools instead of guessing:

- `validate` — run it on every component you write or change, before you finish; it catches most of the mistakes above.
- `get_api` — the real signature, an example and the common mistakes of any `@pyreon/*` export; look it up instead of guessing.
- `explain_reactivity` — which expressions in a snippet are live and which are read once.
- `diagnose` — a runtime error or stack trace, explained with its fix.
- `migrate_react` — convert React code instead of translating it by hand.
- `get_pattern` — how-to recipes (data fetching, forms, keyed lists, …).
- `mcp_overview` — every tool and when to use it.

## Commands

- `bun run dev` — dev server with hot reload
- `bun run build` / `bun run preview` — production build, and serving it
- `bun run doctor` — project-wide check for React patterns, Pyreon misuse and config problems
