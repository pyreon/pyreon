// A browser without `matchMedia`. Core runs in Node, so its globals are stubbed
// BEFORE the first import.
const g = globalThis as Record<string, unknown>
g.window = {}
g.document = { documentElement: {}, querySelector: () => null }

const { _osColorMode } = await import('../internal')
const { systemColorMode } = await import('../color-mode')

test('a browser that cannot tell the mode of the system: light', () => {
  expect([_osColorMode(), systemColorMode()()]).toEqual(['light', 'light'])
})
