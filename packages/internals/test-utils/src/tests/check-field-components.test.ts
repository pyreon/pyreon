import { join } from 'node:path'
import { check, fieldsOf } from '../../../../../scripts/check-field-components'

/**
 * `check-field-components` finds each component of our packages that is a form field. The compiler never sees the
 * `<input>` inside of a built package, so it knows these components by name.
 */
const fields = (code: string): string[] => fieldsOf('x.tsx', code)

describe('fieldsOf', () => {
  it.each([
    ['a function', 'export function Name() { return <input /> }', 'Name'],
    ['a constant', "export const Name = (props) => h('textarea', props)", 'Name'],
    ['a tag that is one of two', "function Name(p) { return h(p.long ? 'textarea' : 'input', p) }", 'Name'],
    ['a function that is returned', "export function create() { return function Name() { return <select /> } }", 'Name'],
    ['the inner one of two', 'function Page() { function Name() { return <input /> }; return <Name /> }', 'Name'],
    ['one made from a tag', "const Name = styled('input')``", 'Name'],
    ['one that is drawn as the primitives are', "export const Name = (props) => draw('select', props, {})", 'Name'],
    ['one that is drawn with one of two tags', "export function Name(p) { return draw(p.long ? 'textarea' : 'input', p) }", 'Name'],
    ['one that shows a known field', 'export const Name = () => <p><Toggle /></p>', 'Name'],
    ['one that shows a field of another package', "import { Field } from '@pyreon/primitives'\nexport const Name = () => <Field />", 'Name'],
    ['none: the field stands outside', "export const field = () => h('input', null)", ''],
  ])('%s', (_name, code, name) => {
    expect(fields(code)).toEqual([name])
  })

  it.each([
    ['another element', 'export function Name() { return <button /> }'],
    ['another element that is drawn', "export const Name = (props) => draw('button', props)"],
    ['a word', "export function Name() { emit('input') }"],
    ['an element made by a script', "export function Name() { document.createElement('input') }"],
  ])('nothing for %s', (_name, code) => {
    expect(fields(code)).toEqual([])
  })
})

it('the compiler knows the fields of every published package, and every name is needed', () => {
  expect(check(join(import.meta.dirname, '../../../../..'))).toEqual({ unknown: [], idle: [] })
})
