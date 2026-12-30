/**
 * A visitor types, ticks and chooses before the page of the server is taken
 * over (#5583). It counts as if it was done right after: the fields keep it and
 * the app knows it. Real input: only that gives a field `:user-valid`.
 */
import { type ComponentFn, Dynamic, h, lazy, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, trackSelectOptions, trackVisitorChanges } from '@pyreon/runtime-dom'
import { flush } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Form, type FormState, OneSignal } from './fixtures/visitor-changes.fixture'

trackSelectOptions()
trackVisitorChanges()

const OPTIONS = '<option value="a">a</option><option value="b" selected>b</option><option value="c">c</option>'
const TEXT = '<input name="text" value="a">'
const SELECT = `<select name="one">${OPTIONS}</select>`
const FORM = `<form>${TEXT}<textarea name="area">a</textarea><input name="box" type="checkbox"><input name="r" value="x" type="radio" checked><input name="r" value="y" type="radio">${SELECT}</form>`

const ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0).toReversed()) end()
})

/** The page of the server, with a place to click that is no field. */
function serve(html: string) {
  const host = document.body.appendChild(document.createElement('div'))
  const elsewhere = document.body.appendChild(document.createElement('button'))
  elsewhere.textContent = 'elsewhere'
  host.innerHTML = html
  ends.push(() => {
    host.remove()
    elsewhere.remove()
  })
  const field = (selector: string): HTMLInputElement => host.querySelector(selector)!
  const events: string[] = []
  const note = (event: Event): void => {
    const el = event.target as HTMLInputElement
    events.push(`${event.type} ${el.name}`)
  }

  return {
    host,
    field,
    events,
    leave: () => userEvent.click(elsewhere),
    type: async (selector: string, text: string) => {
      await userEvent.click(field(selector))
      await userEvent.keyboard(text)
    },
    hydrate: async (view: VNodeChild) => {
      for (const type of ['input', 'change']) host.addEventListener(type, note)
      ends.push(hydrateRoot(host, view))
      await flush()
    },
  }
}

const state = (): FormState => ({ text: signal('a'), area: signal('a'), box: signal(false), radio: signal('x'), one: signal('b') })
const values = (from: FormState): unknown[] => [from.text(), from.area(), from.box(), from.radio(), from.one()]

const HandWritten: ComponentFn<{ state: FormState }> = (props) => {
  const { text, area, box, radio, one } = props.state

  return h('form', null,
    h('input', { name: 'text', value: () => text(), onInput: (e: Event) => text.set((e.currentTarget as HTMLInputElement).value) }),
    h('textarea', { name: 'area', value: () => area(), onInput: (e: Event) => area.set((e.currentTarget as HTMLTextAreaElement).value) }),
    h('input', { name: 'box', type: 'checkbox', checked: () => box(), onChange: (e: Event) => box.set((e.currentTarget as HTMLInputElement).checked) }),
    h('input', { name: 'r', value: 'x', type: 'radio', checked: () => radio() === 'x', onChange: () => radio.set('x') }),
    h('input', { name: 'r', value: 'y', type: 'radio', checked: () => radio() === 'y', onChange: () => radio.set('y') }),
    h('select', { name: 'one', value: () => one(), onChange: (e: Event) => one.set((e.currentTarget as HTMLSelectElement).value) },
      ...['a', 'b', 'c'].map((value) => h('option', { value }, value))))
}

const shown = ({ field }: ReturnType<typeof serve>): unknown[] => [
  field('[name=text]').value,
  field('[name=area]').value,
  field('[name=box]').checked,
  field('[value=x]').checked ? 'x' : field('[value=y]').checked ? 'y' : null,
  field('[name=one]').value,
]

describe.each([
  ['compiled', Form],
  ['written with h()', HandWritten],
] as const)('what a visitor did before hydration, %s', (_way, View) => {
  it('stays in every kind of field, and the app gets it', async () => {
    const page = serve(FORM)
    await page.type('[name=text]', 'b')
    await page.type('[name=area]', 'b')
    await userEvent.click(page.field('[name=box]'))
    await userEvent.click(page.field('[value=y]'))
    page.field('[name=one]').focus()
    await userEvent.keyboard('c')
    await page.leave()
    const app = state()
    await page.hydrate(h(View as never, { state: app } as never))
    expect(shown(page)).toEqual(['ab', 'ab', true, 'y', 'c'])
    expect(values(app)).toEqual(['ab', 'ab', true, 'y', 'c'])
    expect(page.events).toEqual(['text', 'area', 'box', 'r', 'one'].flatMap((name) => [`input ${name}`, `change ${name}`]))

    // From here on the fields are the app's again.
    app.text.set('later')
    app.one.set('a')
    app.box.set(false)
    expect(shown(page)).toEqual(['later', 'ab', false, 'y', 'a'])
  })

  it('a text that is being typed keeps its caret, and gets no change event yet', async () => {
    const page = serve(FORM)
    await page.type('[name=text]', 'bcd')
    const field = page.field('[name=text]')
    field.setSelectionRange(2, 2)
    const app = state()
    await page.hydrate(h(View as never, { state: app } as never))
    expect([field.value, field.selectionStart, document.activeElement === field]).toEqual(['abcd', 2, true])
    expect(app.text()).toBe('abcd')
    expect(page.events).toEqual(['input text'])

    await userEvent.keyboard('X')
    expect([field.value, app.text()]).toEqual(['abXcd', 'abXcd'])
    await page.leave()
    expect(page.events).toEqual(['input text', 'input text', 'change text'])
  })

  it('a field nobody touched has the value of the app, also when it shows another one', async () => {
    const page = serve(FORM)
    // As a browser does with the page it goes back to.
    page.field('[name=text]').value = 'restored'
    page.field('[name=box]').checked = true
    page.field('[name=one]').value = 'c'
    page.field('[name=one]').focus()
    await page.leave()
    const app = state()
    await page.hydrate(h(View as never, { state: app } as never))
    expect(shown(page)).toEqual(['a', 'a', false, 'x', 'b'])
    expect(page.events).toEqual([])
  })
})

describe('what a visitor did before hydration', () => {
  it.each(['input', 'textarea'])('stays in an <%s> whose tag is only known when the app runs', async (component) => {
    const page = serve(component === 'input' ? '<input name="a" value="a">' : '<textarea name="a">a</textarea>')
    const field = page.field('[name=a]')
    await page.type('[name=a]', 'b')
    const text = signal('a')
    await page.hydrate(h(Dynamic, { component, name: 'a', value: () => text(), onInput: (e: Event) => text.set((e.currentTarget as HTMLInputElement).value) }))
    expect([page.field('[name=a]') === field, field.value, text()]).toEqual([true, 'ab', 'ab'])
  })

  it('is nothing when it was taken back', async () => {
    const page = serve(FORM)
    await userEvent.click(page.field('[name=box]'))
    await userEvent.click(page.field('[name=box]'))
    await page.type('[name=text]', 'b{Backspace}')
    await page.leave()
    await page.hydrate(h(Form, { state: state() }))
    expect(page.events).toEqual([])
  })

  it('wins over a stored value, which wins over the one of the server', async () => {
    const page = serve(FORM)
    await page.type('[name=text]', 'b')
    await page.leave()
    const app = { ...state(), text: signal('stored'), area: signal('stored') }
    await page.hydrate(h(Form, { state: app }))
    expect([app.text(), app.area()]).toEqual(['ab', 'stored'])
    expect(shown(page).slice(0, 2)).toEqual(['ab', 'stored'])
  })

  it('stays when the change of one field writes all of them again', async () => {
    const page = serve(`<form>${TEXT}${SELECT}</form>`)
    await page.type('[name=text]', 'b')
    page.field('[name=one]').focus()
    await userEvent.keyboard('c')
    await page.leave()
    const form = signal({ name: 'a', country: 'b' })
    await page.hydrate(h(OneSignal, { form }))
    expect(form()).toEqual({ name: 'ab', country: 'c' })
    expect([page.field('[name=text]').value, page.field('[name=one]').value]).toEqual(['ab', 'c'])
  })

  it('goes through a handler that changes or refuses it', async () => {
    const page = serve(TEXT)
    await page.type('[name=text]', 'b')
    await page.leave()
    const text = signal('a')
    const onInput = (e: Event): void => {
      const el = e.currentTarget as HTMLInputElement
      el.value = el.value.toUpperCase()
      text.set(el.value)
    }
    await page.hydrate(h('input', { name: 'text', value: () => text(), onInput }))
    expect([page.field('[name=text]').value, text()]).toEqual(['AB', 'AB'])
  })

  it('reaches a field without a value from the app, and the next field when a handler throws', async () => {
    const page = serve(`${TEXT}<input name="next">`)
    await page.type('[name=text]', 'b')
    await page.type('[name=next]', 'c')
    await page.leave()
    const seen = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stop = (event: ErrorEvent): void => event.preventDefault()
    window.addEventListener('error', stop)
    ends.push(() => window.removeEventListener('error', stop), () => error.mockRestore())
    const fail = (): never => {
      throw new Error('in a handler')
    }
    await page.hydrate([
      h('input', { name: 'text', value: 'a', onInput: fail }),
      h('input', { name: 'next', onInput: (e: Event) => seen((e.currentTarget as HTMLInputElement).value) }),
    ])
    expect(seen.mock.calls).toEqual([['c']])
  })

  it('keeps every choice of a select with several', async () => {
    const page = serve(`<select name="many" multiple>${OPTIONS}</select>`)
    page.field('[name=many]').focus()
    await userEvent.keyboard('{ArrowUp}{Shift>}{ArrowDown}{/Shift}')
    const chosen = (): string[] => [...page.host.querySelectorAll('option')].filter((o) => o.selected).map((o) => o.value)
    expect(chosen()).toEqual(['a', 'b'])
    const chosenIn = vi.fn()
    await page.hydrate(h('select', { name: 'many', multiple: true, onChange: () => chosenIn(chosen()) }, ...['a', 'b', 'c'].map((value) => h('option', { value, selected: () => value === 'b' }, value))))
    expect(chosen()).toEqual(['a', 'b'])
    expect(chosenIn.mock.calls).toEqual([[['a', 'b']]])
  })

  it('keeps that nothing is chosen any more in a select with several', async () => {
    const page = serve(`<select name="many" multiple>${OPTIONS}</select>`)
    const field = page.field('[name=many]') as unknown as HTMLSelectElement
    // Chromium and Firefox take a choice back with Ctrl or Cmd and a click on the
    // option, which the test driver cannot do in WebKit: the field is marked by
    // a real key first.
    field.focus()
    await userEvent.keyboard('{ArrowUp}')
    for (const option of field.options) option.selected = false
    const chosenIn = vi.fn()
    await page.hydrate(h('select', { name: 'many', multiple: true, onChange: () => chosenIn(field.selectedOptions.length) }, ...['a', 'b', 'c'].map((value) => h('option', { value, selected: () => value === 'b' }, value))))
    expect(field.selectedOptions).toHaveLength(0)
    expect(chosenIn.mock.calls).toEqual([[0]])
  })

  it('is dropped when the browser has no such option', async () => {
    const page = serve(SELECT)
    page.field('[name=one]').focus()
    await userEvent.keyboard('c')
    await page.hydrate(h('select', { name: 'one', value: () => 'b' }, ...['a', 'b'].map((value) => h('option', { value }, value))))
    expect(page.field('[name=one]').value).toBe('b')
    expect(page.events).toEqual([])
  })

  /** A part whose code or data comes later: its server HTML, and the part, which `land` brings. */
  const LATER: Record<string, (inside: ComponentFn) => { html: string; part: VNodeChild; land: () => void }> = {
    'a lazy component': (inside) => {
      let land!: () => void
      const Lazy = lazy(() => new Promise<{ default: ComponentFn }>((done) => (land = () => done({ default: inside }))))

      return { html: '<!--$--><p><input name="late" value="a"></p><!--/$-->', part: h(Lazy, null), land: () => land() }
    },
    'an async component': (inside) => {
      let land!: () => void
      const data = new Promise<void>((done) => (land = done))
      const Async = async (): Promise<VNodeChild> => {
        await data

        return h(inside, null)
      }

      return { html: '<!--$pas--><p><input name="late" value="a"></p><!--$pae-->', part: h(Async as never, null), land }
    },
  }

  it.each(Object.entries(LATER))('in %s: every handler hears of it once, those inside when the part is there', async (_name, later) => {
    const heard: string[] = []
    const hears = (who: string) => ({
      onInput: (e: Event) => heard.push(`${who} input ${(e.target as HTMLInputElement).value}`),
      onChange: (e: Event) => heard.push(`${who} change ${(e.target as HTMLInputElement).value}`),
    })
    const late = signal('a')
    const Inside: ComponentFn = () =>
      h('p', hears('inside'), h('input', { name: 'late', value: () => late(), onInput: (e: Event) => late.set((e.currentTarget as HTMLInputElement).value) }))
    const { html, part, land } = later(Inside)
    const page = serve(`<main><section>${html}</section></main>`)

    // Before the page is hydrated.
    await page.type('[name=late]', 'b')
    await page.leave()
    await page.hydrate(h('main', hears('page'), h('section', null, part)))
    expect(heard.splice(0)).toEqual(['page input ab', 'page change ab'])

    // After it, and before the part is.
    await page.type('[name=late]', 'c')
    await page.leave()
    expect(heard.splice(0)).toEqual(['page input abc', 'page change abc'])

    land()
    await vi.waitFor(() => expect(late()).toBe('abc'))
    expect(page.field('[name=late]').value).toBe('abc')
    expect(heard.splice(0)).toEqual(['inside input abc', 'inside change abc'])

    // And from then on as always.
    await page.type('[name=late]', 'd')
    expect(heard).toEqual(['inside input abcd', 'page input abcd'])
  })

  it.each(
    Object.entries(LATER).flatMap(([name, later]) => [
      [name, 'arrives', later] as const,
      [name, 'never arrives', later] as const,
    ]),
  )('a form around %s that %s saves each change once', async (_name, when, later) => {
    const saved: string[] = []
    const inside: string[] = []
    const { html, part, land } = later(() =>
      h('p', null, h('input', { name: 'late', onChange: (e: Event) => inside.push((e.currentTarget as HTMLInputElement).value) })),
    )
    const page = serve(`<form>${html}</form>`)
    const change = async (text: string): Promise<void> => {
      await page.type('[name=late]', text)
      await page.leave()
    }
    await change('b')
    await page.hydrate(h('form', { onChange: (e: Event) => saved.push((e.target as HTMLInputElement).value) }, part))
    expect(saved).toEqual(['ab'])
    await change('c')
    expect(saved).toEqual(['ab', 'abc'])
    if (when === 'arrives') {
      land()
      await vi.waitFor(() => expect(inside).toEqual(['abc']))
      expect(saved).toEqual(['ab', 'abc'])
    }
    await change('d')
    expect(saved).toEqual(['ab', 'abc', 'abcd'])
    expect(inside).toEqual(when === 'arrives' ? ['abc', 'abcd'] : [])
  })

  it('goes with an element that is built new', async () => {
    const page = serve(`<p>${TEXT}</p>`)
    await page.type('[name=text]', 'b')
    await page.leave()
    const error = vi.spyOn(console, 'warn').mockImplementation(() => {})
    ends.push(() => error.mockRestore())
    await page.hydrate(h('section', null, h('input', { name: 'text', value: () => 'a' })))
    expect(page.field('[name=text]').value).toBe('a')
    expect(page.events).toEqual([])
  })
})
