/**
 * The two 0.60 locale codemods of `@pyreon/zero`:
 * - `zero-switch-locale`: `setLocale(locale, config)` → `switchLocale(locale)`;
 * - `zero-remove-i18n-routing`: drop the no-op `i18nRouting(...)` plugin and its import.
 */
import { describe, expect, it } from 'vitest'
import { CODEMODS, selectCodemods } from '../codemods'
import { zeroRemoveI18nRouting } from '../codemods/zero-remove-i18n-routing'
import { zeroSwitchLocale } from '../codemods/zero-switch-locale'

const sw = (src: string, path = 'a.tsx') => zeroSwitchLocale.transform(src, path)
const rm = (src: string, path = 'vite.config.ts') => zeroRemoveI18nRouting.transform(src, path)

describe('zero-switch-locale', () => {
  it('renames the import and the calls, dropping the config argument', () => {
    const src = `import { setLocale, useLocale } from '@pyreon/zero'\nimport { i18n } from './config'\nconst go = () => setLocale('de', i18n)\n<button onClick={() => setLocale(next(), { locales, defaultLocale: 'en' })} />\n`
    expect(sw(src)).toBe(
      `import { switchLocale, useLocale } from '@pyreon/zero'\nimport { i18n } from './config'\nconst go = () => switchLocale('de')\n<button onClick={() => switchLocale(next())} />\n`,
    )
  })

  it('keeps an alias and follows the i18n-routing subpath', () => {
    const src = `import { setLocale as sl } from '@pyreon/zero/i18n-routing'\nsl('de', cfg)\n`
    expect(sw(src, 'a.ts')).toBe(`import { switchLocale as sl } from '@pyreon/zero/i18n-routing'\nsl('de')\n`)
  })

  it('renames a reference that is not a call, and keeps an object key', () => {
    const src = `import { setLocale } from '@pyreon/zero'\nconst api = { setLocale, other: setLocale }\n`
    expect(sw(src, 'a.ts')).toBe(
      `import { switchLocale } from '@pyreon/zero'\nconst api = { setLocale: switchLocale, other: switchLocale }\n`,
    )
  })

  it("leaves @pyreon/ambient's setLocale and migrated code alone", () => {
    expect(sw(`import { setLocale } from '@pyreon/ambient'\nimport { Link } from '@pyreon/zero'\nsetLocale('de', x)\n`)).toBeNull()
    expect(sw(`import { switchLocale } from '@pyreon/zero'\nswitchLocale('de')\n`)).toBeNull()
  })

  it('is idempotent', () => {
    const once = sw(`import { setLocale } from '@pyreon/zero'\nsetLocale('de', cfg)\n`)!
    expect(sw(once)).toBeNull()
  })
})

describe('zero-remove-i18n-routing', () => {
  it('removes the plugin call (options kept in a comment) and the only import', () => {
    const src = `import zero from '@pyreon/zero/server'\nimport { i18nRouting } from '@pyreon/zero/server'\nexport default {\n  plugins: [zero({ i18n }), i18nRouting({ locales: ['en', 'de'], defaultLocale: 'en' })],\n}\n`
    expect(rm(src)).toBe(
      `import zero from '@pyreon/zero/server'\nexport default {\n  plugins: [zero({ i18n }), /* Removed by pyreon upgrade (zero-remove-i18n-routing): it did nothing, zero({ i18n }) detects the locale. Move any option it had into zero({ i18n }): i18nRouting({ locales: ['en', 'de'], defaultLocale: 'en' }) */],\n}\n`,
    )
  })

  it('keeps the other specifiers and the default import', () => {
    const src = `import zero, { i18nRouting, seoPlugin } from '@pyreon/zero/server'\nexport default { plugins: [\n  zero(),\n  i18nRouting(cfg),\n  seoPlugin(),\n] }\n`
    const out = rm(src)!
    expect(out.startsWith(`import zero, { seoPlugin } from '@pyreon/zero/server'\n`)).toBe(true)
    expect(out).toContain('i18nRouting(cfg) */')
    expect(out).toContain('  seoPlugin(),')
  })

  it('leaves a use outside a plugins array for a person', () => {
    expect(rm(`import { i18nRouting } from '@pyreon/zero/server'\nconst p = i18nRouting(cfg)\nexport default { plugins: [p] }\n`)).toBeNull()
  })

  it('is idempotent', () => {
    const once = rm(`import { i18nRouting } from '@pyreon/zero/server'\nexport default { plugins: [i18nRouting(cfg)] }\n`)!
    expect(rm(once)).toBeNull()
  })
})

describe('registration', () => {
  it('both are selected for an upgrade that crosses 0.60.0', () => {
    expect(CODEMODS).toContain(zeroSwitchLocale)
    expect(CODEMODS).toContain(zeroRemoveI18nRouting)
    expect(selectCodemods('0.59.0', '0.60.0')).toEqual(expect.arrayContaining([zeroSwitchLocale, zeroRemoveI18nRouting]))
    expect(selectCodemods('0.60.0', '0.61.0')).not.toContain(zeroSwitchLocale)
  })
})
