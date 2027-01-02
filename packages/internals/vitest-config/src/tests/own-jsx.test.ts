import { basename, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { packagesWithOwnJsx, readCompiler } from '../../../../../scripts/own-jsx.mjs'
import { sharedConfig } from '../internals.ts'
import { ownJsxInTests } from '../own-jsx.ts'

const REPO = resolve(import.meta.dirname, '../../../../..')
const listed = packagesWithOwnJsx(REPO)
const source = "export const Row = (props) => <div class={props.class ?? 'row'} />\n"

const plugin = ownJsxInTests(REPO) as unknown as {
  name: string
  transform: { filter: { id: RegExp }; handler: (code: string, id: string) => Promise<{ code: string } | null> }
}

it('compiles the source of a package on the list as its build does, with the jsx() calls', async () => {
  const { code } = (await plugin.transform.handler(source, `${listed[0]}/src/row.tsx`))!
  expect(code).toMatch(/jsx\("div", \{ class: \(\) => props\.class \?\? "row" \}\)/)
  expect(code).toContain('@pyreon/core/jsx-runtime')
})

it('leaves tests, other packages and other files alone', async () => {
  const others = [`${listed[0]}/src/tests/row.tsx`, `${listed[0]}/src/row.test.tsx`, `${REPO}/packages/none/src/row.tsx`]
  expect(await Promise.all(others.map((id) => plugin.transform.handler(source, id)))).toEqual([null, null, null])
  expect(plugin.transform.filter.id.test(`${listed[0]}/src/row.ts`)).toBe(false)
})

it('is in every config, under a name with the compiler and the list: Vitest finds a cached file by the names of the plugins', () => {
  expect(plugin.name).toBe(`pyreon:own-jsx@${readCompiler().version}:${listed.map((folder) => basename(folder)).join()}`)
  expect((sharedConfig.plugins as { name: string }[]).map(({ name }) => name)).toEqual([plugin.name])
})
