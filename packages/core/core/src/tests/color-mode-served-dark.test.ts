// A page that the server rendered dark, on a light system: the tag in its head
// says so. A module of its own, because a document has one such tag for its
// whole life. See `color-mode-hydration.test.ts`.
const asked: string[] = []
const g = globalThis as Record<string, unknown>
g.window = { matchMedia: () => ({ matches: false, addEventListener: () => {} }) }

g.document = {
  documentElement: {},
  querySelector: (selector: string) => {
    asked.push(selector)

    return {}
  },
}

g.getComputedStyle = () => ({ colorScheme: '' })

g.MutationObserver = class {
  observe(): void {}
}

const { effect } = await import('@pyreon/reactivity')
const { _setSuspenseHydrating } = await import('../suspense')
const { systemColorMode } = await import('../color-mode')

test('hydration starts with the mode in the tag of the page', async () => {
  const shown: string[] = []
  effect(() => void systemColorMode()())
  expect(asked).toEqual([])
  _setSuspenseHydrating(true)
  effect(() => void shown.push(systemColorMode()()))
  _setSuspenseHydrating(false)
  expect(shown).toEqual(['dark'])
  await Promise.resolve()
  expect(shown).toEqual(['dark', 'light'])
  expect(asked).toEqual(['meta[name="pyreon-color-mode"]'])
})
