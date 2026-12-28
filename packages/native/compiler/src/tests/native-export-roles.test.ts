// What a package's exports do for an app is declared by the package (`CompilerPlugin.exportRoles`), not known to the
// compiler: which call creates the router, which ones leave a page, which ones keep what they are given.

import { describe, expect, it } from 'vitest'
import { createCompiler } from '../compiler'
import type { CompilerPlugin } from '../plugin'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'

const plugin = (fields: object): CompilerPlugin => ({ name: '@acme/nav', apiVersion: 2, modules: ['@acme/nav'], ...fields }) as CompilerPlugin
const TARGETS = ['swift', 'kotlin'] as const

describe('exportRoles', () => {
  it.each([
    ['a role that does not exist', { exportRoles: { leave: 'exit' } }],
    ['a list', { exportRoles: ['leave'] }],
    ['no modules to name', { exportRoles: { leave: 'redirect' }, modules: [] }],
  ])('refuses %s', (_, fields) => {
    expect(() => createCompiler({ plugins: [plugin(fields)] })).toThrow('[Pyreon] Plugin "@acme/nav" exportRoles must map export names to one of router, router-handle, navigate, redirect,')
  })

  it('refuses two plugins that declare the roles of one module', () => {
    const plugins = [plugin({ exportRoles: { leave: 'redirect' } }), plugin({ name: '@acme/other', exportRoles: { leave: 'definition' } })]

    expect(() => createCompiler({ plugins })).toThrow('[Pyreon] the export roles of "@acme/nav" are declared by both "@acme/nav" and "@acme/other".')
  })

  describe.each(TARGETS)('on %s', (target) => {
    const page = `import { leave } from '@acme/nav'
import { Text } from '@pyreon/primitives'
export function Account(props: { isMember: boolean }) {
  if (!props.isMember) leave('/join')
  return <Text>Account</Text>
}`

    it('a page that a package can leave is refused', () => {
      const compiler = createCompiler({ plugins: [...FIRST_PARTY_PLUGINS, plugin({ exportRoles: { leave: 'redirect' } })] })

      expect(() => compiler.transform(page, { target })).toThrow(/\[Pyreon\] .*leave/)
    })

    it('the same call of a package that says nothing is refused for that', () => {
      const compiler = createCompiler({ plugins: [...FIRST_PARTY_PLUGINS, plugin({})] })

      expect(() => compiler.transform(page, { target })).toThrow(/is called for what it does, and the compiler cannot read the package/)
    })

    it.each([
      ['createRouter', 'without the plugin of its package', []],
      ['createRouter as makeRouter', 'without the plugin of its package', []],
      ['createRouter', 'with a plugin that does not say what its exports do', [plugin({ name: '@pyreon/router', modules: ['@pyreon/router'] })]],
    ])('`import { %s }` %s is refused, with what to do', (name, _, plugins) => {
      const local = name.split(' ').at(-1)!
      const app = `import { ${name}, RouterProvider } from '@pyreon/router'
function Home() { return null }
export function App() {
  const router = ${local}({ routes: [{ path: '/', component: Home }] })
  return <RouterProvider router={router}><Home /></RouterProvider>
}`
      const compiler = createCompiler({ plugins: [...FIRST_PARTY_PLUGINS.filter((p) => p.name !== '@pyreon/router'), ...plugins] })

      expect(() => compiler.transform(app, { target, filename: '/app/App.tsx' })).toThrow(
        '[Pyreon] /app/App.tsx:1:1: `createRouter(…)` cannot be lowered to iOS/Android: no loaded native plugin says what the router\'s functions do, so the compiler cannot read the app\'s guards. Declare the router\'s package in the app\'s package.json dependencies, at the version of the compiler,',
      )
    })
  })
})
