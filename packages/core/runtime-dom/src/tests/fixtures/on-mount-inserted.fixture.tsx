/** Compiled shapes for `on-mount-inserted.shared.ts`: a probe component in every position a tree can hold one. */
import { type ComponentFn, createContext, createRef, For, lazy, onMount, onUnmount, Portal, provide, Show, Suspense, useContext } from '@pyreon/core'
import { effect, type Signal } from '@pyreon/reactivity'

/** What one `onMount` saw. */
export interface Seen {
  name: string
  connected: boolean
  focused: boolean
  width: number
}

export const seen: Seen[] = []
export const order: string[] = []

export function reset(): void {
  seen.length = 0
  order.length = 0
}

export function Probe(props: { name: string }) {
  const input = createRef<HTMLInputElement>()
  order.push(`setup ${props.name}`)

  onMount(() => {
    const el = input.current as HTMLInputElement
    el.focus()
    order.push(`hook ${props.name}`)
    seen.push({
      name: props.name,
      connected: el.isConnected,
      focused: document.activeElement === el,
      width: el.offsetWidth,
    })
  })

  return <input ref={input} data-name={props.name} />
}

export const Root = () => <Probe name="a" />

export const InElement = () => (
  <main>
    <Probe name="a" />
  </main>
)

export const AfterSibling = () => (
  <main>
    <h1>Title</h1>
    <Probe name="a" />
  </main>
)

const Inner = () => (
  <section>
    <Probe name="a" />
  </section>
)

export const InComponent = () => (
  <main>
    <Inner />
  </main>
)

export function InSlot() {
  const page = <Probe name="a" />

  return <main>{page}</main>
}

/** The element is an argument: compiled code makes it before `mount()` runs. */
export function mountElement(mount: (child: never, el: Element) => () => void, el: Element): () => void {
  const page = <Probe name="a" />

  return mount(<main>{page}</main> as never, el)
}

export const InPortal = () => (
  <main>
    <Portal target={document.body}>
      <div>
        <Probe name="a" />
      </div>
    </Portal>
  </main>
)

export const ShowDirect = (props: { on: Signal<boolean> }) => (
  <main>
    <Show when={() => props.on()}>
      <Probe name="a" />
    </Show>
  </main>
)

export const ShowInElement = (props: { on: Signal<boolean> }) => (
  <main>
    <Show when={() => props.on()}>
      <div>
        <Probe name="a" />
      </div>
    </Show>
  </main>
)

export const TernaryInElement = (props: { on: Signal<boolean> }) => (
  <main>
    {() => (props.on() ? <div><Probe name="a" /></div> : null)}
  </main>
)

export const PortalInShow = (props: { on: Signal<boolean> }) => (
  <main>
    <Show when={() => props.on()}>
      <Portal target={document.body}>
        <div>
          <Probe name="a" />
        </div>
      </Portal>
    </Show>
  </main>
)

export const Rows = (props: { rows: Signal<number[]> }) => (
  <ul>
    <For each={() => props.rows()} by={(id) => id}>
      {(id) => (
        <li>
          <Probe name={String(id)} />
        </li>
      )}
    </For>
  </ul>
)

export function createLazyPage() {
  let load: () => void = () => {}
  const Page = lazy(
    () =>
      new Promise<{ default: () => unknown }>((resolve) => {
        load = () => resolve({ default: InElement as () => unknown })
      }) as never,
  )

  /** The lazy page and a sibling that waits off-screen with it. */
  const App = () => (
    <main>
      <Suspense fallback={<p>Loading</p>}>
        <div>
          <Probe name="sibling" />
          <Page />
        </div>
      </Suspense>
    </main>
  )

  return { App, load: () => load() }
}

export function createAsyncPage() {
  let load: () => void = () => {}
  const ready = new Promise<void>((resolve) => {
    load = resolve
  })

  // The JSX types know no async component; the runtime mounts one.
  const Page = (async () => {
    await ready

    return (
      <div>
        <Probe name="a" />
      </div>
    )
  }) as unknown as ComponentFn

  const App = () => (
    <main>
      <Page />
    </main>
  )

  return { App, load: () => load() }
}

/** Content that is on the page when a second load hides it. */
export function createSecondLoad() {
  let load: () => void = () => {}
  const ready = new Promise<void>((resolve) => {
    load = resolve
  })

  // The JSX types know no async component; the runtime mounts one.
  const Late = (async () => {
    await ready

    return (
      <div>
        <Probe name="a" />
      </div>
    )
  }) as unknown as ComponentFn

  const App = (props: { on: Signal<boolean> }) => (
    <main>
      <Suspense fallback={<p>Loading</p>}>
        <div>
          <Probe name="sibling" />
          <Show when={() => props.on()}>
            <Late />
          </Show>
        </div>
      </Suspense>
    </main>
  )

  return { App, load: () => load() }
}

/** A new part for a `<Suspense>` that is shown: a field, and a chart that still loads before or after it. */
export function createNewPart() {
  let load: () => void = () => {}
  const ready = new Promise<void>((resolve) => {
    load = resolve
  })

  // The JSX types know no async component; the runtime mounts one.
  const Chart = (async () => {
    await ready

    return <b>Chart</b>
  }) as unknown as ComponentFn

  const App = (props: { on: Signal<boolean>; isChartFirst: boolean }) => (
    <main>
      <Suspense fallback={<p>Loading</p>}>
        <Show when={() => props.on()}>
          <section>
            {props.isChartFirst ? <Chart /> : null}
            <Probe name="field" />
            {props.isChartFirst ? null : <Chart />}
          </section>
        </Show>
      </Suspense>
    </main>
  )

  return { App, load: () => load() }
}

function Step(props: { name: string; children?: unknown }) {
  const el = createRef<HTMLElement>()
  order.push(`setup ${props.name}`)
  onMount(() => {
    order.push(`hook ${props.name}`)
  })

  return (
    <div
      ref={(node: HTMLElement | null) => {
        el.current = node
        if (node) order.push(`ref ${props.name}`)
      }}
    >
      {props.children as never}
    </div>
  )
}

export const Family = () => (
  <Step name="parent">
    <Step name="first">
      <Step name="grandchild" />
    </Step>
    <Step name="second" />
  </Step>
)

function Throws(props: { error: unknown }) {
  onMount(() => {
    order.push('hook throws')
    throw props.error
  })
  onMount(() => {
    order.push('hook after the throw')
  })

  return <i />
}

export const ThrowInTheMiddle = (props: { error: unknown }) => (
  <main>
    <Probe name="before" />
    <Throws error={props.error} />
    <Probe name="after" />
  </main>
)

function Closes(props: { on: Signal<boolean>; when: 'setup' | 'hook' }) {
  if (props.when === 'setup') props.on.set(false)
  else onMount(() => props.on.set(false))

  return <i />
}

/** A sibling closes the condition while its content waits for its hooks. */
export const ClosedInSetup = (props: { on: Signal<boolean> }) => (
  <main>
    <Show when={() => props.on()}>
      <div>
        <Probe name="a" />
      </div>
    </Show>
    <Closes on={props.on} when="setup" />
  </main>
)

export const ClosedInHook = (props: { on: Signal<boolean> }) => (
  <main>
    <Closes on={props.on} when="hook" />
    <Show when={() => props.on()}>
      <div>
        <Probe name="a" />
      </div>
    </Show>
  </main>
)

function Fails(): never {
  throw new Error('render failed')
}

/** The build ends with an error after the probe was built. */
function Broken() {
  return (
    <div>
      <Probe name="a" />
      {() => Fails()}
    </div>
  )
}

export const BuildThrows = () => (
  <main>
    <Broken />
    <Probe name="b" />
  </main>
)

const Name = createContext('none')

function Reader(props: { tick: Signal<number>; runs: string[] }) {
  onMount(() => {
    const name = useContext(Name)
    effect(() => {
      props.runs.push(`${name} ${props.tick()}`)
    })

    return () => props.runs.push('cleanup')
  })
  onUnmount(() => props.runs.push('unmount'))

  return <i />
}

function Provider(props: { children?: unknown }) {
  provide(Name, 'provided')

  return <div>{props.children as never}</div>
}

export const InContext = (props: { tick: Signal<number>; runs: string[] }) => (
  <Provider>
    <Reader tick={props.tick} runs={props.runs} />
  </Provider>
)

/** Mounts another tree in its hook, as an overlay host does. */
export const Host = (props: { mountInto: (el: HTMLElement) => () => void }) => {
  const el = createRef<HTMLElement>()
  onMount(() => {
    order.push('host starts')
    const dispose = props.mountInto(el.current as HTMLElement)
    order.push('host ends')

    return dispose
  })

  return (
    <main>
      <div ref={el} />
      <Probe name="late sibling" />
    </main>
  )
}
