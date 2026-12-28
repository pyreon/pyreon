/** `onChange` of a controlled box after a click from a script. Real clicks and keys: `checked-change.browser.test.tsx`. */
import type { VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { useState } from '../index'
import { jsx, jsxs } from '../jsx-runtime'

type BoxEvent = Event & { target: HTMLInputElement; currentTarget: HTMLInputElement }

let page: HTMLElement
let unmount: () => void
let log: string[]

const show = (view: VNodeChild) => {
  unmount = mount(view as never, page)
}

const at = (id: string) => page.querySelector<HTMLInputElement>(`#${id}`)!
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

const click = async (id: string) => {
  at(id).click()
  await settled()
}

/** Boxes `a` and `b` in a form. The form renders on each click, and the state follows only when `accepts` says so. */
function Boxes(props: { type: 'checkbox' | 'radio'; accepts: boolean }): VNodeChild {
  const [on, set] = useState<Record<string, boolean>>({ a: true, b: false })
  const [, render] = useState(0)

  return jsxs('form', {
    onClick: () => render((n: number) => n + 1),
    children: ['a', 'b'].map((id) =>
      jsx('input', {
        id,
        type: props.type,
        name: 'letter',
        checked: on[id],
        onClick: () => log.push(`click ${id}`),
        onInput: () => log.push(`input ${id}`),
        onChange: (e: BoxEvent) => {
          const { checked } = e.currentTarget
          log.push(`change ${id} ${checked}`)
          if (props.accepts) set((was) => (props.type === 'radio' ? { [id]: true } : { ...was, [id]: checked }))
        },
      }, id),
    ),
  })
}

const chosen = () => ['a', 'b'].filter((id) => at(id).checked).join()

describe('onChange of a controlled box, clicked by a script', () => {
  beforeEach(() => {
    log = []
    page = document.createElement('div')
    document.body.append(page)
  })
  afterEach(() => {
    unmount()
    page.remove()
  })

  it.each<['checkbox' | 'radio', boolean, string]>([
    ['checkbox', true, 'a,b'],
    ['checkbox', false, 'a'],
    ['radio', true, 'b'],
    ['radio', false, 'a'],
  ])('a %s whose app accepts it (%s) ends as the state says', async (type, accepts, end) => {
    show(jsx(Boxes as never, { type, accepts } as never))
    await click('b')
    expect(log).toEqual(['click b', 'change b true', 'input b'])
    expect(chosen()).toBe(end)
  })

  it('comes from the click alone when no `input` event follows', async () => {
    show(jsx(Boxes as never, { type: 'checkbox', accepts: true } as never))
    const box = at('b')
    // The browser has changed the box by the time a handler runs. `input` comes only after the renders.
    box.checked = true
    box.dispatchEvent(new Event('click', { bubbles: true }))
    await settled()
    expect(log).toEqual(['click b', 'change b true'])
    expect(chosen()).toBe('a,b')
  })

  it('goes back to what a signal wrote last', async () => {
    const on = signal(false)
    show(jsx('input', { id: 'a', type: 'checkbox', checked: () => on(), onChange: () => log.push('change') } as never))
    on.set(true)
    await click('a')
    expect(log).toEqual(['change'])
    expect(at('a').checked).toBe(true)
  })

  it('an `onChange` that writes two signals runs what reads them once', async () => {
    const [a, b] = [signal(0), signal(0)]
    const onChange = () => [a, b].forEach((n) => n.set(1))
    show(jsx('input', { id: 'a', type: 'checkbox', checked: false, onChange } as never))
    const reader = effect(() => void log.push(`${a()} ${b()}`))
    at('a').checked = true
    at('a').dispatchEvent(new Event('click', { bubbles: true }))
    await settled()
    reader.dispose()
    expect(log).toEqual(['0 0', '1 1'])
  })

  it('leaves the radios of another group alone', async () => {
    const radio = (id: string, name: string) =>
      jsx('input', { id, type: 'radio', name, checked: false, onChange: () => log.push(id) }, id)
    show(jsxs('form', { children: [radio('a', 'letter'), radio('b', 'digit')] }))
    at('b').checked = true
    await click('a')
    expect(log).toEqual(['a'])
    expect(chosen()).toBe('b')
  })
})
