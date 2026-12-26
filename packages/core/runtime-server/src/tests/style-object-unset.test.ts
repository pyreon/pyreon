/** A style object on the server: a value that is not set writes no declaration, as in the browser. */
import { h } from '@pyreon/core'
import { renderToString } from '../index'

describe('a value of a style object that is not set', () => {
  test.each([
    ['null', null],
    ['undefined', undefined],
    ['false', false],
    ['true', true],
    ['an empty text', ''],
  ])('%s writes nothing', async (_name, value) => {
    const style = { '--accent': value, color: 'red', fontFamily: value } as never
    expect(await renderToString(h('p', { style }))).toBe('<p style="color: red"></p>')
  })

  test('an object without any value that is set writes no attribute', async () => {
    expect(await renderToString(h('p', { style: { '--accent': null, color: undefined } as never }))).toBe('<p></p>')
    expect(await renderToString(h('p', { style: {} }))).toBe('<p></p>')
  })

  test('zero is a value', async () => {
    expect(await renderToString(h('p', { style: { '--i': 0, margin: 0, opacity: 0 } as never }))).toBe('<p style="--i: 0; margin: 0px; opacity: 0"></p>')
  })
})
