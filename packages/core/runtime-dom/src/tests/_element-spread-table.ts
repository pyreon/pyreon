/**
 * The element-spread table (#5405): what a spread on an element does, for every
 * form in `fixtures/element-spread.fixture.tsx`, mounted and hydrated.
 * `element-spread.test.ts` runs it in happy-dom through both compiler backends
 * and pins the server HTML (`fixtures/element-spread.json`);
 * `element-spread.browser.test.tsx` runs it in Chromium with that HTML.
 */
import { _rp, h, makeReactiveProps } from '@pyreon/core'
import type { ComponentFn, Props } from '@pyreon/core'
import { batch, computed, createSelector, effect, setErrorHandler, signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'

type Shape = (props: never) => unknown
type Attrs = Record<string, unknown>

export interface Fixture {
  on: Signal<boolean>
  log: string[]
  SHAPES: Record<string, Shape[]>
  ROWS: Shape[]
  ORDER: Record<string, { shapes: Shape[]; titles: string[]; clicks: string[]; created?: number; refs?: string[] }>
  KEEPS: Record<string, Shape>
  CALLS: Record<string, Shape>
}

/** The two sources a spread can have: a props object, or an object made by a call. */
export const SOURCES = ['props', 'call'] as const

/**
 * The attributes every shape spreads. `title` changes, `data-gone` goes away,
 * the click handler is replaced, and only a call can bring a new name
 * (`aria-late`, `onMouseEnter`).
 */
export function sourceProps(fx: Fixture, source: (typeof SOURCES)[number], reads = { n: 0 }): Attrs {
  const say = (name: string) => () => fx.log.push(name)
  const first = say('first')
  const second = say('second')
  const enter = say('enter')
  const ref = (el: Element | null) => fx.log.push(el ? 'spread ref' : 'spread ref: null')
  if (source === 'props') {
    return makeReactiveProps({
      'data-t': '',
      title: _rp(() => (fx.on() ? 'yes' : 'no')),
      'data-gone': _rp(() => (fx.on() ? undefined : 'x')),
      onClick: _rp(() => (fx.on() ? second : first)),
      onMouseEnter: enter,
      ref,
    }) as Attrs
  }

  return {
    make: () => {
      reads.n++

      return fx.on()
        ? { 'data-t': '', title: 'yes', 'aria-late': 'l', onClick: second, onMouseEnter: enter, ref }
        : { 'data-t': '', title: 'no', 'data-gone': 'x', onClick: first, ref }
    },
  }
}

const attributes = (el: Element) => Object.fromEntries([...el.attributes].map((a) => [a.name, a.value]))

const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

/** Mounts, or hydrates `html`. `target` is the element with the spread. */
function render(component: Shape, props: Attrs, html?: string) {
  const container = document.createElement('div')
  document.body.append(container)
  if (html !== undefined) container.innerHTML = html
  const target = () => container.querySelector<HTMLElement>('[data-t]')!
  const server = target()
  const vnode = h(component as unknown as ComponentFn, props as Props)
  const stop = html === undefined ? mount(vnode, container) : hydrateRoot(container, vnode)
  stops.push(() => {
    stop()
    container.remove()
  })

  return { container, target, server, stop }
}

const stops: (() => void)[] = []

/** The HTML each case hydrates: `props/<shape>`, `call/<shape>` or `keeps/<shape>`. */
export type ServerHtml = Record<string, string>

/** Every shape as the server renders it, for `ServerHtml`. */
export function serverCases(fx: Fixture): [string, Shape, Attrs][] {
  const pairs = SOURCES.flatMap((source, i) =>
    [...Object.entries(fx.SHAPES), ['rows', fx.ROWS] as const, ...Object.entries(fx.ORDER).map(([n, o]) => [n, o.shapes] as const)].map(
      ([name, shapes]): [string, Shape, Attrs] => [`${source}/${name}`, shapes[i] as Shape, sourceProps(fx, source)],
    ),
  )

  return [...pairs, ...Object.entries(fx.KEEPS).map(([name, shape]): [string, Shape, Attrs] => [`keeps/${name}`, shape, {}])]
}

export function elementSpreadTable(fx: Fixture, server: () => ServerHtml): void {
  const warnings: string[] = []

  beforeEach(() => {
    fx.on.set(false)
    fx.log.length = 0
    warnings.length = 0
    for (const level of ['warn', 'error'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void warnings.push(args.map(String).join(' ')))
    }
    // An error in a part of the page comes here, not to the code that wrote the signal.
    setErrorHandler((err) => warnings.push(String(err)))
  })
  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
    vi.restoreAllMocks()
  })

  const { on, log } = fx

  for (const [i, source] of SOURCES.entries()) {
    describe(`a spread of ${source === 'props' ? 'the props' : 'a call'} is live`, () => {
      for (const [name, shapes] of Object.entries(fx.SHAPES)) {
        for (const mode of ['mount', 'hydrate']) {
          it(`${name}: ${mode}`, () => {
            const reads = { n: 0 }
            const html = mode === 'hydrate' ? server()[`${source}/${name}`] : undefined
            const r = render(shapes[i] as Shape, sourceProps(fx, source, reads), html)
            const el = r.target()
            const seen = () => [el.getAttribute('title'), el.getAttribute('data-gone'), el.getAttribute('aria-late')]
            const events = () => {
              log.length = 0
              click(el)
              el.dispatchEvent(new MouseEvent('mouseenter'))

              return log.splice(0)
            }
            if (html !== undefined) expect(el, 'the server element stays').toBe(r.server)
            const before = attributes(el)
            expect(seen()).toEqual(['no', 'x', null])
            expect(log.splice(0)).toEqual(['spread ref'])
            expect(events()).toEqual(source === 'props' ? ['first', 'enter'] : ['first'])
            const atMount = reads.n

            on.set(true)
            expect(r.target(), 'the element is updated, not replaced').toBe(el)
            expect(seen()).toEqual(['yes', null, source === 'props' ? null : 'l'])
            expect(events()).toEqual(['second', 'enter'])

            on.set(false)
            expect(attributes(el)).toEqual(before)
            expect(events()).toEqual(source === 'props' ? ['first', 'enter'] : ['first'])
            // A source is read once, and once per change.
            if (source === 'call') expect([atMount, reads.n]).toEqual([1, 3])

            log.length = 0
            r.stop()
            expect(log).toEqual(['spread ref: null'])
            on.set(true)
            expect(el.getAttribute('title')).toBe('no')
            if (source === 'call') expect(reads.n, 'nothing reads after the unmount').toBe(3)
            expect(warnings).toEqual([])
          })
        }
      }

      it.each(['mount', 'hydrate'])('every row of a list: %s', (mode) => {
        const r = render(fx.ROWS[i] as Shape, sourceProps(fx, source), mode === 'hydrate' ? server()[`${source}/rows`] : undefined)
        const all = [...r.container.querySelectorAll('[data-t]')]
        const titles = () => all.map((el) => el.getAttribute('title'))
        const clicks = () => {
          log.length = 0
          for (const input of r.container.querySelectorAll('input')) click(input)

          return log.splice(0)
        }
        expect(titles()).toEqual(Array(6).fill('no'))
        expect(clicks()).toEqual(Array(6).fill('first'))
        on.set(true)
        expect(titles()).toEqual(Array(6).fill('yes'))
        expect(clicks()).toEqual(Array(6).fill('second'))
        expect([...r.container.querySelectorAll('[data-t]')]).toEqual(all)
        expect(warnings).toEqual([])
      })

      it('the server writes the attributes the client writes', () => {
        for (const [name, shapes] of Object.entries(fx.SHAPES)) {
          const parsed = document.createElement('div')
          parsed.innerHTML = server()[`${source}/${name}`] as string
          const r = render(shapes[i] as Shape, sourceProps(fx, source))
          expect(attributes(parsed.querySelector('[data-t]') as Element), name).toEqual(attributes(r.target()))
        }
      })
    })

    describe(`the last write of a name wins beside a spread of ${source === 'props' ? 'the props' : 'a call'}`, () => {
      for (const [name, row] of Object.entries(fx.ORDER)) {
        for (const mode of ['mount', 'hydrate']) {
          it(`${name}: ${mode}`, () => {
            const html = mode === 'hydrate' ? server()[`${source}/${name}`] : undefined
            const r = render(row.shapes[i] as Shape, sourceProps(fx, source), html)
            const el = r.target()
            const now = () => {
              const refs = log.splice(0)
              click(el)

              return { title: el.getAttribute('title'), clicks: log.splice(0), refs }
            }
            const created = Array.from({ length: row.created ?? 0 }, () => 'own created')
            const refs = row.refs ?? ['spread ref', 'spread ref: null']
            expect(now()).toEqual({ title: row.titles[0], clicks: [row.clicks[0]], refs: [...created, refs[0]] })
            on.set(true)
            expect(now()).toEqual({ title: row.titles[1], clicks: [row.clicks[1]], refs: [] })
            on.set(false)
            expect(now()).toEqual({ title: row.titles[0], clicks: [row.clicks[0]], refs: [] })
            r.stop()
            expect(log).toEqual([refs[1]])
            expect(warnings).toEqual([])
          })
        }
      }
    })
  }

  describe('children that come through a call stay when its other values change', () => {
    for (const [name, shape] of Object.entries(fx.KEEPS)) {
      it.each(['mount', 'hydrate'])(`${name}: %s`, (mode) => {
        const { container } = render(shape, {}, mode === 'hydrate' ? server()[`keeps/${name}`] : undefined)
        const title = () => container.querySelector('label')?.title
        const input = container.querySelector('input')!
        expect([title(), container.textContent]).toEqual(['no', 'Name'])
        input.value = 'typed'
        input.focus()
        for (const now of [true, false]) {
          on.set(now)
          expect(title()).toBe(now ? 'yes' : 'no')
          expect(container.querySelector('input'), 'the same input').toBe(input)
          expect([input.value, document.activeElement === input], 'its text and the focus').toEqual(['typed', true])
        }
        expect(log).toEqual(['field made'])
        expect(warnings).toEqual([])
      })
    }
  })

  describe('what only a call can do', () => {
    /** `make` returns `off()` until the signal is set, then `onNow()`. */
    const call = (name: string, off: (n: number) => unknown, onNow: (n: number) => unknown, more: Attrs = {}) => {
      const reads = { n: 0 }
      const make = (n: number) => {
        reads.n++

        return on() ? onNow(n) : off(n)
      }
      const r = render(fx.CALLS[name] as Shape, { make, ...more })

      return { ...r, reads, html: () => r.container.innerHTML.replaceAll(/<!--.*?-->/g, '') }
    }

    it('an attribute before the spread shows while the call does not name it', () => {
      const r = call('an attribute before it is the fallback', () => ({}), () => ({ title: 'call' }))
      expect(r.html()).toBe('<b title="own">x</b>')
      on.set(true)
      expect(r.html()).toBe('<b title="call">x</b>')
      on.set(false)
      expect(r.html()).toBe('<b title="own">x</b>')
    })

    it('null and undefined are no attributes', () => {
      const r = call('an object by name', () => null, () => ({ title: 't' }))
      expect(r.html()).toBe('<input id="a">')
      on.set(true)
      expect(r.html()).toBe('<input id="a" title="t">')
      on.set(false)
      expect(r.html()).toBe('<input id="a">')
    })

    it('a value that is refused stays refused when it arrives with a change', () => {
      const r = call('a link', () => ({ href: '/ok' }), () => ({ href: ['java', 'script:x'].join(''), onclick: 'x()', title: 't' }))
      expect(r.html()).toBe('<a href="/ok">x</a>')
      on.set(true)
      expect(r.html()).toBe('<a title="t">x</a>')
      expect(warnings.some((w) => w.includes('"href"')) && warnings.some((w) => w.includes('"onclick"'))).toBe(true)
    })

    it('its children are live, and children written in the element win', () => {
      const from = () => ({ children: 'no' })
      const to = () => ({ children: 'yes' })
      const a = call('children in it', from, to)
      const b = call('children by position win', from, to)
      expect([a.html(), b.html()]).toEqual(['<b>no</b>', '<b>own</b>'])
      on.set(true)
      expect([a.html(), b.html()]).toEqual(['<b>yes</b>', '<b>own</b>'])
    })

    it('children that the call makes are made again with each change', () => {
      const r = call('children in it', () => ({ children: h('i', null, 'no') }), () => ({ children: h('i', null, 'yes') }))
      const first = r.container.querySelector('i')
      expect(r.html()).toBe('<b><i>no</i></b>')
      on.set(true)
      expect(r.html()).toBe('<b><i>yes</i></b>')
      expect(first?.isConnected).toBe(false)
    })

    it.each(['children in it, inside <Show>', 'children in it, the same element shown twice'])('%s: they follow their source only while shown', (name) => {
      const shown = signal(true)
      const text = signal('a')
      let reads = 0
      const from = () => ({
        get children() {
          reads++

          return text()
        },
      })
      const r = call(name, from, from, { shown: () => shown() })
      expect(r.html()).toContain('<b>a</b>')
      expect(reads).toBe(1)
      for (const next of ['a2', 'b']) {
        text.set(next)
        expect(r.html()).toContain(`<b>${next}</b>`)
      }
      shown.set(false)
      const hidden = reads
      text.set('c')
      expect(reads, 'nothing reads while hidden').toBe(hidden)
      shown.set(true)
      expect(r.html()).toContain('<b>c</b>')
      text.set('d')
      expect(r.html()).toContain('<b>d</b>')
      r.stop()
      const stopped = reads
      text.set('e')
      expect(reads, 'nothing reads after the unmount').toBe(stopped)
    })

    it('an accessor by name keeps its own source', () => {
      const n = signal(1)
      const r = call('accessors by name', () => ({ title: 'no' }), () => ({ title: 'yes' }), {
        class: () => `c${n()}`,
        hidden: () => n() === 2,
        value: () => `${n()}`,
      })
      const select = r.container.querySelector('select')!
      const now = () => [select.title, select.className, select.hidden, select.value]
      expect(now()).toEqual(['no', 'c1', false, '1'])
      n.set(2)
      expect(now()).toEqual(['no', 'c2', true, '2'])
      on.set(true)
      expect(now()).toEqual(['yes', 'c2', true, '2'])
      n.set(1)
      expect(now()).toEqual(['yes', 'c1', false, '1'])
      expect(warnings).toEqual([])
    })

    it.each([
      ['a value', 'c'],
      ['a function', () => 'c'],
    ])('a name that every object inherits comes and goes like any other: %s', (_, value) => {
      const has = () => ({ constructor: value })
      const not = () => ({ title: 't' })
      const goes = call('an object by name', has, not)
      const comes = call('an object by name', not, has)
      const now = () => [goes, comes].map((r) => r.container.querySelector('input')?.getAttribute('constructor'))
      expect(now()).toEqual(['c', null])
      on.set(true)
      expect(now()).toEqual([null, 'c'])
      on.set(false)
      expect(now()).toEqual(['c', null])
    })

    it('value, checked and disabled reach the properties', () => {
      const r = call('a form control', () => ({ checked: false }), () => ({ checked: true, disabled: true }))
      const s = call('a select', () => ({ value: '1' }), () => ({ value: '2' }))
      const input = r.container.querySelector('input')!
      const select = s.container.querySelector('select')!
      expect([input.checked, input.disabled, select.value]).toEqual([false, false, '1'])
      on.set(true)
      expect([input.checked, input.disabled, select.value]).toEqual([true, true, '2'])
      on.set(false)
      expect([input.checked, input.disabled, select.value]).toEqual([false, false, '1'])
    })

    describe('a change of one name leaves the others as the user has them', () => {
      const n = signal(0)
      const same: Record<string, (name: string, value: unknown) => Attrs> = {
        'a value': (name, value) => ({ [name]: value }),
        'a getter that is made anew': (name, value) =>
          Object.defineProperty({} as Attrs, name, { get: () => value, enumerable: true, configurable: true }),
        'an accessor that is made anew': (name, value) => ({ [name]: () => value }),
      }
      /** `title` counts the changes; `attrs` gives the rest. */
      const show = (shape: string, attrs: () => Attrs) => {
        const make = () => Object.defineProperty(attrs(), 'title', { value: `${n()}`, enumerable: true, configurable: true })

        return call(shape, make, make).container.firstElementChild as HTMLInputElement & HTMLDetailsElement
      }

      it.each(Object.entries(same))('%s', (_, hold) => {
        n.set(0)
        const text = show('an object by name', () => hold('value', 'a'))
        const byName = show('a value by name beside it', () => ({}))
        const box = show('a form control', () => hold('checked', false))
        const select = show('a select', () => hold('value', '1'))
        const details = show('an element with a state', () => hold('open', false))
        const picture = show('an object by name', () => hold('src', '/a.png'))
        const html = show('children in it', () => hold('dangerouslySetInnerHTML', { __html: '<i>x</i>' }))
        const classes = show('an object by name', () => hold('class', ['a', { b: true }]))
        const style = show('an object by name', () => hold('style', { color: 'red' }))
        const inner = html.firstChild
        text.value = 'typed'
        byName.value = 'typed'
        box.checked = true
        select.value = '2'
        details.open = true
        classes.classList.add('mine')
        style.style.color = 'blue'
        const seen = new MutationObserver(() => {})
        seen.observe(picture, { attributes: true })

        n.set(1)
        expect([text, byName, box, select, details, picture, html, classes, style].map((el) => el.title)).toEqual(Array(9).fill('1'))
        expect([text.value, byName.value, box.checked, select.value, details.open]).toEqual(['typed', 'typed', true, '2', true])
        expect(seen.takeRecords().map((record) => record.attributeName)).toEqual(['title'])
        expect(html.firstChild, 'the HTML is not parsed again').toBe(inner)
        expect([classes.className, style.style.color]).toEqual(['a b mine', 'blue'])
        seen.disconnect()
      })

      it('an object that says something else is written', () => {
        n.set(0)
        const wide = signal(false)
        const el = show('an object by name', () => ({
          class: { a: true, wide: () => wide(), odd: n() % 2 === 1 },
          style: { width: `${n()}px`, color: 'red' },
        }))
        expect([el.className, el.style.width]).toEqual(['a', '0px'])
        wide.set(true)
        expect(el.className).toBe('a wide')
        n.set(1)
        expect([el.className, el.style.width, el.style.color]).toEqual(['a wide odd', '1px', 'red'])
        expect(warnings).toEqual([])
      })

      it('also when the name came with a change', () => {
        n.set(0)
        const text = show('an object by name', () => (n() === 0 ? {} : { value: n() === 3 ? 'b' : 'a' }))
        n.set(1)
        expect(text.value).toBe('a')
        text.value = 'typed'
        n.set(2)
        expect([text.title, text.value]).toEqual(['2', 'typed'])
        n.set(3)
        expect(text.value, 'its own change is written').toBe('b')
      })

      describe('an app that corrects what the user does', () => {
        // `text` is what the app was told; it shows something else.
        const text = signal('')
        const digits = () => text().replaceAll(/\D/g, '')
        /** The user's change, then the app's answer: the value and an unrelated name, in one event. */
        const act = (el: HTMLInputElement, change: Partial<HTMLInputElement>) => {
          Object.assign(el, change)
          el.dispatchEvent(new Event('input', { bubbles: true }))
        }
        const told = { onInput: (e: Event) => {
          text.set((e.target as HTMLInputElement).value)
          n.update((v) => v + 1)
        } }
        const functions: Record<string, (name: string, read: () => unknown) => Attrs> = {
          'a function': (name, read) => ({ [name]: read }),
          'a function in a function': (name, read) => ({ [name]: () => read }),
          'a getter': (name, read) => Object.defineProperty({} as Attrs, name, { get: read, enumerable: true, configurable: true }),
        }
        beforeEach(() => {
          n.set(0)
          text.set('12')
        })

        const holds = Object.entries(functions).flatMap(([name, hold]) => [
          [name, hold, () => ({})] as const,
          [`${name}, and the call reads its signal too`, hold, () => ({ 'data-length': text().length })] as const,
        ])
        it.each(holds)('%s: the corrected value is shown, also when it is the one before', (_, hold, more) => {
          const make = (read: () => unknown, name = 'value') => () => Object.defineProperties({}, {
            ...Object.getOwnPropertyDescriptors(hold(name, read)),
            ...Object.getOwnPropertyDescriptors({ ...told, ...more() }),
          }) as Attrs
          for (const shape of ['an object by name', 'a value by name beside it', 'a text area']) {
            const field = show(shape, make(digits))
            for (const typed of ['12a', '12b', '3', '3c']) {
              act(field, { value: typed })
              expect(field.value, `${shape}, ${typed}`).toBe(typed.replaceAll(/\D/g, ''))
            }
            text.set('12')
          }
          const select = show('a select', make(() => (text() === '3' ? '2' : '1')))
          act(select, { value: '2' })
          expect(select.value, 'a select').toBe('1')
          const box = show('a form control', make(() => text() === 'never', 'checked'))
          for (const typed of ['x', 'y']) {
            act(box, { checked: true, value: typed })
            expect(box.checked, `a box the app keeps off, ${typed}`).toBe(false)
          }
        })

        /** What an event writes: `text` is the value's own source, `n` one that only the call reads. */
        const orders: Record<string, (typed: string) => void> = {
          'its own source first': (typed) => {
            text.set(typed)
            n.update((v) => v + 1)
          },
          'the other source first': (typed) => {
            n.update((v) => v + 1)
            text.set(typed)
          },
          'the other source, whose effect writes its own': (typed) => {
            answer = typed
            n.update((v) => v + 1)
          },
          'the other source, then trigger()': () => {
            n.update((v) => v + 1)
            text.trigger()
          },
        }
        let answer = ''
        const isText = createSelector(() => text())
        const reads: Record<string, () => unknown> = {
          'a signal': () => text(),
          'a selector key': () => isText('12a') || isText('12b'),
        }
        /** Each element, what the app always answers, and what the user makes of it. */
        const elements = [
          ['an object by name', 'value', '12', '12a'],
          ['a text area', 'value', '12', '12a'],
          ['a select', 'value', '1', '2'],
          ['a form control', 'checked', false, true],
        ] as const
        const cases = Object.keys(functions).flatMap((hold) =>
          Object.keys(reads).flatMap((source) => Object.keys(orders).map((order) => [hold, source, order] as const)),
        )

        // Two ways to get this wrong, each caught by other rows. A binding that takes
        // a new object for "only the call was read again" fails where the other
        // source is written first. One that compares what its sources say now with
        // what they said fails for a selector key, which has no value to ask for,
        // and for `trigger()`, after which the value is the same.
        it.each(cases)('%s that reads %s; the event writes %s', (hold, source, order) => {
          answer = ''
          const writer = effect(() => {
            if (n() > 0 && answer !== '') text.set(answer)
          })
          // No selector key changes with `trigger()`, so the attribute by name stays as well.
          const stays = source === 'a selector key' && order.endsWith('trigger()')
          const seen = elements.map(([shape, name, answered, users]) => {
            text.set('12')
            const read = () => {
              reads[source]?.()

              return answered
            }
            let typed = ''
            const attrs = () => Object.defineProperties({}, {
              ...Object.getOwnPropertyDescriptors(functions[hold]?.(name, read) ?? {}),
              ...Object.getOwnPropertyDescriptors({ onInput: () => orders[order]?.(typed) }),
            }) as Attrs
            const el = show(shape, attrs)

            return ['12a', '12b', '12a'].map((next) => {
              typed = next
              act(el, { [name]: users })

              return el[name]
            })
          })
          expect(seen).toEqual(elements.map(([, , answered, users]) => Array(3).fill(stays ? users : answered)))
          writer.dispose()
        })

        it.each(['its own source first', 'the other source first'])('one element in two places: both show the corrected value, %s', (order) => {
          const make = () => ({ value: digits, 'data-count': n() })
          const r = call('one element in two places', make, make)
          const fields = [...r.container.querySelectorAll('input')]
          expect(fields.length).toBe(2)
          for (const typed of ['12a', '12b']) {
            for (const field of fields) field.value = typed
            batch(() => orders[order]?.(typed))
            expect(fields.map((field) => field.value)).toEqual(['12', '12'])
          }
        })

        it('a plain value that becomes a function with the same text leaves the typed text', () => {
          const field = show('an object by name', () => ({ value: n() > 0 ? () => '12' : '12' }))
          field.value = 'typed'
          n.set(1)
          expect(field.value).toBe('typed')
        })

        it('a computed that throws is reported once by the binding, and the field shows the last good value', () => {
          const errors = () => warnings.filter((line) => line.includes('digits only')).length
          const strict = computed(() => {
            if (text() === '12a') throw new Error('digits only')

            return text()
          })
          const field = show('an object by name', () => ({
            value: () => `${text() && strict()}`,
            onInput: (e: Event) => orders['the other source first']?.((e.target as HTMLInputElement).value),
          }))
          act(field, { value: '12a' })
          expect([field.value, errors()]).toEqual(['12', 1])
          act(field, { value: '34' })
          expect([field.value, errors()]).toEqual(['34', 1])
        })

        it('a plain value is written only when it is another one, so the text stays', () => {
          const field = show('an object by name', () => ({ value: digits(), ...told }))
          act(field, { value: '12a' })
          expect([field.title, field.value]).toEqual(['1', '12a'])
          act(field, { value: '123' })
          expect(field.value).toBe('123')
        })
      })

      it('a function under a name that was there from the start, as `undefined`', () => {
        n.set(0)
        const field = show('an object by name', () => ({ value: n() === 0 ? undefined : () => 'a' }))
        n.set(1)
        expect(field.value).toBe('a')
        field.value = 'typed'
        n.set(2)
        expect([field.title, field.value]).toEqual(['2', 'typed'])
      })

      it('NaN is one value', () => {
        n.set(0)
        const field = show('an object by name', () => ({ value: Number.NaN }))
        const late = show('an object by name', () => (n() === 0 ? {} : { value: Number.NaN }))
        n.set(1)
        field.value = 'typed'
        late.value = 'typed'
        n.set(2)
        expect([field.value, late.value]).toEqual(['typed', 'typed'])
      })

      it('an accessor that came with a change stays live after the next one', () => {
        n.set(0)
        const wide = signal(false)
        const late = (attrs: Attrs) => show('children in it', () => (n() === 0 ? {} : attrs))
        const classes = late({ class: () => (wide() ? 'wide' : 'a') })
        const style = late({ style: () => ({ width: wide() ? '2px' : '1px' }) })
        const html = late({ dangerouslySetInnerHTML: () => ({ __html: wide() ? 'wide' : 'a' }) })
        const lang = late({ lang: () => (wide() ? 'en' : 'cs') })
        const now = () => [classes.className, style.style.width, html.textContent, lang.lang]
        n.set(1)
        expect(now()).toEqual(['a', '1px', 'a', 'cs'])
        n.set(2)
        wide.set(true)
        expect(now()).toEqual(['wide', '2px', 'wide', 'en'])
      })
    })

    it('class and style: the spread decides, and an accessor in it stays one', () => {
      const wide = signal(false)
      const r = call(
        'a style and class before',
        () => ({ class: () => ['a', { wide: wide() }] }),
        () => ({ style: { width: '1px' } }),
      )
      const el = r.container.querySelector('b')!
      expect([el.className, el.style.color, el.style.width]).toEqual(['a', 'red', ''])
      wide.set(true)
      expect(el.className).toBe('a wide')
      on.set(true)
      expect([el.className, el.style.color, el.style.width]).toEqual(['own', '', '1px'])
      on.set(false)
      expect([el.className, el.style.color, el.style.width]).toEqual(['a wide', 'red', ''])
    })

    it.each([['at the mount', 0], ['with a change', 1]] as const)('`class` and `className` are one name, first seen %s', (_, from) => {
      const step = signal(0)
      const make = () => {
        const names: Attrs[] = [{ class: 'a', className: 'b' }, { class: 'a' }, { className: 'c' }, {}]

        return step() < from ? {} : (names[step() - from] ?? {})
      }
      const el = call('an attribute before it is the fallback', make, make).container.querySelector('b')!
      const seen = [0, 1, 2, 3].map((i) => {
        step.set(i + from)

        return el.className
      })
      expect(seen).toEqual(['b', 'a', 'c', ''])
    })

    it('a getter reads the object it belongs to, also under a name that came with a change', () => {
      const step = signal(0)
      const make = () => ({ lang: step() % 2 ? 'en' : 'cs', get title() { return `in ${this.lang}` } })
      const own = { name: 'x', get id() { return `id-${this.name}` } }
      const first = call('an object by name', make, make).container.querySelector('input')!
      const second = call('an attribute before it is the fallback', () => (step() ? own : { name: 'x' }), () => null).container.querySelector('b')!
      expect(first.title).toBe('in cs')
      step.set(1)
      expect([first.title, second.id]).toEqual(['in en', 'id-x'])
    })

    it('`__proto__` from JSON is a name like any other', () => {
      const step = signal(0)
      const make = () => JSON.parse(`{ "__proto__": { "a": 1 }, "title": "${step()}" }`) as Attrs
      const el = call('an attribute before it is the fallback', make, make).container.querySelector('b')!
      step.set(1)
      expect([el.title, el.getAttributeNames().sort()]).toEqual(['1', ['__proto__', 'title']])
      expect(el instanceof HTMLElement).toBe(true)
    })

    it('a change does not run the accessor or the component around it again', () => {
      const r = call('in an accessor', () => ({ title: 'no' }), () => ({ title: 'yes' }))
      const el = r.container.querySelector('input')
      on.set(true)
      expect(r.container.querySelector('input')).toBe(el)
      expect(el?.getAttribute('title')).toBe('yes')
      expect(r.reads.n).toBe(2)
    })

    it.each(['inside <Show>', 'the same element shown twice'])('%s: hidden it follows nothing, shown again it is current', (name) => {
      const shown = signal(true)
      const refs: unknown[] = []
      const ref = (el: Element | null) => refs.push(el?.tagName ?? null)
      const r = call(name, () => ({ title: 'no', ref }), () => ({ title: 'yes', ref }), {
        shown: () => shown(),
      })
      expect(r.html()).toContain('<b title="no">x</b>')
      shown.set(false)
      expect(r.html()).not.toContain('<b')
      const hidden = r.reads.n
      on.set(true)
      expect(r.reads.n).toBe(hidden)
      shown.set(true)
      expect(r.html()).toContain('<b title="yes">x</b>')
      on.set(false)
      expect(r.html()).toContain('<b title="no">x</b>')
      expect(refs).toEqual(['B', null, 'B'])
    })

    it('a child of <Transition> keeps its attributes and its own ref', () => {
      const r = call('inside <Transition>', () => ({ title: 'no' }), () => ({ title: 'yes', lang: 'en' }))
      expect(r.html()).toBe('<b title="no">x</b>')
      on.set(true)
      expect(r.html()).toBe('<b title="yes" lang="en">x</b>')
      r.stop()
      expect(log).toEqual(['own ref', 'own ref: null'])
    })

    it('a key in the object moves the row with its item', () => {
      const rows = signal([1, 2, 3])
      const row = (n: number) => ({ key: n, title: `${n}` })
      const r = call('rows with a key', row, row, { rows: () => rows() })
      const [one, two, three] = r.container.querySelectorAll('b')
      rows.set([3, 1, 2])
      expect([...r.container.querySelectorAll('b')]).toEqual([three, one, two])
      expect(r.html()).toBe('<div><b title="3">3</b><b title="1">1</b><b title="2">2</b></div>')
    })

    it('a source that changes between creation and mount shows its current value', () => {
      const r = call('created before a change, mounted after it', () => ({ title: 'no' }), () => ({ title: 'yes' }))
      expect(r.html()).toBe('<b title="yes">x</b>')
      on.set(false)
      expect(r.html()).toBe('<b title="no">x</b>')
    })

    it('an element that never mounts follows nothing', () => {
      const r = call('created and never mounted', () => ({ title: 'no' }), () => ({ title: 'yes' }))
      expect(r.reads.n).toBe(1)
      on.set(true)
      expect(r.reads.n).toBe(1)
    })

    it.each([
      ['was there from the start', ['Ann', null, 'Eve', null]],
      ['came with a change', [null, 'Ann', null, 'Eve']],
    ])('a function that the call no longer returns does not run again, when it %s', (_, names) => {
      const user = signal(names[0] ? { name: names[0] } : null)
      const other = signal(0)
      const make = () => {
        other()

        return user() ? { title: () => user()!.name } : {}
      }
      const r = call('an object by name', make, () => null)
      const input = r.container.querySelector('input')
      const orders = [
        (set: () => void) => set(),
        (set: () => void) => batch(() => {
          set()
          other.update((n) => n + 1)
        }),
        (set: () => void) => batch(() => {
          other.update((n) => n + 1)
          set()
        }),
      ]
      for (const order of orders) {
        for (const name of names) {
          order(() => user.set(name ? { name } : null))
          expect(input?.getAttribute('title')).toBe(name)
        }
      }
    })

    it.each([
      ['the element goes', 'an object by name'],
      ['its mount throws', 'a child that throws'],
    ])('what a function in it reads is let go when %s', (_, shape) => {
      const own = signal('a')
      const seen: string[] = []
      const title = () => {
        seen.push(own())

        return own()
      }
      const r = call(shape, () => ({ title }), () => null)
      expect(seen).toEqual(['a'])
      r.stop()
      expect(own.debug().subscriberCount).toBe(0)
    })

    it('a call that throws on a change keeps the attributes, and recovers', () => {
      let bad = false
      const next = signal(0)
      const r = call(
        'an object by name',
        () => {
          next()
          if (bad) throw new Error('no attributes')

          return { title: `${next()}` }
        },
        () => null,
      )
      bad = true
      next.set(1)
      expect(warnings).toEqual(['Error: no attributes'])
      expect(r.html()).toBe('<input title="0" id="a">')
      bad = false
      next.set(2)
      expect(r.html()).toBe('<input title="2" id="a">')
    })

    it('a handler that came with a change still fires after a call that throws', () => {
      const state = signal('none')
      const r = call(
        'an object by name',
        () => {
          if (state() === 'bad') throw new Error('no attributes')

          return state() === 'none' ? {} : { onClick: () => log.push('late') }
        },
        () => null,
      )
      const input = r.container.querySelector('input')!
      state.set('handler')
      state.set('bad')
      expect(warnings).toEqual(['Error: no attributes'])
      log.length = 0
      input.click()
      expect(log).toEqual(['late'])
    })
  })
}
