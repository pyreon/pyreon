/** `url-state-own-router`: URL cells find the router, and one tick is one navigation. */
import { describe, expect, it } from 'vitest'
import { selectCodemods } from '../codemods'
import { urlStateOwnRouter } from '../codemods/url-state-own-router'

const run = (src: string) => urlStateOwnRouter.transform(src, 'src/app.tsx')
const byHand = (src: string) => urlStateOwnRouter.byHand!(src, 'src/app.tsx')
const lines = (...l: string[]) => `${l.join('\n')}\n`

describe('url-state-own-router', () => {
  it('is registered for 0.60', () => {
    expect(selectCodemods('0.59.0', '0.60.0')).toContain(urlStateOwnRouter)
  })

  it('does not put `batch` into an import of types', () => {
    expect(run(lines(`import type { Signal } from '@pyreon/reactivity'`, `import { batchUrlUpdates } from '@pyreon/url-state'`, `batchUrlUpdates(f)`))).toBe(
      lines(`import type { Signal } from '@pyreon/reactivity'`, `import { batch } from '@pyreon/reactivity'`, `batch(f)`),
    )
  })

  it('keeps the line ends of a file', () => {
    expect(run(`import { batchUrlUpdates } from '@pyreon/url-state'\r\nbatchUrlUpdates(f)\r\n`)).toBe(
      `import { batch } from '@pyreon/reactivity'\r\nbatch(f)\r\n`,
    )
  })

  it('removes the call that names the router, and its import', () => {
    expect(
      run(
        lines(
          `import { setUrlRouter, useUrlState } from '@pyreon/url-state'`,
          `export function App() {`,
          `  setUrlRouter(useRouter())`,
          `  const page = useUrlState('page', 1)`,
          `}`,
        ),
      ),
    ).toBe(lines(`import { useUrlState } from '@pyreon/url-state'`, `export function App() {`, `  const page = useUrlState('page', 1)`, `}`))
    expect(run(lines(`import { setUrlRouter } from '@pyreon/url-state'`, `import { router } from './router'`, `setUrlRouter(router)`))).toBe(
      lines(`import { router } from './router'`),
    )
    expect(run(lines(`import { setUrlRouter as connect, toast } from '@pyreon/meta'`, `connect(router); start()`))).toBe(
      lines(`import { toast } from '@pyreon/meta'`, ` start()`),
    )
  })

  it.each([
    ['else', 'if (dev) log()\nelse setUrlRouter(router)\nstart()', 'if (dev) log()\nelse {}\nstart()'],
    ['if', 'if (dev) setUrlRouter(router);\nstart()', 'if (dev) {}\nstart()'],
    ['if with an else', 'if (dev) setUrlRouter(router)\nelse log()', 'if (dev) {}\nelse log()'],
    ['if, on a line of its own', 'if (dev)\n  setUrlRouter(router)\nstart()', 'if (dev)\n  {}\nstart()'],
    ['for', 'for (const router of all) setUrlRouter(router)\nstart()', 'for (const router of all) {}\nstart()'],
    ['while', 'while (next()) setUrlRouter(router)\nstart()', 'while (next()) {}\nstart()'],
    ['do', 'do setUrlRouter(router); while (next())', 'do {} while (next())'],
    ['a label', 'here: setUrlRouter(router)\nstart()', 'here: {}\nstart()'],
    ['a block', 'if (dev) {\n  setUrlRouter(router)\n}\nstart()', 'if (dev) {\n}\nstart()'],
    ['a case', 'switch (a) {\n  case 1:\n    setUrlRouter(router)\n  default:\n    setUrlRouter(null)\n    start()\n}', 'switch (a) {\n  case 1:\n  default:\n    start()\n}'],
    ['a namespace', 'namespace A {\n  setUrlRouter(router)\n  start()\n}', 'namespace A {\n  start()\n}'],
    ['a line that would go on with the next one', 'const a = b\nsetUrlRouter(router);\n[1].map(f)', 'const a = b\n;\n[1].map(f)'],
    ['a semicolon in front of the next line, below a comment', 'c()\nsetUrlRouter(router)\n// note\n;(b)()', 'c()\n// note\n;(b)()'],
    ['the same below a comment', 'c() // done;\nsetUrlRouter(router);\n/* a */ // b\n(b)()', 'c() // done;\n;\n/* a */ // b\n(b)()'],
    ['several in a row', 'const a = b\nsetUrlRouter(router);\nsetUrlRouter(null);\n(b)()', 'const a = b\n;\n(b)()'],
    ['the first line of a block', 'if (dev) {\n  setUrlRouter(router);\n  (b)()\n}', 'if (dev) {\n  (b)()\n}'],
    ['a line that would not', 'const a = b;\nsetUrlRouter(router);\n[1].map(f)', 'const a = b;\n[1].map(f)'],
  ])('removing the call does not change the statement after it: %s', (_, before, after) => {
    expect(run(lines(`import { setUrlRouter } from '@pyreon/url-state'`, before))).toBe(`${after}\n`)
  })

  it.each([
    ['a router the app wrote', `setUrlRouter({ replace: (url) => go(url) })`],
    ['a call that is not a statement', `onMount(() => setUrlRouter(router))`],
    ['the function itself', `connect(setUrlRouter)`],
  ])('leaves %s to the developer', (_, use) => {
    const src = lines(`import { setUrlRouter } from '@pyreon/url-state'`, use)
    expect(run(src)).toBeNull()
    expect(byHand(src)).toEqual([{ line: 2, message: expect.stringContaining('remove this call, `setUrlRouter` is gone') }])
  })

  it('batchUrlUpdates becomes batch', () => {
    expect(run(lines(`import { batchUrlUpdates, useUrlState } from '@pyreon/url-state'`, `batchUrlUpdates(() => { q.set('a'); page.set(2) })`))).toBe(
      lines(`import { batch } from '@pyreon/reactivity'`, `import { useUrlState } from '@pyreon/url-state'`, `batch(() => { q.set('a'); page.set(2) })`),
    )
    // The module is imported already.
    expect(run(lines(`import { signal } from '@pyreon/reactivity'`, `import { batchUrlUpdates } from '@pyreon/url-state'`, `const o = { batchUrlUpdates }`))).toBe(
      lines(`import { signal, batch } from '@pyreon/reactivity'`, `const o = { batchUrlUpdates: batch }`),
    )
    // `batch` is imported already, under its own name.
    expect(run(lines(`import { batch as group } from '@pyreon/reactivity'`, `import { batchUrlUpdates } from '@pyreon/url-state'`, `batchUrlUpdates(f)`))).toBe(
      lines(`import { batch as group } from '@pyreon/reactivity'`, `group(f)`),
    )
    // `batch` is something else here.
    expect(run(lines(`import { batchUrlUpdates } from '@pyreon/url-state'`, `const batch = 20`, `batchUrlUpdates(f)`))).toBe(
      lines(`import { batch as batchUrlUpdates } from '@pyreon/reactivity'`, `const batch = 20`, `batchUrlUpdates(f)`),
    )
  })

  it('does both in one file, and is done after one run', () => {
    const next = run(lines(`import { batchUrlUpdates, setUrlRouter } from '@pyreon/url-state'`, `setUrlRouter(router)`, `batchUrlUpdates(f)`))
    expect(next).toBe(lines(`import { batch } from '@pyreon/reactivity'`, `batch(f)`))
    expect(run(next!)).toBeNull()
  })

  it('points at the types that are gone, and leaves names of other modules alone', () => {
    const src = lines(`import type { UrlNavigateOptions, UrlRouter } from '@pyreon/url-state'`, `const r: UrlRouter = x`, `type O = UrlNavigateOptions`)
    expect(byHand(src).map((n) => n.line)).toEqual([2, 3])
    const other = lines(`import { setUrlRouter } from './url'`, `setUrlRouter({})`)
    expect(run(other)).toBeNull()
    expect(byHand(other)).toEqual([])
  })
})
