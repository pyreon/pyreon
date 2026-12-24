import { join } from 'node:path'
import { check, judge } from '../../../../../scripts/check-app-components'

/**
 * `check-app-components` finds each place that mounts a component it was GIVEN and does not ask the compat layer
 * for its wrapper: `RouterView` mounted every page that way, so the first `useState` of a React app's page threw.
 */
const lines = (code: string): number[] => judge('x.tsx', `import { h, _appComponent } from 'core'\n${code}`).map((p) => p.line)

describe('judge', () => {
  it.each([
    ['a parameter', 'const f = (C) => h(C, null)'],
    ['a property', 'const f = (props) => h(props.component, {})'],
    ['a destructured prop', 'const f = ({ as: Tag, ...rest }) => <Tag {...rest} />'],
    ['a property in JSX', 'const f = (record) => <record.page />'],
    ['a cast and a non-null', 'const f = (r) => h(r.page! as Page, {})'],
    ['one with a type argument', 'const f = (C) => h(C<string>, {})'],
    ['a local name for a given one', 'const f = (o) => { const Line = o.line; return <Line /> }'],
    ['the result of a call', 'const f = (load) => { const C = load(); return h(C, {}) }'],
    ['one branch of a choice', 'const Own = () => null; const f = (C) => h(C ?? Own, {})'],
    ['a loop variable', 'const f = (all) => { for (const C of all) h(C, {}) }'],
  ])('reports %s', (_, code) => {
    expect(lines(code)).toEqual([2])
  })

  it.each([
    ['a tag name', "const f = () => h('div', null)"],
    ['a component of the file', 'function Own() {}\nconst f = () => <Own />'],
    ['an imported one', "import { Own } from './own'\nconst f = () => h(Own, null)"],
    ['an imported one with a type argument', "import { Own } from './own'\nconst f = () => h(Own<string>, null)"],
    ['one defined inside', 'const f = () => { const Own = () => null; return <Own /> }'],
    ['a given one that went through the door', 'const f = (C) => h(_appComponent(C), null)'],
    ['the same in two steps', 'const f = (p) => { const Own = _appComponent(p.as); return <Own /> }'],
    ['a guard before the door', 'const f = (e) => { const Own = e.type && _appComponent(e.map[e.type]); return Own && <Own /> }'],
    ['a place that says why', '// door: a tag name\nconst f = (tag) => h(tag, null)'],
    ['a function that is only called h', 'const f = (h, C) => h(C)'],
  ])('accepts %s', (_, code) => {
    expect(lines(code)).toEqual([])
  })
})

it('holds for every published package, and every exemption is needed', () => {
  const { places, idle } = check(join(import.meta.dirname, '../../../../..'))
  expect(places.map((p) => `${p.file}:${p.line} ${p.code}`)).toEqual([])
  expect(idle).toEqual([])
})
