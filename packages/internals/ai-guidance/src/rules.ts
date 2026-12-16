/**
 * The rules an assistant needs to write correct Pyreon, ordered by how often
 * assistants get them wrong (React habits first). Every scaffolded instruction
 * file and the MCP server's `instructions` are rendered from these lists, so
 * a correction made here reaches every surface at once.
 *
 * `example` is correct code and `wrong` is the mistake it replaces. Both are
 * checked by `src/tests/snippets.test.ts`: every example must parse and pass the
 * MCP `validate` detectors clean, and every `wrong` snippet must trip the
 * detector it names — or, where no detector catches it yet, be marked
 * `detector: null`, which the test pins as an open gap (it fails the day a
 * detector starts catching it, so the mark is updated with the real code).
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
  /** The mistake `example` replaces. */
  readonly wrong?: {
    /** A complete snippet the detectors run on. */
    readonly code: string
    /** The line(s) of `code` that differ, shown commented out above the example. */
    readonly shown: string
    /** The `validate` detector code that flags `code`, or `null` when none does yet. */
    readonly detector: string | null
  }
  /** Render only when the project installs this package (the rule imports from it). */
  readonly requires?: string
  /**
   * `false`: leave the rule out of a `--compat` project, where it is untrue
   * (compat mode renames `className` itself, and skips the HMR rewrite).
   */
  readonly compat?: false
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
      shown: 'count(5)',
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
      shown: 'if (loading()) return <p>Loading…</p>',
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
      shown: 'export function Greeting({ name }: { name: string }) {',
      detector: 'props-destructured',
    },
  },
  {
    text: 'Reading a signal into a local captures it once: after `const v = count()`, `{v}` never updates. Read `count()` where the value is used.',
    example: `import { signal } from '@pyreon/reactivity'

export function Counter() {
  const count = signal(0)

  return <p>{count()}</p>
}`,
    wrong: {
      code: `import { signal } from '@pyreon/reactivity'

export function Counter() {
  const count = signal(0)
  const v = count()

  return <p>{v}</p>
}`,
      shown: 'const v = count()',
      // Not caught by `validate` yet — the open gap this rule covers by prose.
      detector: null,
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
      shown: 'key={(t) => t.id}',
      detector: 'for-with-key',
    },
  },
  {
    text: 'Context: a provider component calls `provide(Ctx, value)` in its setup, before it returns its children; there is no `<Ctx.Provider>`. `useContext` of a `createContext(defaultValue)` context returns the value itself; for a value that changes (theme, locale, user) use `createReactiveContext(defaultValue)`, provide an accessor, and `useContext` returns `() => T`.',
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
    compat: false,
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
    text: 'Import `island` from `@pyreon/server/client` in code that reaches the browser. The `@pyreon/server` barrel pulls server-only code into the client bundle.',
    example: `import { island } from '@pyreon/server/client'`,
    wrong: {
      code: `import { island } from '@pyreon/server'`,
      shown: `import { island } from '@pyreon/server'`,
      // Not caught by `validate` yet.
      detector: null,
    },
  },
  {
    text: 'Use `useEventListener` / `useClickOutside` from `@pyreon/hooks` instead of `addEventListener`: the hook removes the listener when the component unmounts.',
    requires: '@pyreon/hooks',
    // In a compat project `useEffect` + `addEventListener` is the framework's own idiom.
    compat: false,
  },
  {
    text: 'Hot reload keeps the value of every top-level `const` / `let` declared with `signal(…)` (typed or not, several per statement; Plain Mode `let x = state(…)` too), in components (`.tsx`, `.jsx`, `.pyreon`) and in your app\'s `.ts` / `.js` modules, such as stores, that import `signal` from a Pyreon package. These reset when their module is edited: a signal inside an object (`const cart = { items: signal([]) }`; declare `const cartItems = signal([])` at the top level to keep it), state created inside a component or function, and signals in tests, config files and dependencies.',
    compat: false,
  },
]

/**
 * The MCP tools the guidance tells an assistant to use, in the order it lists
 * them. `@pyreon/mcp`'s tests assert every name here is a registered tool, so
 * the guidance cannot point at a tool that does not exist.
 */
export const GUIDED_TOOLS: ReadonlyArray<{ readonly name: string; readonly use: string }> = [
  { name: 'validate', use: 'run it on every component you write or change, before you finish; it catches most of the mistakes above' },
  { name: 'get_api', use: 'the real signature, an example and the common mistakes of any `@pyreon/*` export; look it up instead of guessing' },
  { name: 'explain_reactivity', use: 'which expressions in a snippet are live and which are read once' },
  { name: 'diagnose', use: 'a runtime error or stack trace, explained with its fix' },
  { name: 'migrate_react', use: 'convert React code instead of translating it by hand' },
  { name: 'get_pattern', use: 'how-to recipes (data fetching, forms, keyed lists, …)' },
  { name: 'mcp_overview', use: 'every tool and when to use it' },
]
