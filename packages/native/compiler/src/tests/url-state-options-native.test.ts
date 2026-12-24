/**
 * `useUrlState(key, default, options)` on iOS / Android (#4364). The native
 * bindings implement one behaviour (immediate, replacing writes; the comma
 * list format; the codec inferred from the default), and the options that ask
 * for something else were dropped with NO warning, so a `deserialize` that
 * upper-cases the value read differently on the web and natively. Each such
 * option is now reported by name; options that match native behaviour are
 * not, and the binding still lowers.
 *
 * Bisect-verified: without `reportIgnoredOptions` the "reported" specs see an
 * empty warning list; without its `debounce` arm, the old key is silently
 * skipped and the `debounce` spec sees no warning.
 */
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const src = (call: string) => `import { useUrlState } from '@pyreon/url-state'
export function App() {
  const q = ${call}
  return <Text>{q()}</Text>
}`
const warnings = (call: string, target: 'swift' | 'kotlin') =>
  transform(src(call), { target }).warnings.filter((w) => String(w).includes('useUrlState'))

describe('useUrlState options on native', () => {
  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: the issue's options are reported by name, and the binding still lowers`, () => {
      const call = `useUrlState('q', 'all', { debounceMs: 300, clearOnDefault: false, deserialize: (r: string) => r.toUpperCase() })`
      const out = transform(src(call), { target })
      const w = out.warnings.filter((x) => String(x).includes('useUrlState')).join('\n')
      expect(w).toContain('`debounceMs`')
      expect(w).toContain('`deserialize`')
      expect(w).not.toContain('clearOnDefault')
      expect(out.code).toContain('"q"')
      expect(out.code).toMatch(/PyreonUrlState\(/)
    })

    it(`${target}: replace: false, arrayFormat: 'repeat', serialize, resets and onChange are reported`, () => {
      const w = warnings(
        `useUrlState('q', 'a', { replace: false, arrayFormat: 'repeat', serialize: (v: string) => v, resets: 'page', onChange: () => {} })`,
        target,
      ).join('\n')
      for (const name of ['replace', 'arrayFormat', 'serialize', 'resets', 'onChange']) expect(w).toContain(`\`${name}\``)
    })

    it(`${target}: options that match native behaviour are not reported`, () => {
      expect(
        warnings(`useUrlState('q', 'a', { replace: true, debounceMs: 0, arrayFormat: 'comma', clearOnDefault: true })`, target),
      ).toEqual([])
      expect(warnings(`useUrlState('q', 'a')`, target)).toEqual([])
    })

    it(`${target}: the removed \`debounce\` key is reported by name, pointing at \`debounceMs\``, () => {
      const w = warnings(`useUrlState('q', 'a', { debounce: 300 })`, target).join('\n')
      expect(w).toContain('`debounce` is not an option any more')
      expect(w).toContain('Rename it to `debounceMs`')
    })

    it(`${target}: \`reset()\` and \`remove()\` clear the parameter, \`update()\` is reported by name`, () => {
      const app = (call: string) =>
        transform(
          `import { useUrlState } from '@pyreon/url-state'
export function App() {
  const page = useUrlState('page', 1)
  return <Button onPress={() => ${call}}>{page()}</Button>
}`,
          { target },
        )
      for (const call of ['page.reset()', 'page.remove()']) {
        const out = app(call)
        expect(out.code).toContain('page.clear()')
        expect(out.code).not.toContain(call)
        expect(out.warnings).toEqual([])
      }
      expect(app('page.update((n) => n + 1)').warnings.join()).toContain('`page.set(page() + 1)`')
    })

    it(`${target}: the forms that make several cells stop the compile, with the call to write instead`, () => {
      for (const call of ['useUrlState(search)', "useUrlState({ q: '', page: 1 })"]) {
        expect(() => warnings(call, target)).toThrow("give each parameter its own call, `const page = useUrlState('page', 1)`")
      }
    })

    it(`${target}: options that are not an inline object are reported`, () => {
      expect(warnings(`useUrlState('q', 'a', someOptions)`, target).join('\n')).toContain('not an inline object')
    })
  }
})
