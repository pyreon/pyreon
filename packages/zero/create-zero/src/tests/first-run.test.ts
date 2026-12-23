/** What somebody sees in the first minute with a new project: no dead link, and text that can be read. */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scaffold } from '../scaffold'
import { PRESETS, type ProjectConfig } from '../templates'

const projects = (['app', 'blog', 'dashboard'] as const).flatMap((template) =>
  (['minimal', 'full'] as const).map((preset) => ({ template, preset })),
)

describe.each(projects)('a new $template project, $preset', ({ template, preset }) => {
  let dir: string
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'cz-first-'))
    const config: ProjectConfig = {
      name: 'shop',
      targetDir: dir,
      template,
      renderMode: 'ssr-stream',
      adapter: 'node',
      features: [...PRESETS[preset].features],
      packageStrategy: 'individual',
      integrations: [],
      aiTools: [],
      compat: 'none',
      lint: false,
      typedRoutes: false,
    }
    await scaffold(config)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('links only to pages it has', () => {
    const routes = join(dir, 'src/routes')
    const files = readdirSync(routes, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
    const pages = files.filter((file) => !/(^|\/)_/.test(file)).map(toPattern)
    const dead = files.flatMap((file) =>
      [...readFileSync(join(routes, file), 'utf8').matchAll(/\bhref="(\/[^"#?]*)/g)]
        .map(([, href]) => href!)
        .filter((href) => !pages.some((page) => page.test(href)))
        .map((href) => `${file} → ${href}`),
    )
    expect(pages.length).toBeGreaterThan(3)
    expect(dead).toEqual([])
  })

  it.each(['dark', 'light'] as const)('has text that can be read in %s mode', (mode) => {
    const colors = themeColors(readFileSync(join(dir, 'src/global.css'), 'utf8'), mode)
    const named = (pattern: RegExp) => Object.keys(colors).filter((name) => pattern.test(name))
    const faint = named(/^(text|accent-text|success|warning|danger)/).flatMap((text) =>
      named(/^(bg|surface)/)
        .filter((ground) => contrast(colors[text]!, colors[ground]!) < 4.5)
        .map((ground) => `${text} ${colors[text]} on ${ground} ${colors[ground]}`),
    )
    expect(named(/^accent-text$/)).toHaveLength(1)
    expect(faint).toEqual([])
    // Buttons: white on the accent, and on its hover colour.
    for (const ground of ['accent', 'accent-hover']) {
      expect(contrast('#ffffff', colors[ground]!), ground).toBeGreaterThanOrEqual(4.5)
    }
  })
})

/** `posts/[id].tsx` as the paths it answers. */
function toPattern(file: string): RegExp {
  const path = file
    .replace(/\.tsx$/, '')
    .split('/')
    .filter((part) => part !== 'index' && !/^\(.*\)$/.test(part))
    .map((part) => (part.startsWith('[') ? '[^/]+' : part))

  return new RegExp(`^/${path.join('/')}$`)
}

/** The `--c-*` colours of a theme; light only names what differs from dark. */
function themeColors(css: string, mode: 'dark' | 'light'): Record<string, string> {
  const block = (selector: string): [string, string][] => {
    const start = css.indexOf(`${selector} {`)
    expect(start, selector).toBeGreaterThan(-1)
    const body = css.slice(start, css.indexOf('}', start))

    return [...body.matchAll(/--c-([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!])
  }
  const colors = Object.fromEntries([...block(':root'), ...(mode === 'light' ? block("[data-theme='light']") : [])])
  const resolve = (value: string): string => {
    const reference = /^var\(--c-([\w-]+)\)$/.exec(value)?.[1]
    return reference === undefined ? value : resolve(colors[reference]!)
  }

  return Object.fromEntries(
    Object.entries(colors)
      .map(([name, value]) => [name, resolve(value)] as const)
      .filter(([, value]) => value.startsWith('#')),
  )
}

/** WCAG 2 contrast of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(color.slice(at, at + 2), 16) / 255
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
