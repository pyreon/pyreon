/**
 * What a binary format says when its library does not load.
 *
 * The libraries are optional peers and installed in this repository, so each
 * import is replaced by one that fails with the text a runtime prints.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Document, Page, Text } from '../nodes'
import type { DocumentRenderer } from '../types'

const FORMATS: [format: string, library: string, load: () => Promise<DocumentRenderer>][] = [
  ['PPTX', 'pptxgenjs', async () => (await import('../renderers/pptx')).pptxRenderer],
  ['XLSX', 'exceljs', async () => (await import('../renderers/xlsx')).xlsxRenderer],
  ['DOCX', 'docx', async () => (await import('../renderers/docx')).docxRenderer],
  ['PDF', 'pdfmake', async () => (await import('../renderers/pdf')).pdfRenderer],
]

/** What the renderer imports: pdfmake has an entry of its own for browsers. */
const pathsOf = (library: string): string[] => (library === 'pdfmake' ? [library, 'pdfmake/build/pdfmake'] : [library])

const page = Document({ children: Page({ children: Text({ children: 'hi' }) }) })

/** The error of a render whose library fails to load with `message`. */
async function errorOf(library: string, load: () => Promise<DocumentRenderer>, message: string): Promise<Error> {
  vi.resetModules()
  for (const path of pathsOf(library)) {
    vi.doMock(path, () => {
      throw new Error(message)
    })
  }
  const renderer = await load()

  return await Promise.resolve(renderer.render(page)).then(
    () => expect.unreachable('rendered without its library'),
    (error: Error) => error,
  )
}

afterEach(() => {
  vi.resetModules()
  for (const path of FORMATS.flatMap(([, library]) => pathsOf(library))) vi.doUnmock(path)
})

describe.each(FORMATS)('%s', (format, library, load) => {
  it('says how to install the library when it is not installed, and keeps the error', async () => {
    const error = await errorOf(library, load, `Cannot find package '${library}' imported from /app/a.js`)
    expect(error.message).toBe(
      `[@pyreon/document] ${format} renderer requires "${library}" package. Install it: bun add ${library} (or npm/pnpm/yarn)`,
    )
    expect(error.cause).toBeInstanceOf(Error)
  })

  it.each([
    ['a chunk that is gone after a deployment', `Failed to fetch dynamically imported module: https://app.test/assets/${library}-a1.js`],
    ['a package that the library needs', `Cannot find package 'jszip' imported from /app/node_modules/${library}/index.js`],
  ])('shows the real error for %s', async (_what, message) => {
    const error = await errorOf(library, load, message)
    expect(`${error.message} ${(error.cause as Error | undefined)?.message}`).toContain(message)
    expect(error.message).not.toContain('Install it')
  })
})
