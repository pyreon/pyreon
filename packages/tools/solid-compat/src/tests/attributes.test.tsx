/** What `attr:` leaves out. What it writes is in `pages/attributes.jsx`. */
import { query } from '@pyreon/test-utils'
import { createSignal, render } from '../index'

let page: HTMLElement
let stop: (() => void) | undefined

beforeEach(() => {
  page = document.body.appendChild(document.createElement('main'))
})

afterEach(() => {
  stop?.()
  page.remove()
  vi.restoreAllMocks()
})

describe('attr:', () => {
  it.each(['by name', 'in a spread'])('writes no URL and no listener that runs code, %s', (how) => {
    const said = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const [to, setTo] = createSignal('https://pyreon.dev/')
    const code = 'document.title = 1'
    const given = { get 'attr:action'() { return to() }, 'attr:onsubmit': code }
    stop = render(() => (how === 'by name' ? <form attr:action={to()} attr:onsubmit={code} /> : <form {...given} />), page)
    const form = query(page, 'form')
    expect([form.getAttribute('action'), form.hasAttribute('onsubmit')]).toEqual(['https://pyreon.dev/', false])
    setTo('javascript:document.title')
    expect(form.hasAttribute('action')).toBe(false)
    expect(said.mock.calls.map(([text]) => /"(\w+)" of <form>/.exec(String(text))?.[1])).toEqual(['onsubmit', 'action'])
  })
})
