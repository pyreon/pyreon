/**
 * Under a theme without breakpoints a value per breakpoint is read with the
 * default set of `@pyreon/unistyle`, as `makeItResponsive` reads it later: the
 * layers merge from the first breakpoint of the later one up, and a param is
 * mapped once for each breakpoint.
 */
import { ThemeCapture, getComputedTheme, initTestConfig } from '@pyreon/test-utils'
import '@pyreon/unistyle'
import rocketstyle from '../init'

let cleanup: () => void

beforeAll(() => {
  cleanup = initTestConfig()
})

afterAll(() => cleanup())

const makeGrid = (): any =>
  rocketstyle()({ name: 'DefaultsGrid', component: ThemeCapture })
    .theme({ gap: 4, padding: { xs: 2, lg: 8 } })
    .params({
      columns: (n: number) => ({ gridTemplateColumns: `repeat(${n}, 1fr)` }),
      offset: ({ x, y }: { x: number; y: number }) => ({ translate: `${x}px ${y}px` }),
    })
    .multiple({ roomy: { gap: { md: 20 }, padding: { md: 16 } }, wide: { gap: { xxl: 40 } } })

for (const [name, theme] of [
  ['an empty theme', {}],
  ['a theme with an empty set', { breakpoints: {} }],
  ['a theme with other keys', { rootSize: 16, colors: { primary: 'red' } }],
] as [string, Record<string, unknown>][]) {
  describe(name, () => {
    const resolve = (props: Record<string, unknown>) =>
      getComputedTheme(makeGrid(), props, { theme, mode: 'light' })

    it('a value from `md` up keeps the value below it', () => {
      const own = resolve({ multiple: ['roomy'] })
      expect(own.gap).toEqual({ xs: 4, md: 20 })
      expect(own.padding).toEqual({ xs: 2, md: 16 })
      expect(resolve({ multiple: ['wide'] }).gap).toEqual({ xs: 4, xxl: 40 })
    })

    it('a param per breakpoint is mapped for each of them', () => {
      expect(resolve({ columns: { xs: 1, md: 3 } }).gridTemplateColumns).toEqual({
        xs: 'repeat(1, 1fr)',
        md: 'repeat(3, 1fr)',
      })
      expect(resolve({ columns: [1, 2] }).gridTemplateColumns).toEqual({
        xs: 'repeat(1, 1fr)',
        sm: 'repeat(2, 1fr)',
      })
    })

    it('a param that takes an object gets it whole, alone and next to one per breakpoint', () => {
      const offset = { x: 4, y: 8 }
      expect(resolve({ offset }).translate).toBe('4px 8px')
      const both = resolve({ offset, columns: { xs: 1, md: 3 } })
      expect(both.translate).toEqual({ xs: '4px 8px' })
      expect(both.gridTemplateColumns).toEqual({ xs: 'repeat(1, 1fr)', md: 'repeat(3, 1fr)' })
    })
  })
}

it('the breakpoints of the theme stay the only ones when it has some', () => {
  const Box: any = rocketstyle()({ name: 'OwnBox', component: ThemeCapture })
    .theme({ gap: 4 })
    .multiple({ desk: { gap: { desk: 20 } } })
  const theme = { breakpoints: { phone: 0, desk: 800 } }

  expect(getComputedTheme(Box, { multiple: ['desk'] }, { theme, mode: 'light' }).gap).toEqual({
    phone: 4,
    desk: 20,
  })
})
