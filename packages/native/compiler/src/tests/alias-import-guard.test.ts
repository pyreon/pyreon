// An element of the app that shares its name with one of a package (`import { Row } from './my-components'`) is the app's:
// a plugin claims `Element`, `PyreonUI`, `Container`, `Row` and `Col` only where the tag stands for the export of its package.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const swift = (src: string) => transform(src, { target: 'swift' }).code
const kotlin = (src: string) => transform(src, { target: 'kotlin' }).code

describe('whose element a tag is — @pyreon/elements Element', () => {
  it('Element from @pyreon/elements lowers to a native Stack', () => {
    const src = `import { Element } from '@pyreon/elements'
export function App() { return (<Element>Hi</Element>) }`
    expect(swift(src)).toContain('VStack')
    expect(kotlin(src)).toContain('Column')
  })

  it('Element from a USER module is NOT intercepted (stays a component call)', () => {
    const src = `import { Element } from './my-components'
export function App() { return (<Element>Hi</Element>) }`
    // No Stack lowering — the tag renders as the user's own Element view.
    expect(swift(src)).not.toContain('VStack')
    // `Element` is a name the Swift runtime spells bare, so the user's view is emitted `Element_` (swift-reserved-rename.ts).
    expect(swift(src)).toContain('Element_ {')
    expect(kotlin(src)).not.toContain('Column')
    expect(kotlin(src)).toContain('Element {')
  })
})

describe('whose element a tag is — @pyreon/coolgrid Row', () => {
  it('Row from @pyreon/coolgrid lowers to a horizontal Stack (HStack)', () => {
    const src = `import { Row } from '@pyreon/coolgrid'
export function App() { return (<Row>Hi</Row>) }`
    expect(swift(src)).toContain('HStack')
  })

  it('Row from a USER module is NOT mis-lowered as a coolgrid Row', () => {
    const src = `import { Row } from './my-components'
export function App() { return (<Row>Hi</Row>) }`
    expect(swift(src)).not.toContain('HStack')
    expect(swift(src)).toContain('Row {')
  })
})

describe('whose element a tag is — @pyreon/ui-core PyreonUI', () => {
  it('PyreonUI from @pyreon/ui-core is a transparent wrapper (Group)', () => {
    const src = `import { PyreonUI } from '@pyreon/ui-core'
export function App() { return (<PyreonUI>Hi</PyreonUI>) }`
    expect(swift(src)).toContain('Group {')
  })

  it('PyreonUI from a USER module is NOT intercepted (kept as a component)', () => {
    const src = `import { PyreonUI } from './providers'
export function App() { return (<PyreonUI>Hi</PyreonUI>) }`
    expect(swift(src)).not.toContain('Group {')
    expect(swift(src)).toContain('PyreonUI {')
  })
})

describe('whose element a tag is — @pyreon/permissions PermissionsProvider', () => {
  const PROVIDER = (from: string) => `import { PermissionsProvider } from '${from}'
export function App() { return (<PermissionsProvider permissions={{ 'a': true }}>Hi</PermissionsProvider>) }`

  it('PermissionsProvider from @pyreon/permissions injects the grants on both targets', () => {
    expect(swift(PROVIDER('@pyreon/permissions'))).toContain('.environment(\\.pyreonPermissions, PyreonPermissions(["a"]))')
    expect(kotlin(PROVIDER('@pyreon/permissions'))).toContain('LocalPyreonPermissions provides PyreonPermissions(setOf("a"))')
  })

  it('PermissionsProvider from a USER module is a component', () => {
    expect(swift(PROVIDER('./my-providers'))).not.toContain('pyreonPermissions')
    expect(swift(PROVIDER('./my-providers'))).toContain('PermissionsProvider(')
    expect(kotlin(PROVIDER('./my-providers'))).not.toContain('LocalPyreonPermissions')
  })
})

describe('whose element a tag is — a name that nothing declares', () => {
  it('Element without an import is the one of the package that claims it', () => {
    const src = `export function App() { return (<Element>Hi</Element>) }`
    expect(swift(src)).toContain('VStack')
  })
})
