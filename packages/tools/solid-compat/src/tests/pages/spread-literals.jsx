/** Spreads of an object that is written in the JSX, and of props that a condition chooses. */
import { createSignal, Show } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const [on, setOn] = createSignal(false)
const none = { title: undefined }
const a = { lang: 'a' }
const z = { id: 'z' }

const Names = (props) => <b title={props.title}>{props.value}{Object.keys(props).join()}{props.children}</b>
const Chosen = (props) => { const given = props.isOn ? a : props; return <i {...(given || none)} {...(props && given)} /> }
const Box = (props) => <div><Show when={on()}>{props.children}</Show></div>

export default function App() {
  return <div>
    <Names {...{ get value() { return n() } }} /><i {...{ get title() { return 't' + n() } }} />
    <i title="stays" {...{ title: undefined }} /><Names title="stays" {...{ title: undefined }} value="1" /><i {...none} title="by name" /><i title="by name" {...none} />
    <Names {...{ value: 1 }}>kid</Names><Chosen title={'t' + n()} /><u {...(on() ? a : z)} />
    <Box><i {...{ title: 'a', ref: () => log.push('made') }} /></Box>
  </div>
}

export const steps = [
  ['two', () => setN(2)],
  ['on', () => setOn(true)],
  ['off', () => setOn(false)],
  ['on again', () => setOn(true)],
]
