---
title: PMTC Supported TypeScript Surface
---

The Pyreon Multi-Target Compiler (PMTC) intercepts JSX + TypeScript source in your `.tsx` files and emits Swift (SwiftUI) and Kotlin (Compose). It does **not** compile arbitrary TypeScript — Phase 0 deliberately ships a focused subset that covers the seven canonical patterns the TodoMVC + native-counter examples exercise. This page enumerates exactly what works, what silently drops, what fires a warning, and what's planned.

If you hit a shape this page doesn't list, treat it as undefined behavior — file an issue with the source snippet so the matrix can grow.

## The accepted-shape catalogue

### ✅ Type aliases

```ts
type Todo = { id: number; text: string; done: boolean }
type Filter = 'all' | 'active' | 'completed'
```

| Shape | Status | Notes |
|---|---|---|
| Inline object type alias (`type X = { a: T; b: U }`) | ✅ Full | Emitted as `struct` (Swift) / `data class` (Kotlin) |
| Union of string literals (`type X = 'a' \| 'b'`) | ✅ Full | Emitted as `enum` on both targets |
| Alias of a plain type (`type Id = number`, `type Ids = string[]`) | ✅ Full | Read as its body wherever it is named |
| Union of several kinds (`type Cell = string \| number`) | ✅ Full | Since 0.64. Emitted as `Any?` on both targets; see [Values of several kinds](#values-of-several-kinds) |
| Alias of a function (`type Format = (n: number) => string`) | ✅ Full | Since 0.64 it also gives its types to the function written for it; see [Function declarations](#function-declarations) |
| Generic type aliases (`type Box<T> = …`) | ❌ Phase 3 | Generic type parameters are explicitly skipped |
| Empty object type (`type X = {}`) | ❌ Skipped + warning | "Struct X: skipped — empty object type." |
| Empty string in union branch | ❌ Skipped + warning | "Enum X: skipped empty-string union branch." |

### ✅ Module-level bindings

```ts
let nextId = 1
const TAX_RATE = 0.08
```

| Shape | Status | Notes |
|---|---|---|
| `let x = literal` at module scope | ✅ Full | Emitted as `private var x = …` (Swift) / `var x = …` (Kotlin); module-level mutable state |
| `const x = literal` at module scope | ✅ Full | Emitted as `private let x = …` / `val x = …` |
| Module-level call expressions (`const x = makeThing()`) | 🟡 Skipped | Falls through silently unless the callee is a recognised hook (signal/computed/etc.) |
| `export const x = …` | ✅ Full | Same as the unexported form; export keyword tolerated |

### ✅ Functional components

```tsx
export function Greeting(props: { title: string; count: number }) {
  return <Stack><Text>{props.title}: {props.count}</Text></Stack>
}
```

| Shape | Status | Notes |
|---|---|---|
| `function Comp(props: { … })` | ✅ Full | The canonical shape |
| `const Comp = (props: { … }) => …` | ✅ Full | Arrow form, concise or block body, exported or not. Rewritten into a `function` declaration before parsing when it is a component: rendered as `<Comp …>`, taking a props object, or with a block body |
| `const Row = (x: number) => <…/>` called as `{Row(1)}` | ✅ Full | A view function, not a component: lowers to `@ViewBuilder func Row(_ x: Int)` / `@Composable fun Row(x: Long)`. A parameterless `const Hi = () => <…/>` lowers the same way |
| `const Comp = function (props: { … }) { … }` | ✅ Full | Function-expression form, rewritten the same way |
| `export default function Comp(props)` | ✅ Full | Emitted as the named component `Comp`; the host imports a component by name |
| `export default function () { … }` / `export default () => …` | ⚠️ Warns | An anonymous component has no name for the host to import. Name it |
| `const Comp: FC<P> = (props) => …` | ⚠️ Warns | Typed on its name, so the parameter's type is invisible natively. Type the parameter instead: `(props: P) =>` |
| Async, generator or generic component | ⚠️ Warns | Declare a plain `function Comp(props: P)` |
| `function Comp(props)` (untyped) | ❌ Warning | `Component X has an untyped 'props' parameter — type-annotate it (e.g. function X(props: { title: string }))` — PR #1136. Without annotation, member access (`props.X`) silently drops. |
| `function Comp({ a, b }: { a: string; b: number })` (destructured) | ✅ Full | Renames and defaults too: `{ title, count: n, size = 'm' }` reads `props.count` for `n` and `props.size ?? 'm'` for `size` |
| Component with no `return` statement | ❌ Warning | "Component X: no return statement found; skipping." |
| Component returning a fragment (`<>…</>`) | 🟡 Phase 1+ | Limited — single root element preferred |

### ✅ Hooks (component-body declarations)

The compiler recognises these hook identifiers and emits per-target equivalents:

| Hook | Shape supported | Target emit |
|---|---|---|
| `signal<T>(initial)` | `const x = signal(0)` / `signal<string>('')` | `@State` (Swift) / `var x by remember { mutableStateOf(…) }` (Kotlin) |
| `signal(props.start)` (seeded from a prop) | Local state initialised from a prop, including a chain (`signal(n() * 2)` where `n` is prop-seeded) | Swift: `@State private var n: Int` seeded in the generated `init` (`_n = State(initialValue: start)`), since a stored-property initializer cannot read a prop. Kotlin: unchanged. A persisted (`useStorage`) signal seeded from a prop warns by name |
| `computed(() => expr)` | `const c = computed(() => a() + b())` | Computed property (Swift) / `derivedStateOf` (Kotlin) |
| `useStorage<T>('key', default)` | Persistent signal | `@PyreonAppStorage` (Swift) / `rememberPyreonStorage` (Kotlin) |
| `useFetch<T>('/url')` | URLSession/ktor wrapper | `PyreonFetch<T>` runtime container |
| `useForm({ initialValues })` | Form-state container | `PyreonForm` runtime container — `initialValues` must be a literal object map |
| `useOnline()` | Network-status signal | `PyreonNetworkStatus` container |
| `usePermissions(['perm.X', 'perm.Y'])` | RBAC bridge | `PyreonPermissions` container; identifier args silently dropped — only string literals captured |
| `useClipboard()` | Clipboard container | `PyreonClipboard` container |
| `useColorScheme()` | Reactive light/dark | `@Environment(\.colorScheme)` (Swift) / `isSystemInDarkTheme()` (Kotlin) |

#### Hooks: silent-drop shapes

- `useStorage<unknown>('k', '')` (no inferred type) — silently emits unbound `T`. Always pass the generic.
- `useForm({ initialValues: x })` where `x` is not a literal object — silently dropped. Use `useForm({ initialValues: { foo: 0 } })`.
- `usePermissions([myString])` where `myString` is an identifier — silently dropped. Pass string literals or migrate to runtime `permissions.set()`.

#### Hooks: warning shapes (PR #1136, A3)

- `const { title } = useLoaderData<T>()` — destructure form unsupported: `useLoaderData<T>()` returns an accessor, so it warns to bind it (`const data = useLoaderData<T>()`) and read `data().title`, which lowers to a non-optional native read populated by the route's `loader`.
- `useFetch('/url')` without a type warns on both targets: `Any` cannot be decoded, so the iOS build fails. Write the type of the answer, `useFetch<User>('/url')`.

### ✅ Custom hooks (same file)

A custom hook — a same-file `function useX(…)` or `const useX = (…) => …` that calls other hooks — is **inlined into each component that calls it** before native compilation. Its state becomes that component's state, which is what a hook means: natively, `signal` / `useQuery` / `useOidc` lower to view state (`@State`, `remember`), which only exists inside a component, so a hook has no standalone native form.

```tsx
function useCounter(start: number) {
  const count = signal(start)
  const increment = () => count.set(count() + 1)
  return { count, increment }
}

export function App() {
  const { count, increment } = useCounter(1)
  return <Button onPress={increment}>{count()}</Button>
}
```

Each call gets its own state (two `useCounter` calls are two counters), a hook that calls another same-file hook is inlined through, and a hook nothing calls any more is dropped from the native output. Writing the body directly in the component produces the same Swift and Kotlin, byte for byte.

| Shape | Status |
| --- | --- |
| `return local` / `return useQuery(…)` read as `const x = useX(…)` | ✅ Inlined |
| `return { a, b }` read as `const { a, b: renamed } = useX(…)` | ✅ Inlined — each name maps to the hook's own local |
| `return { a, b }` read as `const x = useX(…)` | ⚠️ Warns — destructure it, so each value keeps its own native state |
| An argument that is a name, a member read or a literal (`useMe(auth)`, `useX(props.id)`) | ✅ Substituted |
| An argument with a cost (`useX(compute())`) | ⚠️ Warns — bind it to a `const` and pass the name |
| A top-level `if` / loop / early `return` in the hook body | ⚠️ Warns — only declarations and expression statements, ending in one `return`, are inlined |
| A parameter or local re-declared in a nested function | ⚠️ Warns — the rewrite is lexical, so a shadowed name is refused rather than renamed wrongly |
| Async / generator / generic hook, destructured or default parameters | ⚠️ Warns |
| A hook imported from a relative module (`import { useMe } from './hooks'`) | ✅ Inlined when the calling file is compiled from disk (as `pyreon-native build` does) — its imports are added to the calling file, the types it names are copied, and a hook it calls from another file is inlined too |
| …that uses a value its own module declares (a module-level `const` or helper) | ⚠️ Warns — native compiles one file at a time, so copying it could duplicate state; move it into a package or pass it in |
| …re-exported through a barrel (`export { useMe } from './me'`, `export * from './hooks'`), default-exported, or exported under an alias | ✅ Followed to the module that defines it; its own imports resolve relative to that module |
| …compiled from memory, from a file that does not exist, not exported, or in a re-export cycle | ⚠️ Warns — the call is never emitted unchanged |
| A type imported from a relative module (`import type { Order } from './types'`) | ✅ Copied in, with the types it names; a different same-named declaration in the importing file warns |

A function whose name does not start with `use` is a plain helper and keeps the helper path (a top-level native function).

### ✅ Function declarations

```ts
function deleteAt(items: string[], index: number): string[] {
  return items.filter((_, i) => i !== index)
}
```

| Shape | Status | Notes |
|---|---|---|
| `const fn = (a, b) => expr` | ✅ Full | Expression-body arrow |
| `const fn = (a, b) => { ... }` | ✅ Full | Block-body arrow |
| `function fn(a, b) { ... }` | ✅ Full | Function declaration (PR landed Round-1) |
| `async function` / `async () => …` | 🟡 Phase 1 | Async body must be inside a recognised effect hook |
| Default parameters (`function fn(a = 1)`) | ✅ Full | Emitted as a native default argument |
| Rest parameters (`function fn(...args)`) | ⚠️ Warns | Take an array parameter instead |
| `const fn = function (a: number) { ... }`, in a file or in a component | ✅ Full | Since 0.64; the same function as the arrow |
| `const fmt: (n: number) => string = (n) => ...`, `const fmt: Format = (n) => ...` | ✅ Full | Since 0.64. The type of the variable gives the parameters and the result their types, for an interface or an alias too |
| A callback without types of its own: an argument, a field, an element of a list, a value of a `Record`, a returned function | ✅ Full | Since 0.64. The place it is written for gives the types: `run((n) => 'x' + n)`, `{ format: (n) => 'x' + n }` |
| A handler of a primitive (`<Field onChangeText={(v) => …}>`, `<Tabs onChange>`, `<Toggle onChange>`, `<WebView onMessage>`) | ✅ Full | Since 0.64 its parameter has a type, so `v \|\| 'none'` and `'on: ' + v` build. A function given by its name gets the text or the case that it takes |
| An object literal where two declared types have the same fields (`type User`, `type Team`) | ✅ Full | Since 0.64 it is the type of its place, also in `teams.push({ … })` and `ids.map((id) => ({ … }))`. Before, it was the first type with those fields |
| The same in a variable first (`const t = { id: 1, name: 'a' }; return t`), in a signal, a list, a constant of the file or the result of a function | ✅ Full | Since 0.64 it is the type that the places of the variable name. Where they name two types, the build stops: write the type, `const t: Team = …`, and give the places of the other type a value of their own. Where they name none, it is a type whose fields have the types of the values |
| A callback with fewer parameters than its place (`run(() => 'x')`, `xs.map(() => 0)`) | ✅ Full | Since 0.64 |
| A function of the file handed on by its name (`xs.map(label)`, `const all = [open, close]`) | ✅ Full | Also one without a result, since 0.64 |
| A parameter that is called and has no type (`<Row wrap={(make) => make()} />`, where `wrap` is `any`) | ⚠️ Warns | Since 0.64 the call stays and is named. Write the type on the parameter or on the prop |
| A place that takes one of two function types (`((n: number) => string) \| ((s: string) => string)`) | ⚠️ Warns | The compiler does not guess which one is meant. Write the types on the function |

Types that the function has itself always win over the types of its place.

### ✅ `&&` and `||`

Both give one of their operands, as on the web, since 0.64. Before, they lowered for booleans only.

```tsx
const title = props.name || 'Untitled'
const badge = `${unread() && 'new'}`
rows.filter((row) => row.name && row.count)
```

| Shape | Status | Notes |
|---|---|---|
| `a \|\| 'text'`, `a && b` with two operands of one kind | ✅ Full | A string, a number, a union of words, an optional. `''`, `0`, `NaN`, `false` and a missing value are falsy; an object and a list never are |
| `v \|\| undefined`, `n \|\| null`, `on && null` | ✅ Full | An optional |
| `(n > 1 && 'many') \|\| 'few'` | ✅ Full | One string: what is falsy in front of `\|\|` never comes out |
| A union of words with an empty one (`type Order = '' \| 'asc'`) | ✅ Full | `''` is falsy: `order \|\| 'none'`, `if (order && n)` |
| Two kinds in a text: `` `${on && 'x'}` ``, `'' + (count \|\| '-')`, `String(n && 'some')` | ✅ Full | Reads like the web, `false` and `0` included |
| A predicate that returns any value (`xs.filter((x) => x.name)`, `some`, `every`, `find`, `findIndex`) | ✅ Full | Tested as a condition |
| `open() && close()` as a statement of a handler or a function | ✅ Full | Runs as an `if`. The same for `\|\|`, `??` and a ternary |
| `onKeyDown={(e) => e.key === 'Enter' && send()}` on a `<TextField>`, or the same as an `if` | ✅ Full | The submit action of the field. `<Field>` has `onSubmit` for it |
| Two kinds held in a `const`, a `computed` or a result (`const x = n() && 'rows'`) | ✅ Full | [A value of several kinds](#values-of-several-kinds). The same for a ternary (`n > 2 ? n : 'few'`) and for `??` |
| An object or a list beside a text, a number or a boolean (`on && row`) | ⚠️ Warns | Write a ternary: `on ? row : undefined` |

### ✅ Values of several kinds

```tsx
type Cell = string | number

function text(cell: Cell): string {
  if (cell === 'none') return '-'
  return `${cell}`
}

export function Table(props: { cells: Cell[] }) {
  const picked = signal<Cell>(1)
  return (
    <Stack>
      <For each={props.cells} by={(cell) => cell}>{(cell) => <Text>{text(cell)}</Text>}</For>
      <Text>{picked()}</Text>
    </Stack>
  )
}
```

Since 0.64, a union of `string`, `number` and `boolean` is a type of its own: `Any?` in Swift and in Kotlin. It works for a prop, a field, a parameter, a result, a local variable, a signal, the elements of a list (`[1, 'a', true]` needs no type) and the values of a `Record` or a `Map`. `unknown` as the type of a parameter or a variable is the same.

| Shape | Status | Notes |
|---|---|---|
| Text: `` `${cell}` ``, `String(cell)`, `cells.join(', ')` | ✅ Full | The text of the web: `1`, not `1.0`; a list in a list; `''` for a missing element in `join` |
| `{cell}` in `<Text>` | ✅ Full | `true`, `false` and a missing value show nothing, as on the web |
| As the key of a `<For>` (`by={(cell) => cell}`, `by={(row) => row.id}`) | ✅ Full | Kind and value, so `1` and `'1'` are two keys |
| Truth: `if (cell)`, `cell ? a : b`, `cell \|\| 'none'`, `cell ?? 'none'` | ✅ Full | `''`, `0`, `false` and a missing value are falsy |
| `===`, `!==`, `switch (cell)`, `cells.includes(v)`, `cells?.indexOf(v)` | ✅ Full | Kind and value, so `'1' === 1` is false |
| `return 'a'` beside `return 1` in a function without a declared result | ⚠️ Warns | Declare the result: `function f(n: number): string \| number` |
| `typeof cell === 'string'` | ⚠️ Warns | The compiler does not narrow such a value. Keep the kind in a field of its own |
| `cell + 1`, `cell.length` | ❌ | Needs one kind; TypeScript asks for a `typeof` there |
| As an element of a `Set`, or as the key of a `Map` | ⚠️ Warns on iOS | Swift needs a key of one kind. Use `String(cell)` |
| In `JSON.stringify`, and in the state of a service that stores JSON | ⚠️ Warns | Give the field one kind |
| A union of words beside another type (`Mode \| number`, `Mode \| 'none'`) | ✅ Full | The words are strings there: `v === 'grid'` and `` `${v}` `` are those of the web |
| `null` in a value of type `unknown` | ⚠️ Warns | Natively there is one missing value, and there it reads as `undefined`. `string \| null` and `Cell \| null` read `null`. `v === null` on an `unknown` stops the build; write `v == null` |

### ✅ Numbers and indexed reads

```ts
type Double = number

function spread(values: Double[], n: number, i: number): Double {
  const nF: Double = Number(n)            // int → double: Double(n) / (n).toDouble()
  const v = values[i]
  if (v === undefined || !Number.isFinite(v)) return NaN
  return v / nF
}
```

| Shape | Status | Notes |
|---|---|---|
| `Number(n)` over a number | ✅ Full | **The int→double conversion.** A bare `number` is an integer natively unless the compiler sees float evidence; `Number(n)` lowers to `Double(n)` / `(n).toDouble()` over an integer and is the identity over a `Double`. Never convert by counting (`let f = 0.0; for (…) f = f + 1.0`) |
| `NaN`, `Infinity`, `Number.NaN` / `POSITIVE_INFINITY` / `NEGATIVE_INFINITY` / `MAX_VALUE` / `MIN_VALUE` / `EPSILON` | ✅ Full | The Double constants on both targets; do not spell NaN `0.0 / 0.0` |
| `xs[i]` used as a present value | ✅ Full | The native subscript: out of range it traps, as dereferencing `undefined` fails on the web |
| `xs[i] ?? d`, `xs[i] === undefined`, `xs[i]?.x` | ✅ Full | A **bounds-checked optional read** (`xs.indices.contains(i) ? xs[i] : nil` or `pyreonAt(xs, i)` / `xs.getOrNull(i)`): the web's `undefined` for a missing element, so the guard runs natively. Arrays only; a `Record` read is already optional. A NUMBER index reads `undefined` unless it is whole and in range (`xs[0.5]`, `xs[NaN]`, `xs[Infinity]`), as on the web |
| `const v = xs[i]` tested for absence later | ✅ / ⚠️ | Optional only when EVERY use of that binding (resolved by scope, so an inner `v` is another binding) is an absence test or sits where TypeScript narrows it: after an early `if (v === undefined) return …` (or `continue` / `break` / `throw`), in the `else` of `if (v === undefined)`, the body of `if (v !== undefined)`, or the matching branch of `v === undefined ? a : b`. `let v = xs[i]; if (v === undefined) v = d` folds to `const v = xs[i] ?? d`. Any other use (a closure, an unguarded `v.length` beside a `v ?? d`, a later reassignment) keeps the plain subscript and is **named by a warning**: natively that read still traps out of range |
| `if (v === undefined \|\| !ok(v)) return …` | ✅ Full | Narrows `v` for the rest of the block (the guard is split per absence test) |
| `if (a && b) { … }`, `if (!a \|\| !b) return …`, `{user() && team() && <Row … />}` over optionals | ✅ Full | Since 0.64 the code behind the tests reads all that they found, in statements and in views. Natively they are nested, so a branch that runs when one of them fails is written twice; over a long one (about ten lines) iOS keeps one test, and a warning names the value to put in a `const` |
| `if (!xs[i])` on a plain indexed read | ⚠️ Subscript | A truthiness test is not read as an absence test (it cannot be told from a `boolean[]` element) — write `xs[i] === undefined` |

Warning-free output is GATED for the generated chart engine (both Swift runtime packages build, and the Kotlin engine compiles, with no warning in Pyreon's own files) and for a corpus of the shapes above (`native-zero-warning-emit.test.ts`); it is not a guarantee for every program. kotlinc's command line does not report unused or never-mutated variables, so on Kotlin "zero warnings" covers what kotlinc reports. See [Multi-Platform (PMTC)](/docs/multiplatform) for the full per-construct table.

### ✅ Collections (`Map` / `Set`)

```ts
type Todo = { id: string; title: string }
const byId = new Map<string, Todo>()
byId.set(t.id, t)
byId.get(id)?.title
const index = new Map(todos().map((t) => [t.id, t]))
```

| Shape | Status | Notes |
|---|---|---|
| `new Map<K, V>()` — scalar `K`, `V` a scalar, a struct/enum declared in this file, or an array of those | ✅ Full | Swift `PyreonMap<K, V>()` / Kotlin `mutableMapOf<K, V>()` |
| `new Map([[k, v], …])` with literal scalar pairs | ✅ Full | Swift `PyreonMap([(k, v), …])` / Kotlin `mutableMapOf(k to v, …)` |
| `new Map(src.map((x) => [key, value]))` | ✅ Full | Swift `PyreonMap(src.map { … })` / Kotlin `src.associate { … }.toMutableMap()` — last value wins for a repeated key, as in JS |
| `.get` / `.set` / `.has` / `.delete` / `.clear` / `.size` | ✅ Full | |
| `new Set<T>()` / `new Set(arr)` with scalar elements | ✅ Full | |
| Non-scalar `Map` key or `Set` element | ⚠️ Warns | A native key/element must be Hashable — key by a scalar id |
| Inline object (`Map<K, { x: number }>`) or imported value type | ⚠️ Warns | Declare the value shape as a top-level `type X = { … }` in the file |
| `for (const [k, v] of map)` | ⚠️ Warns | Destructured for-of binding is not lowered |

### ✅ Reactive prop access

```tsx
function Foo(props: { title: string; count: number }) {
  return <Text>{props.title}: {props.count}</Text>
}
```

The `props.X` member access is rewritten per target. **The annotation type is the source of truth** — `props.unknown` (a field not in the annotation) silently emits an unbound reference. Always type-annotate.

| Shape | Status | Notes |
|---|---|---|
| `props.fieldName` for an annotated field | ✅ Full | Rewritten to platform-native field |
| `props.fieldName` for an UN-annotated field | ❌ Silent drop | Field not in annotation = parser doesn't know about it. No warning at this granularity (only for the parent — see "untyped props parameter" above) |
| Destructure (`const { title, count: n, size = 'm' } = props`) | ✅ Full | Each name reads its field; a default becomes `props.size ?? 'm'`. `const` only |
| Destructure with a rest element, a nested pattern or a computed key | ⚠️ Warns | Read the props off the parameter instead |
| Spread onto a component (`<Child {...props} />`, `<Child {...obj} />`) | ✅ Full | Each known field becomes a named argument |
| An object literal for an inline-object prop (`<Card user={{ name: 'a' }} />` with `user?: { name: string }`) | ✅ Full | Constructs the prop's own struct (`CardUser(name: "a")`), whether the component is declared before or after the call site; an array prop of such objects too |

### ✅ Routing

```tsx
export function App() {
  const router = createRouter({
    routes: [
      { path: '/', component: HomePage },
      { path: '/users/:id', component: UserPage, beforeEnter: () => isAuthed() },
    ],
    beforeEach: [authGuard, logGuard],
    afterEach: [analytics],
  })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
```

| Shape | Status | Notes |
|---|---|---|
| `createRouter({ routes: [...] })` | ✅ Full | Routes extracted. A route the compiler cannot read costs the router its whole table (it never emits a partial one), and is warned by name |
| `{ path: '/x', component: Identifier }` | ✅ Full | `path` (and `redirect`) may be a string literal or a module-level `const X = '/x'`; anything else is warned by name |
| A route component's `params` prop (`props: { params: { id: string } }` or a named `params: UserParams`) | ✅ Full | Constructed from the matched path (`UserParams(id: params["id"] ?? "")`). Flat `string` / `number` / `boolean` fields only; a nested field passes the raw map, which the native build rejects by name |
| `beforeEnter: () => expr`, `(to) => { … }`, `function (to) { … }`, `beforeEnter(to) { … }`, `guard`, `[guard, () => expr]` | ✅ Full | An inline guard, a guard declared in this file by its name, or an array that must allow in order. `to.path` reads the target path. A guard from another file is called: `() => isAllowed()` |
| `beforeEnter` on a route with `children` | ✅ Full | Covers every descendant, parents first |
| A guard that cannot be lowered, or that runs something that cannot | ❌ Compile error | Names the route, the reason and the form that works. An async guard, a returned path, `throw redirect(…)`, a read of `to.params` / `to.query` / `from`, a component local beside `to`, a `switch` case that runs on into the next, `!` / `!!` / `Boolean(…)` on a string union with an empty member (`'' \| 'admin'`; compare it: `role() !== null && role() !== ''`), and a function, computed, store method or import it runs that does not lower completely |
| `router.beforeEach(…)` on a router that exists, also through another name or in a function that is given the router | ❌ Compile error | List the guard in `createRouter({ beforeEach: […] })` |
| A `loader`, `serverLoader` or `search` that can end with `redirect(…)`, `notFound()` or a `throw` | ❌ Compile error | Guard the route with `beforeEnter` instead |
| `middleware: […]`, `redirect: () => …` | ❌ Compile error | Write a `beforeEnter` |
| A route, a route list, the router options or `beforeEach` from a variable, a spread or a computed key | ❌ Compile error | Write the literal inside `createRouter({ … })` |
| `createRouter(…)` outside a component | ❌ Compile error | A native router belongs to the component that renders it |
| `beforeLeave` | ⚠️ Warning | Does not run on native |
| `beforeEach: [guard, (to) => to.path !== '/admin']` | ✅ Full | Named and inline guards both lower; `to.path` reads the target path and an unused `from` is dropped. A guard that cannot be lowered is a compile error, as for `beforeEnter`. The web router honours the same option |
| `afterEach: [hook, (to) => track(to.path)]` | ✅ Full | Same shape as `beforeEach`; a hook that cannot be lowered is left out with a warning |
| `children: [...]` | ✅ Full | A4.5 PR #1243 — nested routes with depth-tracked `<RouterView />` |
| `notFoundComponent: Identifier` | ✅ Full | A6 PR #1239 — wildcard-404 fallback |
| `redirect: '/login'` | ✅ Full | The route shows the page it leads to, behind that page's guards. One that leads to no route with a fixed path is left out with a warning |
| The order of the routes | ✅ Full | A path is answered by the same route as on the web: fixed paths, then `/docs/:slug`, then `/:page`, then the wildcard; children before their parent |
| `serverLoader`, `search`, `alias` | ⚠️ Warning | Left out on native. A component that reads a `defineSearch(…)` constant is a compile error |
| `meta: {...}` / `name: 'x'` | ❌ Silently ignored | Documented as Phase B+ — extra fields drop without diagnostic |
| `loader: async ({ params }) => …` | 🟡 Partial | A synchronous expression-body loader is auto-emitted (`() => …`, and `(ctx) => ctx.params.id` reads); a block-body loader, or one that uses `ctx` for anything but `params`, warns and the route emits unloaded. |

### ✅ JSX

```tsx
<Stack space="md">
  <Text>Hello {name}</Text>
  <For each={items} by={(i) => i.id}>{(item) => <Text>{item.text}</Text>}</For>
</Stack>
```

| Shape | Status | Notes |
|---|---|---|
| Canonical primitive element (`<Stack>` etc — all 15) | ✅ Full | Per target via `canonical-primitives.ts` SWIFT_NAMES / KOTLIN_NAMES |
| Component element (`<UserPage>`) | ✅ Full | Resolved via local function declarations |
| Static text child | ✅ Full | Literal strings, numbers |
| Expression child `{expr}` | ✅ Full | Member access, function calls, signal reads |
| Event handler (`onPress={…}`, `onChangeText={…}`, a component's `on…` prop) | ✅ Full | An arrow function, or any expression that gives a function: a name, a method (`auth.signOut`), a prop, `a ?? b`, `on ? a : b`. ⚠️ Warning when a signal chooses it, because the web chooses once |
| `<For each={…} by={…}>` | ✅ Full | Keyed iteration emit; `by` required (else `each` doesn't typecheck on either target) |
| `<Show when={…}>` | ✅ Full | Gate emit |
| `{...props}` spread | ❌ Silently ignored | The spread is dropped; explicit attrs win |
| Conditional `{cond && <X>}` | ✅ Full | Standard JSX shape |
| Ternary `{cond ? <A /> : <B />}` | ✅ Full | Standard JSX shape |
| Element fragment (`<>…</>`) | 🟡 Phase 1+ | Wrap in `<Stack>` for now |
| Hook calls inside JSX expressions (`<For>{() => { const x = signal(0); …}}` ) | ❌ Warning (PR #1136) | "Hook signal(…) declared inside `<For>` render callback — PMTC only extracts hooks at component-body scope. Lift the declaration to the parent component." |

## Comprehensive silent-drop catalogue

These are shapes the parser walks but doesn't (yet) emit anything for. The compiler doesn't fire a diagnostic — code compiles and runs, but the silently-dropped shape contributes nothing to the native output. Track at `parse.ts` (search "silently" / "drop" / "Phase").

| Shape | Where in `parse.ts` | Why silent | Workaround |
|---|---|---|---|
| Module-level destructured `const { a, b } = obj` | line ~98 | Phase 3 — not enumerated | Use `const a = obj.a; const b = obj.b;` |
| Class declarations | (not handled) | Not in Phase 0 scope | Use function components |
| Module-level non-hook `const x = call()` | line ~501 | Not a recognised pattern | Hoist into a hook the compiler knows |
| A value from a package, or from a `.ts` file or a file outside the build | n/a | The compiler follows the imports between the app's `.tsx` files, and inlines a hook from a `.ts` file. A read of another value stops the build | Declare the value in a `.tsx` file of the app |
| `function`-declaration inside another function | line ~573 | Not recognised at body scope | Use `const fn = () => …` |
| `useStorage` without explicit generic | line ~520 | No type info to emit | Always pass `useStorage<MyType>(…)` |
| `useForm` without literal `initialValues` | line ~700 | Cannot inspect computed values | Inline the literal `initialValues` |
| `usePermissions` with non-string-literal arg | line ~676 | Identifier value invisible to parser | Pass string literals |
| Route's `loader: async (ctx) => …` field | line ~872 | Loader auto-emit deferred to Phase B6 | Use runtime `router.setLoaderData()` + the A3 diagnostic for `useLoaderData<T>()` |
| Route's `meta`, `name` | line ~862 | Not in v1 scope | Track app-side; use route path as key |

## Diagnostic warnings (already fire today)

These warnings ship in `parse.ts` and surface via `result.warnings` from `@pyreon/native-compiler`'s `transform()`. The CLI builder (`pyreon-native build`) also prints them to stderr.

1. **Untyped props parameter** (PR #1136) — `function X(props) { ... props.title ... }` with no annotation.
2. **`useFetch` without a type**: `useFetch('/url')`.
3. **Hook inside render callback** (PR #1136) — `<For>{(item) => { const x = signal(0); ... }}`.
4. **Round-1: missing required props** (PR #1094) — `Icon`/`Image`/`Link` without `name`/`src`/`to`.
5. **Round-2: silent-drop shapes** (PR #1099) — `Press` without `onPress`, `Link prefetch=…` on native, `Stack/Inline/Layer align="<typo>"`.
6. **A3: `useLoaderData<T>()`** (PR #1235) — silent-drop diagnostic naming the binding; runtime emit is Phase B6.

## Consuming compiler diagnostics

```ts
import { transform } from '@pyreon/native-compiler'

const result = transform(source, { target: 'swift' })
console.log(result.code)        // emitted Swift
console.log(result.warnings)    // ['Component X has an untyped …', …]
```

The CLI (`pyreon-native build`, and `pyreon-native check` without writing files) prints each warning and each compile error to stderr automatically, and exits non-zero for an error:

```text
$ pyreon-native build --target=ios --source=src --out=generated
pyreon-native build · ios · src → generated

  ! warning · swift · <Text font="Brand">: no bundled font by that name — run the assets/fonts step
     (Font.custom will fall back to the system font on-device).
     ↳ src/FinanceApp.tsx

✓ compiled 1 file → generated · 1 warning · 39 ms
```

No Vite-plugin or LSP/editor surfacer exists yet — that's a Phase D6 follow-up.

## What's NOT supported (and not planned for Phase 0)

The audit's Phase B/C/D roadmap explicitly does NOT cover:

- **Class components** — Pyreon's web side hasn't shipped classes either; not a multi-target concern.
- **Hooks rules** (call-from-render-context-only, etc.) — Pyreon doesn't have React's hook rules; the compiler-level constraint is "hook declarations live at component body scope".
- **JSX namespacing** (e.g. `svg:rect` element prefix syntax) — not in v1.
- **Generic type parameters** on user types — explicitly Phase 3 work.
- **Conditional types** (`T extends U ? A : B`) — not parsed; treat as opaque.
- **Decorators** — not in v1.
- **Higher-order components** (HOC pattern) — partially possible if the HOC is just a function returning a component, but the type-flow gets lost.

If you need any of the above, file an issue with the source pattern; the matrix grows from real-world demand.

## Cross-references

- [`packages/native/compiler/src/parse.ts`](https://github.com/pyreon/pyreon/blob/main/packages/native/compiler/src/parse.ts) — source of truth for what gets extracted
- [`packages/native/compiler/src/types.ts`](https://github.com/pyreon/pyreon/blob/main/packages/native/compiler/src/types.ts) — DeclIR + ExprIR union shapes
- [`packages/native/compiler/src/tests/native-audit-warnings.test.ts`](https://github.com/pyreon/pyreon/blob/main/packages/native/compiler/src/tests/native-audit-warnings.test.ts) — locked diagnostic-warning catalogue
- [`docs/src/content/docs/multiplatform.md`](https://github.com/pyreon/pyreon/blob/main/docs/src/content/docs/multiplatform.md) — the architectural overview
