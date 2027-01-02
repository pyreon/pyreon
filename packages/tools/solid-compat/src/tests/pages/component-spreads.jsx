/** What a component gets from a spread: nothing from a condition that is off, and each prop when it reads it, not before. */
import { createSignal, For, Match, mergeProps, Show, splitProps, Switch } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(1)
const [on, setOn] = createSignal(false)
const [user, setUser] = createSignal()
const say = (what, event) => log.push(what + ' ' + event.type)
const costly = (what) => { log.push(what + ' ' + n()); return n() }
const zero = 0
const empty = ''

const Card = (props) => <p lang={props.lang}>{props.title}{Object.keys(props).join()}{props.children}</p>
const Defaults = (props) => <Card {...mergeProps({ title: 'default' }, () => props.isOn && { title: 'on' })} />
const Greeting = (props) => <p title={props.title}><Show when={props.isReady} fallback="wait">{props.name}</Show></p>
const Handed = (props) => <Greeting {...props} />
const Rest = (props) => { const [own, rest] = splitProps(props, ['lang']); return <Greeting {...rest} title={own.lang} /> }
const Never = () => <i />
const Late = (props) => <b>{on() ? props.value : 'not asked'}</b>
const Twice = (props) => <><Late {...props} /><Never {...props} /></>
const Button = (props) => <button {...props} />

export default function App() {
  return <div>
    <Card {...(on() && { title: 'on' })} lang="a" /><Card {...zero} title="zero" /><Card {...empty}>empty</Card>
    <Defaults isOn={on()} /><Defaults isOn={zero} /><Defaults />
    <Show when={n() > 1} {...(on() && { fallback: 'fallback' })}>shown</Show><For each={[n()]} {...(on() && { fallback: 'none' })}>{(it) => it}</For>
    <Switch fallback="neither"><Match when={false} {...(on() && { when: true })}>later</Match><Match {...{ get when() { return n() > 1 } }}>second {n()}</Match></Switch>
    <Handed isReady={!!user()} name={user().name} /><Rest lang="x" isReady={!!user()} name={user().name} />
    <Greeting isReady={!!user()} {...{ get name() { return user().name } }} /><Dynamic component={Greeting} isReady={!!user()} name={user().name} />
    <Never {...{ get value() { return costly('getter') } }} /><Twice value={costly('by name')} />
    <Button onClick={[say, 'handed']} /><Dynamic component="button" onClick={[say, 'chosen ' + n()]} /><button {...{ onClick: [say, 'literal'] }} />
    <Button onMouseUp={[say, 'up']} onclick={[say, 'small']} />
  </div>
}

const press = (page) => {
  for (const button of page.querySelectorAll('button')) {
    button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    button.click()
  }
}

export const steps = [
  ['press', press],
  ['on', () => setOn(true)],
  ['ready', () => setUser({ name: 'Ann' })],
  ['two', () => setN(2)],
  ['press two', press],
  ['other', () => setUser({ name: 'Ben' })],
  ['off', () => setOn(false)],
  ['three', () => setN(3)],
]
