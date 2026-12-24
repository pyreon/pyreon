/**
 * A dimension value the definition does not have applies no style. TypeScript
 * finds a wrong name in the source, not one that arrives in data, so
 * development says it once per component and value.
 */
import type { ComponentFn } from '@pyreon/core'
import { initTestConfig, withThemeContext } from '@pyreon/test-utils'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import rocketstyle from '../init'

let cleanup: () => void
let messages: string[]

beforeAll(() => {
  cleanup = initTestConfig()
})

afterAll(() => cleanup())

beforeEach(() => {
  messages = []
  vi.spyOn(console, 'warn').mockImplementation((...args) => void messages.push(String(args[0])))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

/** Resolves the theme accessor, as the styled wrapper does. */
const Resolving: ComponentFn<{ $rocketstyle?: () => unknown }> = (props) => {
  props.$rocketstyle?.()

  return null
}

const defineBadge = () =>
  rocketstyle()({ name: 'Badge', component: Resolving })
    .states({ info: { color: 'blue' }, danger: { color: 'red' } })
    .multiple({ wide: { width: '100%' } })

type Badge = ReturnType<typeof defineBadge>

const render = (Component: Badge, props: Parameters<Badge>[0], theme: Record<string, unknown> = {}) =>
  withThemeContext(() => Component(props), { theme })

/** A name that TypeScript cannot check, as it arrives from a server. */
const fromServer = (name: string) => name as 'danger'

describe('a value the dimension does not have', () => {
  it('warns once per value, with the dimension and the known values', () => {
    const Component = defineBadge()
    const wde: string = 'wde'
    const props: Parameters<Badge>[0] = { state: fromServer('dangr'), multiple: ['wide', wde as 'wide'] }
    render(Component, props)
    render(Component, props)
    render(Component, props, { other: 'theme' })
    expect(messages).toEqual([
      '[Pyreon] Badge: state="dangr" does not exist. Use one of: info, danger.',
      '[Pyreon] Badge: multiple="wde" does not exist. Use one of: wide.',
    ])
  })

  it('warns about a list or an object on a dimension that takes one name', () => {
    const Component = defineBadge()
    const asList: Parameters<Badge>[0] = JSON.parse('{ "state": ["info", "danger"] }')
    const asObject: Parameters<Badge>[0] = JSON.parse('{ "state": { "info": true }, "multiple": { "wide": true } }')
    // The same look as no state, which is resolved and cached first.
    render(Component, {})
    render(Component, asList)
    render(Component, asList)
    render(Component, asObject)
    expect(messages).toEqual([
      '[Pyreon] Badge: a list for state applies nothing. Use one of: info, danger.',
      '[Pyreon] Badge: an object for state applies nothing. Use one of: info, danger.',
      '[Pyreon] Badge: an object for multiple applies nothing. Use one of: wide.',
    ])
  })

  it('reads a value that is a function', () => {
    const list = () => JSON.parse('["info", "danger"]') as 'info'
    render(defineBadge(), { state: list as unknown as 'info' })
    expect(messages).toEqual(['[Pyreon] Badge: a list for state applies nothing. Use one of: info, danger.'])
  })

  it('is quiet for known values and for no value', () => {
    const Component = defineBadge()
    render(Component, { state: 'info', multiple: ['wide'] })
    render(Component, {})
    expect(messages).toEqual([])
  })

  it('is quiet for a name that is defined without styles', () => {
    const Component = rocketstyle()({ name: 'Badge', component: Resolving }).sizes({ big: { width: 9 }, plain: null })
    const render = (size: string) => withThemeContext(() => Component({ size: size as 'big' }), { theme: {} })
    render('plain')
    expect(messages).toEqual([])
    render('plan')
    expect(messages).toEqual(['[Pyreon] Badge: size="plan" does not exist. Use one of: big.'])
  })

  it('stops after 100 different values', () => {
    const Component = defineBadge()
    for (let i = 0; i < 150; i++) render(Component, { state: fromServer(`v${i}`) })
    expect(messages).toHaveLength(100)
  })

  it('says nothing in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    render(defineBadge(), { state: fromServer('dangr') })
    expect(messages).toEqual([])
  })
})
