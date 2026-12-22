import { _isPlainRecord } from '../internal'

/** What a deep merge goes into; everything else it replaces as a whole. */
describe('_isPlainRecord', () => {
  test.each([
    ['an object literal', { a: 1 }],
    ['an object without a prototype', Object.create(null)],
    ['data with a key named like the mark of JSX', { $$pyreon: true }],
  ])('%s is merged into', (_, value) => {
    expect(_isPlainRecord(value)).toBe(true)
  })

  test.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'text'],
    ['a function', () => {}],
    ['an array', [1]],
    ['a Map', new Map()],
    ['a Date', new Date(0)],
    ['a class instance', new (class Point {})()],
    ['JSX, which carries its mark as a symbol', { $$pyreon: Symbol.for('pyreon.vnode'), type: 'p' }],
  ])('%s is replaced', (_, value) => {
    expect(_isPlainRecord(value)).toBe(false)
  })
})
