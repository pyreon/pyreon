/** Parts of Solid, and a component that is loaded later, with a spread that may have other names later. */
import { createSignal, ErrorBoundary, lazy, Match, mergeProps, Show, Suspense, Switch } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const [user] = createSignal()

const Bad = () => { throw new Error('bad') }
const Safe = (props) => <ErrorBoundary {...mergeProps(() => ({ fallback: 'sorry' }), props)} />
const Value = (props) => <b>{props.value()}</b>

const Later = lazy(async () => ({
  default: (props) => { log.push('loaded'); return <label title={props.title}><input name="later" />{props.title}{props.children}</label> },
}))

export default function App() {
  return <div>
    <Suspense fallback="wait"><Later {...(n() > 1 ? { title: 't' + n() } : {})}>{n()}</Later></Suspense>
    <ErrorBoundary {...(n() && { fallback: 'spread' })}><Bad /></ErrorBoundary><Safe><Bad /></Safe><Safe fallback={(error) => <i>{error.message}</i>}><Bad /></Safe>
    <Safe>fine {n()}</Safe><ErrorBoundary fallback="no user">{user().name}</ErrorBoundary><Safe>{user().name}</Safe>
    <Show {...{ when: n() > 1 && n() }}>{(value) => <Value value={value} />}</Show>
    <Switch {...(n() && { fallback: 'none' })}><Match when={n() > 1}><Value value={n} /></Match></Switch>
    <Show keyed {...{ when: n() > 1 && n() }}>{(value) => { log.push('keyed ' + value); return <u>{value}</u> }}</Show>
  </div>
}

export const steps = [
  ['two', () => setN(2)],
  ['three', () => setN(3)],
  ['one', () => setN(1)],
  ['four', () => setN(4)],
]
