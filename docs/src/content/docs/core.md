---
title: '@pyreon/core'
description: Components, JSX, conditions, lists, lifecycle hooks, context and refs.
---

`@pyreon/core` is what you write Pyreon components with: JSX, components such as `<Show>` and `<For>`, lifecycle hooks, context and refs. Signals, the values that change, come from [`@pyreon/reactivity`](/docs/reactivity).

<PackageBadge name="@pyreon/core" href="/docs/core" />

A component is a function that returns JSX, and **it runs once**. After that, Pyreon updates only the places that read a signal:

```tsx title="src/main.tsx"
import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'

function Counter(props: { start: number }) {
  const count = signal(props.start)

  return (
    <div>
      <p>Count: {count()}</p>
      <button onClick={() => count.update((n) => n + 1)}>Add one</button>
      <Show when={() => count() >= 10}>
        <p>You reached ten.</p>
      </Show>
    </div>
  )
}

mount(<Counter start={8} />, document.getElementById('app')!)
```

A click changes the number on the page. `Counter` does not run again, so `count` is created once and the elements around the number stay as they are.

If you know React: there are no renders to avoid here, so nothing takes the place of `memo`, `useMemo` for speed or `useCallback`. [Migrating from React](/docs/migrating-from-react) shows the other differences.

<Example file="./examples/core/component-body-runs-once-only-thunks-re-run" title="The component runs once, only the number changes" />

## Installation

A project from the [quickstart](/docs/quickstart) has everything already. For a Vite project of your own:

:::code-group

```bash [npm]
npm install @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

```bash [bun]
bun add @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

```bash [pnpm]
pnpm add @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

```bash [yarn]
yarn add @pyreon/core @pyreon/reactivity @pyreon/runtime-dom @pyreon/vite-plugin
```

:::

[Getting started](/docs/getting-started) shows the two settings that Vite and TypeScript need.

## Find what you need

| You want to | Use |
| --- | --- |
| Show something under a condition | [`Show`](#show), [`Switch` and `Match`](#switch-match) |
| Render a list | [`For`](#for) |
| Run code in the browser when the component starts | [`onMount`](#onmount) |
| Stop a timer or a subscription | [`onUnmount`](#onunmount), [`onCleanup`](#oncleanup) |
| Focus or measure an element | [Refs](#refs), [at the start](#focus-and-measure) |
| Share a value with all components below | [Context](#context) |
| Render a dialog or a tooltip outside its parent | [`Portal`](#portal) |
| Catch an error and show something else | [`ErrorBoundary`](#errorboundary) |
| Load a component only when it is needed | [`lazy`](#lazy), [`Defer`](#defer) |
| Send errors to a monitoring service | [`registerErrorHandler`](#registererrorhandler) |
| Load data | [Data fetching](/docs/guides/data-fetching) |

## Components

### Props

Props arrive as one object. Read them from it, `props.name`:

```tsx
interface UserCardProps {
  name: string
  email: string
  avatar?: string
  onSelect?: () => void
}

function UserCard(props: UserCardProps) {
  const label = props.name || 'No name'

  return (
    <div class="user-card">
      {props.avatar && <img src={props.avatar} alt="" />}
      <h3>{label}</h3>
      <p>{props.email}</p>
      <button onClick={props.onSelect}>Select</button>
    </div>
  )
}
```

- To pass a value that changes, call the signal: `<UserCard name={name()} email={email()} />`. The card follows both.
- Do not take the props apart. `function UserCard({ name })` and `const { name } = props` read the value once, and the card keeps the first name. [`splitProps`](#splitprops) divides props and keeps them live.
- A `const` that is made from props, such as `label` above, stays live in JSX. This is also the way to give a prop a default value.

[Reactivity rules](/docs/reactivity-rules) lists what stays live and what does not.

### Children

What you write between the tags arrives as `props.children`. Its type is `VNodeChild`, which stands for everything that JSX can render:

```tsx
import type { VNodeChild } from '@pyreon/core'

function Card(props: { title: string; children?: VNodeChild }) {
  return (
    <div class="card">
      <h2>{props.title}</h2>
      <div class="card-body">{props.children}</div>
    </div>
  )
}

function Welcome() {
  return (
    <Card title="Welcome">
      <p>This paragraph is inside the card.</p>
    </Card>
  )
}
```

### State, a derived value and a list

The body of the function is the place where you create signals and register hooks. This component has all the usual parts:

```tsx
import { createRef, For } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'

const cities = ['Berlin', 'Lisbon', 'Oslo', 'Prague', 'Tokyo']

function CityFilter(props: { placeholder: string }) {
  const search = signal('')
  const matches = computed(() => cities.filter((city) => city.toLowerCase().includes(search().toLowerCase())))
  const input = createRef<HTMLInputElement>()

  const clear = () => {
    search.set('')
    input.current?.focus()
  }

  return (
    <div>
      <input
        ref={input}
        aria-label="City"
        placeholder={props.placeholder}
        value={search()}
        onInput={(e) => search.set(e.currentTarget.value)}
      />
      <button type="button" onClick={clear}>
        Clear
      </button>
      <p>{matches().length} found</p>
      <ul>
        <For each={matches()} by={(city) => city}>
          {(city) => <li>{city}</li>}
        </For>
      </ul>
    </div>
  )
}
```

To load the list from a server, use [`useQuery`](/docs/guides/data-fetching) instead of `fetch` in the component. It ignores answers that arrive too late, and it caches the result.

### A condition belongs in the JSX

The body runs once, so an `if` in the body decides once:

```tsx
import { Show } from '@pyreon/core'

function Wrong(props: { loading: boolean }) {
  if (props.loading) return <p>Loading…</p> // stays, also when loading becomes false

  return <p>Your messages</p>
}

function Inbox(props: { loading: boolean }) {
  return (
    <Show when={() => !props.loading} fallback={<p>Loading…</p>}>
      <p>Your messages</p>
    </Show>
  )
}
```

### Slots and render functions

A prop can hold JSX, which gives you more than one place for content:

```tsx
import type { VNodeChild } from '@pyreon/core'

interface LayoutProps {
  header: VNodeChild
  sidebar: VNodeChild
  children?: VNodeChild
}

function Layout(props: LayoutProps) {
  return (
    <div class="layout">
      <header>{props.header}</header>
      <aside>{props.sidebar}</aside>
      <main>{props.children}</main>
    </div>
  )
}

function Page() {
  return (
    <Layout header={<h1>Books</h1>} sidebar={<a href="/books/new">Add a book</a>}>
      <p>Dune, Emma, The Hobbit</p>
    </Layout>
  )
}
```

A child can also be a function. The component calls it and passes what it knows. Pass signals, not their values, so that the result stays live:

```tsx
import type { VNodeChild } from '@pyreon/core'
import { useEventListener } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

interface MouseTrackerProps {
  children: (position: { x: () => number; y: () => number }) => VNodeChild
}

function MouseTracker(props: MouseTrackerProps) {
  const x = signal(0)
  const y = signal(0)

  useEventListener('mousemove', (e) => {
    x.set(e.clientX)
    y.set(e.clientY)
  })

  return <div>{props.children({ x, y })}</div>
}

function Position() {
  return (
    <MouseTracker>
      {(position) => (
        <p>
          {position.x()}, {position.y()}
        </p>
      )}
    </MouseTracker>
  )
}
```

A component around it hands the function on like any other child, and it gets its arguments:

```tsx
function Tracked(props: MouseTrackerProps) {
  return <MouseTracker>{props.children}</MouseTracker>
}
```

The same works for another prop (`{props.row}`) and for a choice (`{props.row ?? defaultRow}`), when it is the only child. A call is read as content (`{props.t('title')}`). When it returns the function to hand on, use the prop: `<MouseTracker children={props.makeRow()} />`.

### Component types

`ComponentFn<P>` is the type of a component with the props `P`. You need it when a function takes or returns a component:

```tsx
import { type ComponentFn, onMount } from '@pyreon/core'

function withLogging<P extends object>(Inner: ComponentFn<P>): ComponentFn<P> {
  return (props) => {
    onMount(() => {
      console.log(`${Inner.name} mounted`)
      return () => console.log(`${Inner.name} unmounted`)
    })

    return <Inner {...props} />
  }
}
```

### defineComponent

`defineComponent(fn)` returns `fn` unchanged, and you do not need it: a component is a function. `{props.name}` is live in both. The same is true for a function inside another call, when what the call gives is a component: it gets a capitalized name (`const Card = withFrame((props) => …)`) or is the default export.

## JSX

### Attributes and events

Use the names that HTML uses, `class` and `for`. Events start with `on`, and `onInput` runs each time the text changes. Read a signal by calling it, in text and in attributes, and the element follows it.

```tsx
import { signal } from '@pyreon/reactivity'

function NameField() {
  const name = signal('')
  const tooLong = () => name().length > 20

  return (
    <div>
      <label for="name" style={{ display: 'block', marginBottom: 8 }}>
        Name
      </label>
      <input
        id="name"
        class={tooLong() ? 'field invalid' : 'field'}
        value={name()}
        onInput={(e) => name.set(e.currentTarget.value)}
      />
      <button disabled={name() === '' || tooLong()} onClick={() => console.log(name())}>
        Save
      </button>
    </div>
  )
}
```

- A plain property of a store or of another object needs a function: `{() => state.count}`. Props are the exception.
- `class` takes a string, an array or an object: `class={['field', tooLong() && 'invalid']}` or `class={{ field: true, invalid: tooLong() }}`.
- `style` takes a string or an object. A number gets `px` where CSS needs a unit.
- JSX knows every element and attribute of the HTML and SVG standards, in the spelling of the standard: `tabindex`, `readonly`, `colspan`, `viewBox`, `stroke-width`. Attributes copied from an HTML page or an SVG file need no renaming. TypeScript reports a misspelt name and a wrong value, such as `<div popover="hints">`.
- Most HTML attributes also have a camelCase spelling, for example `tabIndex` and `readOnly`. Both mean the same, and so do `className` and `htmlFor`. A few have only the spelling of the standard: write `datetime` and `srcdoc`. SVG attributes have only the spelling of the standard.
- An event handler gets the browser's own event, and `e.currentTarget` has the type of the element.
- `data-*` and `aria-*` are accepted on every element.
- A custom element (any tag with a dash) takes every attribute and property, because the element defines its own. Declare the element to have them checked:

```tsx
import type { PyreonHTMLAttributes } from '@pyreon/core'

interface MyChartAttributes extends PyreonHTMLAttributes<HTMLElement> {
  kind: 'bar' | 'line'
}

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'my-chart': MyChartAttributes
    }
  }
}
```

### Children in JSX

Children can be:

- **Strings, numbers and bigints** -- rendered as text nodes
- **Booleans, null, undefined** -- rendered as nothing (useful for conditional `{flag && <Element />}`)
- **VNodes** -- nested elements or components
- **Arrays** -- automatically flattened; an array of text renders its items concatenated (`['a', 'b']` → `ab`)
- **Accessor functions** `() => VNodeChild` -- evaluated reactively by the renderer
- **Any other object** (a `Date`, an object with `toString`, a plain object whatever its keys are) -- rendered as its `String()` text

Create a VNode with JSX or `h()`, never by hand: the renderer mounts an object only when it carries the mark that these two write. `{ ...vnode, props }` keeps it, JSON does not.

The result is the same on the server and in the browser.

Text in JSX is always escaped: a comment that contains `<b>` shows these three characters. To put HTML into the page, see [`innerHTML` and `dangerouslySetInnerHTML`](/docs/runtime-dom#innerhtml-and-dangerouslysetinnerhtml). The second one inserts the text as it is, so use it only for HTML that you trust.

### Fragments

`<>…</>` returns more than one element without a wrapper:

```tsx
function Terms() {
  return (
    <>
      <dt>Signal</dt>
      <dd>A value that can change</dd>
    </>
  )
}
```

## Control Flow Components

### Show

Shows its children while `when` is truthy, and the `fallback` otherwise. Only one of the two is on the page.

Read the signal in `when`: `when={isOpen()}`. The compiler keeps it live. `when={() => isOpen()}` does the same, and it is the form for hand-written `h()` calls. Any value works, not only `true` and `false`: `0`, `''`, `null` and `undefined` show the fallback.

The content is built again when a signal in `when` changes. [Expecting `<Show>` to keep its content](/docs/reactivity-rules#expecting-show-to-keep-its-content) shows when that matters and what to do.

<Example file="./examples/core/core-show-toggle" title="Show — toggle swaps the panel for the fallback" />

<PropTable
  title="Show Props"
  props={[
    { name: "when", type: "unknown | (() => unknown)", required: true, description: "The condition, as a value or as a function that returns it." },
    { name: "fallback", type: "VNodeChild", description: "Content to render when the condition is falsy." },
    { name: "children", type: "VNodeChild", required: true, description: "Content to render when the condition is truthy." },
  ]}
/>

```tsx
import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function Account() {
  const signedIn = signal(false)

  return (
    <Show when={() => signedIn()} fallback={<button onClick={() => signedIn.set(true)}>Sign in</button>}>
      <p>Welcome back.</p>
    </Show>
  )
}
```

### Switch / Match

Shows the first `<Match>` whose `when` is truthy, or the `fallback` if there is none. The `<Match>` can also come from a list, a fragment or a condition such as `{isAdmin() && <Match …>}`. The first one in the order of the page wins.

<Example file="./examples/core/core-switch-match" title="Switch / Match — cycle the signal, one panel shows at a time" />

```tsx
import { Match, Switch } from '@pyreon/core'

function UploadStatus(props: { status: 'waiting' | 'sending' | 'failed' | 'done'; error?: string }) {
  return (
    <Switch fallback={<p>Choose a file.</p>}>
      <Match when={() => props.status === 'sending'}>
        <p>Sending…</p>
      </Match>
      <Match when={() => props.status === 'failed'}>
        <p class="error">Not sent: {props.error}</p>
      </Match>
      <Match when={() => props.status === 'done'}>
        <p>Sent.</p>
      </Match>
    </Switch>
  )
}
```

One `<Match>` for each item of a list:

```tsx
import { Match, Switch } from '@pyreon/core'

type Tab = { id: string; text: string }

function Panel(props: { tabs: Tab[]; active: string }) {
  return (
    <Switch fallback={<p>Choose a tab.</p>}>
      {props.tabs.map((tab) => (
        <Match when={() => props.active === tab.id}>
          <p>{tab.text}</p>
        </Match>
      ))}
    </Switch>
  )
}
```

`<Switch>` does not look into other elements and components, so a `<Match>` inside `<For>` is not found. In development a warning names it.

### For

Shows one row for each item of a list. Your function runs once for each key. When the list changes, `<For>` builds rows for new keys, removes the rows whose key is gone, and moves the others. The rows that stay keep their elements, with the focus and the text in their fields.

A row is not built again when its item is replaced under the same key. [Keyed list rendering](/docs/patterns/keyed-lists#when-an-item-changes) shows the three ways to update it.

<Example file="./examples/core/core-for-list" title="For — add/remove tiles, keyed reconciliation touches only that row" />

<PropTable
  title="For Props"
  props={[
    { name: "each", type: "readonly T[] | (() => readonly T[])", required: true, description: "The list, as an array or as a function that returns it. Readonly arrays (`as const` data, readonly props) are accepted; For never mutates the list." },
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
      <For each={todos()} by={(item) => item.id}>
        {(item) => <li>{item.text}</li>}
      </For>
    </ul>
  )
}
```

:::tip{title="`by`, not `key`"}
JSX keeps `key` for itself, so `<For>` does not receive it. The lint rule `pyreon/for-missing-by` finds a `<For>` without `by`.
:::

A row can read any signal. Here a click changes the class of two rows, and no row is built again:

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

type User = { id: number; name: string }

function UserPicker(props: { users: User[] }) {
  const selectedId = signal<number | null>(null)

  return (
    <ul>
      <For each={props.users} by={(user) => user.id}>
        {(user) => (
          <li class={selectedId() === user.id ? 'selected' : ''}>
            <button onClick={() => selectedId.set(user.id)}>{user.name}</button>
          </li>
        )}
      </For>
    </ul>
  )
}
```

#### Keying Strategy

`by` returns a value that is unique in the list and stays with the item:

- **An id**, the best choice: `by={(user) => user.id}`.
- **Two fields together**, if one is not unique: ``by={(item) => `${item.category}-${item.id}`}``.
- **The item itself**, for texts or numbers without duplicates: `by={(tag) => tag}`.

If a server renders the page, the keys are in its HTML, those of a `.map()` too, so use an id and nothing private.

If the items have no id, give each one an id when you create or load it. Do not use the position in the list as the key. After a sort, position 0 belongs to another item, but its row stays, so the page keeps the old order.

#### When an item changes

A row is built once for its key. If a new object arrives under the same key, for example a renamed todo after a request, **the row stays and still shows the old name**. There are two ways to show the new one.

Put the field that changes into the key. Then the row is built again when the field changes, and text that somebody typed into this row is lost:

```tsx
<For each={todos()} by={(todo) => `${todo.id}:${todo.title}`}>
  {(todo) => <li>{todo.title}</li>}
</For>
```

Or give the item a signal. Then only the text changes, and the row stays with everything in it:

```tsx
import { For } from '@pyreon/core'
import { type Signal, signal } from '@pyreon/reactivity'

type Todo = { id: number; title: Signal<string> }

function EditableTodos() {
  const todos = signal<Todo[]>([
    { id: 1, title: signal('Learn Pyreon') },
    { id: 2, title: signal('Build something') },
  ])

  return (
    <ul>
      <For each={todos()} by={(todo) => todo.id}>
        {(todo) => (
          <li>
            <input
              aria-label="Title"
              value={todo.title()}
              onInput={(e) => todo.title.set(e.currentTarget.value)}
            />
            {todo.title()}
          </li>
        )}
      </For>
    </ul>
  )
}
```

### Portal

Renders its children into another element, usually `document.body`. Use it for dialogs, menus and tooltips that a parent must not cut off.

```tsx
import { elementRef, Portal, Show, type VNodeChild } from '@pyreon/core'
import { useFocusReturn, useFocusTrap, useKeyboard } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Modal(props: { title: string; onClose: () => void; children: VNodeChild }) {
  const panel = elementRef<HTMLDivElement>()

  useFocusTrap(panel, { initialFocus: true })
  useKeyboard('Escape', () => props.onClose())

  return (
    <Portal>
      <div class="modal-backdrop" onClick={() => props.onClose()}>
        <div
          ref={panel}
          class="modal"
          role="dialog"
          aria-modal="true"
          aria-label={props.title}
          onClick={(e) => e.stopPropagation()}
        >
          <h2>{props.title}</h2>
          {props.children}
          <button onClick={() => props.onClose()}>Close</button>
        </div>
      </div>
    </Portal>
  )
}

function SettingsButton() {
  const open = signal(false)

  useFocusReturn(open)

  return (
    <>
      <button onClick={() => open.set(true)}>Settings</button>
      <Show when={() => open()}>
        <Modal title="Settings" onClose={() => open.set(false)}>
          <p>Nothing to set yet.</p>
        </Modal>
      </Show>
    </>
  )
}
```

`useFocusTrap` moves the focus into the dialog and keeps it there, and `useFocusReturn` gives it back to the button. For most dialogs [`useDialog`](/docs/hooks#usedialog) is shorter: it uses the `<dialog>` element, and the browser does this work.

Without a `target` the children go into `document.body`. For an element or a shadow root of your own, pass it, or a function that returns it:

```tsx
function Saved() {
  return (
    <Portal target={() => document.getElementById('messages')}>
      <p>Saved</p>
    </Portal>
  )
}
```

The element must be on the page when the Portal is shown. Otherwise the Portal renders nothing, and development warns about it. On a first render in the browser that rules out an element of the same app that is created together with the Portal: put it in `index.html`, or open the Portal later. A `ref` that is still empty counts as no element too, but a plain `target={undefined}` means `document.body`.

#### Portal on the server

The server renders nothing for a Portal, and hydration shows it in the browser. So a page whose dialog is open from the start works, but the dialog is not in the HTML of the server:

- The target can be an element of the same page. It keeps its own content from the server, and the content of the Portal comes after it.
- The content does not run on the server. Its `useHead()` tags and its queries start in the browser, so put what the response needs outside the Portal.
- Write `<Portal>` or `target={() => element}`, not `target={document.body}`: the prop is read before the Portal is created, and there is no `document` on the server.
- Ids from `createUniqueId()` in the content have a namespace of their own (`pyreon-p1-…`), so the ids after the Portal still match those of the server.

For a menu or a tooltip that belongs to a button, [`Overlay`](/docs/elements#overlay) from `@pyreon/elements` keeps the open state for you.

### Suspense

Shows a `fallback` while a [`lazy`](#lazy) component below it is loading:

```tsx
import { lazy, Suspense } from '@pyreon/core'

const Chart = lazy(() => import('./Chart'))

function Report() {
  return (
    <Suspense fallback={<p>Loading the chart…</p>}>
      <section>
        <h2>Sales</h2>
        <Chart />
      </section>
    </Suspense>
  )
}
```

- The loading component can be at any depth, and there can be more than one. The nearest `<Suspense>` above waits for all of them.
- The other content is not created again. A text field in it keeps its text, but it loses the focus, because the content is taken off the page while the fallback shows.
- The server waits for `lazy` components, so the HTML has the real content and not the fallback.
- A fallback can load something itself, for example a `lazy` spinner. It waits like content of the `<Suspense>` around this one, which shows its own fallback until the spinner is there.

### ErrorBoundary

Shows a `fallback` in place of its children when one of them fails, and leaves the rest of the page as it is:

<Example file="./examples/core/core-error-boundary" title="ErrorBoundary — break shows the fallback, reset recovers" />

```tsx
import { ErrorBoundary, type VNodeChild } from '@pyreon/core'

function Widget(props: { children: VNodeChild }) {
  return (
    <ErrorBoundary
      fallback={(error, reset) => (
        <div role="alert">
          <p>This part did not load: {String(error)}</p>
          <button onClick={reset}>Try again</button>
        </div>
      )}
    >
      {props.children}
    </ErrorBoundary>
  )
}
```

`fallback` receives the error and `reset`, a function that builds the children again. A `computed` that was made outside of the children is not run again by that: it gives its last value until something it reads changes. One that is made in a component among the children is made again, and fails again when the reason is still there.

**What it catches.**

- An error while a component below it is created, also when that happens later, for example when a `<Show>` opens.
- An error in a later update: in an expression such as `{user().name}`, in an attribute, in the condition of a `<Show>`, in a list, in an `effect`.
- An error in a `computed`. Every boundary around something that reads it at that time shows its `fallback`.
- An error in `onMount`.
- A `lazy` or `Defer` component that cannot be loaded.

Since 0.62. In 0.61 a boundary catches only the first and the last of these.

**What it does not catch.** An error in an event handler, in a `subscribe()` listener, in `onUnmount` or another cleanup, and in an `effect` that no component made, such as one in a store. Use `try`/`catch` there. [`registerErrorHandler`](#registererrorhandler) reports all of these but the event handlers.

**Several errors at once.** When several parts fail in the same update, for example after `user.set(null)`, `fallback` gets the first error, that one is reported, and the page around the boundary stays. A further error of a `computed` goes to the error handler; only when nothing reads that `computed` any more, it can stay silent.

**Boundaries inside boundaries.** The nearest one takes the error. If its `fallback` fails too, the error goes to the next one outside. A `computed` that has already failed in the children can give the `fallback` its last value instead. When it runs again for the `fallback`, and fails, that is an error of the `fallback`.

**Content that is out of view.** Content that a `<KeepAlive>` hides still follows its signals. An error in there is reported and does not replace the page. A boundary inside that content takes it as usual, so its `fallback` is there when the content is shown again. Content that a `<Transition>` animates out [rests](/docs/runtime-dom#content-that-leaves-rests): nothing in it runs, so nothing in it fails.

**`redirect()` and `notFound()`** from `@pyreon/router` are not errors, and an `ErrorBoundary` lets them through.

**On the server** a boundary works the same way: the page is sent with the fallback in place of the failed part. In production the fallback then receives a general error without details. The real one goes to `registerErrorHandler` and to the server log. The page keeps its status code, and it is sent with `Cache-Control: no-store`, so nobody gets the failed page from a cache. The [reference](/docs/reference/core#errorboundary-component) has the rules for streams and for the error pages of the router.

**Several children on the server.** An element that is one of several children is read before the boundary runs, so the boundary does not catch what it throws: the server answers 500 (in stream mode 200, with content missing). Pass the children as one function. A component among the children needs no change.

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

### Async

`<Async>` shows data that has to load: a waiting state, a failure, an empty result, or the content.

```tsx
import { Async, For } from '@pyreon/core'

<Async
  of={todos}
  pending={<Spinner />}
  error={(e) => <p>Not loaded: {String(e)}</p>}
  empty="No todos yet."
>
  {(rows) => (
    <ul>
      <For each={rows} by={(r) => r.id}>{(r) => <li>{r.title}</li>}</For>
    </ul>
  )}
</Async>
```

`of` takes the source itself, for example the result of [`useQuery`](/docs/query). Anything with these three functions works (the type is `AsyncLike<T>`):

| Function | Returns |
| --- | --- |
| `pending()` | `true` while a load is on its way |
| `error()` | what the last load failed with, or `undefined` |
| `data()` | the data, or `undefined` until there is some |

| Prop | Shown when |
| --- | --- |
| `pending` | a source has no data yet. Default: nothing |
| `error` | a source failed and has no data. It gets the error. Without it, a failure shows nothing and warns once in development |
| `empty` | the data is `null`, `undefined` or an empty array. Without it, an empty array goes to the content, and `null` or `undefined` shows nothing |
| `children` | there is data |

**The content stays while the data changes.** It is built once, and new data updates it in place: rows keep their elements, and a half-typed input keeps its text. It also stays while a reload runs and when a reload fails. To mention a failed reload, read the source:

```tsx
<Async of={todos} error={(e) => <p>Not loaded: {String(e)}</p>}>
  {(rows) => (
    <>
      <Show when={() => todos.error()}>
        <p role="status">Could not refresh. This list may be old.</p>
      </Show>
      <For each={rows} by={(r) => r.id}>{(r) => <TodoRow todo={r} />}</For>
    </>
  )}
</Async>
```

#### Read the data inside the JSX

The content function gets an accessor, not a value. Where you call it decides what updates:

```tsx
// Inside the JSX: only this text changes when new data arrives.
<Async of={todos}>
  {(rows) => <p>{rows().length} todos</p>}
</Async>

// Outside the JSX: the whole function runs again and builds its content anew.
<Async of={todos}>
  {(rows) => (rows().length > 3 ? <LongList rows={rows()} /> : <ShortList rows={rows()} />)}
</Async>
```

Both show the right data. The second form is for content that really is a different one; it loses focus, scroll position and typed text whenever new data arrives. `<Show>` or `<For>` inside the JSX is usually what you want.

The accessor never returns `null` or `undefined`, and its type says so, so `{(user) => <h1>{user().name}</h1>}` needs no `?.`.

#### A load that has not started

A source that waits for something, such as a query with `enabled: false`, is pending until it starts. Say what is missing with a `<Show>` around it:

```tsx
<Show when={() => userId() !== null} fallback={<p>Choose a user.</p>}>
  <Async of={user} pending={<Spinner />} error={(e) => <p>Not loaded: {String(e)}</p>}>
    {(data) => <h1>{data().name}</h1>}
  </Async>
</Show>
```

#### Several sources

Pass an array, and the content gets one accessor per source, in the same order. It shows once every source has data.

```tsx
<Async of={[user, invoices]} pending={<Spinner />} error={(e) => <p>Not loaded: {String(e)}</p>}>
  {(me, list) => <Summary name={me().name} total={list().length} />}
</Async>
```

The first failure without data shows `error` at once, also while another source is still loading. `empty` shows when a source has no value at all, or when all of them are empty arrays.

### UserScope

The part of the page that belongs to the signed-in user. While `resetScope('user')` (from `@pyreon/reactivity`) runs at a sign-out, everything inside is unmounted, and it is built again from cleared state. `<RouterView>` does this for the pages; wrap the shell around it:

```tsx
<RouterProvider router={router}>
  <UserScope>
    <Header />
    <RouterView />
  </UserScope>
</RouterProvider>
```

Its page also follows a sign-out in another tab. See [Signing out](/docs/guides/signing-out).

## Lifecycle Hooks

`onMount` runs when the new content is in the page: first all its components are set up, then it is inserted, then the hooks run, children before their parents.

Call hooks in the body of the component, not in an event handler and not after an `await`. The body also runs on the server. `onMount` and `onUnmount` callbacks run only in the browser, so they are the place for `window`, `document` and timers.

In an async component, call hooks before the first `await`. Its `onMount` runs when the promise has answered and the elements are in the page. When the component is removed before that, `onMount` does not run, and `onUnmount` does.

### onMount

`onMount` runs when the new content is in the page: first all its components are set up, then it is inserted, then the hooks run, children before their parents. It runs once, only in the browser, and can return a function that runs when the component is removed:

```tsx
import { onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function Clock() {
  const time = signal('')

  onMount(() => {
    const show = () => time.set(new Date().toLocaleTimeString())
    show()
    const timer = setInterval(show, 1000)
    return () => clearInterval(timer)
  })

  return <p>{time()}</p>
}
```

Since 0.64 the callback can be `async`. It has no cleanup function then. After an `await` the component can be gone. Set a flag in [`onUnmount`](#onunmount), and start nothing once it is set. Catch its errors in the callback itself: they do not reach an `<ErrorBoundary>`.

This is also the place for a library or a browser API that needs an element:

```tsx
import { createRef, onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function ResponsiveBox() {
  const box = createRef<HTMLDivElement>()
  const width = signal(0)

  onMount(() => {
    const observer = new ResizeObserver(([entry]) => width.set(entry!.contentRect.width))
    observer.observe(box.current!)
    return () => observer.disconnect()
  })

  return <div ref={box}>This box is {width()} pixels wide.</div>
}
```

[`@pyreon/hooks`](/docs/hooks) has ready hooks for the common cases, such as `useEventListener` and `useElementSize`.

#### Focus and measure

In `onMount` an element can take the focus, and it has its size:

```tsx
import { createRef, onMount } from '@pyreon/core'

function SearchField() {
  const input = createRef<HTMLInputElement>()

  onMount(() => {
    input.current?.focus()
  })

  return <input ref={input} type="search" aria-label="Search" />
}
```

Since 0.62. In 0.61 the element may not be in the page yet, so write `queueMicrotask(() => input.current?.focus())`, and measure in the same way.

A component inside `<Suspense>` gets its `onMount` when `<Suspense>` shows the content, not while the fallback is there. Content that is removed before it is shown gets no `onMount`.

A `ref` is earlier: the element exists, but it may not be in the page yet.

### onUnmount

Runs when the component is removed. Use it to stop something that did not start in `onMount`:

```tsx
import { onUnmount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function Stopwatch() {
  const seconds = signal(0)
  let timer: ReturnType<typeof setInterval> | undefined

  const start = () => {
    clearInterval(timer)
    timer = setInterval(() => seconds.update((n) => n + 1), 1000)
  }

  onUnmount(() => clearInterval(timer))

  return (
    <p>
      {seconds()} s <button onClick={start}>Start</button>
    </p>
  )
}
```

### onCleanup

`onCleanup` comes from `@pyreon/reactivity`. In the body of a component it does the same as `onUnmount`. Inside an effect it runs before the effect runs again, and when the component is removed. This is how you replace a timer or a connection when a value changes:

```tsx
import { onMount } from '@pyreon/core'
import { effect, onCleanup, signal } from '@pyreon/reactivity'

function Ticker(props: { interval: number }) {
  const ticks = signal(0)

  onMount(() => {
    effect(() => {
      const timer = setInterval(() => ticks.update((n) => n + 1), props.interval)
      onCleanup(() => clearInterval(timer))
    })
  })

  return <p>{ticks()} ticks</p>
}
```

An effect that you create in the body also runs on the server. Create it in `onMount` if it needs the browser.

### Code that needs the updated page

`nextTick` from `@pyreon/reactivity` waits until the page shows the last change. This list scrolls to a new message:

```tsx
import { createRef, For, onMount } from '@pyreon/core'
import { effect, nextTick } from '@pyreon/reactivity'

type Message = { id: number; text: string }

function Messages(props: { messages: Message[] }) {
  const list = createRef<HTMLUListElement>()

  onMount(() => {
    effect(() => {
      if (props.messages.length === 0) return
      nextTick().then(() => list.current?.lastElementChild?.scrollIntoView())
    })
  })

  return (
    <ul ref={list}>
      <For each={props.messages} by={(message) => message.id}>
        {(message) => <li>{message.text}</li>}
      </For>
    </ul>
  )
}
```

## Context

Context gives a value to all components below, at any depth, without passing it through props. Create it once, call `provide` in a component, and read it below with `useContext`. Context is web only; on iOS and Android, share a value with [`defineStore`](/docs/store).

```tsx
import { createReactiveContext, provide, useContext } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const LanguageContext = createReactiveContext<'en' | 'cs'>('en')

function App() {
  const language = signal<'en' | 'cs'>('en')
  provide(LanguageContext, () => language())

  return (
    <main>
      <Greeting />
      <button onClick={() => language.set(language() === 'en' ? 'cs' : 'en')}>Change language</button>
    </main>
  )
}

function Greeting() {
  const language = useContext(LanguageContext)

  return <h1>{language() === 'cs' ? 'Ahoj' : 'Hello'}</h1>
}
```

### createReactiveContext

For a value that changes. You provide a function, and `useContext` returns a function that you call to read the current value.

`provide(LanguageContext, () => props.language)` follows a prop in the same way.

### createContext

For a value that stays the same object, such as settings, or an object of signals and functions. `useContext` returns the value itself.

The argument is the default. A component gets it when no component above calls `provide`. If the value has no useful default, use `null` and check it in one place:

```tsx
import { createContext, provide, useContext, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

interface Cart {
  items: () => string[]
  add: (item: string) => void
}

const CartContext = createContext<Cart | null>(null)

function CartProvider(props: { children: VNodeChild }) {
  const items = signal<string[]>([])
  provide(CartContext, {
    items,
    add: (item) => items.update((list) => [...list, item]),
  })

  return () => props.children
}

function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart needs a <CartProvider> above it')
  return cart
}

function AddButton(props: { item: string }) {
  const cart = useCart()

  return <button onClick={() => cart.add(props.item)}>Add {props.item}</button>
}

function CartCount() {
  const cart = useCart()

  return <p>{cart.items().length} in the cart</p>
}

function Shop() {
  return (
    <CartProvider>
      <CartCount />
      <AddButton item="Tea" />
    </CartProvider>
  )
}
```

For state that the whole app shares, a [store](/docs/store) needs no provider.

### provide

Call `provide` in the body of the component, before it creates its children. The value ends with the component, so there is nothing to clean up. On the server each request has its own values.

### withContext

Runs a function with a value provided. It is for code outside a component, such as a test. It returns nothing, so it cannot wrap the children of a component; use `provide` for that.

```ts
import { createContext, useContext, withContext } from '@pyreon/core'

const CurrencyContext = createContext('EUR')
const formatPrice = (amount: number) => `${amount} ${useContext(CurrencyContext)}`

withContext(CurrencyContext, 'CZK', () => {
  console.log(formatPrice(100)) // 100 CZK
})
```

### Color Mode

`useColorMode()` returns a function with the current mode, `'light'` or `'dark'`. `<PyreonUI>`, `@pyreon/charts` and your own components read the same mode, so they agree:

```tsx
import { ColorModeProvider, useColorMode } from '@pyreon/core'

function Badge() {
  const mode = useColorMode()

  return <span class={mode() === 'dark' ? 'badge-dark' : 'badge-light'}>new</span>
}

function DarkPanel() {
  return (
    <ColorModeProvider mode="dark">
      <Badge />
    </ColorModeProvider>
  )
}
```

The mode comes from the first of these that is there:

1. A `<ColorModeProvider mode>` or a call of `provideColorMode(mode)` above the component. `<PyreonUI mode>` does this for you.
2. The page: the CSS `color-scheme` of `<html>`, if it names exactly one. A site with its own theme switch sets it there.
3. The setting of the operating system, and the mode follows when it changes. On the server the mode is light. In a zero app the server uses the theme of the request.

Call `useColorMode()` once in the component, and the function it returns where you need the mode. In an event handler, in a timer or after an `await` no component is active. `useColorMode()` finds no provider there and gives the mode of the page and the system. Development warns about that, once.

While a page from a server hydrates, the mode is the one the server used, so the first render in the browser agrees with the HTML. The mode of the browser follows before the next paint, as an ordinary change. The same holds for a part that hydrates later, for example an island.

A component reads the mode where it can follow it: in JSX, an effect or a `computed`. A plain read in the body of the component runs once, so it gets the mode of the browser at once and can differ from the server's HTML: write `const icon = () => (mode() === 'dark' ? 'moon' : 'sun')`, not `const icon = mode() === 'dark' ? 'moon' : 'sun'`. This holds for `mode()` itself and not for a `computed` over it: such a value has the mode of the server until the page has hydrated. The change to the mode of the browser is one that `watch(mode, …)` reports too, on every load where the two differ.

Since 0.63. In 0.62 the first render in the browser has the mode of the browser.

`mode` takes `'light'`, `'dark'` or `'system'`, or a function that returns one of them. `systemColorMode()` returns a function with the mode of points 2 and 3.

On iOS and Android `useColorMode()` reads the scheme of the platform. A literal `<ColorModeProvider mode="dark">` sets it for everything below: SwiftUI's `.environment(\.colorScheme, .dark)`, and on Compose a configuration whose night bit is set. A `mode` that changes cannot be read at compile time, so there the scheme of the platform applies.

## Refs

A ref gives you the element itself, for example to focus it or to measure it.

### createRef

```tsx
import { createRef } from '@pyreon/core'

function NameEditor() {
  const input = createRef<HTMLInputElement>()

  return (
    <div>
      <input ref={input} aria-label="Name" />
      <button type="button" onClick={() => input.current?.focus()}>
        Edit the name
      </button>
    </div>
  )
}
```

`current` is the element from the time the component is created until the element is removed. Before and after that it is `null`. Read it in `onMount` or in an event handler, not in the body.

`ref` also takes a function. It is called with the element, and with `null` when the element is removed. When it is called with the element, the element has its children and attributes, but it may not be on the page yet. [Focus and measure](#focus-and-measure) shows how to do both at the start.

### Capturing an element into a signal

With a signal, an effect or a hook can follow the element. This helps for an element inside a `<Show>`, which comes and goes:

```tsx
import { Show } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'

function Details() {
  const open = signal(false)
  const panel = signal<HTMLElement | null>(null)

  effect(() => {
    console.log(panel() ? 'The panel is here' : 'No panel')
  })

  return (
    <section>
      <button onClick={() => open.update((value) => !value)}>Details</button>
      <Show when={() => open()}>
        <div ref={(el) => panel.set(el)}>All the details</div>
      </Show>
    </section>
  )
}
```

### A ref for a child component

Pass the ref as a prop with a name of its own:

```tsx
import { createRef, type RefProp } from '@pyreon/core'

function FancyInput(props: { label: string; inputRef?: RefProp<HTMLInputElement> }) {
  return (
    <label class="fancy-input">
      {props.label} <input ref={props.inputRef} />
    </label>
  )
}

function Parent() {
  const input = createRef<HTMLInputElement>()

  return (
    <div>
      <FancyInput label="Name" inputRef={input} />
      <button type="button" onClick={() => input.current?.focus()}>
        Edit the name
      </button>
    </div>
  )
}
```

### elementRef

Many hooks take a function that returns the element. `elementRef` is both: a ref, and that function.

```tsx
import { elementRef } from '@pyreon/core'
import { useElementSize } from '@pyreon/hooks'

function Panel() {
  const panel = elementRef<HTMLDivElement>()
  const size = useElementSize(panel)

  return <div ref={panel}>{size().width} pixels wide</div>
}
```

`panel()` and `panel.current` return the element or `null`. Reading them does not make an effect run again. Use a signal, as above, if you need that.

### use (directives)

`use` turns one or more behaviours into one ref. A behaviour, called a directive, is a function that gets the element and can return a cleanup function:

```tsx
import { type Directive, use } from '@pyreon/core'

const selectOnFocus: Directive<HTMLInputElement> = (el) => {
  const select = () => el.select()
  el.addEventListener('focus', select)
  return () => el.removeEventListener('focus', select)
}

const onEscape =
  (run: () => void): Directive<HTMLInputElement> =>
  (el) => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') run()
    }
    el.addEventListener('keydown', onKeyDown)
    return () => el.removeEventListener('keydown', onKeyDown)
  }

function PriceField(props: { onCancel: () => void; select?: boolean }) {
  return <input aria-label="Price" ref={use(onEscape(() => props.onCancel()), props.select && selectOnFocus)} />
}
```

`use` skips `false`, `null` and `undefined`, so you can write a condition as above. When the element is removed, the cleanup functions run, the last one first.

## Dynamic

Renders the component or the HTML element that you pass in `component`. When `component` changes, the old one is removed and the new one is created. All other props go to it.

```tsx
import { Dynamic } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function Home() {
  return <p>Home</p>
}

function Settings() {
  return <p>Settings</p>
}

const views = { home: Home, settings: Settings }

function App() {
  const current = signal<keyof typeof views>('home')

  return (
    <>
      <button onClick={() => current.set('settings')}>Settings</button>
      <Dynamic component={views[current()]} />
    </>
  )
}

function Heading(props: { level: 1 | 2 | 3; text: string }) {
  return <Dynamic component={`h${props.level}`}>{props.text}</Dynamic>
}
```

What is on the page stays, with its focus and its state, until `component` has another value. If `component` is empty, nothing is rendered.

## lazy

Puts a component into a file of its own that is loaded when the component is first used. Show a `fallback` in the meantime with [`<Suspense>`](#suspense), and handle a failed download with [`<ErrorBoundary>`](#errorboundary):

```tsx
import { ErrorBoundary, lazy, Suspense } from '@pyreon/core'

const Editor = lazy(() => import('./Editor'))

function EditPage() {
  return (
    <ErrorBoundary fallback={(_error, reset) => <button onClick={reset}>Not loaded. Try again</button>}>
      <Suspense fallback={<p>Loading the editor…</p>}>
        <Editor text="Hello" />
      </Suspense>
    </ErrorBoundary>
  )
}
```

Web only. An app for iOS and Android is installed as a whole, so use a plain import there.

- The file needs a `default` export. For a named one: `lazy(async () => ({ default: (await import('./Editor')).Editor }))`.
- Without a `<Suspense>`, nothing is shown until the component is there.
- `Editor.preload()` starts the download early, for example with `onPointerEnter` on a link. It returns a promise that never rejects.
- If one lazy component renders another, the second download starts after the first one. Call `preload()` on the inner one to load both at once.
- A failed download is tried again the next time the component is used, for example after `reset`. Until then, every place on the page that waited for it shows the same failure, each in its own `<ErrorBoundary>` if it has one. If a new version of your site replaced the file, only a reload of the page helps.
- The server waits for the component, so its HTML is complete. In the browser that HTML stays on the page until the component has loaded and takes it over.
- The server loads the file once, for all requests. Code at the top level of the file, and the function you give to `lazy`, cannot read the request.

For a page of your app, use `lazy(loader, { loading, error })` from [`@pyreon/router`](/docs/router). It is a different function.

## Defer

Loads a component when a condition is true, when the visitor scrolls to it, or when the browser has nothing else to do:

```tsx
import { Defer, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function DeleteAccount() {
  const open = signal(false)

  return (
    <>
      <button onClick={() => open.set(true)}>Delete account</button>
      <Defer chunk={() => import('./ConfirmDialog')} when={open()}>
        {(ConfirmDialog) => (
          <Show when={() => open()}>
            <ConfirmDialog onClose={() => open.set(false)} />
          </Show>
        )}
      </Defer>
    </>
  )
}
```

`when` decides when the file is loaded, once. The component then stays, also when `when` is false again. The `<Show>` inside is what closes the dialog.

### Trigger modes

Give each `<Defer>` one of these:

| Prop | Loads the component | Good for |
| --- | --- | --- |
| `when={open()}` | when the value is true for the first time | dialogs, panels |
| `on="visible"` | shortly before it scrolls into view. `rootMargin` sets the distance and is `'200px'` by default | comments, content far down |
| `on="idle"` | when the browser is idle | something that the visitor may need soon |

```tsx
import { Defer } from '@pyreon/core'

function Article(props: { id: number }) {
  return (
    <article>
      <p>The text of the article</p>
      <Defer chunk={() => import('./Comments')} on="visible" rootMargin="300px" fallback={<p>Loading comments…</p>}>
        {(Comments) => <Comments articleId={props.id} />}
      </Defer>
    </article>
  )
}
```

- Write the `import('./Comments')` directly in `chunk`. The bundler finds it there.
- `fallback` shows until the component is there, also before the download starts. On the server a `<Defer>` always renders its `fallback`.
- If the download fails, the nearest `<ErrorBoundary>` shows its fallback, and `reset` tries again. Without a boundary, nothing is rendered and `registerErrorHandler` gets the error.
- A browser without `IntersectionObserver` or `requestIdleCallback` loads the component at once.

### Without `chunk`

With `@pyreon/vite-plugin` you can import the component as usual and put it inside. The plugin moves it into a file of its own:

```tsx
import { Defer } from '@pyreon/core'
import Comments from './Comments'

function Article(props: { id: number }) {
  return (
    <Defer on="visible">
      <Comments articleId={props.id} />
    </Defer>
  )
}
```

This works for one component inside the `<Defer>`, with a default, named, renamed or namespace import, and only if the file does not use that import anywhere else. Otherwise the build warns and leaves the code as it is. Use `chunk` then. Use it also in code that runs without the plugin, for example in some test setups: without `chunk` and without the plugin, `<Defer>` fails with an error that says so.

### Defer vs lazy / Suspense

Use `lazy` with `<Suspense>` for a component that is part of the page but large. The download starts when it is rendered. Use `<Defer>` if the download should wait for a click, for scrolling or for an idle moment.

## Prop Utilities

### splitProps

Divides props into the ones you name and the rest. Both parts stay live. Use it when your component passes the other props on to an element:

```tsx
import { type PyreonHTMLAttributes, splitProps, type VNodeChild } from '@pyreon/core'

type ButtonProps = PyreonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'plain'
  children?: VNodeChild
}

function Button(props: ButtonProps) {
  const [own, rest] = splitProps(props, ['variant', 'children'])

  return (
    <button data-variant={own.variant ?? 'plain'} {...rest}>
      {own.children}
    </button>
  )
}
```

Web only. On iOS and Android, read each prop directly, such as `props.title`.

The spread is last, so a prop of the caller wins over the same attribute here. A later change of a prop reaches the element wherever the spread stands. [Passing props on with a spread](/docs/patterns/reactive-spread) has the details.

### mergeProps

Merges props objects. A later one wins, unless its value is `undefined`, so you can use it for defaults. Reading the result is a plain property read, so write a function in JSX. In the result, a prop with a default is always there:

```tsx
import { mergeProps } from '@pyreon/core'

type TagProps = { size?: string; color?: string }

function Tag(props: TagProps) {
  const merged = mergeProps<TagProps>({ size: 'small', color: 'grey' }, props)

  return <span class={() => `tag ${merged.size} ${merged.color}`}>Tag</span>
}
```

Web only. On iOS and Android, write the default where you use it, such as `props.size ?? 'm'`.

For one or two defaults, `const size = props.size ?? 'small'` is shorter, and it stays live in JSX without a function.

### createUniqueId

Returns an id that is the same on the server and in the browser. Use it to connect a label or an ARIA attribute with an element. Web only. On iOS and Android, write a fixed id.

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

Make an id in the body of the component, `const id = createUniqueId()`, not inside the JSX: an id that is asked for in the JSX can differ between server and browser.

### mapArray

Works like `.map()` for a list in a signal, but keeps the result for each key. When the list changes, `map` runs only for new keys. Results of removed keys are dropped. For rows on the page, use [`<For>`](#for).

```ts
import { mapArray } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const people = signal([
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
])

const labels = mapArray(
  () => people(),
  (person) => person.id,
  (person) => ({ id: person.id, label: person.name.toUpperCase() }),
)

const before = labels()
people.update((list) => [...list, { id: 3, name: 'Carol' }])
console.log(labels().map((row) => row.label)) // ['ALICE', 'BOB', 'CAROL']
console.log(labels()[0] === before[0]) // true
```

As in `<For>`, an item that is replaced under the same key keeps its first result.

### Other exports

| Export | What it does |
| --- | --- |
| `cx(value)` | Builds a class name from a string, an array or an object, like the `class` prop: `cx(['a', open && 'b'])`. |
| `useControllableState({ value, defaultValue, onChange })` | State that the parent can control. `value` is a function. Returns `[get, set]`. See [Controllable state](/docs/patterns/controllable-state). |
| `useProvidedColorMode()` | The color mode that the app set, as a function, or `undefined` if it did not set one. |
| `lockScroll(element?)` | Stops the page, or one element, from scrolling. Returns a function that allows it again. |
| `isClient`, `isServer` | Whether the code runs in the browser or on the server. |
| `removeUndefinedProps(props)` | Drops the props that are `undefined` and keeps the others live. |
| `makeReactiveProps(props)` | Turns the props that the compiler produced into the live `props` object. Pyreon does this before it calls a component. |
| `normalizeStyleValue`, `toKebabCase`, `CSS_UNITLESS` | The rules behind the `style` prop, for example which numbers get `px`. |
| `isUnsafeUrl`, `isUrlAttr`, `URL_ATTRS` | The check of `href`, `src` and similar attributes. |
| `escapeJsonForScript(json)` | Prepares JSON text for an inline `<script>` element. |
| `defineCrossModuleState(key, init)` | One shared state object, even if a module is loaded twice. |
| `reportError(context)` | Sends an error to every handler that `registerErrorHandler` added. |
| `nativeCompat` | Marks a component for apps with a compatibility layer. See [nativeCompat](/docs/native-compat). |

## Telemetry

### registerErrorHandler

Sends errors to a service such as Sentry or to your own log. Call it once, when the app starts:

```ts title="src/main.tsx"
import { registerErrorHandler } from '@pyreon/core'
import * as Sentry from '@sentry/browser'

registerErrorHandler((context) => {
  Sentry.captureException(context.error, {
    extra: { component: context.component, phase: context.phase },
  })
})
```

- The handler gets errors from components, lifecycle hooks, effects and updates, also those that an `<ErrorBoundary>` caught. It does not get errors from event handlers.
- `redirect()` and `notFound()` from `@pyreon/router` are not errors, so the handler does not get them.
- You can register more than one handler. If a handler fails, the app and the other handlers go on.
- `registerErrorHandler` returns a function that removes the handler.
- On a server, a handler that you register while a request is handled gets only the errors of that request, and is removed when the request ends.

### ErrorContext Interface

```ts
interface ErrorContext {
  /** The name of the component, 'Anonymous', or 'Effect' for an error in an effect */
  component: string
  phase: 'setup' | 'render' | 'mount' | 'unmount' | 'effect'
  /** The value that was thrown */
  error: unknown
  /** The time in milliseconds */
  timestamp: number
  /** The props of the component when it failed */
  props?: Record<string, unknown>
  /** Development only: the last signal writes before the error */
  reactiveTrace?: ReactiveTraceEntry[]
}
```

An error in cleanup code never stops the rest of the cleanup. For `onUnmount` and for a function that `onMount` returned, the context has the name of the component and the phase `'unmount'`. For `onCleanup` in an effect or in `onMount`, it has the component `'Effect'` and the phase `'effect'`.

## Examples

[Forms](/docs/guides/forms) shows a form with validation. These two show a component that keeps its own state.

### Tabs Component

```tsx
import { For, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

type Tab = { id: string; label: string; content: () => VNodeChild }

function Tabs(props: { tabs: Tab[]; defaultTab?: string }) {
  const active = signal(props.defaultTab ?? props.tabs[0]?.id)

  return (
    <div class="tabs">
      <div role="group">
        <For each={props.tabs} by={(tab) => tab.id}>
          {(tab) => (
            <button
              class={active() === tab.id ? 'tab active' : 'tab'}
              aria-pressed={active() === tab.id}
              onClick={() => active.set(tab.id)}
            >
              {tab.label}
            </button>
          )}
        </For>
      </div>
      <div>{props.tabs.find((tab) => tab.id === active())?.content()}</div>
    </div>
  )
}

function Product() {
  return (
    <Tabs
      tabs={[
        { id: 'about', label: 'About', content: () => <p>A teapot made of glass.</p> },
        { id: 'size', label: 'Size', content: () => <p>It holds one litre.</p> },
      ]}
    />
  )
}
```

`content` is a function, so a panel is created when its tab opens and removed when another one opens.

The tabs are normal buttons, and `aria-pressed` says which one is on. Use `role="tablist"` and `role="tab"` only if you also handle the arrow keys, because people who use a screen reader then expect them.

### Accordion Component

```tsx
import { For, Show, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

type Section = { id: string; title: string; content: () => VNodeChild }

function Accordion(props: { sections: Section[]; multiple?: boolean }) {
  const open = signal<string[]>([])

  const toggle = (id: string) => {
    const others = props.multiple ? open().filter((other) => other !== id) : []
    open.set(open().includes(id) ? others : [...others, id])
  }

  return (
    <div class="accordion">
      <For each={props.sections} by={(section) => section.id}>
        {(section) => (
          <div class="accordion-section">
            <button aria-expanded={open().includes(section.id)} onClick={() => toggle(section.id)}>
              {section.title}
            </button>
            <Show when={() => open().includes(section.id)}>
              <div class="accordion-body">{section.content()}</div>
            </Show>
          </div>
        )}
      </For>
    </div>
  )
}

function Questions() {
  return (
    <Accordion
      sections={[
        { id: 'send', title: 'How long does it take?', content: () => <p>Two days.</p> },
        { id: 'back', title: 'Can I send it back?', content: () => <p>Yes, for 30 days.</p> },
      ]}
    />
  )
}
```

## Hyperscript (h)

`h` creates elements without JSX, for example in a plain `.ts` file. The arguments are the tag or the component, the props or `null`, and the children.

```ts
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function AddButton() {
  const count = signal(0)

  return h('button', { class: () => (count() > 0 ? 'used' : ''), onClick: () => count.update((n) => n + 1) }, 'Added: ', () => count())
}
```

The compiler does not see this code. A value that changes needs a function, `() => count()`, in the props and in the children. `count()` alone is read once.

<Example file="./examples/core/h-reactive-children-reactive-class" title="h() — reactive children + reactive class" />

### VNode Structure

`h` returns a `VNode`, the description of an element:

```ts
interface VNode {
  /** The tag name, the component, or a symbol such as Fragment */
  type: string | ComponentFn | symbol
  props: Props
  children: VNodeChild[]
  /** The `key` prop, or null */
  key: string | number | null
  /** The mark of a VNode, written by JSX and `h()` */
  readonly $$pyreon: symbol
}
```

## JSX Runtime

Two options tell TypeScript to use Pyreon's JSX:

```json title="tsconfig.json"
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@pyreon/core"
  }
}
```

The Vite plugin compiles JSX and needs no other setting. [Compiler](/docs/compiler) explains what it does with your code.

A tool that knows only the standard JSX transform uses `jsx`, `jsxs` and `Fragment` from `@pyreon/core/jsx-runtime`. Such code has not been through the compiler, so the rule for `h` applies: a value that changes needs a function.

## Exports Summary

The most used exports. The [API reference](/docs/reference/core) has all of them.

<APICard name="defineComponent" type="function" signature={"defineComponent<P extends object>(fn: ComponentFn<P>): ComponentFn<P>"} description="Returns `fn` unchanged. You do not need it." />

<APICard name="h" type="function" signature="h(type: string | ComponentFn | symbol, props: Props | null, ...children: VNodeChild[]): VNode" description="Creates an element without JSX." />

<APICard name="Show" type="component" signature={"Show(props: { when: unknown | (() => unknown); fallback?: VNodeChild; children?: VNodeChild }): VNode | null"} description="Renders its children while `when` is truthy, and `fallback` otherwise." />

<APICard name="For" type="component" signature={"For<T>(props: { each: readonly T[] | (() => readonly T[]); by: (item: T) => string | number; children: (item: T) => VNode | NativeItem }): VNode"} description="Renders a list. The function runs once for each key." />

<APICard name="Switch/Match" type="component" signature={"Switch(props: { fallback?: VNodeChild; children?: VNodeChild }): VNode | null / Match(props: { when: unknown | (() => unknown); children?: VNodeChild }): VNode | null"} description="Renders the first Match whose `when` is truthy, or `fallback`." />

<APICard name="Portal" type="component" signature="Portal(props: { target?: Element | ShadowRoot | (() => Element | ShadowRoot | null | undefined); children?: VNodeChild }): VNode" description="Renders its children into another element, document.body without a target." />

<APICard name="Suspense" type="component" signature="Suspense(props: { fallback: VNodeChild; children?: VNodeChild }): VNode" description="Renders `fallback` while a lazy component below is loading." />

<APICard name="UserScope" type="component" signature="UserScope(props: { children?: VNodeChild }): VNodeChild" description="The part of the page that belongs to the signed-in user: it leaves while resetScope('user') runs, is built again after it, and follows a sign-out in another tab." />

<APICard name="ErrorBoundary" type="component" signature={"ErrorBoundary(props: { fallback: (err: unknown, reset: () => void) => VNodeChild; children?: VNodeChild }): VNodeChild"} description="Renders `fallback` when a component below fails. `reset` builds the children again." />

<APICard name="Async" type="component" signature={"Async<S extends AsyncSources>(props: { of: S; pending?: VNodeChild; error?: (error: unknown) => VNodeChild; empty?: VNodeChild; children: (...data: AsyncAccessors<S>) => VNodeChild }): VNode | null"} description="Shows pending, error, empty or the data, of one source or of several together." />

<APICard name="Dynamic" type="component" signature="Dynamic(props: { component: ComponentFn | string }): VNodeChild" description="Renders the component or tag in `component`. All other props go to it." />

<APICard name="lazy" type="function" signature={"lazy<P extends object>(load: () => Promise<{ default: ComponentFn<P> }>): LazyComponent<P> & { preload: () => Promise<void> }"} description="Makes a component that is loaded when it is first used." />

<APICard name="Defer" type="component" signature={"Defer<P extends object>(props: { chunk?: () => Promise<{ default: ComponentFn<P> } | ComponentFn<P>>; when?: unknown; on?: 'visible' | 'idle'; children?: ((Component: ComponentFn<P>) => VNodeChild) | VNodeChild; fallback?: VNodeChild; rootMargin?: string }): VNode"} description="Loads a component on a condition, on scroll or when the browser is idle. Takes `when` or `on`." />

<APICard name="createRef" type="function" signature={"createRef<T = unknown>(): Ref<T>"} description="Creates a ref. `current` is the element while it exists, else null." />

<APICard name="elementRef" type="function" signature={"elementRef<T = HTMLElement>(): ElementRef<T>"} description="A ref that is also a function that returns the element." />

<APICard name="use" type="function" signature={"use<T extends Element = HTMLElement>(...directives: (Directive<T> | false | null | undefined)[]): RefCallback<T>"} description="Turns one or more directives into one ref." />

<APICard name="provide / useContext" type="function" signature={"createContext<T>(defaultValue: T): Context<T> / createReactiveContext<T>(defaultValue: T): ReactiveContext<T> / provide<T>(context: Context<T>, value: T): void / useContext<T>(context: Context<T>): T / withContext<T>(context: Context<T>, value: T, fn: () => void): void"} description="Gives a value to all components below. `useContext` of a reactive context returns a function that reads the current value." />

<APICard name="onMount" type="hook" signature={"onMount(fn: () => (() => void) | void | undefined | Promise<void>): void"} description="Runs once, in the browser, when the elements of the component exist. Can return a function that runs when it is removed." />

<APICard name="onUnmount" type="hook" signature={"onUnmount(fn: () => void): void"} description="Runs when the component is removed." />

<APICard name="onCleanup" type="hook" signature={"onCleanup(fn: () => void): void"} description="From @pyreon/reactivity. In an effect, runs before the next run and at the end." />


<APICard name="splitProps" type="function" signature={"splitProps<T extends object, K extends (keyof T)[]>(props: T, keys: K): [Pick<T, K[number]>, Omit<T, K[number]>]"} description="Divides props into the named ones and the rest. Both stay live." />

<APICard name="mergeProps" type="function" signature={"mergeProps<S extends object[]>(...sources: S): MergedProps<S>"} description="Merges props objects and keeps them live. A later one wins, unless its value is undefined." />

<APICard name="createUniqueId" type="function" signature="createUniqueId(): string" description="Returns an id that is the same on the server and in the browser." />

<APICard name="cx" type="function" signature="cx(value: ClassValue): string" description="Builds a class name from a string, an array or an object." />

<APICard name="registerErrorHandler" type="function" signature={"registerErrorHandler(handler: (context: ErrorContext) => void): () => void"} description="Reports errors from components, hooks and effects. Returns a function that removes the handler." />

## iOS and Android

These work in an app for iOS and Android: `Show`, `For`, `Fragment`, `UserScope`, `ColorModeProvider`, `useColorMode()` and `onMount`, with the function that it returns.

`Suspense` and `ErrorBoundary` work on iOS and Android when the component that renders them also calls `useFetch` or `useQuery`: they show the `fallback` while the data loads, or after it failed. In other cases they show their content. The `fallback` of `ErrorBoundary` gets no error and no `reset` there, so write it without parameters: `fallback={() => <Text>Something went wrong</Text>}`.

| Web only | On iOS and Android |
| --- | --- |
| `Switch`, `Match`, `Async` | `Show` |
| `createContext`, `createReactiveContext`, `provide`, `useContext`, `withContext` | [`defineStore`](/docs/store) |
| `splitProps`, `mergeProps` | each prop by name |
| `onUnmount` | a function returned from `onMount` |
| `lazy`, `Defer` | a plain import |
| `defineComponent` | a function |
| `provideColorMode` | `ColorModeProvider` |
| `createUniqueId` | a fixed id |

Also web only: `Dynamic`, `Portal`, `createRef`, `cx`, `defineCrossModuleState`, `elementRef`, `escapeJsonForScript`, `h`, `isClient`, `isServer`, `isUnsafeUrl`, `isUrlAttr`, `lockScroll`, `makeReactiveProps`, `mapArray`, `nativeCompat`, `normalizeStyleValue`, `registerErrorHandler`, `removeUndefinedProps`, `reportError`, `systemColorMode`, `toKebabCase`, `use`, `useControllableState`, `useProvidedColorMode`.

## Type Exports

| Type                           | Description                                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ComponentFn<P>`               | `(props: P) => VNodeChild` -- component function type                                                                                   |
| `VNode`                        | What JSX and `h()` return: type, props, children and key                                                                                |
| `VNodeChild`                   | Union type for all renderable values (VNode, string, number, null, boolean, function, array)                                            |
| `Props`                        | Base props interface for elements and components                                                                                        |
| `Ref<T>`                       | Mutable ref container `{ current: T \| null }`                                                                                |
| `RefCallback<T>`               | Function ref callback `(el: T \| null) => void` -- called with the element on mount and `null` on unmount                               |
| `RefProp<T>`                   | Union of `Ref<T> \| RefCallback<T>` -- the type accepted by the JSX `ref` prop                                                          |
| `ExtractProps<T>`              | Extracts the props type from a `ComponentFn<P>`, or passes through if already a props object                                            |
| `HigherOrderComponent<HOP, P>` | A function that takes a `ComponentFn<HOP>` and returns a `ComponentFn<P>`. Without `P`, the props stay the same                         |
| `PyreonHTMLAttributes<E>`      | The attributes of an HTML element, for example `PyreonHTMLAttributes<HTMLInputElement>`                                                 |
| `CSSProperties`                | Typed CSS property object for the `style` prop                                                                                          |
| `StyleValue`                   | Value of the `style` prop: `string \| CSSProperties`                                                                                    |
| `ClassValue`                   | Value of the `class` prop: a string, number, boolean, `null` or `undefined`, an array of these, or an object of class names             |
| `TargetedEvent<E>`             | An event whose `currentTarget` is an `E`, for example `TargetedEvent<HTMLInputElement>`                                                 |
