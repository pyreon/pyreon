/** Attributes, classes, styles, refs, events and directives of elements. */
import { createEffect, createSignal, onMount } from 'solid-js'

export const log = []
const [n, setN] = createSignal(1)
const [on, setOn] = createSignal(true)
const [text, setText] = createSignal('start')
// `use:model` and `use:mark` below: a linter does not see that.
// oxlint-disable-next-line no-unused-vars
const model = (el, value) => { const [get, set] = value(); el.addEventListener('input', () => set(el.value)); createEffect(() => { el.value = get() }) }
// oxlint-disable-next-line no-unused-vars
const mark = (el, value) => { log.push('mark ' + el.tagName + ' ' + String(value())); el.setAttribute('marked', '') }
const Field = (props) => <input name="field" ref={props.ref} value={props.value} />

export default function App() {
  let box, field, late
  const [found, setFound] = createSignal('')
  onMount(() => log.push('refs ' + [box?.tagName, field?.name, late?.tagName, box?.isConnected]))

  return <div ref={box}>
    <p class="a b" classList={{ on: on(), 'x y': n() > 1, [`n${n()}`]: true }}>classes</p>
    <p class={on() ? 'on' : undefined}>class</p>
    <p class={on() ? '' : null} id={on() ? 'id' : undefined}>none</p>
    <p style={{ 'font-weight': 'bold', color: on() ? 'red' : undefined, '--size': n() }}>style</p>
    <p style={on() ? 'color: green' : 'opacity: 0.5'}>style text</p>
    <p title={null} lang={undefined} data-n={n()} data-on={on()} aria-hidden={on()} tabindex={n()}>attributes</p>
    <button disabled={!on()} hidden={false} onClick={() => log.push('click ' + n())}>button</button>
    <button name="native" on:click={(event) => log.push('native ' + event.type)} onClick={[(data, event) => log.push(data + ' ' + event.type), 'bound']}>two</button>
    <span role="presentation" onClick={() => log.push('outer')}><button name="inner" onClick={(event) => { log.push('inner'); if (n() > 1) event.stopPropagation() }}>inner</button></span>
    <input type="checkbox" checked={on()} />
    <input name="live" value={text()} onInput={(event) => setText(event.currentTarget.value)} />
    <input name="model" use:model={[text, setText]} />
    <hr use:mark={n()} />
    <Field ref={field} value={text()} />
    <output>{found()}</output>
    <em ref={(el) => setFound(el.tagName + ' ' + el.textContent)}>found</em>
    {on() && <i ref={late}>late</i>}
    <select value={text()}><option value="start">start</option><option value="end">end</option></select>
    <textarea value={text()} />
    <b textContent={text()} />
    <label for="x" attr:custom={n()} bool:inert={on()} prop:lang={'l' + n()}>label</label>
    <svg viewBox="0 0 10 10"><circle r={n()} class={on() ? 'on' : 'off'} /></svg>
  </div>
}

const press = (what) => (page) => page.querySelector(what).click()

export const steps = [
  ['press', press('button')],
  ['native', press('[name=native]')],
  ['inner', press('[name=inner]')],
  ['two', () => setN(2)],
  ['inner stops', press('[name=inner]')],
  ['off', () => setOn(false)],
  ['disabled', press('button')],
  ['typed', (page) => { const it = page.querySelector('[name=live]'); it.value = 'end'; it.dispatchEvent(new Event('input', { bubbles: true })) }],
  ['model', (page) => { const it = page.querySelector('[name=model]'); it.value = 'start'; it.dispatchEvent(new Event('input', { bubbles: true })) }],
  ['on', () => setOn(true)],
]
