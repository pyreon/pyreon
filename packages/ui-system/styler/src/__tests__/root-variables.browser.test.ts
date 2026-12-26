// The variables of the theme are on the page once, in front of every other rule:
// on a page that only the client renders, on one from the server and after
// hydration. So the same global style wins on each of them, also after a change
// of the theme. In Chromium, for the real cascade and the real parser.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSheet, type StyleSheet } from '../sheet'

const STYLES = '[data-pyreon-vars], [data-pyreon-styler]'
const styles = () => [...document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(STYLES)]

const clear = () => {
  for (const el of styles()) el.remove()
}

/** Every rule of the page that sets a variable. */
const blocks = () =>
  styles()
    .flatMap((el) => [...el.sheet!.cssRules])
    .map((rule) => rule.cssText)
    .filter((text) => /--px-[\w-]+:/.test(text))

const variable = (name: string, el: Element = document.documentElement) =>
  getComputedStyle(el).getPropertyValue(`--px-${name}`).trim()

/** `--px-<name>: <value>` for each. */
const theme = (values: Record<string, string>) =>
  `:root {\n${Object.entries(values)
    .map(([name, value]) => `  --px-${name}: ${value};`)
    .join('\n')}\n}`

const BLUE = 'rgb(0, 0, 255)'
const DAY = theme({ color: 'rgb(255, 0, 0)', gap: '1rem', old: '1px' })
const NIGHT = theme({ color: 'rgb(0, 255, 0)', gap: '2rem' })
const BRAND = `:root{--px-color: ${BLUE};}`

/** A global style that changes a variable, and a component that reads it. */
const define = (sheet: StyleSheet) => {
  sheet.insertGlobal(BRAND, true, 1)

  return sheet.insert('color: var(--px-color); padding: var(--px-gap);')
}

const serve = (css: string): void => {
  const server = createSheet()
  ;(server as unknown as { isSSR: boolean }).isSSR = true
  define(server)
  server.setRootVariables(css)
  clear()
  document.head.insertAdjacentHTML('beforeend', server.getStyleTag())
}

let el: HTMLElement

const look = () => {
  const { color, padding } = getComputedStyle(el)

  return { color, padding, old: variable('old') }
}

const day = { color: BLUE, padding: '16px', old: '1px' }
const night = { color: BLUE, padding: '32px', old: '' }

describe('the variables of the theme, in Chromium', () => {
  beforeEach(() => {
    clear()
    el = document.body.appendChild(document.createElement('div'))
  })
  afterEach(() => {
    clear()
    el.remove()
  })

  it('a page that only the client renders', () => {
    const own = createSheet()
    el.className = define(own)
    own.setRootVariables(DAY)
    expect(look()).toEqual(day)
    own.setRootVariables(NIGHT)
    expect(look()).toEqual(night)
    expect(blocks()).toHaveLength(2)
  })

  it('a page from the server, after hydration and after a change of the theme', () => {
    serve(DAY)
    el.className = define(createSheet())
    clear()
    serve(DAY)
    expect(look(), 'server page').toEqual(day)

    const own = createSheet()
    define(own)
    own.setRootVariables(DAY)
    expect(look(), 'after hydration').toEqual(day)
    expect(blocks()).toHaveLength(2)

    own.setRootVariables(NIGHT)
    expect(look(), 'another theme').toEqual(night)
    own.setRootVariables(DAY)
    expect(look(), 'the first theme again').toEqual(day)
    expect(blocks()).toHaveLength(2)
  })

  it('the client starts with another theme than the server', () => {
    serve(DAY)
    const own = createSheet()
    own.setRootVariables(NIGHT)
    el.className = define(own)
    expect(look()).toEqual(night)
    expect(blocks()).toHaveLength(2)
  })

  // A file from another origin: `e2e/ssg-css-files.spec.ts`.
  it('a static page with the variables in a file', async () => {
    serve(DAY)
    const [tag] = styles()
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.setAttribute('data-pyreon-vars', '')
    link.href = URL.createObjectURL(new Blob([tag!.textContent ?? ''], { type: 'text/css' }))
    await new Promise((resolve, reject) => {
      link.onload = resolve
      link.onerror = reject
      tag!.replaceWith(link)
    })
    const own = createSheet()
    el.className = define(own)
    expect(look(), 'before hydration').toEqual(day)
    own.setRootVariables(DAY)
    expect(look(), 'after hydration').toEqual(day)
    own.setRootVariables(NIGHT)
    expect(look(), 'another theme').toEqual(night)
    expect(styles().map(({ localName }) => localName)).toEqual(['link', 'style'])
    expect(blocks()).toHaveLength(2)
  })

  it('a rule of the block that the browser does not know does not cost another rule', () => {
    serve(`::unknown-part{--px-gap: 9rem} ${DAY} [data-theme=dark]{--px-gap: 3rem;}`)
    const component = define(createSheet())
    clear()
    serve(`::unknown-part{--px-gap: 9rem} ${DAY} [data-theme=dark]{--px-gap: 3rem;}`)
    el.className = component
    const own = createSheet()
    own.setRootVariables(NIGHT)
    expect(look()).toEqual(night)
    el.dataset.theme = 'dark'
    expect(look()).toEqual(night)
    expect(blocks()).toHaveLength(2)
  })

  it('a value with the end tag of a style in it does not end the block', () => {
    const quoted = theme({ text: '"</style><b>"', gap: '1rem' })
    serve(quoted)
    // The server writes `<\/style>`. It is the same string, and WebKit says it without the backslash.
    expect([variable('text').replace('\\/', '/'), variable('gap')]).toEqual(['"</style><b>"', '1rem'])
    createSheet().setRootVariables(quoted)
    expect([variable('text'), variable('gap')]).toEqual(['"</style><b>"', '1rem'])
  })
})
