/**
 * Two pages. `Page` has styles in every part of a stream: the shell before and
 * after a wait of the server, two late boundaries whose components bring their own
 * styles with their code, and a component that only the browser shows. `Parts`
 * keeps the server waiting again and again, also inside a row that is held back.
 *
 * `streamed-page.test.ts` (node) renders it with `createHandler` and pins what
 * the server sends in `fixtures/streamed-page.json`: as one string, as a stream,
 * and as a stream that has sent its `<head>` before the first style is known.
 * `streamed-page.browser.test.ts` (Chromium) opens those pages, and
 * `streamed-page.client.ts` starts the app in them.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, For, h, lazy, Suspense } from '@pyreon/core'
import { isServer, signal } from '@pyreon/reactivity'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createGlobalStyle, styled } from '@pyreon/styler'
import { init, PyreonUI } from '@pyreon/ui-core'
import '@pyreon/unistyle'

init({ cssVariables: true })

const themeOf = (text: string) => ({ rootSize: 16, breakpoints: { xs: 0 }, color: { text } })
type Theme = ReturnType<typeof themeOf>
type BoxProps = { id?: string; class?: string; theme?: Theme; children?: VNodeChild }

const day = themeOf('rgb(200, 0, 0)')
const night = themeOf('rgb(0, 200, 0)')
const current = signal(day)
const more = signal(false)

const Themed = styled('p')<BoxProps>`color: ${({ theme }) => theme?.color.text}; margin: 0px;`
const Base = styled('p')`color: rgb(1, 2, 3); padding: 1px; margin: 0px;`
const Big = styled(Base as ComponentFn<BoxProps>)`padding: 9px;`
const ClientOnly = styled(Base as ComponentFn<BoxProps>)`padding: 7px;`

/** The server waits `ms` here. In the browser there is nothing to wait for. */
const waits = (ms: number, content: () => VNodeChild): ComponentFn =>
  (isServer ? () => new Promise((done) => setTimeout(done, ms)).then(content) : content) as ComponentFn

/** In the browser: lets the code of a late component arrive. */
const arrive: Record<string, () => void> = {}
if (!isServer) Object.assign(globalThis, { arrive })

/** A component with styles of its own. The server renders it after `ms`, the browser gets its code when the test says so. */
const late = (name: string, ms: number, content: () => () => VNodeChild): ComponentFn =>
  lazy(async () => {
    if (!isServer) await new Promise<void>((arrived) => (arrive[name] = arrived))

    return { default: waits(ms, content()) }
  })

const First = late('first', 1, () => {
  const Own = styled('p')<BoxProps>`color: rgb(5, 5, 5); padding: ${() => '5px'}; margin: 0px;`

  return () => h('section', null, h(Own, { id: 'first', class: 'app' }, 'first'), h(Big, { id: 'first-big' }, 'big'), h(Themed, { id: 'first-themed' }, 'themed'))
})

const Second = late('second', 1, () => {
  const Own = styled('p')<BoxProps>`color: rgb(6, 6, 6); padding: ${() => '6px'}; margin: 0px;`

  return () => h('section', null, h(Own, { id: 'second' }, 'second'))
})

const Unhurried = styled('p')<BoxProps>`color: rgb(4, 4, 4); padding: ${() => '4px'}; margin: 0px;`
/** A part of the shell that keeps the server waiting. The first boundary comes in the meantime. */
const Slow = waits(20, () => h(Unhurried, { id: 'slow', class: 'app' }, 'slow'))

function Page(): VNodeChild {
  return h(
    'main',
    null,
    h(Themed, { id: 'themed' }, 'themed'),
    h(Base, { id: 'base', class: 'app' }, 'base'),
    h('button', { id: 'theme', onClick: () => current.set(current() === day ? night : day) }, 'theme'),
    h('button', { id: 'more', onClick: () => more.set(true) }, 'more'),
    () => (more() ? h(ClientOnly, { id: 'client-only' }, 'client only') : null),
    h(Suspense, { fallback: h('i', null, 'loading first') }, h(First, null)),
    h(Slow, null),
    h(Suspense, { fallback: h('i', null, 'loading second') }, h(Second, null)),
  )
}

/** What the server waits for in `Parts`, so that its parts come in the same order every time. */
const step = () => {
  let done!: () => void
  const isDone = new Promise<void>((resolve) => (done = resolve))

  return { done, isDone }
}

const newSteps = () => ({ rowStarted: step(), styleUsed: step(), rowFailed: step(), boundaryDone: step() })
type Step = ReturnType<typeof step>
let steps = newSteps()

/** For the next request. A page that is sent as one string has no order to wait for. */
export function startParts(mode: 'string' | 'stream'): void {
  steps = newSteps()
  if (mode === 'string') for (const { done } of Object.values(steps)) done()
}

/** The server ends a step and waits for another one, then renders `content`. */
const inTurn = (ends: (() => Step) | null, after: () => Step, content: () => VNodeChild): ComponentFn =>
  (isServer
    ? async () => {
        ends?.().done()
        await after().isDone
        await new Promise((done) => setTimeout(done, 0))

        return content()
      }
    : content) as ComponentFn

const box = (padding: string) => styled('p')<BoxProps>`color: rgb(7, 7, 7); padding: ${() => padding}; margin: 0px;`
const [Meanwhile, Between, Failed, RowEnd, Behind] = [box('11px'), box('12px'), box('13px'), box('14px'), box('15px')]

/** The boundary uses its style, then waits until the row failed, and is there before the row. */
const BoundaryEnd = inTurn(() => steps.styleUsed, () => steps.rowFailed, () => {
  steps.boundaryDone.done()

  return 'end'
})

const Boundary = inTurn(null, () => steps.rowStarted, () => h('section', null, h(Meanwhile, { id: 'meanwhile' }, 'meanwhile'), h(BoundaryEnd, null)))

const Fails = inTurn(() => steps.rowStarted, () => steps.styleUsed, () => {
  throw new Error('The row shows its fallback.')
})

const Fallback = () => {
  steps.rowFailed.done()

  return h(Failed, { id: 'failed', class: 'app' }, 'failed')
}

const RowRest = inTurn(null, () => steps.boundaryDone, () => h(RowEnd, { id: 'row' }, 'row'))
const Row = () => h('section', null, h(ErrorBoundary, { fallback: () => h(Fallback, null), children: h(Fails, null) }), h(RowRest, null))

const BetweenWaits = waits(1, () => h(Between, { id: 'between', class: 'app' }, 'between'))
const Last = waits(1, () => [h(Behind, { id: 'behind' }, 'behind'), h(Big, { id: 'big' }, 'big')])

function Parts(): VNodeChild {
  return h(
    'main',
    null,
    h(Base, { id: 'base', class: 'app' }, 'base'),
    h(BetweenWaits, null),
    h(Suspense, { fallback: h('i', null, 'loading') }, h(Boundary, null)),
    h(For<number>, { each: [1], by: (id: number) => id, children: () => h(Row, null) }),
    h(Last, null),
  )
}

const Other = () => h('main', null, h(Themed, { id: 'other' }, 'other'))

export const App = () =>
  h(PyreonUI, {
    get theme() {
      return current()
    },
    children: h(RouterView, null),
  })

/** The server waits before it knows anything about the page, so the `<head>` goes out without a style. */
export const LateApp = waits(1, App)

// With a function in it: a global style without one is in every page as soon as its module is loaded.
const Contrast = createGlobalStyle`:root { --px-color-text: ${() => 'rgb(0, 0, 200)'}; }`
/** A style in the shell sets a variable of the theme, and the theme comes with a later part. */
export const LateThemeApp = () => h('div', null, h(Contrast, null), h(LateApp, null))

export const routes: RouteRecord[] = [
  { path: '/', component: Page as ComponentFn },
  { path: '/parts', component: Parts as ComponentFn },
  { path: '/other', component: Other },
]

/** The app's own stylesheet, behind the styles of the components: it wins against a rule of the same specificity. */
export const APP_CSS = '<style nonce="n0nce">.app { color: rgb(9, 9, 9); }</style>'

export const TEMPLATE
  = `<!doctype html><html><head><title>page</title><!--pyreon-head-->${APP_CSS}</head>`
    + '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'
