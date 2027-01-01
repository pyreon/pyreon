/**
 * A page whose policy refuses the `<style>` of a script (`style-src` without a nonce and without `'unsafe-inline'`): the
 * styler writes into a sheet without an element. Each page is a frame with a policy of its own. `blob:` in the policy
 * stands for the files of a static page. Chromium here, WebKit and Firefox through `test:browser:engines`.
 */
import { afterEach, expect, it, vi } from 'vitest'

type Styler = typeof import('../index')
type Page = Window & typeof globalThis & { styler: Styler; refused: number }

const STRICT = "style-src 'self' blob:"
const LAYERS = '@layer elements, rocketstyle, instance;'
const DAY = ':root{--color:rgb(255, 0, 0);--gap:1px;--old:1px}'
const NIGHT = ':root{--color:rgb(0, 255, 0);--gap:2px}'
/** A global style of the app: it sets a variable of the theme. */
const BRAND = ':root{--color:rgb(0, 0, 255)}'

const file = (css: string): string => URL.createObjectURL(new Blob([css], { type: 'text/css' }))
const link = (css: string, marker = ''): string => `<link rel="stylesheet" ${marker} href="${file(css)}">`
/** What a static page with its CSS in files has in the head (`ssg.cssMode: 'asset'`), and a stylesheet of the page behind it. */

const FILES = [
  link(DAY, 'data-pyreon-vars'),
  link(`${LAYERS}${BRAND}@layer rocketstyle{.served{color:rgb(1, 1, 1)}}`, 'data-pyreon-styler'),
  '<meta name="pyreon-styler" content="rules">',
  link('.page{color:rgb(9, 9, 9)}'),
].join('')

const open = async (policy: string, head = ''): Promise<Page> => {
  const frame = document.createElement('iframe')
  frame.srcdoc = `<!doctype html><html><head>
    <meta http-equiv="Content-Security-Policy" content="${policy}">
    <script>refused = 0; document.addEventListener('securitypolicyviolation', () => refused++)</script>
    ${head}
    <script type="module">import * as styler from '${new URL('../index.ts', import.meta.url).href}'; window.styler = styler</script>
    </head><body></body></html>`
  document.body.append(frame)
  const page = frame.contentWindow as Page
  await vi.waitFor(() => expect(page.styler).toBeDefined(), { timeout: 20_000 })

  return page
}

/** The style that an element with these classes has. */
const styleOf = (page: Page, ...classes: string[]): CSSStyleDeclaration => {
  const el = page.document.createElement('p')
  el.className = classes.join(' ')
  page.document.body.append(el)

  return page.getComputedStyle(el)
}

const variables = (page: Page): string[] => {
  const root = page.getComputedStyle(page.document.documentElement)

  return ['--color', '--gap', '--old'].map((name) => root.getPropertyValue(name).trim())
}

const adopted = (page: Page): number => page.document.adoptedStyleSheets.length

/** Firefox reports the element that it refuses a moment later. */
const refusedOnce = (page: Page) => vi.waitFor(() => expect(page.refused).toBe(1))

afterEach(() => {
  for (const frame of document.querySelectorAll('iframe')) frame.remove()
})

it('a page that only the browser renders has its styles, and the browser refuses one element', async () => {
  const page = await open(STRICT)
  const { createSheet, sheet } = page.styler
  expect(page.document.querySelector('style')!.sheet).toBeNull()
  sheet.insertKeyframes('pyr-kf-turn', 'to{rotate:1turn}')
  sheet.insertGlobal('p{margin:7px}')
  const own = sheet.insert('color: rgb(1, 2, 3); animation: pyr-kf-turn 1s; &:hover{color:red}')
  const { animationName, color, marginTop } = styleOf(page, own)
  expect({ animationName, color, marginTop }).toEqual({ animationName: 'pyr-kf-turn', color: 'rgb(1, 2, 3)', marginTop: '7px' })
  sheet.setRootVariables(DAY)
  expect(variables(page)).toEqual(['rgb(255, 0, 0)', '1px', '1px'])
  // Another sheet asks for no element either, and has a sheet of its own.
  expect(styleOf(page, createSheet().insert('color: rgb(4, 5, 6)')).color).toBe('rgb(4, 5, 6)')
  await refusedOnce(page)
  // The rules, the variables, and the rules of the other sheet.
  expect(adopted(page)).toBe(3)
})

it('the order of the layers is the one of a page with an element', async () => {
  const page = await open(STRICT)
  const { sheet } = page.styler
  const theme = sheet.insert('color: rgb(1, 1, 1)', 'rocketstyle')
  const base = sheet.insert('color: rgb(2, 2, 2)', 'elements')
  expect(styleOf(page, theme, base).color).toBe('rgb(1, 1, 1)')
  // A rule without a layer comes after the sheets of the page, and wins at equal specificity.
  const late = await open(STRICT, link('.pyr-late.pyr-late{color:rgb(3, 3, 3)}p{color:rgb(4, 4, 4)}'))
  const own = late.styler.sheet.insert('color: rgb(5, 5, 5)')
  expect(styleOf(late, own).color).toBe('rgb(5, 5, 5)')
  expect(styleOf(late, own, 'pyr-late').color).toBe('rgb(3, 3, 3)')
})

it('a component that is not in the files of a static page has its style', async () => {
  const page = await open(STRICT, FILES)
  const { sheet } = page.styler
  const late = sheet.insert('color: rgb(2, 2, 2); margin: 3px', 'elements')
  const { color, marginTop } = styleOf(page, 'served', late)
  // The file named the layers first, so its rule wins over the one that came later.
  expect({ color, marginTop }).toEqual({ color: 'rgb(1, 1, 1)', marginTop: '3px' })
  // The variables are in the file, which a script may change.
  expect(variables(page)).toEqual(['rgb(0, 0, 255)', '1px', '1px'])
  sheet.setRootVariables(NIGHT)
  expect(variables(page)).toEqual(['rgb(0, 0, 255)', '2px', ''])
  await refusedOnce(page)
  // The rules go into the file, so a stylesheet of the page still comes after them.
  expect(styleOf(page, sheet.insert('color: rgb(5, 5, 5)'), 'page').color).toBe('rgb(9, 9, 9)')
  expect(adopted(page)).toBe(0)
})

it('the files of another origin cannot be changed, so the rules come after them', async () => {
  const page = await open(STRICT, FILES)
  // What the browser says about such a file.
  Object.defineProperty(page.document.querySelector<HTMLLinkElement>('link[data-pyreon-styler]')!.sheet!, 'cssRules', {
    get: () => {
      throw new page.DOMException('another origin', 'SecurityError')
    },
  })
  const sheet = page.styler.createSheet()
  expect(styleOf(page, sheet.insert('color: rgb(5, 5, 5)'), 'page').color).toBe('rgb(5, 5, 5)')
  expect(adopted(page)).toBe(1)
})

it('takes the place of variables that it cannot change, and a global style still wins', async () => {
  const lost = file(DAY)
  URL.revokeObjectURL(lost)
  const page = await open(STRICT, `<link rel="stylesheet" data-pyreon-vars href="${lost}">${link(BRAND, 'data-pyreon-styler')}`)
  const { sheet } = page.styler
  sheet.setRootVariables(DAY)
  expect(page.document.querySelector('[data-pyreon-vars]')).toBeNull()
  expect(variables(page)).toEqual(['rgb(0, 0, 255)', '1px', '1px'])
  sheet.setRootVariables(NIGHT)
  expect(variables(page)).toEqual(['rgb(0, 0, 255)', '2px', ''])
  sheet.setRootVariables('')
  expect(variables(page)).toEqual(['rgb(0, 0, 255)', '', ''])
  await refusedOnce(page)
})

it('takes its rules out again', async () => {
  const page = await open(STRICT)
  const { sheet } = page.styler
  const own = sheet.insert('color: rgb(1, 2, 3)')
  sheet.clearAll()
  expect(styleOf(page, own).color).toBe('rgb(0, 0, 0)')
  expect(styleOf(page, sheet.insert('color: rgb(1, 2, 3)')).color).toBe('rgb(1, 2, 3)')
})

it.each([
  ['allows inline styles', "style-src 'self' 'unsafe-inline'"],
  ['has the hash of an empty text', "style-src 'self' 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='"],
])('writes into its element when the policy %s', async (_, policy) => {
  const page = await open(policy)
  const { sheet } = page.styler
  sheet.setRootVariables(DAY)
  expect(styleOf(page, sheet.insert('color: var(--color)')).color).toBe('rgb(255, 0, 0)')
  expect([...page.document.querySelectorAll('style')].map((el) => el.sheet!.cssRules.length > 0)).toEqual([true, true])
  expect(adopted(page)).toBe(0)
  expect(page.refused).toBe(0)
})
