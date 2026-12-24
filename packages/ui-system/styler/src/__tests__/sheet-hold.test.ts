/**
 * `sheet.hold` — a class for CSS whose variants depend on the visitors, such as
 * the variables of a nested theme. Its rule ends with the last user in the
 * browser, and with the request on the server (#5456).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { StyleSheet, type StyleSheetOptions } from '../sheet'

const DAY = 'display: contents; --px-color: red;'
const NIGHT = 'display: contents; --px-color: blue;'

const clear = () => {
  for (const el of document.querySelectorAll('[data-pyreon-styler], .user')) el.remove()
}

beforeEach(clear)
afterEach(clear)

/** The rules of the page that `hold` wrote or took over. */
const held = () =>
  [...document.querySelector<HTMLStyleElement>('[data-pyreon-styler]')!.sheet!.cssRules]
    .map((rule) => rule.cssText)
    .filter((text) => text.includes('--px-color'))

const element = (className: string) => {
  const el = document.body.appendChild(document.createElement('div'))
  el.className = `user ${className}`

  return el
}

const microtask = () => Promise.resolve()

describe('StyleSheet.hold — in the browser', () => {
  it('equal CSS has one class and one rule, which goes with its last user', async () => {
    const s = new StyleSheet()
    const [one, two, other] = [s.hold(DAY), s.hold(DAY), s.hold(NIGHT)]
    expect(one.className).toMatch(/^pyr-\w+$/)
    expect(two.className).toBe(one.className)
    expect(other.className).not.toBe(one.className)
    expect(held()).toHaveLength(2)
    one.release()
    one.release()
    await microtask()
    expect(held(), 'the second one still holds it').toHaveLength(2)
    two.release()
    await microtask()
    expect(held()).toHaveLength(1)
    expect(held()[0]).toContain('blue')
    expect(s.cacheSize).toBe(1)
    // The rule comes back for the next user.
    expect(s.hold(DAY).className).toBe(one.className)
    expect(held()).toHaveLength(2)
  })

  it('all of its rules go, also the ones in a condition', async () => {
    const s = new StyleSheet()
    const { release } = s.hold(`${DAY} @media (min-width: 1px) { --px-color: green; }`)
    expect(held()).toHaveLength(2)
    release()
    await microtask()
    expect(held()).toEqual([])
  })

  it('a class that is taken again at once keeps its rule', async () => {
    const s = new StyleSheet()
    s.hold(DAY).release()
    const again = s.hold(DAY)
    await microtask()
    expect(held()).toHaveLength(1)
    again.release()
    await microtask()
    expect(held()).toEqual([])
  })

  it('an element that is still there keeps the rule, which then counts for the limit', async () => {
    const s = new StyleSheet({ maxCacheSize: 10 })
    const { className, release } = s.hold(DAY)
    const leaving = element(className)
    release()
    await microtask()
    expect(held()).toHaveLength(1)
    leaving.remove()
    for (let i = 0; i < 11; i++) s.hold(`--other: ${i};`)
    await microtask()
    expect(held()).toEqual([])
  })

  it('the limit does not take a rule that is held', async () => {
    const s = new StyleSheet({ maxCacheSize: 10 })
    s.hold(DAY)
    for (let i = 0; i < 50; i++) s.insert(`--other: ${i};`)
    await microtask()
    expect(held()).toHaveLength(1)
  })

  it('a rule of a component with the same CSS stays', async () => {
    const s = new StyleSheet()
    const component = s.insert(DAY)
    const { className, release } = s.hold(DAY)
    expect(className).not.toBe(component)
    release()
    await microtask()
    expect(held()).toHaveLength(1)
    expect(held()[0]).toContain(`.${component}`)
    // No cache above the sheet has the class, so none has to look its own up.
    expect(s.isLive('pyr-unknown')).toBe(true)
  })

  it('takes over the rule of the server and removes it with the last user', async () => {
    const server = serverSheet()
    const { className } = server.hold(DAY)
    server.insert('color: red;')
    document.head.insertAdjacentHTML('beforeend', server.getStyleTag())
    const s = new StyleSheet()
    const { className: own, release } = s.hold(DAY)
    expect(own).toBe(className)
    expect(held()).toHaveLength(1)
    release()
    await microtask()
    expect(held()).toEqual([])
    expect(s.ruleCountForTest()).toBeGreaterThan(0)
  })

  it('clearAll() keeps the rules of the wrappers on the page, and they still end with them', async () => {
    const s = new StyleSheet()
    const { className, release } = s.hold(`${DAY} @media (min-width: 1px) { --px-color: green; }`)
    const el = element(className)
    s.insert('color: red;')
    s.clearAll()
    expect(held()).toHaveLength(2)
    expect(s.hold(`${DAY} @media (min-width: 1px) { --px-color: green; }`).className).toBe(className)
    expect(held(), 'known, so not written twice').toHaveLength(2)
    s.clearAll()
    el.remove()
    release()
    await microtask()
    expect(held()).toEqual([])
  })
})

const serverSheet = (options?: StyleSheetOptions): StyleSheet => {
  const s = new StyleSheet(options)
  ;(s as unknown as { isSSR: boolean }).isSSR = true
  clear()

  return s
}

describe('StyleSheet.hold — on the server', () => {
  const requests = globalThis as { __PYREON_STYLER_REQUEST_STATE__?: (() => object) | undefined }

  /** Runs `render` as a request of its own. */
  const request = <T,>(render: () => T): T => {
    const bag = {}
    requests.__PYREON_STYLER_REQUEST_STATE__ = () => bag
    try {
      return render()
    } finally {
      requests.__PYREON_STYLER_REQUEST_STATE__ = undefined
    }
  }

  it('the rule ends with its request, and each request that uses it has it', () => {
    const s = serverSheet()
    const component = s.insert('color: red;', undefined, false)
    const page = (css: string) =>
      request(() => {
        s.markUsed(component)
        const { className, release } = s.hold(css)
        s.hold(css)
        release()

        return [className, s.getStyleTag()] as const
      })
    const [day, first] = page(DAY)
    const [night, second] = page(NIGHT)
    const [, third] = page(DAY)
    expect(first.split(`.${day}{`)).toHaveLength(2)
    expect(first).toContain(component)
    expect(second).toContain(`.${night}{`)
    expect(second).not.toContain(day)
    expect(third).toBe(first)
    // What stays in the process is the rule of the component.
    expect(s.cacheSize).toBe(1)
    expect((s as unknown as { ssrRules: Map<string, string[]> }).ssrRules.size).toBe(1)
  })

  it('a stream sends the rule once', () => {
    const s = serverSheet()
    request(() => {
      const { className } = s.hold(DAY)
      expect(s.flushSSRPending()).toContain(`.${className}{`)
      s.hold(DAY)
      expect(s.flushSSRPending()).toBe('')
      s.hold(NIGHT)
      expect(s.flushSSRPending()).toContain('blue')
    })
  })

  it('without a request the rule is in the styles until reset()', () => {
    const s = serverSheet()
    const { className } = s.hold(DAY)
    expect(s.getStyleTag()).toContain(`.${className}{`)
    s.reset()
    expect(s.getStyleTag()).not.toContain(className)
  })
})
