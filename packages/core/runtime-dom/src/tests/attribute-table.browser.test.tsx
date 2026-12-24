/**
 * The client half of the attribute table (`_attribute-table.ts`) in Chromium,
 * which has the DOM properties that turn a text into something else. The
 * element that the HTML parser makes from the server's HTML is the measure:
 * `h()`, compiled templates, a spread and hydration must leave the same
 * attributes and the same property.
 */
import { h } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hydrateRoot, mount } from '../index'
import { elementFor, expectedHtml, SITES, spreadId } from './_attribute-table'
import type { Site, Value } from './_attribute-table'
import { DYNAMIC, SPREAD, STATIC } from './fixtures/attribute-table.fixture'

const warnings: string[] = []

beforeEach(() => {
  warnings.length = 0
  for (const level of ['warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void warnings.push(args.map(String).join(' ')))
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Detached: nothing here loads, runs or navigates. */
function container(html = ''): Element {
  const el = document.createElement('div')
  el.innerHTML = html

  return el
}

const target = (site: Site, root: Element) => root.querySelector(`${site.around.at(-1)} > ${site.tag}`) as Element

const property = (site: Site, el: Element) => (el as unknown as Record<string, unknown>)[site.prop]

/** The live state of a form control. The attribute is the default that `form.reset()` returns to, and stays. */
const LIVE = ['input checked', 'input value', 'option selected']

/** The attributes, and the property of that name when it holds a plain value. */
function state(site: Site, el: Element, changed: boolean): string {
  const live = property(site, el)
  const plain = ['string', 'number', 'boolean'].includes(typeof live) ? `${typeof live} ${live}` : ''
  if (changed && LIVE.includes(site.id)) return plain
  const attributes = [...el.attributes].map((a) => `${a.name}="${a.value}"`).join(' ')

  // `async` is true on every script element that a script has made.
  return site.id === 'script async' ? attributes : `${attributes} (${plain})`
}

/**
 * What no rule covers. The types refuse a number where the DOM has a boolean
 * (`disabled={5}`) or a nonce, and a text in a live boolean (`checked="x"`).
 * Chromium does not take an empty `nonce` from the attribute.
 */
function isOff(site: Site, value: Value): boolean {
  if (site.prop === 'nonce') return value === '' || typeof value === 'number'
  const isBoolean = typeof property(site, target(site, container(expectedHtml(site, value)))) === 'boolean'

  return isBoolean && (typeof value === 'number' || (LIVE.includes(site.id) && typeof value === 'string' && value !== ''))
}

/** What differs from the parsed HTML, and what was warned about. */
function compare(site: Site, value: Value, root: Element, changed = false): string[] {
  const got = state(site, target(site, root), changed)
  const want = state(site, target(site, container(expectedHtml(site, value))), changed)
  const where = `${site.id}={${JSON.stringify(value)}}`

  return [...(got === want ? [] : [`${where}: ${got}, not ${want}`]), ...warnings.splice(0).map((text) => `${where}: ${text}`)]
}

type Make = (site: Site, index: number, value: Value) => VNodeChild

const WRITERS: Record<string, Make> = {
  'h()': (site, _, value) => elementFor(h, site, value),
  'a template with a value from a prop': (site, _, value) => h(DYNAMIC[site.id] as ComponentFn<{ value: unknown }>, { value }),
  'a template with a value in the JSX': (site, i) => h(STATIC[site.id]?.[i] as ComponentFn, null),
  'a spread': (site, _, value) => h(SPREAD[spreadId(site)] as ComponentFn<Record<string, unknown>>, { [site.prop]: value }),
}

for (const [writer, make] of Object.entries(WRITERS)) {
  it.each(['mounted', 'hydrated'])(`${writer}, %s`, (mode) => {
    const found: string[] = []
    for (const site of SITES) {
      for (const [i, value] of [...site.values, true].entries()) {
        if (isOff(site, value)) continue
        const root = container(mode === 'hydrated' ? expectedHtml(site, value) : '')
        const server = target(site, root)
        const node = make(site, i, value)
        const stop = mode === 'hydrated' ? hydrateRoot(root, node) : mount(node, root)
        found.push(...compare(site, value, root))
        if (mode === 'hydrated' && target(site, root) !== server) found.push(`${site.id}: the server's element was replaced`)
        stop()
      }
    }
    expect(found).toEqual([])
  })
}

/** As a user does: the state no longer follows the attribute. */
function change(el: HTMLInputElement & HTMLOptionElement, prop: string): void {
  if (prop === 'value') el.value = 'typed'
  else if (prop === 'checked') el.checked = !el.checked
  else el.selected = !el.selected
}

/** Props with one live value, as the compiler hands them to a component. */
const live = (name: string, value: () => Value): Record<string, unknown> =>
  Object.defineProperty({}, name, { get: value, enumerable: true, configurable: true })

const LIVE_WRITERS: Record<string, (site: Site, value: () => Value) => VNodeChild> = {
  'h()': (site, value) => elementFor(h, site, () => value()),
  'a template': (site, value) => h(DYNAMIC[site.id] as ComponentFn<Record<string, unknown>>, live('value', value)),
  'a spread': (site, value) => h(SPREAD[spreadId(site)] as ComponentFn<Record<string, unknown>>, live(site.prop, value)),
}

it.each(Object.entries(LIVE_WRITERS))('%s, when the value changes', (_, make) => {
  const found: string[] = []
  for (const site of SITES) {
    const values = site.values.filter((next) => !isOff(site, next))
    const value = signal<Value>(values[0])
    const root = container()
    const stop = mount(make(site, () => value()), root)
    for (const next of [...values, ...values.toReversed()]) {
      if (LIVE.includes(site.id) && next !== value.peek()) change(target(site, root) as HTMLInputElement & HTMLOptionElement, site.prop)
      value.set(next)
      found.push(...compare(site, next, root, true))
    }
    stop()
  }
  expect(found).toEqual([])
})

it('a prop without an attribute stays a DOM property', () => {
  const root = container()
  const stop = mount(h('video', { volume: '0.5', playbackRate: '2' } as never), root)
  const video = root.firstElementChild as HTMLVideoElement
  expect([video.volume, video.playbackRate, video.attributes.length]).toEqual([0.5, 2, 0])
  stop()
})
