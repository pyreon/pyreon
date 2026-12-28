/** Who gets an error, and what is on the page after it. */
import { catchError, createComputed, createEffect, createMemo, createRenderEffect, createSignal, ErrorBoundary, onCleanup, onMount, Show } from 'solid-js'
export const log = []
const [n, setN] = createSignal(1)
const fail = (at, value) => { if (n() === at) throw new Error(value + ' at ' + at); return value + n() }
const Kid = (props) => { onCleanup(() => log.push('gone ' + props.of)); return <i>{props.of}{props.children}</i> }
const InMemo = () => { const value = createMemo(() => fail(2, 'memo')); return <Kid of="memo">{value()}</Kid> }
const InEffect = () => { createEffect(() => fail(3, 'effect')); return <Kid of="effect" /> }
const InRenderEffect = () => { createRenderEffect(() => fail(4, 'render effect')); return <Kid of="render effect" /> }
const InBody = () => { if (n() === 1) throw new Error('body'); return <Kid of="body" /> }
const Mounted = () => { onMount(() => { throw new Error('mount') }); return <Kid of="mount" /> }
const Shown = (props) => <ErrorBoundary fallback={(error, reset) => <button name={props.of} onClick={reset}>{error.message}</button>}>{props.children}</ErrorBoundary>
const [shown, setShown] = createSignal(true)
export default function App() {
  catchError(() => { createMemo(() => fail(6, 'memo')); createEffect(() => fail(6, 'effect')) }, (error) => log.push('caught ' + error.message))
  const half = catchError(() => createMemo(() => fail(7, 'half')), (error) => log.push('caught ' + error.message))
  log.push('value ' + catchError(() => 'fine', () => {}))
  log.push('value ' + catchError(() => { throw 'text' }, (error) => log.push('caught ' + (error instanceof Error) + ' ' + error.message)))
  return <div>
    <Shown of="memo"><InMemo /></Shown>
    <Shown of="effect"><InEffect /></Shown>
    <Shown of="render effect"><InRenderEffect /></Shown>
    <Shown of="text"><b title={fail(5, 'attribute')}>{n()}</b></Shown>
    <Shown of="body"><InBody /></Shown>
    <Shown of="mount"><Mounted /></Shown>
    <ErrorBoundary fallback="only text"><InMemo /></ErrorBoundary>
    <ErrorBoundary fallback={<u>only JSX</u>}><InMemo /></ErrorBoundary>
    <Shown of="read elsewhere"><i>{shown() ? half() : 'nothing'}</i></Shown>
    <ErrorBoundary fallback="outer"><Shown of="inner"><Show when={n() !== 7} fallback={<s>{fail(7, 'fallback')}</s>}>fine</Show></Shown></ErrorBoundary>
  </div>
}
const press = (name) => (page) => page.querySelector(`button[name="${name}"]`)?.click()
export const steps = [
  ['memo fails', () => setN(2)],
  ['effect fails', () => setN(3)],
  ['memo again', press('memo')],
  ['body again', press('body')],
  ['render effect fails', () => setN(4)],
  ['effect again', press('effect')],
  ['attribute fails', () => setN(5)],
  ['render effect again', press('render effect')],
  ['mount again', press('mount')],
  ['caught', () => setN(6)],
  ['fallback fails', () => setN(7)],
  ['attribute again', press('text')],
]
const NOW = '`catchError` tells of an error at once, in Solid after the page is right.'
const ORDER = 'Components side by side end in the order in which they stand, in Solid sometimes the last one first.'
export const differs = [
  {
    step: 'start',
    why: NOW,
    what: 'log',
    solid: 'value fine, value undefined, caught true text, gone mount',
    layer: 'value fine, caught true text, value undefined, gone mount',
  },
  {
    step: 'end',
    why: ORDER,
    what: 'log',
    solid: 'gone body, gone render effect, gone effect, gone memo',
    layer: 'gone memo, gone effect, gone render effect, gone body',
  },
]
