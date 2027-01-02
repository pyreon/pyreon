/** An element with a `ref` of its own and one in a spread gets both called, its own first. So do a component and `<Dynamic>`. */
import { createSignal, onMount } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(1)
const nameOf = (el) => el?.localName
const say = (what) => (el) => log.push(what + ' ' + nameOf(el))
// `use:first` and `use:second` below: a linter does not see that.
// oxlint-disable-next-line no-unused-vars
const first = (el, value) => log.push('first ' + value())
// oxlint-disable-next-line no-unused-vars
const second = (el, value) => log.push('second ' + value() + ' ' + (el.lang || 'without'))

const Before = (props) => { let el; onMount(() => log.push('own variable ' + nameOf(el))); return <input ref={el} {...props} /> }
const After = (props) => { let el; onMount(() => log.push('own variable ' + nameOf(el))); return <input {...props} ref={el} /> }
const Called = (props) => <input {...props} ref={say('own')} title="called" />
const Chosen = (props) => <Dynamic component="b" ref={say('own')} {...props} />
const values = () => ({ ref: say('spread ' + n()), title: 't' + n() })
const without = { ref: undefined }

export default function App() {
  let before, after
  onMount(() => log.push('outer ' + nameOf(before) + ', ' + nameOf(after)))

  return <div>
    <Before ref={before} title={n()} />
    <After ref={after} title={n()} />
    <Called ref={say('outer')} title={n()} />
    <Chosen ref={say('outer')} />
    <p ref={say('own')} use:first={n()} {...values()} />
    <p {...{ ref: say('a') }} {...{ ref: say('b') }} {...without} />
    <p use:first="a" use:second="b" ref={say('ref')} prop:lang="de" />
    <p prop:lang="de" ref={say('last ref')} use:second="c" />
  </div>
}

export const steps = [
  ['two', () => setN(2)],
  ['three', () => setN(3)],
]
