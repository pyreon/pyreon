---
title: '@pyreon/core'
description: Component model, VNode types, JSX runtime, lifecycle hooks, and built-in control flow components.
---

`@pyreon/core` provides the component model for Pyreon. It includes the hyperscript function (`h`), JSX runtime, lifecycle hooks, context system, ref system, and built-in control flow components like `Show`, `For`, `Switch`, `Portal`, `Suspense`, and `ErrorBoundary`.

<PackageBadge name="@pyreon/core" href="/docs/core" />

## Installation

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

## Components

A Pyreon component is a plain function that runs **once**. It receives props, may call lifecycle hooks during setup, and returns a VNode (or null). Reactivity is handled by signals and effects, not by re-running the component function. This is a fundamental difference from React and Preact, where component functions re-execute on every state change.

```tsx
import { defineComponent } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const Counter = defineComponent((props: { initial: number }) => {
  const count = signal(props.initial)

  return (
    <div>
      <span>{count()}</span>
      <button onClick={() => count.update((n) => n + 1)}>+1</button>
    </div>
  )
})
```

<Example file="./examples/core/component-body-runs-once-only-thunks-re-run" title="Component body runs once — only thunks re-run" />

### defineComponent

An identity wrapper that marks a function as a Pyreon component. It preserves the function's type and is useful for IDE tooling, future compiler optimizations, and making component intent explicit in your codebase.

```ts
import { defineComponent } from "@pyreon/core"

const MyComponent = defineComponent((props: { name: string }) => {
  return <h1>Hello, {props.name}</h1>
})
```

`defineComponent` does not transform or wrap the function -- it returns the exact same reference. Its value is declarative: it signals to tooling and the compiler that a function is a component, not a utility.

### Setup Function Pattern

The most common way to write components is the setup function pattern. The function body is the setup phase: you create signals, register lifecycle hooks, set up effects, and return the render tree. The function runs once; reactivity handles all future updates.

```tsx
import { defineComponent, onMount, onUnmount, createRef } from '@pyreon/core'
import { signal, effect } from '@pyreon/reactivity'

const SearchBox = defineComponent((props: { placeholder: string }) => {
  // --- Setup phase: runs once ---

  // Create reactive state
  const query = signal('')
  const results = signal<string[]>([])
  const inputRef = createRef<HTMLInputElement>()

  // Register lifecycle hooks
  onMount(() => {
    inputRef.current?.focus()
  })

  // Set up effects
  effect(() => {
    const q = query()
    if (q.length < 2) {
      results.set([])
      return
    }
    fetch(`/api/search?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((data) => results.set(data))
  })

  // --- Return the render tree (once) ---
  return (
    <input
      ref={inputRef}
      placeholder={props.placeholder}
      value={query()}
      onInput={(e) => query.set(e.currentTarget.value)}
    />
    <ul>{() => results().map((r) => <li>{r}</li>)}</ul>
  </div>
)
})
```

### Render Function Pattern

For simpler components that do not need lifecycle hooks or complex setup, you can return JSX directly:

```tsx
const Greeting = (props: { name: string }) => {
return <h1>Hello, {props.name}!</h1>
}
```

For components with dynamic rendering logic, return a reactive accessor function:

```tsx
const ConditionalGreeting = (props: { name: () => string; show: () => boolean }) => {
return () => (props.show() ? <h1>Hello, {props.name()}!</h1> : null)
}
```

### TypeScript Component Typing

Pyreon components are typed using the `ComponentFn` type, which is a generic function that accepts props and returns a VNode or null:

```ts
import type { ComponentFn, Props, VNode, VNodeChild } from "@pyreon/core"

// The ComponentFn type
type ComponentFn<P extends Props = Props> = (props: P) => VNodeChild

// Type your props explicitly
interface UserCardProps {
name: string
email: string
avatar?: string
onClick?: (e: MouseEvent) => void
}

const UserCard: ComponentFn<UserCardProps> = (props) => {
return (
  <div class="user-card" onClick={props.onClick}>
    {props.avatar && <img src={props.avatar} alt={props.name} />}
    <h3>{props.name}</h3>
    <p>{props.email}</p>
  </div>
)
}
```

Children are passed via `props.children`:

```tsx
interface CardProps {
title: string
children?: VNodeChild
}

const Card = defineComponent((props: CardProps) => {
return (
  <div class="card">
    <h2>{props.title}</h2>
    <div class="card-body">{props.children}</div>
  </div>
)
})

// Usage
<Card title="Welcome">
<p>Card content goes here</p>
</Card>
```

### Component Composition Patterns

#### Slot Pattern

Pass named children via props for flexible composition:

```tsx
interface LayoutProps {
header: VNodeChild
sidebar: VNodeChild
children?: VNodeChild
footer?: VNodeChild
}

const Layout = defineComponent((props: LayoutProps) => {
return (
  <div class="layout">
    <header>{props.header}</header>
    <aside>{props.sidebar}</aside>
    <main>{props.children}</main>
    {props.footer && <footer>{props.footer}</footer>}
  </div>
)
})

// Usage
<Layout
header={<Nav />}
sidebar={<Sidebar />}
footer={<FooterLinks />}
>
<PageContent />
</Layout>
```

#### Render Prop Pattern

Pass a function as a child for flexible rendering:

```tsx
interface MouseTrackerProps {
children: (pos: { x: () => number; y: () => number }) => VNodeChild
}

const MouseTracker = defineComponent((props: MouseTrackerProps) => {
const x = signal(0)
const y = signal(0)

onMount(() => {
  const handler = (e: MouseEvent) => {
    x.set(e.clientX)
    y.set(e.clientY)
  }
  window.addEventListener("mousemove", handler)
  return () => window.removeEventListener("mousemove", handler)
})

return <div>{props.children({ x, y })}</div>
})

// Usage
<MouseTracker>
{(pos) => <p>Mouse at ({pos.x()}, {pos.y()})</p>}
</MouseTracker>
```

#### Higher-Order Component Pattern

Wrap components to add behavior:

```tsx
function withLogging<P extends Props>(Inner: ComponentFn<P>): ComponentFn<P> {
return defineComponent((props: P) => {
  onMount(() => {
    console.log(`${Inner.name} mounted`)
    return () => console.log(`${Inner.name} unmounted`)
  })
  return <Inner {...props} />
})
}

const LoggedCounter = withLogging(Counter)
```

## Hyperscript (h)

The `h` function is the compiled output of JSX. It creates VNode objects that describe the UI tree.

```ts
import { h, Fragment } from '@pyreon/core'
```

### Creating Elements

```tsx
// Simple element with text
<div>Hello World</div>

// Element with props
<div class="container" id="main">Content</div>

// Element with reactive props
<div class={isActive() ? "active" : "inactive"} />

// Element with event handlers
<button onClick={() => count.update(n => n + 1)}>Click me</button>

// Element with style (string or object)
<div style="color: red; font-size: 16px" />
<div style={{ color: "red", fontSize: "16px" }} />
<div style={() => ({ color: isError() ? "red" : "green" })} />
```

<Example file="./examples/core/h-reactive-children-reactive-class" title="h() — reactive children + reactive class" />

### Nesting Children

```tsx
// Multiple children
<div>
<h1>Title</h1>
<p>Paragraph one</p>
<p>Paragraph two</p>

// Mixed children: strings, numbers, VNodes
<div>
  Text node
  {42}
  <span>Nested</span>
</div>

// Reactive children via accessor functions
<div>
  {() => count() > 0 ? <span>Positive</span> : <span>Zero or negative</span>}
</div>
```

### Components

```tsx
// Render a component
<Counter initial={0} />

// Component with children
<Card title="Hello">
  <p>Card body</p>
</Card>
```

### Fragments

Fragments let you group children without adding a wrapper DOM element:

```tsx
// Fragment (no wrapper element)
<>
  <span>A</span>
  <span>B</span>
</>
```

### VNode Structure

Every call to `h` returns a VNode:

```ts
interface VNode {
  /** Tag name ("div"), component function, or symbol (Fragment, ForSymbol) */
  type: string | ComponentFn | symbol
  /** Props passed to the element or component */
  props: Props
  /** Children passed as rest arguments to h() */
  children: VNodeChild[]
  /** Key for list reconciliation (extracted from props.key) */
  key: string | number | null
  /** The mark of a VNode, written by JSX and `h()` */
  readonly $$pyreon: symbol
}
```

Create a VNode with JSX or `h()`, never by hand: the renderer mounts an object only when it carries the mark. `{ ...vnode, props }` keeps it, JSON does not.

Children can be:

- **Strings, numbers and bigints** -- rendered as text nodes
- **Booleans, null, undefined** -- rendered as nothing (useful for conditional `&#123;flag && <Element />&#125;`)
- **VNodes** -- nested elements or components
- **Arrays** -- automatically flattened; an array of text renders its items concatenated (`['a', 'b']` → `ab`)
- **Accessor functions** `() => VNodeChild` -- evaluated reactively by the renderer
- **Any other object** (a `Date`, an object with `toString`, a plain object whatever its keys are) -- rendered as its `String()` text

The same rule applies on every path -- `h()`, compiled JSX, server rendering and hydration -- so a value renders the same characters on the server and in the browser.

### EMPTY_PROPS Sentinel

`EMPTY_PROPS` is a shared empty object used when `h()` is called with `null` props. The renderer identity-checks against it to skip unnecessary prop application:

```tsx
import { EMPTY_PROPS } from "@pyreon/core"

// These produce the same result
<div>Hello</div>
<div>Hello</div>
```

## JSX Runtime

Pyreon ships a JSX automatic runtime. When your bundler encounters JSX, it transforms it into calls to the runtime functions.

### Configuration

```json
// tsconfig.json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/core"
  }
}
```

When using the Pyreon Vite plugin, this is configured automatically.

### How It Works

The JSX runtime exports `jsx`, `jsxs`, and `Fragment`. The bundler rewrites JSX like this:

```tsx
// Source JSX
;<span>{name()}</span>

// Compiled output
import { jsx, jsxs } from '@pyreon/core/jsx-runtime'
jsxs('div', {
  class: 'box',
  children: jsx('span', { children: name() }),
})
```

For components, children are placed in `props.children` rather than in `vnode.children`, so the component function receives them:

```tsx
// Source JSX
;<Card title="Hello">
  <p>Content</p>
</Card>

// Compiled output (component)
jsx(Card, {
  title: 'Hello',
  children: jsx('p', { children: 'Content' }),
})
```

### JSX Type Definitions

Pyreon provides comprehensive JSX type definitions for all standard HTML and SVG elements. Each element type has its own attribute interface with proper typing:

- **HTML elements**: `div`, `span`, `button`, `input`, `form`, `a`, `img`, etc.
- **SVG elements**: `svg`, `path`, `circle`, `rect`, `g`, `text`, etc. -- includes 40+ SVG-specific attributes for gradients, patterns, markers, clipping, masking, filters, presentation, text, and path elements (no catch-all index signature)
- **HTML global attributes**: `class`, `style`, `ref`, `key`, `innerHTML`, `dangerouslySetInnerHTML`, `contentEditable`, `spellCheck`, `autoCapitalize`, `translate`, `enterKeyHint`, `inputMode`, `slot`, `part`, `popover`, `popoverTarget`, `popoverTargetAction`, `inert`, `is`
- **Element-specific attributes**: input (`capture`, `formNoValidate`), anchor (`hreflang`, `ping`, `referrerPolicy`), img (`fetchPriority`), video (`disablePictureInPicture`, `disableRemotePlayback`), form (`acceptCharset`, `rel`)
- **Event handlers**: `onClick`, `onInput`, `onKeyDown`, `onSubmit`, etc.
- **ARIA attributes**: `aria-label`, `aria-hidden`, `aria-expanded`, etc.
- **Reactive props**: many attributes accept `() => T` accessors for fine-grained reactivity

```tsx
// Reactive class
<div class={isActive() ? "active" : ""}>

// Reactive style (object or string)
<div style={() => ({ color: theme().primary })}>

// Reactive input value
<input value={query()} onInput={(e) => setQuery(e.target.value)} />

// Reactive disabled state
<button disabled={isLoading()}>Submit</button>
```

## Lifecycle Hooks

Lifecycle hooks are called during the component's setup phase (the single function execution). They register callbacks for specific lifecycle events. The hooks are powered by a module-level hook storage that the renderer sets before calling each component function.

### onMount

Register a callback to run after the component is mounted to the DOM. Optionally return a cleanup function that runs on unmount.

```tsx
import { onMount } from '@pyreon/core'

function MyComponent() {
  onMount(() => {
    console.log('Mounted!')
    const timer = setInterval(() => console.log('tick'), 1000)
    return () => clearInterval(timer) // cleanup on unmount
  })

  return <div>Hello</div>
}
```

Common use cases for `onMount`:

```tsx
// Focus an input on mount
function AutoFocusInput() {
  const inputRef = createRef<HTMLInputElement>()

  onMount(() => {
    inputRef.current?.focus()
  })

  return <input ref={inputRef} />
}

// Initialize a third-party library
function ChartComponent(props: { data: () => number[] }) {
  const containerRef = createRef<HTMLDivElement>()

  onMount(() => {
    const chart = new Chart(containerRef.current!, {
      type: 'line',
      data: props.data(),
    })

    // Effect to update the chart when data changes
    effect(() => {
      chart.update(props.data())
    })

    return () => chart.destroy()
  })

  return <div ref={containerRef} class="chart-container" />
}

// Set up a ResizeObserver
function ResponsiveBox() {
  const boxRef = createRef<HTMLDivElement>()
  const width = signal(0)

  onMount(() => {
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        width.set(entry.contentRect.width)
      }
    })
    observer.observe(boxRef.current!)
    return () => observer.disconnect()
  })

  return (
    <div ref={boxRef}>
      <p>Width: {width()}px</p>
    </div>
  )
}
```

### onUnmount

Register a callback to run when the component is removed from the DOM. Use this to clean up resources that were not set up via `onMount`'s return value.

```tsx
import { onUnmount } from '@pyreon/core'

function MyComponent() {
  const controller = new AbortController()

  // Fetch data with abort support
  fetch('/api/data', { signal: controller.signal })
    .then((r) => r.json())
    .then(setData)

  onUnmount(() => {
    controller.abort()
  })

  return <div>Active</div>
}
```

```tsx
// Clean up event listeners on external elements
function GlobalKeyHandler() {
  const handler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }

  document.addEventListener('keydown', handler)
  onUnmount(() => document.removeEventListener('keydown', handler))

  return <div>Press Escape to close</div>
}
```

### onUpdate

Register a callback to run after each reactive update within the component. The callback fires via microtask after all synchronous effects settle, so the DOM is up-to-date when it runs.

```tsx
import { onUpdate } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function DebugComponent() {
  const count = signal(0)
  let updateCount = 0

  onUpdate(() => {
    updateCount++
    console.log(`Update #${updateCount} - DOM is settled`)
  })

  return (
    <div>
      <p>{count()}</p>
      <button onClick={() => count.update((n) => n + 1)}>Increment</button>
    </div>
  )
}
```

```tsx
// Scroll to bottom after updates (e.g., chat messages)
function ChatMessages(props: { messages: () => Message[] }) {
  const containerRef = createRef<HTMLDivElement>()

  onUpdate(() => {
    const el = containerRef.current
    if (el) el.scrollTop = el.scrollHeight
  })

  return (
    <div ref={containerRef} class="chat-messages">
      {() => props.messages().map((m) => <div class="message">{m.text}</div>)}
    </div>
  )
}
```

### onCleanup

`onCleanup` is exported from `@pyreon/reactivity` (not `@pyreon/core`). It registers a cleanup function that runs when the current reactive scope is disposed. Inside an `effect`, `onCleanup` runs before each re-execution and on final disposal. Inside a component, it runs when the component unmounts. This is the idiomatic way to clean up resources in effects.

```tsx
import { effect, onCleanup, signal } from '@pyreon/reactivity'

function WebSocketComponent(props: { url: () => string }) {
  const messages = signal<string[]>([])

  effect(() => {
    const ws = new WebSocket(props.url())
    ws.onmessage = (e) => messages.update((m) => [...m, e.data])

    // Runs before next effect re-execution and on unmount
    onCleanup(() => ws.close())
  })

  return <ul>{() => messages().map((m) => <li>{m}</li>)}</ul>
}
```

```tsx
// Cleanup a timer inside an effect
function Poller(props: { interval: () => number }) {
  const data = signal<string>('')

  effect(() => {
    const id = setInterval(() => {
      fetch('/api/data')
        .then((r) => r.text())
        .then((t) => data.set(t))
    }, props.interval())

    onCleanup(() => clearInterval(id))
  })

  return <p>{data()}</p>
}
```

### onErrorCaptured

Register an error handler for the component subtree. When an error is thrown during rendering or in a child component, the nearest `onErrorCaptured` handler is called. Return `true` to mark the error as handled and stop propagation.

```tsx
import { onErrorCaptured } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function SafeWrapper(props: { children: VNodeChild }) {
  const error = signal<string | null>(null)

  onErrorCaptured((err) => {
    error.set(String(err))
    return true // handled -- stop propagation
  })

  return (
    <Show when={() => !error()} fallback={<p class="error">Error: {error()}</p>}>
      {props.children}
    </Show>
  )
}
```

If you do not return `true`, the error propagates to the next parent `onErrorCaptured` handler or `ErrorBoundary`.

```tsx
// Logging handler that does not stop propagation
function LoggingWrapper(props: { children: VNodeChild }) {
  onErrorCaptured((err) => {
    console.error('Child error:', err)
    // Not returning true -- error propagates to parent boundaries
  })

  return <div>{props.children}</div>
}
```

## Context

Pyreon's context system provides dependency injection without prop-drilling, similar to React's Context API or Vue's provide/inject. On the client, each mounted component's scope is a context owner: `provide()` writes onto it, `useContext()` walks up the owner chain, and the value is released when the component unmounts. During SSR a request-scoped stack is used instead.

### createContext

Create a context with a default value. The default value is returned by `useContext` when no provider is found in the tree above.

```ts
import { createContext } from '@pyreon/core'

interface Theme {
  primary: string
  secondary: string
  background: string
}

const ThemeContext = createContext<Theme>({
  primary: '#007bff',
  secondary: '#6c757d',
  background: '#ffffff',
})
```

Each context gets a unique symbol ID, so even two contexts with the same default value are distinct:

```ts
const ContextA = createContext('default')
const ContextB = createContext('default')
// ContextA !== ContextB -- they have different symbol IDs
```

### createReactiveContext

Create a context whose value is an accessor `() => T`. `useContext()` on it is typed to return `() => T`, so you call it inside a reactive scope to read the current value. Use it for values that change at runtime — color mode, locale, theme — instead of providing an object with getters that a consumer could destructure (which reads each getter once and loses reactivity).

```tsx
import { createReactiveContext, provide, useContext } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const ModeCtx = createReactiveContext<'light' | 'dark'>('light')

function ModeProvider(props: { children: VNodeChild }) {
  const mode = signal<'light' | 'dark'>('dark')
  provide(ModeCtx, () => mode())
  return <>{props.children}</>
}

function ModeLabel() {
  const getMode = useContext(ModeCtx) // () => 'light' | 'dark'
  return <span>{() => getMode()}</span>
}
```

### useContext

Read the nearest provided value for a context. Falls back to the default value if no provider is found.

```tsx
import { useContext } from '@pyreon/core'

function ThemedButton() {
  const theme = useContext(ThemeContext)
  return (
    <button
      style={{
        background: theme.primary,
        color: theme.background,
      }}
    >
      Click me
    </button>
  )
}
```

### provide

Provide a context value to all descendants. Automatically handles cleanup on unmount. This is the recommended way to provide context inside components.

```tsx
import { createReactiveContext, provide, useContext, type VNodeChild } from '@pyreon/core'

const ThemeContext = createReactiveContext('light')

function ThemeProvider(props: { mode: string; children: VNodeChild }) {
  // Provide an accessor: `props.mode` is read again whenever the parent changes it.
  // `provide(ThemeContext, props.mode)` would hand descendants the value at setup, once.
  provide(ThemeContext, () => props.mode)
  return <>{props.children}</>
}

function ThemedContent() {
  const mode = useContext(ThemeContext) // () => "dark"
  return <div class={() => mode()}>Themed content</div>
}

// Usage
;<ThemeProvider mode="dark">
  <ThemedContent />
</ThemeProvider>
```

:::info
`provide()` must be called during component setup (synchronously inside a component function). For SSR or test contexts outside component lifecycle, use the lower-level `pushContext`/`popContext` APIs.
:::

### withContext

Run `fn` with `ctx` provided — for code outside component setup. On the client the value is provided onto the active component owner; during SSR (no owner) a frame is pushed for the duration of `fn`.

```ts
import { withContext } from '@pyreon/core'

withContext(ThemeContext, { primary: 'red', secondary: 'blue', background: '#fff' }, () => {
  // All useContext(ThemeContext) calls here return the dark theme
  const theme = useContext(ThemeContext)
  console.log(theme.primary) // "red"
})
```

### Real-World Context Patterns

#### Authentication Context

```tsx
interface AuthState {
  user: { id: string; name: string; email: string } | null
  isAuthenticated: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => void
}

const AuthContext = createContext<AuthState>({
  user: null,
  isAuthenticated: false,
  login: async () => {},
  logout: () => {},
})

function AuthProvider(props: { children: VNodeChild }) {
  const user = signal<AuthState['user']>(null)

  const authState: AuthState = {
    get user() {
      return user()
    },
    get isAuthenticated() {
      return user() !== null
    },
    async login(email, password) {
      const res = await fetch('/api/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      user.set(await res.json())
    },
    logout() {
      user.set(null)
    },
  }

  return withContext(AuthContext, authState, () => props.children)
}

// Consuming component
function UserMenu() {
  const auth = useContext(AuthContext)
  return (
    <Show when={() => auth.isAuthenticated} fallback={<LoginButton />}>
      <span>Welcome, {auth.user?.name}</span>
      <button onClick={auth.logout}>Log out</button>
    </Show>
  )
}
```

#### Internationalization Context

```tsx
const I18nContext = createContext<{
  locale: string
  t: (key: string) => string
}>({
  locale: 'en',
  t: (key) => key,
})

function useTranslation() {
  return useContext(I18nContext)
}

function Greeting() {
  const { t } = useTranslation()
  return <h1>{t('greeting.hello')}</h1>
}
```

### SSR Context Isolation

For server-side rendering with concurrent requests, `@pyreon/runtime-server` replaces the default context stack with an `AsyncLocalStorage`-backed provider via `setContextStackProvider()`. This ensures each SSR request has its own isolated context stack. You do not need to call this yourself -- it is handled automatically by the SSR runtime.

### Color Mode

`useColorMode()` is the framework-wide light/dark mode, as an accessor. It is
the one mode every package reads, so `<PyreonUI>`, `@pyreon/charts` and any
component of your own agree on it without wiring:

```tsx
import { ColorModeProvider, useColorMode } from '@pyreon/core'

function Badge() {
  const mode = useColorMode()
  return <span class={() => (mode() === 'dark' ? 'badge-dark' : 'badge-light')}>new</span>
}

<ColorModeProvider mode="dark">
  <Badge />
</ColorModeProvider>
```

The mode resolves nearest first:

1. A `<ColorModeProvider mode>` or `provideColorMode(mode)` above the
   component. `<PyreonUI mode>` provides it, so an app on the UI system needs
   neither.
2. The page's scheme: the CSS `color-scheme` `<html>` declares, when it names
   exactly one. A site with its own theme toggle states it there.
3. `prefers-color-scheme`, live. On the server, light.

`mode` takes `'light'`, `'dark'` or `'system'`, or an accessor over one.
`systemColorMode()` returns the page-and-OS half on its own. On iOS and Android
`useColorMode()` reads the platform scheme, and a literal
`<ColorModeProvider mode="dark">` pins it for its subtree: SwiftUI's
`.environment(\.colorScheme, .dark)`, and on Compose a configuration whose
night bit is set. So components, charts and system controls below it agree, as
on the web. A reactive `mode` cannot be read at compile time; the platform's
scheme applies.

## Refs

Refs provide mutable containers for DOM element references. The runtime sets `ref.current` (or calls a callback ref) once, while the component mounts, and sets it to `null` (or calls the callback with `null`) when the element is removed. This holds for every ref form and for both compiled JSX and `h()`.

A ref fires after its element's children are mounted (or, during hydration, adopted) and its attributes are applied, so it sees the element's rendered content and computed attributes, and anything it adds or removes stays. This holds for a `ref` passed inside a spread (`<div {...props}>`) too. An element's children's refs fire before its own. In a compiled template every ref fires once the whole template is built, so a ref may also see its element's later siblings, which the `h()` path has not mounted yet.

When a ref fires, the element belongs to the page's `document`, so `el.ownerDocument.defaultView` is the window. It may **not yet be in the live document**, though: a subtree is built and then inserted as a whole. Read layout (`getBoundingClientRect`, `getComputedStyle`), focus, or attach observers that need a connected element in `onMount`, as below.

### createRef

```ts
import { createRef } from '@pyreon/core'

interface Ref<T = unknown> {
  current: T | null
}

type RefCallback<T = unknown> = (el: T | null) => void

type RefProp<T = unknown> = Ref<T> | RefCallback<T>

function createRef<T = unknown>(): Ref<T>
```

### Basic Usage

```tsx
import { createRef, onMount } from '@pyreon/core'

function AutoFocusInput() {
  const inputRef = createRef<HTMLInputElement>()

  onMount(() => {
    inputRef.current?.focus()
  })

  return <input ref={inputRef} placeholder="Auto-focused" />
}
```

### Multiple Refs

```tsx
function FormWithRefs() {
  const nameRef = createRef<HTMLInputElement>()
  const emailRef = createRef<HTMLInputElement>()
  const submitRef = createRef<HTMLButtonElement>()

  const focusNext = (current: 'name' | 'email') => {
    if (current === 'name') emailRef.current?.focus()
    else submitRef.current?.focus()
  }

  return (
    <form>
      <input
        ref={nameRef}
        placeholder="Name"
        onKeyDown={(e) => e.key === 'Enter' && focusNext('name')}
      />
      <input
        ref={emailRef}
        placeholder="Email"
        onKeyDown={(e) => e.key === 'Enter' && focusNext('email')}
      />
      <button ref={submitRef} type="submit">
        Submit
      </button>
    </form>
  )
}
```

### Capturing an element into a signal

`ref` also takes a signal's setter, which is the shortest way to make an element reactive state:

```tsx
import { effect, signal } from '@pyreon/reactivity'

function Measured() {
  const box = signal<HTMLDivElement | null>(null)
  effect(() => console.log(box()?.getBoundingClientRect().width))
  return <div ref={box.set}>…</div>
}
```

The compiler binds the method to its signal (`box.set.bind(box)`), because signal methods read `this`. That works for any signal or computed declared in the component (and any the Vite plugin knows from an import). A setter reached through props or an object is not known to the compiler. Pass an arrow for those: `ref={(el) => props.box.set(el)}`.

### Ref Forwarding Pattern

Since refs are plain objects, forwarding them to child components is straightforward:

```tsx
interface FancyInputProps {
  inputRef?: Ref<HTMLInputElement>
  placeholder?: string
}

const FancyInput = defineComponent((props: FancyInputProps) => {
  return (
    <div class="fancy-input">
      <input ref={props.inputRef} placeholder={props.placeholder} />
    </div>
  )
})

// Parent component
function Parent() {
  const ref = createRef<HTMLInputElement>()

  onMount(() => {
    ref.current?.focus()
  })

  return <FancyInput inputRef={ref} placeholder="Type here..." />
}
```

### Canvas Ref Example

```tsx
function DrawingCanvas() {
  const canvasRef = createRef<HTMLCanvasElement>()

  onMount(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!

    ctx.fillStyle = '#007bff'
    ctx.fillRect(10, 10, 100, 100)
  })

  return <canvas ref={canvasRef} width={400} height={300} />
}
```

### elementRef

`elementRef<T>()` returns a value that is both a ref callback and a reader: the runtime calls it as `ref(el)` on mount and `ref(null)` on unmount, and calling it with no argument returns the current element. That means one value can be passed to `ref` and to any hook that takes an element getter. `.current` is also available, so it drops into code written for `createRef`. It is not reactive — reading it does not subscribe.

```tsx
import { elementRef } from '@pyreon/core'
import { useElementSize } from '@pyreon/hooks'

function Panel() {
  const el = elementRef<HTMLDivElement>()
  const size = useElementSize(el) // el is () => HTMLDivElement | null
  return <div ref={el}>{() => size().width}</div>
}
```

### use (directives)

`use(...directives)` composes element behaviours into a single ref callback. A directive is `(el) => cleanup | void`. Falsy entries are skipped, so a directive can be applied conditionally inline. Cleanups run in reverse order (LIFO) when the element is removed, and a re-attach tears down the previous registration first.

```tsx
import { use, type Directive } from '@pyreon/core'

const autoFocus: Directive = (el) => { el.focus() }

const clickOutside = (cb: () => void): Directive => (el) => {
  const h = (e: Event) => { if (!el.contains(e.target as Node)) cb() }
  document.addEventListener('mousedown', h)
  return () => document.removeEventListener('mousedown', h)
}

function Popover(props: { close: () => void; focusOnOpen: boolean }) {
  return <div ref={use(clickOutside(props.close), props.focusOnOpen && autoFocus)} />
}
```

## Control Flow Components

### Show

Conditionally render children based on a reactive condition. The `when` prop accepts a reactive accessor (a function) OR a value. Children render when the value is truthy; the `fallback` renders when falsy.

For reactive cases, pass an accessor (`when={() => signal()}`) so the framework re-evaluates on signal change. The value form (`when={true}`, `when={signal()}`) is accepted for static booleans and to gracefully handle the compiler's signal auto-call (which rewrites bare `when={mySignal}` to `when={mySignal()}`).

<Example file="./examples/core/core-show-toggle" title="Show — toggle swaps the panel for the fallback" />

<PropTable
  title="Show Props"
  props={[
    { name: "when", type: "unknown | (() => unknown)", required: true, description: "Truthy condition. Accessor for reactive cases; value for static cases." },
    { name: "fallback", type: "VNodeChild", description: "Content to render when the condition is falsy." },
    { name: "children", type: "VNodeChild", required: true, description: "Content to render when the condition is truthy." },
  ]}
/>

```tsx
import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function App() {
  const loggedIn = signal(false)

  return (
    <Show when={() => loggedIn()} fallback={<LoginPage />}>
      <Dashboard />
    </Show>
  )
}
```

#### Show with Fallback

```tsx
function UserProfile(props: { userId: () => string | null }) {
  return (
    <Show when={() => props.userId()} fallback={<p>No user selected. Pick one from the list.</p>}>
      <ProfileCard userId={props.userId} />
    </Show>
  )
}
```

#### Nested Show

```tsx
function PermissionGate(props: { children: VNodeChild }) {
  const user = signal<User | null>(null)
  const isAdmin = signal(false)

  return (
    <Show when={() => user()} fallback={<LoginPrompt />}>
      <Show when={() => isAdmin()} fallback={<AccessDenied />}>
        {props.children}
      </Show>
    </Show>
  )
}
```

### Switch / Match

Multi-branch conditional rendering. Evaluates each `Match` child in order and renders the first whose `when()` is truthy. Falls back to the `fallback` prop if no match is found.

<Example file="./examples/core/core-switch-match" title="Switch / Match — cycle the signal, one panel shows at a time" />

```tsx
import { Switch, Match } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function App() {
  const page = signal('home')

  return (
    <Switch fallback={<NotFound />}>
      <Match when={() => page() === 'home'}>
        <HomePage />
      </Match>
      <Match when={() => page() === 'about'}>
        <AboutPage />
      </Match>
      <Match when={() => page() === 'contact'}>
        <ContactPage />
      </Match>
    </Switch>
  )
}
```

#### Switch for Status States

```tsx
function AsyncContent(props: { loading: () => boolean; error: () => string | null }) {
  return (
    <Switch fallback={<div>Ready</div>}>
      <Match when={props.loading}>
        <Spinner />
      </Match>
      <Match when={() => props.error() !== null}>
        <div class="error">{props.error()}</div>
      </Match>
    </Switch>
  )
}
```

#### Switch for Type Discrimination

```tsx
type Notification =
  | { type: 'success'; message: string }
  | { type: 'warning'; message: string }
  | { type: 'error'; message: string; code: number }

function NotificationBanner(props: { notification: () => Notification }) {
  return (
    <Switch>
      <Match when={() => props.notification().type === 'success'}>
        <div class="banner success">{props.notification().message}</div>
      </Match>
      <Match when={() => props.notification().type === 'warning'}>
        <div class="banner warning">{props.notification().message}</div>
      </Match>
      <Match when={() => props.notification().type === 'error'}>
        <div class="banner error">
          Error {(props.notification() as { code: number }).code}: {props.notification().message}
        </div>
      </Match>
    </Switch>
  )
}
```

### For

Efficient reactive list rendering with keyed reconciliation. Unlike a plain `.map()`, `For` never re-creates VNodes for existing keys -- only new keys invoke the render function. Structural mutations (swap, sort, filter) are O(n) key scan + O(k) DOM moves where k is the number of actually displaced entries.

<Example file="./examples/core/core-for-list" title="For — add/remove tiles, keyed reconciliation touches only that row" />

<PropTable
  title="For Props"
  props={[
    { name: "each", type: "readonly T[] | (() => readonly T[])", required: true, description: "The source array, or an accessor returning it (use the accessor form for reactive lists). Readonly arrays (`as const` data, readonly props) are accepted; For never mutates the list." },
    { name: "by", type: "(item: T) => string | number", required: true, description: "Key function for unique, stable identifiers. Receives only the item — no index is passed. Used for reconciliation." },
    { name: "children", type: "(item: T) => VNode", required: true, description: "Render function called once per unique key." },
  ]}
/>

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function TodoList() {
  const todos = signal([
    { id: 1, text: 'Learn Pyreon' },
    { id: 2, text: 'Build something' },
  ])

  return (
    <ul>
      <For each={() => todos()} by={(item) => item.id}>
        {(item) => <li>{item.text}</li>}
      </For>
    </ul>
  )
}
```

:::tip{title="`by`, not `key`"}
Pyreon's `<For>` uses **`by`** (not `key`) — JSX reserves `key` as a special VNode reconciliation prop, so the framework can't read it as a list-keying argument. The `pyreon/for-missing-by` lint rule catches `<For>` without a `by` prop.
:::

#### Keying Strategy

The `by` function must return a unique, stable identifier for each item. Common keying strategies:

```tsx
// Database ID (best)
<For each={() => users()} by={(u) => u.id}>{renderUser}</For>

// Composite key
<For each={() => items()} by={(item) => `${item.category}-${item.id}`}>
  {renderItem}
</For>

// `by` receives only the item. If items have no stable identity,
// attach one before rendering (position keys remount rows on reorder)
const indexed = computed(() => items().map((value, index) => ({ value, index })))
<For each={() => indexed()} by={(e) => e.index}>
  {(e) => renderItem(e.value)}
</For>
```

#### For with Complex Rendering

```tsx
function UserList() {
  const users = signal<User[]>([])
  const selectedId = signal<number | null>(null)

  return (
    <div class="user-list">
      <For each={() => users()} by={(u) => u.id}>
        {(user) => (
          <div
            class={selectedId() === user.id ? 'user selected' : 'user'}
            onClick={() => selectedId.set(user.id)}
          >
            <img src={user.avatar} alt={user.name} />
            <span>{user.name}</span>
            <span class="email">{user.email}</span>
          </div>
        )}
      </For>
    </div>
  )
}
```

### Portal

Renders children into a different DOM node than the current parent tree. Useful for modals, tooltips, dropdowns, and any overlay that needs to escape CSS overflow or stacking context restrictions.

```tsx
import { Portal } from '@pyreon/core'

function Modal(props: { onClose: () => void; children: VNodeChild }) {
  return (
    <Portal target={document.body}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content" onClick={(e) => e.stopPropagation()}>
          {props.children}
          <button onClick={props.onClose}>Close</button>
        </div>
      </div>
    </Portal>
  )
}
```

#### Tooltip with Portal

```tsx
function Tooltip(props: { text: string; children: VNodeChild }) {
  const show = signal(false)
  const position = signal({ top: 0, left: 0 })
  const triggerRef = createRef<HTMLSpanElement>()

  const updatePosition = () => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect) {
      position.set({ top: rect.bottom + 8, left: rect.left })
    }
  }

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={() => {
          updatePosition()
          show.set(true)
        }}
        onMouseLeave={() => show.set(false)}
      >
        {props.children}
      </span>
      <Show when={() => show()}>
        <Portal target={document.body}>
          <div
            class="tooltip"
            style={() => ({
              position: 'fixed',
              top: `${position().top}px`,
              left: `${position().left}px`,
            })}
          >
            {props.text}
          </div>
        </Portal>
      </Show>
    </>
  )
}
```

### Suspense

Shows a fallback while a lazy child component is still loading. Works with the `lazy()` helper from `@pyreon/core` (or `@pyreon/react-compat`).

```tsx
import { Suspense, lazy } from '@pyreon/core'

const HeavyComponent = lazy(() => import('./HeavyComponent'))

function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <HeavyComponent />
    </Suspense>
  )
}
```

#### Suspense with Multiple Lazy Components

```tsx
const Dashboard = lazy(() => import('./Dashboard'))
const Analytics = lazy(() => import('./Analytics'))
const Settings = lazy(() => import('./Settings'))

function App() {
  const page = signal('dashboard')

  return (
    <Suspense fallback={<div class="loading-skeleton" />}>
      <Switch>
        <Match when={() => page() === 'dashboard'}>
          <Dashboard />
        </Match>
        <Match when={() => page() === 'analytics'}>
          <Analytics />
        </Match>
        <Match when={() => page() === 'settings'}>
          <Settings />
        </Match>
      </Switch>
    </Suspense>
  )
}
```

The `Suspense` component checks if a child VNode's type has a `__loading()` signal that returns `true`. While loading, the fallback is displayed; once the module resolves, the actual component renders.

#### Async descendants at any depth

A `lazy()` component (or an `async function` component) does not have to be the *direct* child. Anywhere below a `<Suspense>`, a still-loading one registers with the **nearest** boundary, which shows its fallback until every registered load has settled — the React / Vue model.

```tsx
<Suspense fallback={<Spinner />}>
  <Layout>
    <Sidebar />
    <LazyChart />   {/* suspends the boundary from inside Layout */}
  </Layout>
</Suspense>
```

While it waits, the boundary's content stays **mounted off-screen** (moved into a detached fragment, not torn down), so `Layout` and `Sidebar` keep their DOM and state, and their setup and `onMount` run once. This also applies after the boundary first resolved: a descendant that starts loading later (a `<Show>` flipping to a lazy component) brings the fallback back, and the content returns with its state intact — a field the user typed into keeps its text. Focus inside the content is lost while it is off-screen.

An inner `<Suspense>` catches its own descendants; the outer one is not affected. Hydration never shows a fallback over server-rendered content: the server already waited for every lazy, and the still-loading ones keep their server nodes until their chunk lands.

### ErrorBoundary

Catches errors thrown by child components and renders a fallback UI instead of crashing the entire tree. Also reports caught errors to any registered telemetry handlers.

<Example file="./examples/core/core-error-boundary" title="ErrorBoundary — break shows the fallback, reset recovers" />

```tsx
import { ErrorBoundary } from '@pyreon/core'

function App() {
  return (
    <ErrorBoundary
      fallback={(err, reset) => (
        <div class="error-panel">
          <h2>Something went wrong</h2>
          <p>{String(err)}</p>
          <button onClick={reset}>Try again</button>
        </div>
      )}
    >
      <RiskyComponent />
    </ErrorBoundary>
  )
}
```

The `fallback` function receives:

- `err` -- the caught error value
- `reset()` -- a function that clears the error state and re-renders children

#### Nested Error Boundaries

```tsx
function App() {
  return (
    <ErrorBoundary fallback={(err) => <AppCrashScreen error={err} />}>
      <Header />
      <main>
        <ErrorBoundary
          fallback={(err, reset) => (
            <div>
              <p>Widget failed: {String(err)}</p>
              <button onClick={reset}>Retry</button>
            </div>
          )}
        >
          <UnstableWidget />
        </ErrorBoundary>
        <StableContent />
      </main>
    </ErrorBoundary>
  )
}
```

Inner boundaries catch errors first. If an inner boundary is already in an error state (it has already caught one error), the error propagates to the next outer boundary.

#### What a boundary does not catch: `redirect()` and `notFound()`

`redirect()` and `notFound()` from `@pyreon/router` are flow control, not errors, so an `ErrorBoundary` passes them on to the boundary outside it. A `notFound()` thrown by a component reaches the nearest `NotFoundBoundary` even through plain error boundaries between the two. A `redirect()` thrown while a component renders on the server is answered as a redirect (string mode; in stream mode the response has already started, so throw it from a loader).

#### Server rendering

A boundary also works while the server renders (`renderToString`, `renderToStream`, and so every SSR, ISR and SSG page). When a descendant throws, the server renders the boundary's fallback in its place and the rest of the page is unchanged. The error is reported once per request, with the error thrown: to `registerErrorHandler`, to the request handler's `onError` (`createHandler`, zero's `createServer`) and to the server log (`[Pyreon SSR] <ErrorBoundary> caught an error…`, in production too). A fallback that rethrows the same error is not reported again.

- **Status.** A route's own error page (its `errorComponent`, zero's `_error.tsx` or a page's `error` export) standing in for the page answers **500**; a `NotFoundBoundary` that caught a component's `notFound()` answers **404** (flow control: not reported to `onError`, as a loader's `notFound()`); any other boundary keeps the page's status (a small failed part of a working page answers 200). When several apply the higher wins, and a boundary inside a part that an enclosing boundary replaced does not count. String mode always; stream mode when the boundary showed its fallback before the headers went out (below).
- Nothing of the failed children reaches the HTML. In string mode they are rendered first and dropped on failure. In stream mode a boundary holds its children back only until the shell's next real wait (an awaited async component, a loading `lazy()`, a Promise child): a failure before then renders the fallback in their place, and at that wait the boundary is released, so the content in front of it streams out at once instead of waiting behind the slow child. A failure after the release cannot take back what went out. The stream closes every element, range and list the failure left open (a throw from an expression inside elements that already went out included), and the rest of the children finish. Then the fallback goes out as markup in a `<template>`, with a small inline script (carrying the CSP nonce) that replaces the boundary's whole range with it. The browser's parser builds the fallback, so the swap needs no Trusted Types policy (`require-trusted-types-for 'script'`). A boundary inside a `<table>` (rows straight in a `<table>` too, where the parser inserts the `<tbody>`), a `<select>`, an `<svg>` or a `<math>` ends up as string mode renders it. Inside `<svg>` or `<math>` neither a template nor an inline script is an HTML element, so both are written once the stream is back in HTML content (after the foreign root closes, or when the shell ends). One limit: a fallback whose raw HTML (`dangerouslySetInnerHTML`) holds a `</template` end tag goes as a JS string, which only an HTML sink parses; under Trusted Types that swap is refused (one CSP report) and the page keeps the partial content. The document ends up as string mode renders it, and hydration adopts the fallback. The error is reported once, as a caught error. Without scripts the reader sees the partial content with the failed part missing. A boundary inside a late `<Suspense>` boundary's content is never released (that content is itself held until it is complete). What the failed children registered with `useHead()` or `provide()` is dropped with them.
- In production the fallback receives a generic `Error` (*"[Pyreon] This part of the page failed to render on the server…"*), never the thrown one, so no error detail reaches the HTML. In development it receives the thrown error.
- Hydration keeps the server's fallback. The server marks the boundary, and in the browser it starts in its error state with the same error value (the generic one in production, an `Error` with the same name and message in development), so it adopts the fallback's nodes without a mismatch and does not run the failed children again. Its `reset()` renders the children in the browser. A route's error page and a `NotFoundBoundary` do the same, so an input in the fallback keeps what the visitor typed and the focus.
- A page that showed a fallback is complete but is not the page, so it is never kept as one. **Its response** (`@pyreon/server`, `@pyreon/zero`, dev included) answers `Cache-Control: no-store`, overriding the shared caching a middleware or route rule set, and drops `CDN-Cache-Control`, `Surrogate-Control` and the other shared-cache headers (the list the per-visitor rule uses). In string mode that holds for every failure. In stream mode it holds when the boundary showed its fallback before the headers went out. A boundary holds its children back until the shell's first real wait, until it holds 4 KB of them, or until they finish, and the response waits for the stream's first chunk, which goes out at the same points; so a page whose content is synchronous streams as early as one without a boundary. A failure after the boundary let its children go cannot change headers already sent: the fallback is swapped in by script, and the response keeps the status and headers it had. That page is not the page either, so ISR does not store it and prerendering does not write it. The same holds for a route's error page that renders after the headers went out (an async layout above the route awaited first, which sends them, or the route failed after its boundary was released): it is swapped in, and the response answers 200 with whatever cache header the app set. ISR never stores it, but an app that sets a public `Cache-Control` on streamed pages should know that a shared cache can keep such a page. This is a limit of streaming, not something a later fix can remove: the status line and the headers go out with the first chunk, before the failure exists, and a response cannot take them back. Holding the headers until every route boundary finished would remove streaming from those pages, and answering `no-store` up front would remove shared caching from every streamed page. To keep such a page out of shared caches, render it in string mode (zero's default) or do not set a public `Cache-Control` on streamed pages. **ISR** never stores it: on a first render it is answered (`x-isr-cache: BYPASS`) and the next request renders again, and a revalidation that shows a fallback keeps the good page already stored. **Prerendering** (SSG) does not write it: the path fails and the build records it in `_pyreon-ssg-errors.json` (and `onPathError` runs), as the thrown error failed it before boundaries worked on the server.
- A late `<Suspense>` boundary (stream mode) whose children throw after the shell was sent keeps its own fallback: the error boundary around it was already written. In the browser the children render again during hydration, and the error boundary takes the error there if they throw again.

#### Microtask-deferred error.set

When the boundary catches an error, the internal `error.set(err)` call is deferred to a microtask via the batch system's two-tier flush. This is what makes the boundary safely usable even when the error fires inside the same effect run that mounted the throwing child — the next pass of the flush sees the error signal change and mounts the fallback. No synchronous `handling` flag, no `queueMicrotask` workaround — both were removed when the structural fix in `packages/core/reactivity/src/batch.ts` landed (PR #381 + #433). See `.agents/rules/anti-patterns.md` → "Re-entrant signal write inside the same effect's batch flush".

#### Error Boundary Internals

`ErrorBoundary` provides its handler through context during setup, so the boundary a throw reaches is the one that encloses the component in the tree, never a sibling that happens to be mounted. When a child component throws during mount, `dispatchToErrorBoundary()` resolves the nearest handler through the context owner chain and invokes it. Code that fails after mount (a `<Defer>` chunk that rejects, an async component) resolves its boundary at setup and hands it the error when it fails. The handler stores the error in a signal; when the signal becomes non-null, the fallback renders instead of the children.

### Async

`<Async of={source}>` renders one of pending / error / empty / data from any async-shaped source. `of` is structural (`AsyncLike<T>`: `isPending`, `isError`, `error`, `data` accessors), so `@pyreon/query` results and `@pyreon/http` resources work without `@pyreon/core` depending on either. All branches re-evaluate when the source changes.

```tsx
import { Async } from '@pyreon/core'

<Async
  of={todos}
  pending={<Spinner />}
  error={(e) => <p>Failed: {String(e)}</p>}
  empty="No todos yet."
>
  {(rows) => <ul>{rows.map((r) => <li>{r.title}</li>)}</ul>}
</Async>
```

- `error` has no default: an error from a reactive re-run is not catchable by `<ErrorBoundary>`, so `<Async>` renders nothing and warns once in development when `error` is omitted.
- `empty` renders for `null`/`undefined` data, and for an empty array when `empty` is given. Without `empty`, an empty array is passed to `children`.

## Dynamic

Renders a component or HTML element dynamically based on a reactive value. Useful for rendering polymorphic components or switching between element types at runtime.

```tsx
import { Dynamic } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

// Dynamic component
const currentView = signal<'home' | 'settings'>('home')
const views = { home: HomePage, settings: SettingsPage }

function App() {
  return <Dynamic component={views[currentView()]} />
}
```

```tsx
// Dynamic HTML element
const tag = signal<'h1' | 'h2' | 'p'>('h1')

function Heading(props: { text: string }) {
  return (
    <Dynamic component={tag()} class="heading">
      {props.text}
    </Dynamic>
  )
}
```

### DynamicProps

```ts
interface DynamicProps extends Props {
  /** Component function or HTML tag name to render */
  component: ComponentFn | string
}
```

All other props are forwarded to the resolved component or element. If `component` is falsy, `Dynamic` returns `null`.

## lazy

Lazily load a component module. Returns a wrapper component that renders nothing while loading and the resolved component once ready — whether or not a `Suspense` is around it. Pairs with `Suspense` to show a fallback during loading.

```tsx
import { lazy, Suspense } from '@pyreon/core'

const HeavyChart = lazy(() => import('./HeavyChart'))

function Dashboard() {
  return (
    <Suspense fallback={<div>Loading chart...</div>}>
      <HeavyChart data={chartData()} />
    </Suspense>
  )
}
```

### How lazy Works

1. `lazy()` itself loads nothing. The dynamic `import()` starts on first use: the first render, a `Suspense` (or the SSR / hydration renderer) checking whether it is still loading, or an explicit `preload()`. A lazy for a component that only renders in some states downloads nothing until it does.
2. The wrapper renders through an accessor: nothing while loading, the component once the module resolves. It exposes a `__loading()` signal that returns `true` meanwhile, and a `__load()` promise that settles when the import does.
3. `Suspense` detects `__loading()` and renders the fallback instead.
4. Once the module resolves, the signal flips and `Suspense` renders the actual component.
5. If the import fails, the error is thrown during rendering and can be caught by `ErrorBoundary` (a failure that arrives after the wrapper mounted reaches the boundary too).
6. A failed import is retried. The render that meets the failure throws it once; the next use — the boundary's `reset()` rendering it again, a later mount, the next server request, `preload()` — calls the loader again, so a dropped request or a flaky network does not leave the component broken until a full reload. A retry cannot bring back a chunk that a deploy removed: its hashed URL keeps failing, and only a page reload fetches the new one.
   In the browser, one failed import is one failure for every place on the page that waited for it: each of them shows it (to its own `ErrorBoundary`, if it has one), and the loader is not called again until one of the uses above.
7. Because nothing loads before first use, a lazy that is first rendered inside another lazy's chunk starts loading only after that chunk has loaded and rendered. To fetch both at once, call the inner component's `preload()` early.

The `lazy` exported by `@pyreon/react-compat` and `@pyreon/preact-compat` is this one, so it also loads on first use and retries a failed load.

To start the download before the component renders (on hover, on idle), call `preload()`. It returns a promise that settles when the load has (it never rejects):

```tsx
const Settings = lazy(() => import('./Settings'))

<a href="/settings" onPointerEnter={() => Settings.preload()}>Settings</a>
```

### lazy and SSR / hydration

On the server, `renderToString` and `renderToStream` wait for a still-loading chunk, so the HTML carries the real content. If the client's chunk has NOT landed when `hydrateRoot` reaches the component, the server's nodes stay exactly where they are (no fallback, no empty gap) and are hydrated in place once the chunk lands — keeping node identity, focus and typed input. Preloading is still worth doing to make the page interactive sooner, but it is no longer needed for correctness.

The server output of a lazy is bracketed `<!--$-->…<!--/$-->`, the same range markers any reactive child gets: that range is what hydration keeps standing while the chunk loads.

```ts
function lazy<P extends Props>(
  load: () => Promise<{ default: ComponentFn<P> }>,
): LazyComponent<P> & { preload: () => Promise<void> }
```

`lazy` takes no options. Route components use `@pyreon/router`'s own `lazy(loader, { loading, error })`, a different function that returns a route descriptor.

## Defer

Lazy-load a chunk when a trigger condition is met. `Defer` collapses the `lazy()` + `Suspense` + observer boilerplate into a single component, and only fetches the chunk when one of three triggers fires — not on initial render.

Where `lazy()` starts its dynamic `import()` immediately at module evaluation time, `Defer` holds the import until the trigger fires. That makes it the right tool for code that should not be in the main bundle _and_ should not even be fetched until the user needs it: modals, below-the-fold content, non-critical dashboards.

```tsx
import { Defer } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const open = signal(false)

function Page() {
  return (
    <>
      <button onClick={() => open.set(true)}>Delete account</button>

      {/* The modal chunk is fetched only after the button is clicked. */}
      <Defer chunk={() => import('./ConfirmDeleteModal')} when={open}>
        {(Modal) => <Modal onClose={() => open.set(false)} />}
      </Defer>
    </>
  )
}
```

### Trigger modes

Exactly one of the three triggers is supplied per `<Defer>`. `when` is mutually exclusive with `on`.

- **`when={open}`** -- signal-driven. Load the chunk when the condition becomes truthy. Like `<Show when>`, it takes a value or an accessor: `when={open}` (a signal or computed, also a component-local one), `when={open()}` and `when={() => open()}` all stay reactive. Repeated truthy emissions are no-ops; the chunk loads exactly once per `Defer` instance even if the condition oscillates (e.g. a modal that opens, closes, then opens again). This is the modal / on-demand-panel pattern.
- **`on="visible"`** -- viewport-driven. Load the chunk when the wrapper scrolls into view, detected with an `IntersectionObserver`. Tune the pre-load distance with `rootMargin` (default `'200px'`, so the chunk usually finishes loading before the user reaches it). Best for below-the-fold content like a comments section.
- **`on="idle"`** -- idle-driven. Load the chunk during browser idle time via `requestIdleCallback`. Best for non-critical work that should warm up after the page is interactive but doesn't block anything.

```tsx
// Viewport-driven (below-the-fold)
<Defer chunk={() => import('./Comments')} on="visible" rootMargin="300px">
  {(Comments) => <Comments postId={postId()} />}
</Defer>

// Idle-driven (non-critical)
<Defer chunk={() => import('./Analytics')} on="idle">
  {(Dashboard) => <Dashboard />}
</Defer>
```

In SSR or non-browser environments where `IntersectionObserver` / `requestIdleCallback` are unavailable, the `on="visible"` and `on="idle"` triggers fall back to loading the chunk eagerly so the component still renders.

### DeferProps

```ts
interface DeferProps<P extends Props> {
  /**
   * Dynamic import to lazy-load. The literal `import('./X')` is what the
   * bundler sees when emitting chunks -- using a variable here defeats
   * code splitting. Optional only because the compiler-driven inline form
   * synthesizes it; the explicit form requires it.
   */
  chunk?: () => Promise<{ default: ComponentFn<P> } | ComponentFn<P>>
  /** Signal-driven trigger -- load when truthy. A value or an accessor. Mutually exclusive with `on`. */
  when?: unknown | (() => unknown)
  /** Viewport / idle trigger. Mutually exclusive with `when`. */
  on?: 'visible' | 'idle'
  /**
   * Render-prop receiving the loaded component, for prop forwarding.
   * Defaults to `<Component />` with no props if omitted. The inline
   * (compiler-driven) form passes raw JSX here -- see below.
   */
  children?: ((Component: ComponentFn<P>) => VNodeChild) | VNodeChild
  /** Shown while the chunk is loading. Defaults to `null`. */
  fallback?: VNodeChild
  /** `IntersectionObserver` rootMargin for `on="visible"`. Default `'200px'`. */
  rootMargin?: string
}
```

A rejected `chunk()` (offline, a deploy replaced the hashed file) goes to the enclosing `ErrorBoundary` like any other render error, whether the load started at mount or later. `reset()` remounts the `Defer`, which retries the load. Without a boundary the failure is reported to `registerErrorHandler`, logged in development, and the slot renders nothing:

```tsx
<ErrorBoundary fallback={(err, reset) => <ChunkFailed error={err} retry={reset} />}>
  <Defer chunk={() => import('./Editor')} when={editing}>
    {(Editor) => <Editor />}
  </Defer>
</ErrorBoundary>
```

### Inline children (compiler-driven)

The explicit form above always works at runtime. With `@pyreon/vite-plugin` enabled, you can also write the **inline form** -- drop the `chunk` prop and the render-prop, and just put the component as a JSX child:

```tsx
import { Defer } from '@pyreon/core'
import { ConfirmDeleteModal } from './ConfirmDeleteModal'

function Page() {
  return (
    <Defer when={open}>
      <ConfirmDeleteModal onClose={() => open.set(false)} count={selectedCount} />
    </Defer>
  )
}
```

At build time, `@pyreon/compiler`'s `transformDeferInline` pass (which runs in the Vite plugin's `transform()` hook, _before_ the JSX-to-runtime transform) rewrites this into the explicit form:

```tsx
<Defer
  when={open}
  chunk={() => import('./ConfirmDeleteModal').then((__m) => ({ default: __m.ConfirmDeleteModal }))}
>
  {(__C) => <__C onClose={() => open.set(false)} count={selectedCount} />}
</Defer>
```

It then **removes the static `import { ConfirmDeleteModal } from './ConfirmDeleteModal'`** -- without this, the bundler would statically include the module and the dynamic import would become a no-op chunk. Props, event handlers, and closure-captured signals (`onClose`, `count` above) pass through verbatim into the synthesized render-prop body; closure capture works naturally because the render-prop arrow lexically captures the surrounding scope. The trigger props (`when`, `on`, `rootMargin`, `fallback`) pass through unchanged.

Supported import shapes for the inline child:

- Default import -- `import Modal from './Modal'`
- Named import -- `import { Modal } from './Modal'`
- Renamed import -- `import { Modal as M } from './Modal'; <M />` (the chunk extracts the _original_ exported name)
- Namespace import -- `import * as M from './Modal'; <M.Modal />`
- Multi-specifier imports -- only the deferred binding is removed; siblings (`import { Modal, Other }`) stay intact

The transform is intentionally conservative. It bails (leaving the source unchanged and emitting a compile-time warning) when the child is not a single component element, when the imported binding is also used elsewhere in the file (the bundler would static-bundle it anyway), or for member expressions deeper than depth-1 (`<M.Sub.Modal />`). When it bails, fall back to the explicit `chunk`-prop form. The inline form is a JS-fallback-compiler feature; running tests through a bundler without `@pyreon/vite-plugin` reaches the runtime without a synthesized `chunk` and throws a clear actionable error pointing at both forms.

### Defer vs lazy / Suspense

| Need                                                | Use                                                    |
| --------------------------------------------------- | ------------------------------------------------------ |
| Split a route / always-rendered heavy component     | `lazy()` + `Suspense` (import starts immediately)      |
| Code that shouldn't load until a condition / scroll | `Defer` with `when` / `on="visible"` / `on="idle"`     |
| Show a loading UI for either                        | `Suspense` (for `lazy()`) or `Defer`'s `fallback` prop |

`Defer` is not a replacement for `lazy()` -- `lazy()` is for "this component is always part of the render but I want it in its own chunk", `Defer` is for "don't even fetch this until the trigger fires". Both compose with `ErrorBoundary` for chunk-load failure recovery.

## mapArray

Keyed reactive list mapping that creates each mapped item exactly once per key and reuses it across updates. When the source array is reordered or partially changed, only new keys invoke `map()`; existing entries return the cached result. Removed keys are evicted from the cache.

```ts
import { mapArray } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const items = signal([
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
])

const mapped = mapArray(
  items,
  (item) => item.id,
  (item) => ({ ...item, uppercaseName: item.name.toUpperCase() }),
)

// mapped() returns the mapped array, reusing cached entries for unchanged keys
console.log(mapped())
// [{ id: 1, name: "Alice", uppercaseName: "ALICE" }, ...]
```

### mapArray for DOM Node Caching

```ts
const nodes = mapArray(
  items,
  (item) => item.id,
  (item) => {
    const el = document.createElement('div')
    el.textContent = item.name
    el.className = 'list-item'
    return el
  },
)

// nodes() returns the same DOM elements for unchanged keys
// Only creates new elements for new keys
```

### API Signature

```ts
function mapArray<T, U>(
  source: () => T[],
  getKey: (item: T) => string | number,
  map: (item: T) => U,
): () => U[]
```

## Prop Utilities

### splitProps

Split a props object into two parts: one with the specified keys, and one with the rest. Both parts preserve reactivity -- accessing a property on either part reads the original prop.

```tsx
import { splitProps } from '@pyreon/core'

function Button(props: { label: string; icon?: string } & PyreonHTMLAttributes<HTMLButtonElement>) {
  const [own, html] = splitProps(props, ['label', 'icon'])

  return (
    <button {...html}>
      <Show when={() => !!own.icon}>
        <Icon name={own.icon!} />
      </Show>
      {own.label}
    </button>
  )
}
```

```ts
function splitProps<T extends object, K extends keyof T>(
  props: T,
  keys: K[],
): [Pick<T, K>, Omit<T, K>]
```

### mergeProps

Merge multiple props objects into one, with later sources overriding earlier ones. The merged object is lazy -- property reads go through the original sources, preserving reactivity.

```tsx
import { mergeProps } from '@pyreon/core'

function Button(props: { size?: 'sm' | 'md' | 'lg'; variant?: string }) {
  const merged = mergeProps({ size: 'md', variant: 'primary' }, props)

  return <button class={`btn-${merged.size} btn-${merged.variant}`}>{merged.children}</button>
}
```

```ts
function mergeProps<T extends object[]>(...sources: T): MergedProps<T>
```

### createUniqueId

Generate a unique string ID that is stable across server and client renders. Use this for linking labels to inputs, ARIA attributes, and other cases where you need a deterministic unique ID.

```tsx
import { createUniqueId } from '@pyreon/core'

function LabeledInput(props: { label: string }) {
  const id = createUniqueId()

  return (
    <div>
      <label for={id}>{props.label}</label>
      <input id={id} />
    </div>
  )
}
```

```ts
function createUniqueId(): string
```

### Other exports

| Export | Purpose |
| --- | --- |
| `makeReactiveProps(raw)` | Converts compiler-emitted `_rp` prop thunks into getters (what the renderer does before calling a component). |
| `removeUndefinedProps(props)` | Drops `undefined` keys while keeping getter-backed (reactive) props live. |
| `useControllableState({ value, defaultValue, onChange })` | Controlled/uncontrolled state; `value` is a getter. Returns `[get, set]`. |
| `useProvidedColorMode()` | The app's explicitly chosen color mode as an accessor, or `undefined` when the app follows the system default. |
| `isClient` / `isServer` | Environment flags (`isServer = typeof document === 'undefined'`), re-exported from `@pyreon/reactivity`. |
| `defineCrossModuleState(key, init)` | One shared state object per JS heap, even when a module is loaded twice. Re-exported from `@pyreon/reactivity`. |
| `normalizeStyleValue`, `toKebabCase`, `CSS_UNITLESS` | The style normalization the renderer uses (number → `px` unless unitless). |
| `reportError(ctx)` | Dispatches an `ErrorContext` to every handler registered with `registerErrorHandler`. |
| `isUnsafeUrl`, `isUrlAttr`, `URL_ATTRS` | The URL guard used for `href`/`src`-like attributes. |
| `nativeCompat` | Marks a component to bypass compat-mode wrapping. See [nativeCompat](/docs/native-compat). |

## Telemetry

Register global error handlers for monitoring and reporting. This integrates with services like Sentry, Datadog, or custom error tracking.

### registerErrorHandler

```ts
import { registerErrorHandler } from '@pyreon/core'
import * as Sentry from '@sentry/browser'

const unregister = registerErrorHandler((ctx) => {
  Sentry.captureException(ctx.error, {
    extra: {
      component: ctx.component,
      phase: ctx.phase,
      timestamp: ctx.timestamp,
    },
  })
})

// Later: remove the handler
unregister()
```

Register at startup: a handler is global and receives every error. On a server, a handler registered during a request (in a component, middleware or a loader) is removed when that request ends, so a per-request registration cannot grow the list. A startup registration stays until you call `unregister()`.

### ErrorContext Interface

```ts
interface ErrorContext {
  /** Component function name, or "Anonymous" */
  component: string
  /** Lifecycle phase where the error occurred */
  phase: 'setup' | 'render' | 'mount' | 'unmount' | 'effect'
  /** The thrown value */
  error: unknown
  /** Unix timestamp (ms) */
  timestamp: number
  /** Component props at the time of the error */
  props?: Record<string, unknown>
}
```

#### Errors thrown during unmount

A throw from user code while a component unmounts never stops the rest of the teardown; it is logged and reported, and how it is labelled depends on where the code was registered:

| Thrown by | Logged as | `component` / `phase` |
| --- | --- | --- |
| an `onUnmount` hook, or the cleanup an `onMount` callback returned | `[Pyreon] Error in onUnmount hook of <Name>` | `Name` / `'unmount'` |
| a ref callback receiving `null`, or an object ref's `current` setter | `[Pyreon] Error in ref callback` | `'ref callback'` / `'unmount'` |
| an `onCleanup` registered inside `onMount`, or inside an `effect()` | `[pyreon] Unhandled effect error` | `'Effect'` / `'effect'` |

The last row goes through the reactivity error handler (`setErrorHandler`), which has no component: `EffectScope.stop()` runs those cleanups and cannot name the component that owns the scope. Use `onUnmount` (or return a cleanup from `onMount`) when the report should carry the component's name.

A ref also receives `null` when a dynamic spread (`<div {...props()}>`) re-applies with a new props object. A throw there is reported with `phase: 'unmount'` too: it is the release of that ref, even though the element stays.

### Multiple Error Handlers

You can register multiple handlers. Each receives every error independently:

```ts
// Console logging
registerErrorHandler((ctx) => {
  console.error(`[${ctx.phase}] ${ctx.component}:`, ctx.error)
})

// Analytics
registerErrorHandler((ctx) => {
  analytics.track('component_error', {
    component: ctx.component,
    phase: ctx.phase,
  })
})

// Custom error service
registerErrorHandler((ctx) => {
  errorService.report(ctx.error, { component: ctx.component })
})
```

Handler errors are silently swallowed -- a failing handler never propagates back into the framework.

## Real-World Component Examples

### Form Component

```tsx
import { defineComponent, createRef, onMount } from '@pyreon/core'
import { signal, effect } from '@pyreon/reactivity'

interface FormField {
  value: string
  error: string | null
  touched: boolean
}

const ContactForm = defineComponent(() => {
  const name = signal<FormField>({ value: '', error: null, touched: false })
  const email = signal<FormField>({ value: '', error: null, touched: false })
  const message = signal<FormField>({ value: '', error: null, touched: false })
  const submitting = signal(false)
  const submitted = signal(false)

  const validate = (field: string, value: string): string | null => {
    if (field === 'name' && value.length < 2) return 'Name must be at least 2 characters'
    if (field === 'email' && !value.includes('@')) return 'Invalid email address'
    if (field === 'message' && value.length < 10) return 'Message must be at least 10 characters'
    return null
  }

  const updateField = (sig: typeof name, field: string, value: string) => {
    sig.set({
      value,
      error: validate(field, value),
      touched: true,
    })
  }

  // Built outside the JSX: inside JSX the compiler reads a bare signal as its
  // value (`name` → `name()`), so code that passes the signal ITSELF lives here.
  const onName = (e: InputEvent & { currentTarget: HTMLInputElement }) =>
    updateField(name, 'name', e.currentTarget.value)
  const onEmail = (e: InputEvent & { currentTarget: HTMLInputElement }) =>
    updateField(email, 'email', e.currentTarget.value)
  const onMessage = (e: InputEvent & { currentTarget: HTMLTextAreaElement }) =>
    updateField(message, 'message', e.currentTarget.value)

  const isValid = () =>
    !name().error &&
    !email().error &&
    !message().error &&
    name().touched &&
    email().touched &&
    message().touched

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault()
    if (!isValid()) return

    submitting.set(true)
    try {
      await fetch('/api/contact', {
        method: 'POST',
        body: JSON.stringify({
          name: name().value,
          email: email().value,
          message: message().value,
        }),
      })
      submitted.set(true)
    } finally {
      submitting.set(false)
    }
  }

  return (
    <Show when={() => !submitted()} fallback={<p>Thank you for your message!</p>}>
      <form onSubmit={handleSubmit}>
        <div>
          <label>Name</label>
          <input
            value={name().value}
            onInput={onName}
          />
          <Show when={() => name().touched && name().error}>
            <span class="error">{name().error}</span>
          </Show>
        </div>
        <div>
          <label>Email</label>
          <input
            type="email"
            value={email().value}
            onInput={onEmail}
          />
          <Show when={() => email().touched && email().error}>
            <span class="error">{email().error}</span>
          </Show>
        </div>
        <div>
          <label>Message</label>
          <textarea
            value={message().value}
            onInput={onMessage}
          />
          <Show when={() => message().touched && message().error}>
            <span class="error">{message().error}</span>
          </Show>
        </div>
        <button type="submit" disabled={!isValid() || submitting()}>
          {submitting() ? 'Sending...' : 'Send'}
        </button>
      </form>
    </Show>
  )
})
```

### Modal Component

```tsx
const Modal = defineComponent(
  (props: { open: () => boolean; onClose: () => void; title: string; children?: VNodeChild }) => {
    // Close on Escape
    onMount(() => {
      const handler = (e: KeyboardEvent) => {
        if (e.key === 'Escape') props.onClose()
      }
      document.addEventListener('keydown', handler)
      return () => document.removeEventListener('keydown', handler)
    })

    return (
      <Show when={props.open}>
        <Portal target={document.body}>
          <div class="modal-backdrop" onClick={props.onClose}>
            <div class="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
              <div class="modal-header">
                <h2>{props.title}</h2>
                <button onClick={props.onClose} aria-label="Close">
                  &times;
                </button>
              </div>
              <div class="modal-body">{props.children}</div>
            </div>
          </div>
        </Portal>
      </Show>
    )
  },
)
```

### Tabs Component

```tsx
const Tabs = defineComponent(
  (props: {
    tabs: Array<{ id: string; label: string; content: VNodeChild }>
    defaultTab?: string
  }) => {
    const activeTab = signal(props.defaultTab ?? props.tabs[0]?.id ?? '')

    return (
      <div class="tabs">
        <div class="tab-list" role="tablist">
          {props.tabs.map((tab) => (
            <button
              role="tab"
              class={activeTab() === tab.id ? 'tab active' : 'tab'}
              aria-selected={() => activeTab() === tab.id}
              onClick={() => activeTab.set(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div class="tab-panel" role="tabpanel">
          <Switch>
            {props.tabs.map((tab) => (
              <Match when={() => activeTab() === tab.id}>{tab.content}</Match>
            ))}
          </Switch>
        </div>
      </div>
    )
  },
)
```

### Accordion Component

```tsx
const Accordion = defineComponent(
  (props: {
    items: Array<{ id: string; title: string; content: VNodeChild }>
    multiple?: boolean
  }) => {
    const openItems = signal<Set<string>>(new Set())

    const toggle = (id: string) => {
      openItems.update((current) => {
        const next = new Set(current)
        if (next.has(id)) {
          next.delete(id)
        } else {
          if (!props.multiple) next.clear()
          next.add(id)
        }
        return next
      })
    }

    return (
      <div class="accordion">
        {props.items.map((item) => (
          <div class="accordion-item">
            <button
              class="accordion-header"
              onClick={() => toggle(item.id)}
              aria-expanded={() => openItems().has(item.id)}
            >
              {item.title}
              <span class={openItems().has(item.id) ? 'icon open' : 'icon'}>&#9660;</span>
            </button>
            <Show when={() => openItems().has(item.id)}>
              <div class="accordion-body">{item.content}</div>
            </Show>
          </div>
        ))}
      </div>
    )
  },
)
```

## Internal APIs

These APIs are used by the renderer and are not intended for application code. They live on the internal `@pyreon/core/internal` subpath (no semver promise), together with `setContextStackProvider`, `getContextStackLength`, `removeContextFrame` and `REACTIVE_PROP`.

### runWithHooks

Runs a component function in a tracked context so lifecycle hooks registered inside it are captured. Called by the renderer, not user code.

```ts
function runWithHooks<P extends Props>(
  fn: ComponentFn<P>,
  props: P,
): { vnode: VNodeChild; hooks: LifecycleHooks }
```

### propagateError

Walk up error handlers collected during component rendering. Returns `true` if any handler marked the error as handled.

### dispatchToErrorBoundary

Dispatch an error to the nearest active `ErrorBoundary`. Returns `true` if the boundary handled it.

## Exports Summary

<APICard name="defineComponent" type="function" signature={"defineComponent<P extends object>(fn: ComponentFn<P>): ComponentFn<P>"} description="Identity helper for typing a component; returns `fn` unchanged." />

<APICard name="h" type="function" signature="h(type: string | ComponentFn | symbol, props: Props | null, ...children: VNodeChild[]): VNode" description="Hyperscript function and JSX compile target. Creates VNode objects that describe the UI tree." />

<APICard name="Show" type="component" signature={"Show(props: { when: unknown | (() => unknown); fallback?: VNodeChild; children?: VNodeChild }): VNode"} description="Conditionally renders children when `when` (a value, or an accessor for reactive conditions) is truthy. Renders `fallback` otherwise." />

<APICard name="For" type="component" signature={"For<T>(props: { each: readonly T[] | (() => readonly T[]); by: (item: T) => string | number; children: (item: T) => VNode | NativeItem }): VNode"} description="Keyed reactive list rendering with O(n) reconciliation. Only new keys invoke the render function; existing keys reuse cached VNodes." />

<APICard name="Switch/Match" type="component" signature="Switch(props: { fallback?: VNodeChild; children: Match[] }): VNode" description="Multi-branch conditional rendering. Evaluates each Match child in order and renders the first whose `when()` is truthy." />

<APICard name="Portal" type="component" signature="Portal(props: { target: Element; children: VNodeChild }): VNode" description="Renders children into a different DOM node, escaping the current parent tree. Useful for modals, tooltips, and overlays." />

<APICard name="Suspense" type="component" signature="Suspense(props: { fallback: VNodeChild; children: VNodeChild }): VNode" description="Shows a fallback while lazy child components are loading. Detects the `__loading()` signal on lazy component types." />

<APICard name="ErrorBoundary" type="component" signature={"ErrorBoundary(props: { fallback: (err: unknown, reset: () => void) => VNodeChild; children: VNodeChild }): VNode"} description="Catches errors thrown by child components and renders a fallback UI with an optional reset function." />

<APICard name="createRef" type="function" signature={"createRef<T = unknown>(): Ref<T>"} description="Creates a mutable ref container ({ current: T | null }) for holding DOM element references. The runtime sets and clears `current` automatically." />

<APICard name="provide/inject" type="function" signature={"createContext<T>(defaultValue: T): Context<T> / useContext<T>(ctx: Context<T>): T / withContext<T>(ctx: Context<T>, value: T, fn: () => void): void"} description="Context system for dependency injection without prop-drilling. Create a context, provide values down the tree, and read the nearest value with useContext." />

<APICard name="onMount" type="hook" signature={"onMount(callback: () => void | (() => void)): void"} description="Registers a callback to run after the component mounts to the DOM. Optionally return a cleanup function that runs on unmount." />

<APICard name="onUnmount" type="hook" signature={"onUnmount(callback: () => void): void"} description="Registers a callback to run when the component is removed from the DOM. Use for cleanup not covered by onMount's return value." />

<APICard name="onCleanup" type="hook" signature={"onCleanup(fn: () => void): void"} description="Exported from @pyreon/reactivity. Registers a cleanup function for the current reactive scope. Inside effects, runs before each re-execution and on disposal. Inside components, runs on unmount." />

<APICard name="onUpdate" type="hook" signature={"onUpdate(callback: () => void): void"} description="Registers a callback to run after each reactive update within the component. Fires via microtask after effects settle, so the DOM is up-to-date." />

<APICard name="splitProps" type="function" signature={"splitProps<T, K extends keyof T>(props: T, keys: K[]): [Pick<T, K>, Omit<T, K>]"} description="Splits a props object into two parts preserving reactivity. First part has the specified keys, second has the rest." />

<APICard name="mergeProps" type="function" signature={"mergeProps<T extends object[]>(...sources: T): MergedProps<T>"} description="Merges multiple props objects with later sources overriding earlier ones. Preserves reactivity through lazy property access." />

<APICard name="createUniqueId" type="function" signature="createUniqueId(): string" description="Generates a unique string ID that is stable across server and client renders. Use for ARIA attributes and label-input linking." />

<APICard name="cx" type="function" signature="cx(...args: ClassValue[]): string" description="Utility for composing class names from strings, arrays, objects, or nested combinations. Used internally by the class prop." />

## Type Exports

| Type                           | Description                                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ComponentFn<P>`               | `(props: P) => VNodeChild` -- component function type                                                                                   |
| `VNode`                        | Virtual DOM node with type, props, children, and key                                                                                    |
| `VNodeChild`                   | Union type for all renderable values (VNode, string, number, null, boolean, function, array)                                            |
| `Props`                        | Base props interface for elements and components                                                                                        |
| `Ref<T>`                       | Mutable ref container `&#123; current: T \| null &#125;`                                                                                |
| `RefCallback<T>`               | Function ref callback `(el: T \| null) => void` -- called with the element on mount and `null` on unmount                               |
| `RefProp<T>`                   | Union of `Ref<T> \| RefCallback<T>` -- the type accepted by the JSX `ref` prop                                                          |
| `ExtractProps<T>`              | Extracts the props type from a `ComponentFn<P>`, or passes through if already a props object                                            |
| `HigherOrderComponent<HOP, P>` | Typed higher-order component pattern `(component: ComponentFn<P>) => ComponentFn<P & HOP>`                                              |
| `PyreonHTMLAttributes<E>`      | HTML attribute types parameterized by element type (e.g., `PyreonHTMLAttributes<HTMLInputElement>`)                                     |
| `CSSProperties`                | Typed CSS property object for the `style` prop                                                                                          |
| `StyleValue`                   | Union type for style prop values: `string \| CSSProperties \| (() => string \| CSSProperties)`                                          |
| `ClassValue`                   | Union type for the `class` prop: `string \| boolean \| null \| undefined \| ClassValue[] \| Record<string, boolean \| (() => boolean)>` |
| `TargetedEvent<E>`             | Event type where `currentTarget` is typed as `E` (e.g., `TargetedEvent<HTMLInputElement>`)                                              |
