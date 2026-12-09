/**
 * The rules an assistant needs to write correct Pyreon, ordered by how often
 * assistants get them wrong (React habits first). Every scaffolded instruction
 * file and the MCP server's `instructions` are rendered from these lists, so
 * a correction made here reaches every surface at once.
 *
 * `example` is correct code and `wrong` is the mistake it replaces. Both are
 * checked by `src/tests/snippets.test.ts`: every example must parse and pass the
 * MCP `validate` detectors clean, and every `wrong` snippet must trip the
 * detector it names — so a rule cannot teach code the framework's own
 * checker rejects, and a "wrong" example cannot be one the checker misses.
 */

export interface GuidanceRule {
  /** One markdown paragraph: the rule and the reason. */
  readonly text: string
  /**
   * The rule in one clause for the MCP server's `instructions`, which every
   * session pays for. Omit for rules that only belong in the project files.
   */
  readonly short?: string
  /** Correct TSX. Must parse and pass `detectPyreonPatterns` + `detectReactPatterns` clean. */
  readonly example?: string
  /** The mistake `example` replaces, shown commented out. */
  readonly wrong?: {
    readonly code: string
    /** The `validate` detector code that must flag `code`. */
    readonly detector: string
  }
}

/** Rules that hold in every Pyreon project: web, native, SPA or SSR. */
export const CORE_RULES: readonly GuidanceRule[] = [
  {
    text: 'There are no React hooks. State is `signal()`, derived values are `computed()`, side effects are `effect()` (or `onMount(() => { …; return cleanup })` for DOM work). `useState`, `useEffect`, `useMemo`, `useCallback` and `useRef` do not exist.',
    short: 'no React hooks: signal() / computed() / effect()',
  },
  {
    text: 'Read a signal by calling it, `count()`. Write it with `count.set(v)` or `count.update((n) => n + 1)`. `count(5)` is a read that ignores its argument, not a write.',
    short: 'write with sig.set(v) or sig.update(fn); sig(v) only reads',
    example: `import { signal } from '@pyreon/reactivity'

const count = signal(0)
count.set(5)
count.update((n) => n + 1)`,
    wrong: {
      code: `import { signal } from '@pyreon/reactivity'

const count = signal(0)
count(5)`,
      detector: 'signal-write-as-call',
    },
  },
  {
    text: '**Components run once.** The body is setup code, not a render function; nothing re-runs it. A value is live only where it is read inside JSX, `computed()`, `effect()` or an accessor `() => …`. So an early `if (loading()) return …` is evaluated once and pins the component to that branch: use `<Show>` or return an accessor.',
    short:
      'components run once, so an early `if (x()) return …` never re-evaluates: use <Show when={() => x()}> or return an accessor',
    example: `import { Show } from '@pyreon/core'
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
}`,
    wrong: {
      code: `import { signal } from '@pyreon/reactivity'

export function Profile() {
  const loading = signal(true)
  if (loading()) return <p>Loading…</p>

  return <h1>Profile</h1>
}`,
      detector: 'static-early-return-conditional',
    },
  },
  {
    text: 'Never destructure props: `const { name } = props` (or a destructured parameter) captures the value once. Read `props.name` where you use it. To split or default props use `splitProps` / `mergeProps` from `@pyreon/core`; `<Comp {...rest}>` keeps reactivity, but a hand-made copy (`{ ...props }`, `Object.assign`) does not.',
    short: 'never destructure props: read props.x (or use splitProps)',
    example: `export function Greeting(props: { name: string }) {
  return <p>Hello {props.name}</p>
}`,
    wrong: {
      code: `export function Greeting({ name }: { name: string }) {
  return <p>Hello {name}</p>
}`,
      detector: 'props-destructured',
    },
  },
  {
    text: 'A reactive condition needs an accessor: `<Show when={() => open()}>`. Lists use `<For>` with a `by` key function (not `key`), and the child of `<For>` is a render function — the one place children are a function.',
    short: '<For each={items()} by={(i) => i.id}>{(i) => …}</For>, never key',
    example: `import { For } from '@pyreon/core'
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
}`,
    wrong: {
      code: `import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

export function TodoList() {
  const todos = signal([{ id: 1, title: 'Ship it' }])

  return (
    <ul>
      <For
        each={todos()}
        key={(t) => t.id}
      >
        {(t) => <li>{t.title}</li>}
      </For>
    </ul>
  )
}`,
      detector: 'for-with-key',
    },
  },
  {
    text: 'Context: `useContext` of a `createContext(defaultValue)` context returns the value itself; for a value that changes (theme, locale, user) use `createReactiveContext(defaultValue)`, whose `useContext` returns an accessor `() => T`.',
  },
  {
    text: 'Plain Mode: a file that imports from `@pyreon/core/plain` writes state as ordinary variables — `let count = state(0)`, `count++`, `count = 0`, `{count}` in JSX, `derived(count * 2)` — and the compiler turns them into signals. Inside such a file never call `count()` or `count.set()`; in every other file the rules above apply.',
  },
]

/** Rules specific to a Pyreon Zero web app (file routing, loaders, SSR, HMR). */
export const WEB_APP_RULES: readonly GuidanceRule[] = [
  {
    text: 'JSX uses DOM names: `class` (not `className`), `for` (not `htmlFor`), and `onInput` for per-keystroke updates (`onChange` fires on commit).',
    short: 'class / for, not className / htmlFor',
  },
  {
    text: 'Load route data in the route\'s `loader` export, not with `fetch` in `onMount`: the loader runs on the server for SSR and before a client navigation commits, while `onMount` runs only in the browser after an empty first paint. `useLoaderData()` returns an **accessor**: read `data().post`, inside JSX or an effect.',
    example: `import { type LoaderData, notFound, useLoaderData } from '@pyreon/router'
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
}`,
  },
  {
    text: 'A missing record is `throw notFound()` (from `@pyreon/router`): it renders the nearest `_404.tsx` with HTTP 404. `throw new Error(…)` is reported as a server error instead.',
  },
  {
    text: 'Use `useEventListener` / `useClickOutside` from `@pyreon/hooks` instead of `addEventListener`: the hook removes the listener when the component unmounts.',
  },
  {
    text: 'Hot reload keeps the value of module-level `signal()`s only. State created inside a component resets when its module is edited.',
  },
]

/**
 * The MCP tools the guidance tells an assistant to use, in the order it lists
 * them. `@pyreon/mcp`'s tests assert every name here is a registered tool, so
 * the guidance cannot point at a tool that does not exist.
 */
export const GUIDED_TOOLS: ReadonlyArray<{ readonly name: string; readonly use: string }> = [
  { name: 'validate', use: 'run it on every component you write or change, before you finish; it catches the mistakes above' },
  { name: 'get_api', use: 'the real signature, an example and the common mistakes of any `@pyreon/*` export; look it up instead of guessing' },
  { name: 'explain_reactivity', use: 'which expressions in a snippet are live and which are read once' },
  { name: 'diagnose', use: 'a runtime error or stack trace, explained with its fix' },
  { name: 'migrate_react', use: 'convert React code instead of translating it by hand' },
  { name: 'get_pattern', use: 'how-to recipes (data fetching, forms, keyed lists, …)' },
  { name: 'mcp_overview', use: 'every tool and when to use it' },
]
