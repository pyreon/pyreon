// @vitest-environment happy-dom
/**
 * The open layers of the page and where Tab goes in them. happy-dom does not move the focus by itself: a key that is
 * left to the browser leaves it where it is. The browser tests of `@pyreon/elements` press real keys.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getFocusable, type Layer, openLayer } from '../focus-layers'

const tick = (): Promise<void> => new Promise((done) => queueMicrotask(done))
const at = (id: string): HTMLElement => document.querySelector<HTMLElement>(`#${id}`)!
const focused = (): string => document.activeElement?.id ?? ''

let close: (() => void)[] = []

/** What `useFocusTrap` does. */
const recapture = (el: HTMLElement): void => (getFocusable(el)[0] ?? el).focus()

/** Open a layer around the element `id`. */
function open(id: string, rest: Partial<Layer> = {}): () => void {
  const end = openLayer({ el: () => document.querySelector<HTMLElement>(`#${id}`), traps: () => true, ...rest })
  close.push(end)

  return end
}

/** Press Tab with the focus on `from`, or on nothing. Returns where the focus is, or 'browser' when the key is left to it. */
function tab(from: string, shiftKey = false): string {
  if (from) at(from).focus()
  else (document.activeElement as HTMLElement).blur()
  const key = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })
  document.dispatchEvent(key)

  return key.defaultPrevented ? focused() : 'browser'
}

const back = (from: string): string => tab(from, true)

afterEach(() => {
  for (const end of close.splice(0)) end()
  document.body.innerHTML = ''
})

describe('Tab with a layer that traps the focus', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <button id="page"></button>
      <div id="menu"><button id="m1"></button><button id="m2"></button></div>
      <div id="dialog" tabindex="-1">
        <h2 id="title" tabindex="-1"></h2>
        <button id="d1"></button>
        <p id="text" tabindex="-1"></p>
        <button id="opener"></button>
        <own-element id="own"></own-element>
        <button id="d2"></button>
        <p id="end" tabindex="-1"></p>
      </div>
      <div id="popup"><button id="p1"></button></div>`
  })

  it('goes round at the ends and is left to the browser between them', () => {
    open('dialog')
    expect([tab('d2'), back('d1')]).toEqual(['d1', 'd2'])
    expect([tab('d1'), back('d2'), tab('opener')]).toEqual(['browser', 'browser', 'browser'])
  })

  it('from outside goes to the first control, and back to the last', () => {
    open('dialog')
    expect([tab(''), back('')]).toEqual(['d1', 'd2'])
    expect([tab('page'), back('page')]).toEqual(['d1', 'd2'])
  })

  it('from its text goes round where no control follows', () => {
    open('dialog')
    expect([back('dialog'), back('title'), tab('end')]).toEqual(['d2', 'd2', 'd1'])
    expect([tab('dialog'), tab('title'), tab('text'), back('text'), back('end')]).toEqual(Array(5).fill('browser'))
  })

  it('from a component with a shadow tree is left to the browser: it can have controls of its own', () => {
    at('d2').remove()
    at('end').remove()
    open('dialog')
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(at('own'))
    const key = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })
    document.dispatchEvent(key)
    vi.restoreAllMocks()
    expect(key.defaultPrevented).toBe(false)
  })

  it('in a popup that nobody announced, after the layer, is left to the browser', () => {
    open('dialog')
    expect([tab('p1'), back('p1')]).toEqual(['browser', 'browser'])
  })

  it('in a layer that was opened from it has the order there, and goes on from the control that opened it', () => {
    open('dialog')
    const end = open('menu', { traps: () => false, opener: () => at('opener') })
    expect([tab('m1'), back('m2')]).toEqual(['browser', 'browser'])
    expect([tab('m2'), back('m1')]).toEqual(['d2', 'opener'])
    end()
    expect([tab('m1'), back('m1')]).toEqual(['d1', 'd2'])
  })

  it('counts a layer that was opened from another one', () => {
    open('dialog')
    open('menu', { traps: () => false, opener: () => at('opener') })
    const end = open('popup', { traps: () => false, opener: () => at('m1') })
    expect([tab('p1'), back('p1')]).toEqual(['m2', 'm1'])
    end()
    open('popup', { traps: () => false, opener: () => at('m2') })
    expect([tab('p1'), back('p1')]).toEqual(['d2', 'm2'])
  })

  it('goes round when what opened the layer is the last control, or none any more', () => {
    open('dialog')
    open('menu', { traps: () => false, opener: () => at('d2') })
    expect(tab('m2')).toBe('d1')
    at('d2').setAttribute('disabled', '')
    expect([tab('m2'), back('m1')]).toEqual(['d1', 'opener'])
  })

  it('comes in from a layer that was opened elsewhere, wherever that stands', () => {
    open('popup', { traps: () => false, opener: () => at('page') })
    open('dialog')
    expect([tab('p1'), back('p1')]).toEqual(['d1', 'd2'])
  })

  it('in a layer that does not say what opened it goes by the place in the document', () => {
    open('dialog')
    open('popup', { traps: () => false })
    open('menu', { traps: () => false, opener: () => null })
    expect([tab('p1'), tab('m1')]).toEqual(['browser', 'd1'])
  })

  it('goes by the place in the document too when what opened the layer is gone', () => {
    open('dialog')
    const opener = at('opener')
    open('popup', { traps: () => false, opener: () => opener })
    expect(tab('p1')).toBe('d2')
    opener.remove()
    expect([tab('p1'), back('p1')]).toEqual(['browser', 'browser'])
  })

  it('belongs to the one on top, then to the one below, in whatever order they close', () => {
    const lower = open('popup')
    const upper = open('dialog')
    expect(tab('d2')).toBe('d1')
    upper()
    upper()
    expect(tab('p1')).toBe('p1')
    open('dialog')
    lower()
    expect(tab('d2')).toBe('d1')
  })

  it('passes over a layer without an element, or one that does not trap now', () => {
    let traps = true
    open('dialog')
    open('nothing')
    open('popup', { traps: () => traps })
    expect(tab('p1')).toBe('p1')
    traps = false
    expect(tab('d2')).toBe('d1')
  })

  it('without a control in it stays on it, or is left to the browser when it brings the focus back', () => {
    at('dialog').innerHTML = ''
    const end = open('dialog')
    expect(tab('page')).toBe('dialog')
    end()
    open('dialog', { recapture })
    expect(tab('page')).toBe('browser')
  })

  it('leaves a Tab alone that a control has used itself', () => {
    open('dialog')
    at('d2').focus()
    const used = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    at('d2').onkeydown = (e) => e.preventDefault()
    at('d2').dispatchEvent(used)
    expect(focused()).toBe('d2')
  })

  it('listens only while a layer is open, and to Tab only', () => {
    const added = vi.spyOn(document, 'addEventListener')
    const removed = vi.spyOn(document, 'removeEventListener')
    const [one, two] = [open('dialog'), open('popup')]
    expect(added).toHaveBeenCalledTimes(2)
    const enter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
    at('d2').focus()
    document.dispatchEvent(enter)
    expect(enter.defaultPrevented).toBe(false)
    one()
    expect(removed).not.toHaveBeenCalled()
    two()
    expect(removed.mock.calls.map(([type]) => type)).toEqual(['keydown', 'focusin'])
    vi.restoreAllMocks()
    expect(tab('d2')).toBe('browser')
  })
})

it('a layer in a shadow tree: its controls are known, also from the page', () => {
  document.body.innerHTML = '<button id="page"></button><div id="host"></div>'
  const root = at('host').attachShadow({ mode: 'open' })
  root.innerHTML = '<div><button id="s1"></button><button id="s2"></button></div>'
  const box = root.querySelector('div')!
  close.push(openLayer({ el: () => box, traps: () => true }))
  root.querySelector<HTMLElement>('#s2')!.focus()
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }))
  expect(root.activeElement?.id).toBe('s1')
})

describe('focus that leaves a layer which brings it back', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <button id="page"></button>
      <div id="dialog" tabindex="-1"><button id="d1"></button><button id="d2"></button></div>
      <div id="menu"><button id="m1"></button></div>`
  })

  /** Focus an element of the page, and say it as a browser does. */
  async function focus(id: string): Promise<string> {
    at(id).focus()
    at(id).dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await tick()

    return focused()
  }

  it('is brought back, once', async () => {
    const calls: HTMLElement[] = []
    open('dialog', { recapture: (el) => { calls.push(el); recapture(el) } })
    at('page').focus()
    for (let i = 0; i < 3; i++) at('page').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(focused()).toBe('page')
    await tick()
    expect(focused()).toBe('d1')
    expect(calls).toEqual([at('dialog')])
  })

  it('stays in the layer, and in one that was opened from it', async () => {
    open('dialog', { recapture })
    expect(await focus('d2')).toBe('d2')
    const end = open('menu', { traps: () => false, opener: () => at('d2') })
    expect(await focus('m1')).toBe('m1')
    end()
    expect(await focus('m1')).toBe('d1')
  })

  it('stays where it is when a layer on top does not bring it back', async () => {
    open('dialog', { recapture })
    open('menu')
    expect(await focus('m1')).toBe('m1')
    expect(await focus('page')).toBe('page')
  })

  it('stays where it is when the layer closes in the same moment', async () => {
    const end = open('dialog', { recapture })
    at('page').focus()
    at('page').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    end()
    await tick()
    expect(focused()).toBe('page')
  })
})

// getFocusable is a pure DOM query (no focus / layout dependency for the
// selector + attribute/inline-CSS filters), so it is reliably assertable in
// happy-dom. Real focus semantics (contenteditable / video focusability,
// checkVisibility, zero-size) are covered by the browser tests of `@pyreon/hooks` and `@pyreon/elements`.
describe('getFocusable — robust query', () => {
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
  })

  afterEach(() => {
    document.body.removeChild(container)
  })

  const ids = (els: HTMLElement[]) => els.map((el) => el.id)

  it('includes contenteditable and generic [tabindex] elements', () => {
    container.innerHTML = `
      <button id="b">x</button>
      <div id="ce" contenteditable="true">edit</div>
      <div id="ti" tabindex="0">custom</div>
    `
    expect(ids(getFocusable(container))).toEqual(['b', 'ce', 'ti'])
  })

  it('has one stop for a radio group: the focused, else the checked, else the first', () => {
    container.innerHTML = `
      <input type="radio" name="plan" id="p1">
      <input type="radio" name="plan" id="p2">
      <input type="radio" name="plan" id="p3">
      <form><input type="radio" name="plan" id="f1"><input type="radio" name="plan" id="f2" checked></form>
      <input type="radio" name="size" id="s1" disabled>
      <input type="radio" name="size" id="s2">
      <input type="radio" id="n1"><input type="radio" id="n2">
      <input type="checkbox" name="plan" id="c1">
    `
    const rest = ['f2', 's2', 'n1', 'n2', 'c1']
    expect(ids(getFocusable(container))).toEqual(['p1', ...rest])
    at('p2').focus()
    expect(ids(getFocusable(container))).toEqual(['p2', ...rest])
  })

  it('a focused radio is the stop of its group also when another one is checked: the browser passes over the rest', () => {
    container.innerHTML = '<input type="radio" name="plan" id="p1" checked><input type="radio" name="plan" id="p2">'
    at('p2').focus()
    expect(ids(getFocusable(container))).toEqual(['p2'])
  })

  it('excludes contenteditable="false"', () => {
    container.innerHTML = `
      <div id="ce" contenteditable="false">not editable</div>
      <button id="b">x</button>
    `
    expect(ids(getFocusable(container))).toEqual(['b'])
  })

  it('skips [hidden], display:none, and visibility:hidden nodes', () => {
    container.innerHTML = `
      <button id="b1">x</button>
      <button id="hidden-attr" hidden>x</button>
      <button id="display-none" style="display:none">x</button>
      <button id="vis-hidden" style="visibility:hidden">x</button>
      <button id="b2">x</button>
    `
    expect(ids(getFocusable(container))).toEqual(['b1', 'b2'])
  })

  it('skips nodes inside an [inert] subtree', () => {
    container.innerHTML = `
      <button id="b1">x</button>
      <div inert><button id="inert-btn">x</button></div>
      <button id="b2">x</button>
    `
    expect(ids(getFocusable(container))).toEqual(['b1', 'b2'])
  })

  it('excludes tabindex="-1" on ANY element (not just generic [tabindex])', () => {
    container.innerHTML = `
      <a id="a" href="#" tabindex="-1">x</a>
      <button id="b" tabindex="-1">x</button>
      <button id="ok">x</button>
    `
    expect(ids(getFocusable(container))).toEqual(['ok'])
  })

  it('orders positive tabindex first (ascending), then natural order', () => {
    container.innerHTML = `
      <button id="natural-a">x</button>
      <button id="pos-2" tabindex="2">x</button>
      <button id="natural-b">x</button>
      <button id="pos-1" tabindex="1">x</button>
    `
    expect(ids(getFocusable(container))).toEqual([
      'pos-1',
      'pos-2',
      'natural-a',
      'natural-b',
    ])
  })

  it('excludes a directly-disabled control that matches via [tabindex]', () => {
    // `button:not([disabled])` already filters plain disabled buttons, but a
    // disabled control carrying tabindex matches the `[tabindex]` selector —
    // the isDisabled() direct-`disabled` arm is what excludes it.
    container.innerHTML = `
      <button id="on">x</button>
      <button id="off" disabled tabindex="0">y</button>
    `
    expect(ids(getFocusable(container))).toEqual(['on'])
  })

  it('skips form controls disabled by an ancestor <fieldset disabled>', () => {
    container.innerHTML = `
      <fieldset disabled>
        <legend><button id="in-legend">still active</button></legend>
        <input id="disabled-input" />
      </fieldset>
      <button id="ok">x</button>
    `
    expect(ids(getFocusable(container))).toEqual(['in-legend', 'ok'])
  })

  it('skips ALL controls of a legend-less <fieldset disabled>', () => {
    container.innerHTML = `
      <fieldset disabled><input id="a" /><button id="b">x</button></fieldset>
      <button id="ok">x</button>
    `
    expect(ids(getFocusable(container))).toEqual(['ok'])
  })

  it('treats a non-numeric tabindex as natural order (does not throw)', () => {
    container.innerHTML = `
      <button id="pos" tabindex="1">x</button>
      <div id="bad" tabindex="not-a-number">x</div>
      <button id="natural">x</button>
    `
    // "not-a-number" parses to NaN → tabbable, natural-order (after the
    // positive-tabindex group).
    expect(ids(getFocusable(container))).toEqual(['pos', 'bad', 'natural'])
  })
})
