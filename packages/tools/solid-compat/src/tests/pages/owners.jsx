/** What an update takes away does not run in it any more, so it never sees a value that it is not made for. */
import { createComputed, createEffect, createMemo, createRenderEffect, createSignal, For, Match, onCleanup, Show, Switch } from 'solid-js'

export const log = []
const [user, setUser] = createSignal({ name: 'Ann', tags: ['x', 'y'] })

const Named = (props) => {
  const upper = createMemo(() => { log.push('memo'); return user().name.toUpperCase() })
  createRenderEffect(() => { log.push('render effect ' + props.of + ' ' + user().name) })
  createComputed(() => { log.push('computed ' + props.of + ' ' + user().name) })
  createEffect(() => { log.push('effect ' + props.of + ' ' + user().name); onCleanup(() => log.push('end ' + props.of)) })

  return <i title={user().name}>{user().name}{upper()}</i>
}

export default function App() {
  createEffect(() => {
    const now = user()
    if (now) createEffect(() => log.push('inner effect ' + user().name))
  })
  const label = createMemo(() => (user() ? createMemo(() => { log.push('inner memo'); return user().name + '!' }) : () => 'nobody'))
  return <div>
    <p>{label()()}</p>
    <p>{user() ? <Named of="expression" /> : 'none'}</p>
    <Show when={user()} fallback="none"><Named of="show" /></Show>
    <Show when={user()}>{(it) => <b>{it().name} {user().name}</b>}</Show>
    <Switch fallback="none"><Match when={user()}><Named of="switch" /></Match></Switch>
    <For each={user()?.tags}>{(tag) => <u>{tag} {user().tags.indexOf(tag)} {user().name}</u>}</For>
  </div>
}

export const steps = [
  ['nobody', () => setUser(null)],
  ['Bob', () => setUser({ name: 'Bob', tags: ['y'] })],
  ['nobody again', () => setUser(undefined)],
]

const ORDER = 'Components side by side start and end in the order in which they stand, in Solid sometimes the last one first.'
const MEMO = 'A memo is computed before the effects, also when what it is in is taken away then. Nobody reads it any more.'

export const differs = [
  {
    step: 'nobody',
    why: MEMO,
    what: 'log',
    solid: 'end expression, end show, end switch',
    layer: 'memo, memo, memo, end expression, end show, end switch',
  },
  {
    step: 'Bob',
    why: ORDER,
    what: 'log',
    solid: 'memo, render effect switch Bob, computed switch Bob, inner memo, memo, render effect show Bob, computed show Bob, memo, render effect expression Bob, computed expression Bob, effect switch Bob, effect show Bob, effect expression Bob, inner effect Bob',
    layer: 'inner memo, memo, render effect expression Bob, computed expression Bob, memo, render effect show Bob, computed show Bob, memo, render effect switch Bob, computed switch Bob, effect expression Bob, effect show Bob, effect switch Bob, inner effect Bob',
  },
  {
    step: 'nobody again',
    why: MEMO + ' ' + ORDER,
    what: 'log',
    solid: 'end switch, end show, end expression',
    layer: 'memo, memo, memo, end expression, end show, end switch',
  },
]
