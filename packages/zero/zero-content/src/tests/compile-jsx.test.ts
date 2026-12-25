/**
 * `compileJsx` (Oxc through Vite) against esbuild, which it replaced (a
 * devDependency used only here). Both outputs are printed through esbuild with
 * whitespace and syntax normalised, so only a difference in meaning remains.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { transform } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { compileJsx } from '../pipeline/compile-jsx'
import content from '../plugin'

const DOCS = path.join(import.meta.dirname, '../../../../../docs/src')

/** All pages of the docs. With coverage (`scripts/check-coverage.ts` sets the variable) CI needed 181 s for them. */
const EVERY_PAGE_MS = process.env.PYREON_COVERAGE_RUN === '1' ? 360_000 : 60_000

async function print(code: string): Promise<string> {
  const printed = await transform(code, {
    loader: 'js',
    format: 'esm',
    target: 'esnext',
    minifyWhitespace: true,
    minifySyntax: true,
    legalComments: 'none',
  })

  return printed.code
}

async function withEsbuild(code: string): Promise<string> {
  const compiled = await transform(code, {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    format: 'esm',
    target: 'esnext',
    banner: `import { h, Fragment } from '@pyreon/core'`,
  })

  return compiled.code
}

/** The plugin's output before the JSX pass: what `compileJsx` receives. */
async function emittedJsx(file: string): Promise<string> {
  const plugin = content({
    highlight: false,
    compileJsx: false,
    mdxDir: path.join(DOCS, 'mdx'),
  }) as unknown as { transform: (this: unknown, code: string, id: string) => Promise<{ code: string }> }
  const context = {
    warn() {},
    addWatchFile() {},
    error(message: string) {
      throw new Error(message)
    },
  }

  return (await plugin.transform.call(context, readFileSync(file, 'utf8'), file)).code
}

describe('compileJsx: same module as esbuild', () => {
  it('on every page of the Pyreon docs', async () => {
    const pages = readdirSync(path.join(DOCS, 'content'), { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.mdx?$/.test(file))
      .map((file) => path.join(DOCS, 'content', file))
    expect(pages.length).toBeGreaterThan(200)

    const different: string[] = []
    for (const page of pages) {
      const jsx = await emittedJsx(page)
      if ((await print(await compileJsx(jsx, page))) !== (await print(await withEsbuild(jsx)))) {
        different.push(page)
      }
    }
    expect(different).toEqual([])
  }, EVERY_PAGE_MS)

  it.each([
    ['spread before and after', `export default (p) => <A {...p} b={1} {...q}>x</A>`],
    ['namespaced and dashed names, entities', `export default () => <svg xlink:href="a" data-x='b&amp;c' aria-label="q&quot;" />`],
    ['whitespace and entities in text', `export default () => <p>\n  a &nbsp; b {' '}\n  <b>c</b>\t d &copy;&#x41;&bogus;\n</p>`],
    ['fragment, comment and spread child', `export default () => <>a<i />{/* c */}{...xs}</>`],
    ['string escapes', `export default () => <p t="a\n b" u='\\n'>{"é🚀\u2028"}</p>`],
    ['member tag, key and ref', `export default () => <A.B key="k" ref={r} />`],
    ['key after a spread', `export default () => <p {...a} key="b" />`],
    ['types, casts and generics', `type T = 1; import type { X } from 'x'; const a = <Z,>(v: Z) => v as any; export default () => <A<string> x={a(1)!} />`],
    ['imports nothing uses', `import { Unused } from 'u'; import D from './D'; export const m = 1; export default () => <p />`],
    ['class fields', `class A { x = 1; static y: number; #p = 2 } export default () => <A />`],
    ['a JSX pragma comment', `/** @jsx other */ export default () => <p />`],
  ])('%s', async (_name, jsx) => {
    expect(await print(await compileJsx(jsx, 'page.md'))).toBe(await print(await withEsbuild(jsx)))
  })

  it('reports a syntax error', async () => {
    await expect(compileJsx('export default () => <p>', 'page.md')).rejects.toThrow('Transform failed')
  })
})
