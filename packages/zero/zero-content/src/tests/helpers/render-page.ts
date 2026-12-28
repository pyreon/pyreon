import { promises as fs } from 'node:fs'
import path from 'node:path'
import { h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { renderWithHead } from '@pyreon/head/ssr'
import content from '../../plugin'

const COMPONENTS = path.join(import.meta.dirname, '..', '..', 'components')

export interface Page {
  html: string
  headings: Array<{ level: number; text: string; slug: string }>
  excerpt: string
}

/**
 * Markdown to the HTML of its page through the real pipeline: the plugin's own `transform` (remark, emit-jsx,
 * esbuild's JSX pass), then an import of the module it wrote and a server render.
 *
 * `name` is the folder for the compiled modules, one per test file. Call `cleanUp` in `afterAll`.
 */
export function pageRenderer(name: string) {
  const folder = path.join(import.meta.dirname, '..', `__${name}_tmp__`)
  let n = 0

  return {
    async render(md: string): Promise<Page> {
      const plugins = [content({})].flat() as Array<{ transform?: unknown }>
      let code: string | undefined
      for (const p of plugins) {
        const t = p.transform as
          | ((this: unknown, code: string, id: string) => Promise<{ code: string } | string | null | undefined>)
          | { handler: (this: unknown, code: string, id: string) => Promise<{ code: string } | null> }
          | undefined
        const fn = typeof t === 'function' ? t : t?.handler
        if (!fn) continue
        const ctx = { warn() {}, error(e: unknown) { throw e }, addWatchFile() {} }
        const r = await fn.call(ctx, md, `/virtual/${name}-${n}.md`)
        if (r) {
          code = typeof r === 'string' ? r : r.code
          break
        }
      }
      if (code === undefined) throw new Error('no transform handled the markdown')
      // The virtual components module re-exports the built-ins; point at them.
      code = code.replace(/["']virtual:zero-content\/components\/(\w+)["']/g, (_, component: string) =>
        JSON.stringify(path.join(COMPONENTS, `${component}.tsx`)),
      )
      await fs.mkdir(folder, { recursive: true })
      const file = path.join(folder, `page-${n++}.js`)
      await fs.writeFile(file, code)
      const mod = (await import(/* @vite-ignore */ file)) as {
        default: ComponentFn
        headings: Page['headings']
        excerpt: string
      }
      const { html } = await renderWithHead(h(mod.default, null))

      return { html, headings: mod.headings, excerpt: mod.excerpt }
    },
    cleanUp: () => fs.rm(folder, { recursive: true, force: true }),
  }
}

/** The page's HTML with the server's hydration markers taken out. */
export function body(html: string): string {
  return html.replace(/<!--[^>]*-->/g, '')
}
