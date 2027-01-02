/** Live props that a component hands on with `{...props}`: attributes of each kind, listeners, a `ref`, and others beside them. */
import { createEffect, createSignal, mergeProps, onMount, splitProps } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [a, setA] = createSignal('a1')
const [busy, setBusy] = createSignal(false)
const [n, setN] = createSignal(1)
const [name] = createSignal('own')
const Button = (props) => <button type="button" {...props} />
const Inner = (props) => <em {...props} />
const Outer = (props) => <Inner ref={props.ref} title={props.title}>{props.children}</Inner>
const Marked = (props) => { const [own, rest] = splitProps(props, ['active']); return <p {...rest} classList={{ active: own.active }}>{n()}</p> }
const Named = (props) => <u {...props} title={n() > 1 ? 'by name' : undefined} lang={a()}>named</u>
const Defaults = (props) => { const all = mergeProps({ title: 'default', tabindex: 0 }, props); return <s {...all}>defaults</s> }

export default function App() {
  let box
  onMount(() => log.push('box ' + box?.tagName))
  createEffect(() => log.push('n ' + n()))

  return <div>
    <Button disabled={busy()} data-n={n()} data-on={busy()} aria-busy={busy()} hidden={n() > 2} onClick={() => log.push('press ' + n())}>{a()}</Button>
    <Button name="other" disabled={a() === ''} onClick={n() > 1 ? () => log.push('second') : () => log.push('first')}>other</Button>
    <Outer ref={box} title={a()}>outer</Outer>
    <Marked class={name()} active={busy()} />
    <Named title={'spread ' + a()} lang="en" />
    <Defaults title={n() > 1 ? 'given' : undefined} tabindex={n()} />
    <Inner style={{ color: busy() ? 'red' : 'green' }} textContent={a()} />
    <Dynamic component="button" name="chosen" disabled={busy()} data-n={n()} classList={{ on: n() > 1 }}>chosen</Dynamic>
    <input {...{ value: a(), required: busy(), readonly: '' }} placeholder={a()} />
  </div>
}

const press = (what) => (page) => page.querySelector(what).click()

export const steps = [
  ['press', press('button')],
  ['press other', press('[name=other]')],
  ['two', () => setN(2)],
  ['press again', press('button')],
  ['press other again', press('[name=other]')],
  ['busy', () => setBusy(true)],
  ['press busy', press('button')],
  ['a', () => setA('a2')],
  ['a empty', () => setA('')],
  ['one', () => setN(1)],
  ['not busy', () => setBusy(false)],
  ['three', () => setN(3)],
]
