import { describe, expect, it } from 'vitest'
import { noUncalledHookAccessor } from '../rules/hooks/no-uncalled-hook-accessor'
import { applyFixes, lintFile } from '../runner'
import type { LintConfig } from '../types'

const CONFIG: LintConfig = { rules: { 'pyreon/no-uncalled-hook-accessor': 'error' } }
const HEAD = `import { useAuth, useOnline } from '@pyreon/hooks'\n`

function run(body: string, head = HEAD, file = 'src/App.tsx'): { lines: number[]; fixed: string } {
  const source = head + body
  const result = lintFile(file, source, [noUncalledHookAccessor], CONFIG)

  return { lines: result.diagnostics.map((d) => d.loc.line), fixed: applyFixes(source, result.diagnostics).slice(head.length) }
}

const inBody = (code: string): string => `export function A() {\n  const { user, error, pending: busy } = useAuth()\n  const auth = useAuth()\n  ${code}\n}\n`

describe('pyreon/no-uncalled-hook-accessor', () => {
  it.each([
    ['return !user', 'return !user()'],
    ["return user || 'x'", "return user() || 'x'"],
    ["return user ?? 'x'", "return user() ?? 'x'"],
    ['return user && user()', 'return user() && user()'],
    ["return user ? 'a' : 'b'", "return user() ? 'a' : 'b'"],
    ['if (user) return user()', 'if (user()) return user()'],
    ['while (user) return 1', 'while (user()) return 1'],
    ['return error === null', 'return error() === null'],
    ['return undefined !== error', 'return undefined !== error()'],
    // eslint-disable-next-line no-template-curly-in-string
    ['return `hi ${user}`', 'return `hi ${user()}`'],
    ['return user.name', 'return user().name'],
    ['return user?.name', 'return user()?.name'],
    ['return <p hidden={!busy} />', 'return <p hidden={!busy()} />'],
    ['return !auth.user', 'return !auth.user()'],
    ['return auth.error !== null', 'return auth.error() !== null'],
    ['return auth.user.name', 'return auth.user().name'],
  ])('%s', (code, fixed) => {
    const out = run(inBody(code))
    expect(out.lines.length).toBeGreaterThan(0)
    expect(new Set(out.lines)).toEqual(new Set([5]))
    expect(out.fixed).toContain(fixed)
    expect(run(out.fixed).lines).toEqual([])
  })

  it.each([
    'return user() || auth.user()?.name',
    // An accessor as a child, a prop or an argument is what those take.
    'return <Show when={user}>{user}{auth.status}</Show>',
    'return [user, auth.error, { user }]',
    'return user.peek()',
    'return auth.signOut()',
    'return !useOnline()()',
  ])('leaves %s', (code) => {
    expect(run(inBody(code)).lines).toEqual([])
  })

  it('leaves the same names from somewhere else', () => {
    expect(run('export const a = ({ user }) => !user\n').lines).toEqual([])
    expect(run(inBody('return !user'), `import { useAuth } from './auth'\n`).lines).toEqual([])
    expect(run(`export const a = () => { const { user } = useAuth(); return user }\nexport const b = (user) => !user\n`).lines).toEqual([])
  })

  it('knows the hook under another name, and plain JavaScript', () => {
    expect(run(`export function A() {\n  const { user } = login()\n  return !user\n}\n`, `import { useAuth as login } from '@pyreon/hooks'\n`, 'src/a.js').lines).toEqual([4])
  })
})
