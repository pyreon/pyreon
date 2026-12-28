import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from '../index'
import { jsx } from '../jsx-runtime'

/** What a JSON API may answer: an object with the keys of a VNode. */
const parsed = (): VNodeChild =>
  JSON.parse('{"type":"b","props":{"id":"i"},"children":["x"],"key":null}')

const strip = (html: string): string => html.replace(/<!--[^>]*-->/g, '')

// `ref` hands out a deep proxy, so this also reads a VNode through one.
function Comp(props: { initial: VNodeChild }): VNodeChild {
  const value = ref(props.initial)

  return jsx('p', { children: value.value })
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

describe('@pyreon/vue-compat: a plain object in state is text, whatever its keys are', () => {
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
})
