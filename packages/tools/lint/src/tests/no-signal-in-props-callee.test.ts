/**
 * LT-5 regression: `no-signal-in-props` must resolve the callee to a
 * `signal()`/`computed()` binding — not flag ANY call to a bare identifier in
 * an uppercase-tag prop. Pre-fix, `String(v)`, `t(key)`, `humanize(id)`,
 * `buildColumnRegistry(...)` (none signals) were all flagged.
 */
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { noSignalInProps } from '../rules/reactivity/no-signal-in-props'
import { lintFile } from '../runner'
import type { LintConfig } from '../types'

const ON: LintConfig = { rules: { 'pyreon/no-signal-in-props': 'warn' } }
const R = 'pyreon/no-signal-in-props'

function ids(source: string): string[] {
  // A test file: vitest's own JSX transform, so a prop really is read once.
  return lintFile('src/App.test.tsx', source, [noSignalInProps], ON).diagnostics.map((d) => d.ruleId)
}

describe('no-signal-in-props — callee must resolve to a signal (LT-5)', () => {
  it('FIRES when the callee is a signal binding', () => {
    expect(ids(`const s = signal(0); const A = () => <Comp value={s()} />`)).toContain(R)
  })
  it('FIRES when the callee is a computed binding', () => {
    expect(ids(`const c = computed(() => 1); const A = () => <Comp value={c()} />`)).toContain(R)
  })

  it('does NOT fire on String()/Number() (built-ins)', () => {
    expect(ids(`const A = () => <Comp value={String(v)} />`)).not.toContain(R)
    expect(ids(`const A = () => <Comp value={Number(v)} />`)).not.toContain(R)
  })
  it('does NOT fire on an i18n `t(key)` call', () => {
    expect(ids(`const A = () => <Comp label={t('key')} />`)).not.toContain(R)
  })
  it('does NOT fire on an imported pure helper `humanize(id)`', () => {
    expect(ids(`import { humanize } from './u'; const A = () => <Comp label={humanize(id)} />`)).not.toContain(
      R,
    )
  })
  it('does NOT fire in a file the Pyreon compiler lowers (it emits a reactive _rpd prop there)', () => {
    const src = `const s = signal(0); const A = () => <Comp value={s()} />`
    expect(lintFile('src/App.tsx', src, [noSignalInProps], ON).diagnostics).toEqual([])
    expect(ids(`/** @jsxImportSource react */\n${src}`)).toContain(R)
    expect(
      lintFile('src/App.tsx', `/** @jsxImportSource preact */\n${src}`, [noSignalInProps], ON).diagnostics.map(
        (d) => d.ruleId,
      ),
    ).toContain(R)
  })
  it.each([
    ['@pyreon/solid-compat', []],
    ['@pyreon/vue-compat', [R]],
  ])('in a project with %s: %j', (layer, expected) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-lint-compat-')))
    try {
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { [layer]: '*' } }))
      const src = `import { signal } from '@pyreon/reactivity'; const s = signal(0); const A = () => <Comp value={s()} />`
      const found = (file: string) => lintFile(join(dir, file), src, [noSignalInProps], ON).diagnostics.map((d) => d.ruleId)
      expect(found('App.tsx')).toEqual(expected)
      expect(found('App.test.tsx')).toEqual([R])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('resolves a signal declared AFTER the JSX too (deferred report)', () => {
    expect(ids(`const A = () => <Comp value={s()} />; const s = signal(0)`)).toContain(R)
  })
})
