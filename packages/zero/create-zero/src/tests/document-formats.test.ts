/**
 * `@pyreon/document` loads the library of a format on first use and declares
 * it as an OPTIONAL peer, so no install adds it. The dashboard exported PDF
 * without listing pdfmake: the button of a new project did nothing, and the
 * console said to install the library.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scaffold } from '../scaffold'
import type { ProjectConfig } from '../templates'

const DOCUMENT = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../../../fundamentals/document/package.json'),
    'utf8',
  ),
) as { devDependencies: Record<string, string>; peerDependenciesMeta: Record<string, unknown> }

/** The library behind each format that needs one. */
const LIBRARY: Record<string, string> = {
  pdf: 'pdfmake',
  docx: 'docx',
  xlsx: 'exceljs',
  pptx: 'pptxgenjs',
}

function config(o: Partial<ProjectConfig>): ProjectConfig {
  return {
    name: 'formats',
    targetDir: '',
    template: 'app',
    renderMode: 'ssr-stream',
    adapter: 'vercel',
    features: ['store', 'query', 'forms', 'table'],
    packageStrategy: 'individual',
    integrations: [],
    aiTools: [],
    compat: 'none',
    lint: true,
    typedRoutes: false,
    ...o,
  }
}

/** The formats a project's source renders, and its dependencies. */
async function projectOf(o: Partial<ProjectConfig>) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-formats-'))
  try {
    await scaffold(config({ ...o, targetDir: dir }))
    const formats = new Set<string>()
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(file)) continue
      const code = readFileSync(join(dir, file), 'utf8')
      if (!code.includes("'@pyreon/document'")) continue
      for (const [, format] of code.matchAll(/,\s*'(\w+)'\s*[,)]/g)) if (format! in LIBRARY) formats.add(format!)
    }
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }

    return { formats: [...formats], dependencies: pkg.dependencies }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('a starter lists the library of every document format it exports', () => {
  it('knows every optional library of @pyreon/document', () => {
    expect(Object.values(LIBRARY).sort()).toEqual(Object.keys(DOCUMENT.peerDependenciesMeta).sort())
  })

  for (const template of ['app', 'blog', 'dashboard'] as const) {
    for (const integrations of [[], ['supabase', 'email']] as ProjectConfig['integrations'][]) {
      it(`${template}, integrations: ${integrations.join(', ') || 'none'}`, async () => {
        const { formats, dependencies } = await projectOf({ template, integrations })
        const needed = formats.flatMap((format) => LIBRARY[format] ?? [])
        const listed = Object.fromEntries(needed.map((name) => [name, dependencies[name]]))

        // The version the renderer is tested with, so a newer one there reaches the starter.
        expect(listed).toEqual(
          Object.fromEntries(needed.map((name) => [name, DOCUMENT.devDependencies[name]])),
        )
        if (template === 'dashboard') expect(formats).toContain('pdf')
        else expect(dependencies.pdfmake).toBeUndefined()
      })
    }
  }
})
