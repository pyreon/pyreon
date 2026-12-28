/** What a page is made of, when only the server runs it: which imports of a route file count. */
import { describe, expect, it } from 'vitest'
import { ROUTE_EXPORT_NAMES } from '../route-exports'
import { ShownModules } from '../shown-modules'

const PAGE = '/app/src/routes/page.tsx'
const LIB = '/app/src/lib.ts'

/** The files in `src/files` that `modules` show, with `PAGE` as the only route file. */
async function shownFiles(modules: Record<string, string>): Promise<string[]> {
  const shown = new ShownModules(new Set([PAGE]))
  const idOf = (specifier: string): string => specifier.replace(/^(?:\.\.?|~)\//, '/app/src/')
  for (const [id, code] of Object.entries(modules)) await shown.read(code, id, async (specifier) => ({ id: idOf(specifier) }))
  const found = shown.all((id) => {
    const code = modules[id]
    if (code === undefined) return null
    const globs = [...code.matchAll(/glob\('([^']*)'/g)].map((m) => idOf(m[1]!))

    return {
      importedIds: [...[...code.matchAll(/from '([^']*)'/g)].map((m) => idOf(m[1]!)), ...globs],
      dynamicallyImportedIds: [...code.matchAll(/import\('([^']*)'\)/g)].map((m) => idOf(m[1]!)),
    }
  })

  return [...found].flatMap((id) => /\/files\/(.*)$/.exec(id)?.[1] ?? []).sort()
}

const VALUES: Partial<Record<(typeof ROUTE_EXPORT_NAMES)[number], string>> = {
  action: 'defineAction(() => used)',
  middleware: '[() => used]',
  search: '{ parse: () => used }',
}

describe('a page shows', () => {
  it.each(ROUTE_EXPORT_NAMES.map((name) => [name, ['error', 'loader', 'meta'].includes(name)] as const))(
    'what its component uses; the files of `%s`: %s',
    async (name, isShown) => {
      const code = `import { defineAction } from '@pyreon/zero/actions'
import own from '../files/own.svg'
import used from '../files/used.svg'
export const ${name} = ${VALUES[name] ?? '() => used'}
export default () => <img src={own} />`
      expect(await shownFiles({ [PAGE]: code })).toEqual(isShown ? ['own.svg', 'used.svg'] : ['own.svg'])
    },
  )

  it('what a layout, a helper and a part that loads on demand use', async () => {
    const code = `import a from '../files/a.svg'
import b from '../files/b.svg'
const helper = () => a
const Part = lazy(() => import('../files/part.tsx'))
export const guard = () => helper()
export function layout() { return <img src={helper()} alt={b}><Part /></img> }`
    expect(await shownFiles({ [PAGE]: code })).toEqual(['a.svg', 'b.svg', 'part.tsx'])
  })

  it('a file that its component names in another way than its guard', async () => {
    const code = `import a from '../files/a.svg'
import again from '~/files/a.svg'
export const guard = () => a
export default () => <img src={again} />`
    expect(await shownFiles({ [PAGE]: code })).toEqual(['a.svg'])
  })

  it('nothing of a guard or a middleware from another file, and nothing of the handler of an action there', async () => {
    const page = `export { guard, middleware } from '../files/server.ts'
import { save } from '../lib.ts'
export default () => <Form action={save} />`
    const lib = `import { defineAction } from '@pyreon/zero/actions'
import logo from '../files/logo.svg'
import icon from '../files/icon.svg'
export const save = defineAction(() => logo)
export const sign = icon`
    expect(await shownFiles({ [PAGE]: page, [LIB]: lib })).toEqual(['icon.svg'])
  })

  it('the files of an `import.meta.glob` in its component, and not those in its guard', async () => {
    const own = `import a from '../files/a.svg'\nexport const guard = () => a\n`
    expect(await shownFiles({ [PAGE]: `${own}const all = import.meta.glob('../files/b.svg')\nexport default () => <Gallery all={all} />` })).toEqual(['b.svg'])
    expect(await shownFiles({ [PAGE]: `export const guard = () => import.meta.glob('../files/b.svg')\nexport default () => <p />` })).toEqual([])
  })
})
