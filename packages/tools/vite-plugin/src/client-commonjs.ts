/**
 * CommonJS that our packages bring into the browser.
 *
 * A dev server sends each file on its own, so Vite first turns CommonJS into a module. It does that for what the app
 * imports, and leaves it out behind a package in `node_modules` that is kept as it is (`optimizeDeps.exclude`), as every
 * `@pyreon/*` package is. The browser then gets the CommonJS file and the page stays empty: "does not provide an export
 * named 'bind'". A build converts everything, and in this repository the packages are source, so only a dev server of an
 * installed app shows it.
 *
 * Vite's way out is to name each one in `optimizeDeps.include`. `tests/client-commonjs.test.ts` keeps this list complete.
 */
import { join, resolve } from 'node:path'
import { installedPyreonPackages, isInstalled, packageDir } from './installed-packages'
import { bareSpecifierPackage, readPackageJson } from './optional-peers'

/** By package: what it imports, or in Vite's `a > b` form what a library of it imports. */
export const CLIENT_COMMONJS: Readonly<Record<string, readonly string[]>> = {
  '@pyreon/dnd': ['@atlaskit/pragmatic-drag-and-drop > bind-event-listener'],
  // The browser mode of Vitest is a dev server too.
  '@pyreon/testing': ['@testing-library/dom', '@testing-library/jest-dom/matchers'],
  // The workbench is a page as well; `atlas dev` runs it with this plugin, from the folder of its own package.
  '@pyreon/atlas': ['axe-core'],
  // Optional peers, loaded at the first export to that format.
  '@pyreon/document': ['exceljs', 'pdfmake/build/pdfmake', 'pdfmake/build/vfs_fonts', 'pptxgenjs'],
  // For `<Mermaid>`. It is a module itself, with CommonJS behind it.
  '@pyreon/zero-content': ['mermaid'],
}

/** Vite warns about an id that leads nowhere, and an optional peer may not be installed. */
const isThere = (id: string, from: string): boolean => {
  let dir: string | undefined = from
  for (const step of id.split(' > ')) dir = dir && packageDir(bareSpecifierPackage(step)!, dir)

  return dir !== undefined
}

/** The ids for `optimizeDeps.include`. With pnpm only the app's own packages are found from its folder, and the others through them. */
export function clientCommonjs(root: string): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const visit = (names: readonly string[], from: string, way = ''): void => {
    for (const name of names) {
      const dir = name.startsWith('@pyreon/') ? packageDir(name, from) : undefined
      if (!dir || seen.has(dir) || !isInstalled(dir)) continue
      seen.add(dir)
      ids.push(...(CLIENT_COMMONJS[name] ?? []).filter((id) => isThere(id, dir)).map((id) => `${way}${name} > ${id}`))
      visit(Object.keys(readPackageJson(join(dir, 'package.json'))?.dependencies ?? {}), dir, `${way}${name} > `)
    }
  }
  visit(installedPyreonPackages(root), resolve(root))

  return ids
}
