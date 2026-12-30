/** The frame around the walk; what a visitor did is in `visitor-changes.browser.test.tsx`. */
import { h } from '@pyreon/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, trackVisitorChanges } from '../index'
import { withVisitorChanges } from '../visitor-changes'

/** A page with a text that somebody typed, as a browser reports it. */
function typed(): { host: HTMLElement; field: HTMLInputElement; events: string[] } {
  const host = document.body.appendChild(document.createElement('div'))
  host.innerHTML = '<input value="a">'
  const field = host.querySelector('input')!
  field.value = 'typed'
  vi.spyOn(host, 'querySelectorAll').mockReturnValue([field] as never)
  const events: string[] = []
  for (const type of ['input', 'change']) host.addEventListener(type, () => events.push(type))

  return { host, field, events }
}

trackVisitorChanges()

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('withVisitorChanges', () => {
  it('no write of the walk reaches the text, and later ones do', () => {
    const { host, field, events } = typed()
    withVisitorChanges(host, () => {
      field.value = 'a'
      expect([field.value, events]).toEqual(['typed', []])
    })
    expect([field.value, Object.hasOwn(field, 'value')]).toEqual(['typed', false])
    expect(events).toEqual(['input', 'change'])
    field.value = 'b'
    expect(field.value).toBe('b')
  })

  it('a walk that throws leaves nothing on the element and sends nothing', () => {
    const { host, field, events } = typed()
    expect(() =>
      withVisitorChanges(host, () => {
        throw new Error('in the walk')
      }),
    ).toThrow('in the walk')
    expect([field.value, Object.hasOwn(field, 'value'), events]).toEqual(['typed', false, []])
  })

  it('a DOM that does not know the selector hydrates as before', () => {
    const host = document.createElement('div')
    host.innerHTML = '<input value="a">'
    const { querySelectorAll } = host
    vi.spyOn(host, 'querySelectorAll').mockImplementation(((selector: string) => {
      if (selector.includes(':user-valid')) throw new DOMException('not a valid selector', 'SyntaxError')

      return querySelectorAll.call(host, selector)
    }) as never)
    const field = host.querySelector('input')!
    hydrateRoot(host, h('input', { value: () => 'b' }))
    expect([host.querySelector('input') === field, field.value]).toEqual([true, 'b'])
  })
})
