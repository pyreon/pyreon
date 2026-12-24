/**
 * A `mode(light, dark)` pair that cannot be resolved says so in development,
 * instead of a wrong value in the CSS.
 */
import { css } from '@pyreon/styler'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let messages: string[]

beforeEach(() => {
  // Each message is given once per page.
  vi.resetModules()
  messages = []
  vi.spyOn(console, 'warn').mockImplementation((...args) => void messages.push(String(args[0])))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('mode() in classic mode', () => {
  it('warns once when it is written into a string', async () => {
    const { themeModeCallback } = await import('../utils/theme')
    const pair = themeModeCallback('black', 'white')
    expect(`1px solid ${pair}`).toContain('1px solid')
    expect(`2px solid ${themeModeCallback('red', 'blue')}`).toContain('2px solid')
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatch(/^\[Pyreon\] mode\(light, dark\) is inside a string.*mode\('1px solid black'/)
  })

  it('warns when something calls it with props, and is quiet with a mode', async () => {
    const { themeModeCallback } = await import('../utils/theme')
    const pair = themeModeCallback('black', 'white')
    expect([pair('light'), pair('dark')]).toEqual(['black', 'white'])
    expect(messages).toEqual([])
    css`color: ${pair};`.toString()
    expect(messages).toHaveLength(1)
  })

  it('says nothing in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { themeModeCallback } = await import('../utils/theme')
    String(themeModeCallback('black', 'white'))
    expect(messages).toEqual([])
  })
})

describe('mode() with CSS variables', () => {
  const resolve = async (light: unknown, dark: unknown) => {
    // Fresh modules: `init` has to be the one that the fresh theme.ts reads.
    const { init } = await import('@pyreon/ui-core')
    init({ cssVariables: true })
    const { getThemeFromChain } = await import('../utils/theme')

    return getThemeFromChain([(_theme, mode) => ({ value: mode(light, dark) })], {}).value
  }

  it('warns for a map, a list and a template, which one variable cannot hold', async () => {
    for (const [light, dark] of [
      [{ xs: 'red' }, { xs: 'blue' }],
      [['red'], ['blue']],
      [css`color: red;`, css`color: blue;`],
    ]) {
      vi.resetModules()
      messages = []
      await resolve(light, dark)
      expect(messages).toHaveLength(1)
      expect(messages[0]).toContain('Call mode() for each value inside')
    }
  })

  it('is quiet for two single values', async () => {
    expect(await resolve('red', 'blue')).toMatch(/^var\(--px-m-/)
    expect(messages).toEqual([])
  })
})

describe('<Provider mode> with CSS variables', () => {
  it('warns once, and is quiet without a mode or without variables', async () => {
    const { init } = await import('@pyreon/ui-core')
    const { withThemeContext } = await import('@pyreon/test-utils')
    const { default: Provider } = await import('../context/context')
    const render = (props: Parameters<typeof Provider>[0]) => withThemeContext(() => Provider(props), { theme: {} })
    const about = () => messages.filter((message) => message.includes('<Provider mode>'))
    render({ mode: 'dark', children: null })
    init({ cssVariables: true })
    render({ theme: { accent: 'red' }, children: null })
    expect(about()).toEqual([])
    render({ mode: 'dark', children: null })
    render({ inversed: true, children: null })
    expect(about()).toHaveLength(1)
    expect(about()[0]).toContain('<PyreonUI mode="dark">')
  })
})
