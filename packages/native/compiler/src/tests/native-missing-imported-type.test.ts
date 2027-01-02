/**
 * A type imported from a file of the app that exports nothing by its name.
 *
 * Nothing in the output declares it, so the native build fails with "cannot find type 'Order' in scope", far from the
 * import. A file that another tool writes can lose a type when it is written again, so this happens without a change
 * to the file with the import. The compile stops and names the type and the file.
 */
import { createModuleIndex } from '../module-index'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const ORDERS = `import { Text } from '@pyreon/primitives'
export type Line = { n: number }
type Hidden = { n: number }
export const LIMIT = 3
export function LineView(props: { line: Line; hidden?: Hidden }) { return <Text>{props.line.n}</Text> }
`

function compile(app: string, target: Target, more: Record<string, string> = {}): string {
  const files: Record<string, string> = { '/app/orders.tsx': ORDERS, '/app/App.tsx': `import { Text } from '@pyreon/primitives'\n${app}`, ...more }
  const moduleIndex = createModuleIndex({ readModule: (p) => files[p], compiledModules: Object.keys(files).filter((p) => p.endsWith('.tsx')) })

  return transform(files['/app/App.tsx'] as string, { target, filename: '/app/App.tsx', moduleIndex }).code
}

const message = (from: string, name = 'Order'): string =>
  `[Pyreon] The type \`${name}\` is used here, and nothing declares it natively: '${from}' exports nothing named \`${name}\`. Import a type that the file exports, or declare one here.`

const inAProp = `export function Screen(props: { order: Order }) { return <Text>{props.order.id}</Text> }`

describe.each(TARGETS)('a type that its file does not export stops the build, %s', (target) => {
  it.each([
    ['in a prop', `import type { Order } from './orders'\n${inAProp}`],
    ['next to a value of the same file', `import { LineView, type Order } from './orders'\n${inAProp}`],
    ['imported without the word `type`', `import { Order } from './orders'\n${inAProp}`],
    [
      'in a signal',
      `import type { Order } from './orders'
import { signal } from '@pyreon/reactivity'
export function Screen() {
  const order = signal<Order | null>(null)
  return <Text>{order()?.id ?? ''}</Text>
}`,
    ],
    ['in a list', `import type { Order } from './orders'\nexport function Screen(props: { orders: Order[] }) { return <Text>{props.orders.length}</Text> }`],
  ])('%s', (_where, app) => {
    expect(() => compile(app, target)).toThrow(message('./orders'))
  })

  it('through a file that passes everything on', () => {
    const app = `import type { Order } from './all'\n${inAProp}`
    expect(() => compile(app, target, { '/app/all.ts': "export * from './orders'" })).toThrow(message('./all'))
  })

  it('under another name', () => {
    const app = `import type { Order as Purchase } from './orders'\nexport function Screen(props: { order: Purchase }) { return <Text>{props.order.id}</Text> }`
    expect(() => compile(app, target)).toThrow("The type `Purchase` is used here, and nothing declares it natively: './orders' exports nothing named `Order`.")
  })
})

describe.each(TARGETS)('everything else still builds, %s', (target) => {
  it.each([
    ['a type the file exports', `import type { Line } from './orders'\nexport function Screen(props: { line: Line }) { return <Text>{props.line.n}</Text> }`, {}],
    ['a type that is not used', `import type { Order } from './orders'\nexport function Screen() { return <Text>a</Text> }`, {}],
    ['a type only the web part uses', `import type { Order } from './orders'\nimport { Web } from '@pyreon/primitives'\nexport function Screen() { return <Web><p>{((o: Order | null) => String(o))(null)}</p></Web> }`, {}],
    ['a type the file has and does not export: native files share their types', `import type { Hidden } from './orders'\nexport function Screen(props: { line: Hidden }) { return <Text>{props.line.n}</Text> }`, {}],
    ['a file that cannot be read whole: the name may come from the package', `import type { Order } from './all'\n${inAProp}`, { '/app/all.ts': "export * from 'some-package'" }],
    ['a file that is not there', `import type { Order } from './gone'\n${inAProp}`, {}],
  ])('%s', (_what, app, more) => {
    expect(() => compile(app, target, more as Record<string, string>)).not.toThrow()
  })
})
