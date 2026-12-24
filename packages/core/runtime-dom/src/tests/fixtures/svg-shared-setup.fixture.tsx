// @ts-nocheck — compiled by the real compiler in the browser config.
import { signal, effect } from '@pyreon/reactivity'
import { TransitionGroup } from '@pyreon/runtime-dom'
import { For, Portal, Show, Suspense, onMount } from '@pyreon/core'

/** What the JSX of a component reads, it reads in the setup (its refs are set at the mount), also when the root tag is one HTML shares with SVG. */

export function Crumbs(props: { parts: string[] }) {
  let path = ''
  const links = props.parts.map((part) => {
    path += `/${part}`

    return <a href={path}>{part}</a>
  })

  return <nav>{links}</nav>
}

export function LoopLinks(props: { parts: string[] }) {
  const links = []
  let n = 0
  for (const part of props.parts) {
    n++
    links.push(<a href={`#${n}`}>{part}</a>)
  }

  return <nav>{links}</nav>
}

export function NextHref() {
  let next = '#1'
  const first = <a href={next}>1</a>
  next = '#2'
  const second = <a href={next}>2</a>

  return (
    <p>
      {first}
      {second}
    </p>
  )
}

/** The ref of an element kept in a `const` is set at the mount, not where the JSX stands. */
export function RefInSetup() {
  const ref = { current: null }
  onMount(() => {
    log.push(ref.current ? 'set' : 'null')
  })
  const link = (
    <a href="#r" ref={ref}>
      x
    </a>
  )
  const seen = ref.current ? 'set' : 'null'

  return <div title={seen}>{link}</div>
}

export const log: string[] = []

function useHref() {
  onMount(() => {
    log.push('mount')

    return () => log.push('unmount')
  })

  return '#h'
}

export function HookInJsx() {
  return <a href={useHref()}>x</a>
}

export const tick = signal(0)

function useTick() {
  effect(() => {
    log.push(`tick ${tick()}`)
  })

  return '#t'
}

export function EffectInJsx() {
  return <a href={useTick()}>x</a>
}

// ── Which parent an element is built for ─────────────────────────────────────

export function Label(props: { id: string }) {
  return <a href="#l" data-testid={props.id}>x</a>
}

/** A component called as a function, in the element it belongs to. */
export function Called(props: { n: () => number }) {
  return (
    <div>
      <svg>{Label({ id: `svg-${props.n()}` })}</svg>
      <p>{Label({ id: `html-${props.n()}` })}</p>
    </div>
  )
}

/** Text first, an element later: the text slot turns into content. */
export function Upgraded(props: { on: () => boolean }) {
  const label = () => (props.on() ? Label({ id: 'up' }) : 'text')

  return <svg><g>{label()}</g></svg>
}

/** The tag around the condition is a shared one too: only the mount knows what it is. */
function ArmLink(props: { id: string; on: () => boolean }) {
  return <a href="#l">{props.on() ? <title data-testid={props.id}>x</title> : <title data-testid={props.id}>y</title>}</a>
}

/** A list that turns into one element: the slot stays a keyed list. */
export function ListOrOne(props: { list: () => boolean }) {
  return <svg>{props.list() ? ['a', 'b'].map((r) => <a key={r} href="#l" data-testid="list">{r}</a>) : Label({ id: 'one' })}</svg>
}

/** The items of a `<TransitionGroup>`, made by a call. */
export function Group(props: { items: () => string[] }) {
  return (
    <svg>
      <TransitionGroup tag="g" items={props.items} by={(r) => r} render={() => Label({ id: 'item' })} />
    </svg>
  )
}

/** A text slot of an element that is not in a template with other content. */
export function Texts(props: { on: () => boolean }) {
  const inSvg = () => (props.on() ? Label({ id: 'text-svg' }) : 's')
  const inHtml = () => (props.on() ? Label({ id: 'text-html' }) : 'h')

  return (
    <div>
      <svg><Icon>{inSvg()}</Icon></svg>
      <p>{inHtml()}</p>
    </div>
  )
}

/** Tags around the slot are shared ones, so the slot is in a template. */
function Icon(props: { children?: unknown }) {
  return <a href="#l">{props.children}</a>
}

/** The arms of a compiled condition. */
export function Arms() {
  const on = signal(true)

  return (
    <div data-testid="arms" ref={(el) => {
        if (el) el.flip = () => on.set(false)
      }}>
      <svg>{on() ? <a href="#l" data-testid="arm-svg">x</a> : <title data-testid="arm-svg">y</title>}</svg>
      <p>{on() ? <a href="#l" data-testid="arm-html">x</a> : <a href="#l" data-testid="arm-html">y</a>}</p>
      <svg><ArmLink id="arm-in-svg" on={() => on()} /></svg>
      <p><ArmLink id="arm-in-html" on={() => on()} /></p>
    </div>
  )
}

function Tip(props: { id: string }) {
  return <title data-testid={props.id}>x</title>
}

/** A condition between two components. In a tag that is known to be SVG the compiler emits another call. */
export function TipLink(props: { on: () => boolean }) {
  return <a href="#l">{props.on() ? <Tip id="yes" /> : <Tip id="no" />}</a>
}

function Pair(props: { id: string }) {
  return (
    <>
      <title data-testid={props.id}>t</title>
      <a href="#l" data-testid={props.id}>x</a>
    </>
  )
}

/** Elements in the fragment a component returns. */
export function Fragments() {
  return (
    <div>
      <svg><Pair id="frag-svg" /></svg>
      <p><Pair id="frag-html" /></p>
    </div>
  )
}

/** Kept in a variable: an element is late, a called component is not. */
export function KeptElement() {
  const link = <a href="#l" data-testid="kept">x</a>

  return <svg>{link}</svg>
}

export function KeptCall() {
  const link = Label({ id: 'kept' })

  return <svg>{link}</svg>
}

/** Content that is shown while a `<Suspense>` holds it off the screen. */
export function OffScreen(props: { on: () => boolean; lazy: () => unknown }) {
  const Slow = props.lazy

  return (
    <svg>
      <Suspense fallback={<text>wait</text>}>
        <Slow />
        <Show when={props.on}>
          <Label id="off" />
        </Show>
        <For each={props.on() ? ['a'] : []} by={(r) => r}>
          {() => <a href="#l" data-testid="off">row</a>}
        </For>
      </Suspense>
    </svg>
  )
}

/** A component that throws in its setup, in an `<svg>`. */
export function Throws() {
  throw new Error('setup')
}

export function ThrowsInSvg() {
  return <svg><Throws /></svg>
}

/** A `<For>` whose row callback can throw in the middle of a pass. */
export function ThrowingRows(props: { rows: () => string[] }) {
  return (
    <svg>
      <For each={props.rows()} by={(r) => r}>
        {(r) => {
          if (r === 'bad') throw new Error('row')

          return Label({ id: 'row' })
        }}
      </For>
    </svg>
  )
}

/** Out of an `<svg>` into HTML, from there into another `<svg>`, and back; each with a part that comes later. */
export function Portals(props: { html: Element; svg: Element; on: () => boolean }) {
  return (
    <svg>
      <Label id="before" />
      <Portal target={props.html}>
        <Label id="out" />
        <Show when={() => props.on()}><Label id="out-late" /></Show>
        <Portal target={props.svg}>
          <Label id="in" />
          <Show when={() => props.on()}><Label id="in-late" /></Show>
        </Portal>
        <Label id="out-after" />
      </Portal>
      <Label id="after" />
      <Show when={() => props.on()}><Label id="after-late" /></Show>
    </svg>
  )
}

/** From HTML into an `<svg>`: nothing around the portal is foreign. */
export function PortalIntoSvg(props: { svg: Element }) {
  return (
    <p>
      <Portal target={props.svg}><Label id="in" /></Portal>
      <Label id="html-after" />
    </p>
  )
}

/** Siblings of a component that throws, in the `<svg>` and after it. */
export function ThrowsBetween() {
  return (
    <div>
      <svg>
        <Throws />
        <Label id="svg-after" />
      </svg>
      <p>
        <Label id="html-after" />
      </p>
    </div>
  )
}

/** The client renders a link where the server rendered something else. */
export function Mismatch(props: { rows: string[] }) {
  return (
    <div>
      <svg><Label id="mis" /></svg>
      <svg>
        <For each={props.rows} by={(r) => r}>
          {(r) => <a href="#l" data-testid="mis-row">{r}</a>}
        </For>
      </svg>
    </div>
  )
}

const url = (n: number): string => `#${n}`

/** In an `<svg>`: elements that are built in the setup and shown in the HTML of a `<foreignObject>`. */
export function KeptForHtml(props: { names: string[] }) {
  const site = { url: '#site' }
  const call = <a href={url(1)} data-testid="for-html">call</a>
  const property = <a href={site.url} data-testid="for-html">property</a>
  const text = <a href="#f" data-testid="for-html">{url(1)}</a>
  const title = <title id={url(1)} data-testid="for-html">call</title>
  const titleProperty = <title id={site.url} data-testid="for-html">property</title>
  const font = <font id={url(1)} data-testid="for-html">font</font>
  const rows = props.names.map((name) => <a href={url(name.length)} data-testid="for-html">{name}</a>)

  return (
    <foreignObject width="300" height="100">
      <div>
        {call}
        {property}
        {text}
        {title}
        {titleProperty}
        {font}
        {rows}
      </div>
    </foreignObject>
  )
}

/** The same element for both: it can be only one of them. */
export function KeptForBoth(props: { inHtml: boolean }) {
  const link = <a href={url(1)} data-testid="for-both">link</a>

  return props.inHtml ? <foreignObject><div>{link}</div></foreignObject> : <g>{link}</g>
}

const Drawing = (props: { icon?: unknown; children?: unknown }) => <svg>{props.icon as never}{props.children as never}</svg>

/** Shown in HTML, as far as this component can see. The other component puts it into an `<svg>`. */
export function KeptForDrawing(props: { how: 'child' | 'prop' | 'title' }) {
  const link = <a href={url(1)} data-testid="for-drawing">link</a>
  const title = <title id={url(1)} data-testid="for-drawing">title</title>

  return (
    <div>
      {props.how === 'child' && <Drawing>{link}</Drawing>}
      {props.how === 'prop' && <Drawing icon={link} />}
      {props.how === 'title' && <Drawing icon={title} />}
    </div>
  )
}

export function KeptForDrawingInHtml() {
  const link = <a href={url(1)} data-testid="for-drawing">link</a>

  return <foreignObject><div><Drawing>{link}</Drawing></div></foreignObject>
}
