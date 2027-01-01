/** Names that come and go in a spread, on their way through one or two components to an element. */
import { createSignal, mergeProps, splitProps } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [on, setOn] = createSignal(false)
const more = () => (on() ? { id: 'i', title: 't', 'aria-label': 'z' } : {})
const All = (props) => <button {...props} />
const Rest = (props) => { const [own, rest] = splitProps(props, ['kind']); return <button {...rest} class={own.kind} /> }
const Listed = (props) => { const [own, rest] = splitProps(props, ['kind']); return <button class={own.kind} {...rest}>{Object.keys(rest).join()}</button> }
const Merged = (props) => { const all = mergeProps({ type: 'button' }, props); return <button {...all} /> }
const Handed = (props) => { const [own, rest] = splitProps(props, ['kind']); return <All {...rest} class={own.kind} /> }
const Names = (props) => <b>{props.id}{'id' in props ? 'has' : 'no'}{Object.keys(props).join()}</b>
const Both = (props) => { const [own, rest] = splitProps(props, ['kind']); return <button {...rest} class={`b ${own.kind}`} classList={{ on: on() }}>{props.children}</button> }

export default function App() {
  return <div>
    <All data-n="all" {...more()} /><Rest data-n="rest" kind="k" {...more()} /><Listed data-n="listed" kind="k" {...more()} /><Merged data-n="merged" {...more()} /><Handed data-n="handed" kind="k" {...more()} />
    <Names kind="k" {...more()} /><p>{on() ? <Names kind="k" {...more()} /> : <Names {...more()} />}</p>
    <Both data-n="both" kind="k" {...more()}>text</Both><Both data-n="both, empty" kind="k" {...more()} />
    <Rest data-n="own" kind="k" onClick={() => log.push('click')} title="own" {...(on() ? { id: 'i' } : {})}>go</Rest>
    <Dynamic component={Rest} data-n="chosen" kind="k" {...more()} /><Dynamic component="u" data-n="tag" {...more()} />
    <Rest kind="k" {...(on() ? { id: 'i' } : {})} data-n="last">text {on() ? 1 : 0}</Rest>
  </div>
}

export const steps = [
  ['on', () => setOn(true)],
  ['press', (page) => page.querySelector('[data-n=own]').click()],
  ['off', () => setOn(false)],
  ['on again', () => setOn(true)],
]
