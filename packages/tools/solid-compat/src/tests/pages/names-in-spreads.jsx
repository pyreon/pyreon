/** `on:`, `oncapture:`, `prop:`, `attr:` and `bool:` on their way through `{...props}`: names that are there, change, come late and go. */
import { createSignal, mergeProps, Show, splitProps } from 'solid-js'
import { createStore } from 'solid-js/store'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(1)
const [on, setOn] = createSignal(false)
const [store, setStore] = createStore({ 'on:click': () => log.push('store'), 'attr:title': 'a' })
const say = (what) => () => log.push(what)

const Button = (props) => <button {...props} />
const Field = (props) => <input {...props} />
const Merged = (props) => { const [own, rest] = splitProps(props, ['label']); const all = mergeProps({ 'on:click': say('default'), 'attr:title': 'default' }, rest); return <button {...all}>{own.label}</button> }
const late = () => (on() ? { 'on:click': say('late ' + n()), 'oncapture:click': say('late, capture'), 'attr:data-l': n(), 'bool:hidden': n() > 1, 'prop:lang': 'l' + n() } : { title: 't' + n() })
const typed = () => ({ 'prop:value': on() ? 'on' : 'off', title: 't' + n() })
// oxlint-disable-next-line no-unused-vars
const mark = (el, value) => { log.push('mark ' + value()); el.addEventListener('click', say('marked')) }

let kept

export default function App() {
  return <div>
    <Button name="plain" on:click={() => log.push('native ' + n())} oncapture:click={say('capture')} onClick={say('delegated')}>plain</Button>
    <Button name="live" on:click={n() === 2 ? say('two') : n() === 3 ? null : say('other')}>live</Button>
    <button name="once" {...{ 'on:click': { handleEvent: say('once'), once: true } }}>once</button>
    <button name="late" {...late()}>late</button>
    <button name="own" on:click={say('own')} use:mark={n()} {...{ title: 't' + n() }}>own</button>
    <Field name="typed" {...typed()} />
    <Field name="given" prop:value={n()} attr:data-a={n()} bool:hidden={n() > 1} />
    <Field name="maybe" prop:value={n() === 1 ? undefined : n() === 2 ? 'two' : null} /><textarea prop:value={'own ' + n()} />
    <Dynamic component={n() > 2 ? 'a' : 'button'} name="chosen" on:click={say('chosen')} attr:data-x={n()} bool:hidden={on()} prop:lang="de">chosen</Dynamic>
    <button name="store" {...store}>store</button>
    <Merged name="default" label="a" /><Merged name="merged" label="b" on:click={say('merged')} attr:title={n()} />
    <Show when={n() < 3}><Button name="kept" ref={(el) => { kept = el }} on:click={say('kept')} /></Show>
  </div>
}

const press = (page) => { for (const button of page.querySelectorAll('button, a')) button.click() }

export const steps = [
  ['press', press],
  ['type', (page) => { page.querySelector('[name=typed]').value = 'by hand' }],
  ['two', () => setN(2)],
  ['press two', press],
  ['on', () => setOn(true)],
  ['press on', press],
  ['three', () => setN(3)],
  ['press three', press],
  ['press what is gone', () => kept.click()],
  ['off', () => setOn(false)],
  ['press off', press],
  ['store', () => setStore({ 'on:click': say('new'), 'attr:title': 'b' })],
  ['press store', press],
]
