/**
 * The pre-paint theme script comes from zero (`zero({ colorMode: true })` injects
 * `colorModeScript`), never from a copy pasted into a template's index.html.
 *
 * The templates used to paste their own copies, and they had drifted: blog and
 * dashboard read `blog-theme` / `dashboard-theme` while their ColorModeToggle
 * (from `@pyreon/zero/color-mode`) stores `zero-theme`, so a saved choice was never
 * applied before paint; the app copy lacked `color-scheme` and the favicon
 * swap, and matched no `colorModeScriptCspHash`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateViteConfig } from '../generators/vite-config'
import type { ProjectConfig } from '../templates'

const TEMPLATES = join(import.meta.dirname, '..', '..', 'templates')

const config: ProjectConfig = {
  name: 'demo',
  targetDir: '',
  template: 'app',
  renderMode: 'ssr-stream',
  adapter: 'vercel',
  features: [],
  packageStrategy: 'meta',
  integrations: [],
  aiTools: [],
  compat: 'none',
  lint: false,
  typedRoutes: false,
}

describe('theme script', () => {
  it('the generated zero() config turns on the injected theme script', () => {
    expect(generateViteConfig(config)).toContain('colorMode: true,')
  })

  it('no template index.html carries an inline script of its own', () => {
    const pages = readdirSync(TEMPLATES)
      .map((t) => join(TEMPLATES, t, 'index.html'))
      .filter((p) => {
        try {
          readFileSync(p)
          return true
        } catch {
          return false
        }
      })
    expect(pages.length).toBeGreaterThanOrEqual(3)
    for (const page of pages) {
      // Every <script> must load a file (`src=`); inline bodies are pasted copies.
      const inline = [...readFileSync(page, 'utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)]
      expect(inline.map((m) => m[0]), page).toEqual([])
    }
  })
})
