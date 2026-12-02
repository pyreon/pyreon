/**
 * A collection name is any string, including `__proto__`, `constructor` and
 * `toString`. In an object literal `"__proto__": {…}` SETS THE PROTOTYPE
 * instead of defining a key, and a plain `registry[name]` lookup reaches
 * `Object.prototype` for an undeclared `constructor` / `toString`. The
 * generated registry defines every declared name as an own key, and the
 * runtime reads own keys only, so every name behaves like any other and an
 * undeclared one gets the normal "not defined" error.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { _resetRegistryForTesting, _setRegistry, getCollection, getEntries, getEntry, isEntryPublished } from '../runtime'
import type { CollectionRegistry } from '../runtime'
import { renderVirtualCollections } from '../virtual-collections'

const schema = {}

/** Evaluate the generated module with the glob and the setter stubbed. */
function evaluateRegistry(names: string[]): CollectionRegistry {
  const out = renderVirtualCollections({
    config: { collections: Object.fromEntries(names.map((n, i) => [n, { type: 'pages' as const, path: `src/c${i}`, schema }])) },
    root: '/abs/proj',
  })
  const code = out
    .replace(/^import .*$/m, '')
    .replace(/import\.meta\.glob\([^)]*\)/g, `({ '/src/c/entry.md': async () => ({ frontmatter: { title: 'x' }, default: null }) })`)
    .replace(/meta: \(\) => import\([^)]*\),/g, '')
    .replace('export {}', '')
  let captured: CollectionRegistry | null = null
  new Function('_setRegistry', code)((r: CollectionRegistry) => {
    captured = r
  })

  return captured!
}

afterEach(() => _resetRegistryForTesting())

describe('collection names that are Object.prototype members', () => {
  it('the generated registry defines __proto__ as an own key and keeps the prototype', () => {
    const registry = evaluateRegistry(['__proto__', 'constructor', 'docs'])
    expect(Object.keys(registry)).toEqual(['__proto__', 'constructor', 'docs'])
    expect(Object.getPrototypeOf(registry)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(registry, '__proto__')?.value).toMatchObject({ name: '__proto__' })
  })

  it('keeps the plain literal key for every other name', () => {
    const out = renderVirtualCollections({ config: { collections: { docs: { type: 'pages', schema } } }, root: '/abs/proj' })
    expect(out).toContain('  "docs": {\n')
    const proto = renderVirtualCollections({
      config: { collections: JSON.parse('{"__proto__":{"type":"pages","schema":{}}}') },
      root: '/abs/proj',
    })
    expect(proto).toContain('  ["__proto__"]: {\n')
  })

  it('getCollection / getEntry / getEntries read own keys only', async () => {
    _setRegistry(evaluateRegistry(['__proto__', 'docs']))
    expect(await getCollection('__proto__')).toHaveLength(1)
    for (const name of ['constructor', 'toString', 'hasOwnProperty']) {
      await expect(getCollection(name)).rejects.toThrow(`Collection "${name}" is not defined`)
      expect(await getEntry(name, 'x')).toBeUndefined()
      expect(await getEntries(name, ['x'])).toEqual([])
      expect(isEntryPublished(name, {})).toBe(false)
    }
    // A slug that is a prototype member is absent unless declared.
    expect(await getEntry('docs', 'constructor')).toBeUndefined()
    expect(await getEntries('docs', ['toString'])).toEqual([])
  })
})
