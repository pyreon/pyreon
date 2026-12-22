import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState } from '../hooks'
import { cloneElement, isValidElement, toChildArray } from '../index'
import { jsx } from '../jsx-runtime'

/** What a JSON API may answer: an object with the keys of a VNode. */
const parsed = (): VNodeChild =>
  JSON.parse('{"type":"b","props":{"id":"i"},"children":["x"],"key":null}')

const strip = (html: string): string => html.replace(/<!--[^>]*-->/g, '')

function Comp(props: { initial: VNodeChild }): VNodeChild {
  const [value] = useState(props.initial)

  return jsx('p', { children: value })
}

let host: HTMLElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  host.remove()
  vi.restoreAllMocks()
})

describe('@pyreon/preact-compat: a plain object in state is text, whatever its keys are', () => {
  it('on the client', () => {
    const dispose = mount(jsx(Comp as never, { initial: parsed() }) as never, host)
    expect(strip(host.innerHTML)).toBe('<p>[object Object]</p>')
    dispose()
  })

  it('on the server', async () => {
    const html = await renderToString(jsx(Comp as never, { initial: parsed() }) as never)
    expect(strip(html)).toBe('<p>[object Object]</p>')
  })

  it('what the JSX runtime creates is still an element', async () => {
    const make = () => jsx(Comp as never, { initial: jsx('b', { children: 'x' }) }) as never
    const dispose = mount(make(), host)
    expect(strip(host.innerHTML)).toBe('<p><b>x</b></p>')
    expect(strip(await renderToString(make()))).toBe('<p><b>x</b></p>')
    dispose()
  })

  it('isValidElement agrees', () => {
    expect(isValidElement(parsed())).toBe(false)
    expect(isValidElement(jsx('b', { children: 'x' }))).toBe(true)
    expect(isValidElement(cloneElement(jsx('b', { id: 'a' }), { class: 'c' }))).toBe(true)
  })
  it('cloneElement returns what is not an element as it is', async () => {
    for (const value of [parsed(), 'text', 1, null]) expect(cloneElement(value as never, { class: 'c' })).toBe(value)
    const clone = () => jsx('p', { children: cloneElement(parsed() as never, { class: 'c' }, 'child') }) as never
    const dispose = mount(clone(), host)
    expect(strip(host.innerHTML)).toBe('<p>[object Object]</p>')
    expect(strip(await renderToString(clone()))).toBe('<p>[object Object]</p>')
    dispose()
  })

  it('toChildArray with cloneElement', () => {
    const [first, second] = toChildArray([parsed(), jsx('b', {})] as never).map((child) =>
      cloneElement(child as never, { class: 'c' }),
    )
    expect(isValidElement(first)).toBe(false)
    expect(first).toEqual(parsed())
    expect(isValidElement(second)).toBe(true)
  })
})
