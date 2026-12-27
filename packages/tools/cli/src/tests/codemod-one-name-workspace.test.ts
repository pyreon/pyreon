/**
 * One run over several packages. A question that no type answers ("could the `null` that is `undefined` now get here?") is asked
 * among packages that can be in one running program, and not in the whole workspace.
 */
import { describe, expect, it } from 'vitest'
import { migrateProject } from './one-name-project'

const COMPARES = 'export const isNone = (error: Error | null): boolean => error === null\n'
const from = (path: string): string => `../../../${path}/src/a`

/** The packages by folder, each with one file. */
function listedIn(packages: Readonly<Record<string, string>>, name: (folder: string) => string = (folder) => folder): string[] {
  const files = Object.entries(packages).flatMap(([folder, source]) => [
    [`${folder}/package.json`, JSON.stringify({ name: name(folder) })],
    [`${folder}/src/a.ts`, source],
  ])
  const { byHand } = migrateProject({ 'package.json': '{ "name": "root" }', ...(Object.fromEntries(files) as Record<string, string>) })

  return byHand.map((place) => place.split('/src/')[0]!)
}

const DATA = `import { useQuery } from '@pyreon/query'
const q = useQuery(() => ({ queryKey: ['a'], queryFn: async () => 1 }))
export const failed = () => q.error()
`

describe('one-name-per-concept: a value that can travel, in a workspace', () => {
  it('a comparison is listed in every package that some package brings together with the one that reads', () => {
    expect(
      listedIn({
        'packages/data': DATA,
        // Neither of them imports `data`; the app has all of them, `text` over `forms`.
        'packages/forms': `export { isNone } from '${from('packages/text')}'\n${COMPARES.replace('isNone', 'isEmpty')}`,
        'packages/text': COMPARES,
        'apps/web': `import '${from('packages/data')}'\nexport { isEmpty } from '${from('packages/forms')}'\nexport { failed } from '${from('packages/data')}'\n${COMPARES}`,
        // It shares `text` with the app, but no program has both.
        'services/api': `export { isNone as same } from '${from('packages/text')}'\n${COMPARES}`,
        'packages/alone': COMPARES,
      }),
    ).toEqual(['apps/web', 'packages/forms', 'packages/text'])
  })

  it('a package whose types are not built yet is known by its name', () => {
    const name = (folder: string): string => (folder === 'packages/text' ? 'text' : `@acme/${folder.split('/')[1]}`)
    expect(
      listedIn(
        {
          'packages/data': DATA,
          'packages/ui': COMPARES,
          'packages/text': COMPARES,
          'packages/alone': COMPARES,
          'apps/web': `import '@acme/data'\nexport { isNone } from '@acme/ui/is-none'\nexport { isNone as same } from 'text/is-none'\n`,
        },
        name,
      ),
      // The app has a line of its own for each import that is not found.
    ).toEqual(['apps/web', 'apps/web', 'apps/web', 'packages/text', 'packages/ui'])
  })

  it('packages that import each other in a circle', () => {
    expect(
      listedIn({
        'packages/a': `${DATA}export { isNone } from '${from('packages/b')}'\n`,
        'packages/b': `${COMPARES}export type { failed } from '${from('packages/a')}'\n`,
      }),
    ).toEqual(['packages/b'])
  })

  it('a package without a name belongs to the one above', () => {
    expect(listedIn({ 'packages/data': DATA, 'packages/alone': COMPARES }, () => '')).toEqual(['packages/alone'])
  })

  it('a name of two words on a value without a type, and a type of the app with an old name', () => {
    const uses = 'export const isBusy = (form: any): boolean => form.isSubmitting()\nexport interface Row { isSubmitting?: () => boolean }\n'
    const web = `import { useForm } from '@pyreon/form'
export { isBusy } from '${from('packages/ui')}'
export const form = useForm({ initialValues: { a: 1 }, onSubmit: () => {} })
export const busy = form.isSubmitting()
`
    expect(listedIn({ 'apps/web': web, 'packages/ui': uses, 'services/api': uses })).toEqual(['packages/ui', 'packages/ui'])
  })
})
