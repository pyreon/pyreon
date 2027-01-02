/** `attr:` and `bool:` write attributes: the words of `data-` and `aria-` too, and where the element has a property of that name. */
import { createSignal } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const [on, setOn] = createSignal(false)

if (!customElements.get('with-setters')) {
  customElements.define('with-setters', class extends HTMLElement {
    get flag() { return this.title }
    set flag(value) { this.title = 'flag ' + value }
    get label() { return this.lang }
    set label(value) { this.lang = 'label ' + value }
  })
}

const Part = (props) => <p {...props} />
const Own = (props) => <with-setters {...props} />
const attributesOf = (page) => log.push([...page.querySelectorAll('input')].map((it) => it.getAttribute('value') + ' ' + it.getAttribute('checked')).join())

export default function App() {
  return <div>
    <p bool:data-open={on()} bool:aria-busy={on()} bool:draggable={on()} bool:spellcheck={on()} bool:data-always={true} bool:data-never={false} />
    <Part bool:data-open={on()} bool:aria-busy={on()} bool:draggable={on()} bool:spellcheck={on()} bool:data-always={true} bool:data-never={false} />
    <p attr:title={on()} attr:data-n={n()} attr:lang={n() > 1 ? 'de' : undefined} /><Part attr:title={on()} attr:data-n={n()} attr:lang={n() > 1 ? 'de' : null} />
    <with-setters bool:flag={on()} attr:label={n()} attr:fixed="a" /><Own bool:flag={on()} attr:label={n()} /><with-setters flag={on()} />
    <input attr:value={'v' + n()} /><input type="checkbox" attr:checked={on() ? '' : null} />
    <svg attr:viewBox={`0 0 ${n()} 1`}><path bool:data-open={on()} /></svg>
  </div>
}

export const steps = [
  ['attributes', attributesOf],
  ['on', () => setOn(true)],
  ['two', () => setN(2)],
  ['attributes two', attributesOf],
  ['off', () => setOn(false)],
]
