/**
 * The dev-only edits of `signal(…)` / `computed(…)` / `effect(…)` calls: the
 * debug name + source location, and the hot-reload rewrite of module-scope
 * signals. Both write into the author's code, so what these specs hold is
 * where the edits go when the code around a call is hard to read as text.
 *
 * Each case is written as the code that must come OUT, in shorthand, and the
 * input is that code without the shorthand:
 *
 *   `«a»`     the options argument naming `a`; `«»` one with a location only
 *   `hot_a(`  `signal(` routed through the HMR runtime under the name `a`
 */
import { parseSync } from 'oxc-parser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import pyreonPlugin from '../index'
import { ModuleSyntax } from '../module-syntax'
import { readReactiveCalls } from '../reactive-calls'

const parses = vi.hoisted(() => ({ count: 0 }))

vi.mock('../oxc-parse', async (original) => {
  const real = await original<typeof import('../oxc-parse')>()
  return {
    ...real,
    parseOxc: (...args: Parameters<typeof real.parseOxc>) => {
      parses.count++
      return real.parseOxc(...args)
    },
  }
})

beforeEach(() => {
  parses.count = 0
})

type Transform = (
  this: { warn: () => void; resolve: () => Promise<null> },
  code: string,
  id: string,
) => Promise<{ code: string } | undefined>

/** The dev transform of `code`, as Vite calls it. */
async function serve(code: string, id = '/app/src/a.tsx'): Promise<string> {
  const plugin = pyreonPlugin()
  const config = plugin.config as (user: object, env: object) => unknown
  config({ root: '/app' }, { command: 'serve' })
  const out = await (plugin.transform as unknown as Transform).call(
    { warn() {}, resolve: async () => null },
    code,
    id,
  )

  return out?.code ?? code
}

const FOOTER_RE = /\n\n(?:import \{ __hmr_signal|if \(import\.meta\.hot\))[\s\S]*$/

/** The module part of a dev output, its edits in shorthand. */
function shorthand(out: string): string {
  return out
    .replace(FOOTER_RE, '')
    .replace(/\{ (?:name: "([^"]*)", )?__sourceLocation: \{[^}]*\} \}/g, (_, name) => `«${name ?? ''}»`)
    .replace(/__hmr_signal\("[^"]*", "([^"]*)", signal, /g, 'hot_$1(')
}

const source = (expected: string): string =>
  expected.replace(/,? «[^»]*»/g, '').replace(/hot_[\w$]+\(/g, 'signal(')

async function expectEdits(expected: string, id?: string): Promise<void> {
  const out = await serve(source(expected), id)
  expect(shorthand(out)).toBe(expected)
  expect(parseSync('out.tsx', out, { sourceType: 'module' }).errors).toEqual([])
}

describe('the options argument goes to the call it describes', () => {
  it.each<[string, string]>([
    [
      'an apostrophe in a comment',
      `effect(() => {
  // the counter's value
  record(
    count(),
    // what's shown
    1
  )
}, «»)`,
    ],
    [
      'an apostrophe in a comment, before a trailing comma',
      `effect(() => {
  // the counter's value
  record(
    count(),
    // what's shown
    1,
  )
}, «»)`,
    ],
    [
      'brackets in comments',
      `function f() {
  const a = signal(/* ) */ 0 /* ( */, «a»)
  effect(() => {
    // 1) first (then
    run()
  }, «»)
}`,
    ],
    [
      'a comma in a comment',
      `function f() {
  const a = signal(0 /* zero, to start */, «a»)
}`,
    ],
    [
      'a comma in a string',
      `function f() {
  const a = signal('one, two', «a»)
}`,
    ],
    [
      'brackets in a string',
      `function f() {
  const a = computed(() => label(')', one()) + '((', «a»)
  const b = signal(')', «b»)
}`,
    ],
    [
      'a comma and a bracket in a template literal',
      `function f() {
  const a = computed(() => \`\${one()}, (\${two('\`')}\`, «a»)
}`,
    ],
    [
      'quotes, brackets and commas in a regex literal',
      `function f() {
  const a = computed(() => /['(]/.test(text()), «a»)
  const b = signal(/[)"],{1,2}/, «b»)
  effect(() => log(/\`/, b()), «»)
}`,
    ],
    [
      'a comma between type arguments',
      `function f() {
  const a = signal(new Map<string, number>(), «a»)
}`,
    ],
    [
      'type arguments of the call',
      `function f() {
  const a = signal<User | null>(null, «a»)
  const b = computed<string>(() => label(a()), «b»)
  const c = signal<Map<string, (n: number) => void>>(new Map(), «c»)
}`,
    ],
    [
      'nested effects',
      `effect(() => {
  // it's the outer one
  effect(() => {
    // it's the inner one
    log('a, b')
  }, «»)
}, «»)`,
    ],
  ])('%s', async (_, expected) => {
    await expectEdits(expected)
  })

  it('quotes, brackets and commas in JSX text', async () => {
    const out = shorthand(
      await serve(`export function Demo() {
  effect(() => {
    show(<Note>it's one, two (or three</Note>, count())
  })
}`),
    )
    expect(out).toContain(`</Note>, count())\n  }, «»)`)
  })

  it('follows a trailing comma instead of adding a second one', async () => {
    const out = await serve(`function f() {
  const a = signal(
    // it's empty
    0, // for now, at least
  )
  const b = signal([], )
}`)
    expect(shorthand(out)).toBe(`function f() {
  const a = signal(
    // it's empty
    0, // for now, at least
   «a»)
  const b = signal([],  «b»)
}`)
    expect(parseSync('out.tsx', out).errors).toEqual([])
  })

  it('reports the declaration for a named call and the call itself otherwise', async () => {
    const out = await serve(`// it's here
export function f() {
  const a = signal('x, y')
  effect(() => log(a()))
}`)
    expect(out).toContain(`{ name: "a", __sourceLocation: { file: "/app/src/a.tsx", line: 3, col: 3 } }`)
    expect(out).toContain(`{ __sourceLocation: { file: "/app/src/a.tsx", line: 4, col: 3 } }`)
  })
})

describe('a call that cannot take an options argument is left as written', () => {
  it.each<[string, string]>([
    ['no argument', 'function f() {\n  const a = signal()\n}'],
    ['a spread', 'function f(args) {\n  effect(...args)\n}'],
    ['its own options', `function f() {\n  const a = signal(')', { name: 'mine' })\n}`],
    ['an optional call', 'function f() {\n  effect?.(() => {})\n}'],
    ['a member call', 'function f() {\n  queue.effect(() => {})\n}'],
  ])('%s', async (_, code) => {
    await expectEdits(code)
  })

  it('a module that does not parse gets no edit', async () => {
    const code = `const a = signal(0)\neffect(() => log(a()))\nconst = (\n`
    expect(await serve(code)).toBe(code)
  })
})

describe('only module-scope signals are routed through the HMR runtime', () => {
  it.each<[string, string]>([
    ['a brace in a comment before it', `// open {\nexport const a = hot_a(0)`],
    ['a brace in a regex literal before it', `const open = /{/\nexport const a = hot_a(0)`],
    [
      'an apostrophe in a comment before it',
      `// it's {\nconst t = '}'\nexport const a = hot_a(0)`,
    ],
    [
      'an apostrophe that hides the function around another signal',
      `// it's\nfunction f() {\nconst inner = signal(0, «inner») // it's\n}\nconst a = hot_a(0)`,
    ],
    [
      'code in a template literal',
      'const example = `\nconst a = signal(0)\n`\nconst b = hot_b(example)',
    ],
    [
      'a signal in a block',
      `if (ready) {\n  // it's }\n  const inner = signal(0, «inner»)\n}\nconst a = hot_a(0)`,
    ],
  ])('%s', async (_, expected) => {
    await expectEdits(expected)
  })

  it('a bracket in a comment between the callee and its arguments', async () => {
    const out = await serve(
      `import { signal } from '@pyreon/reactivity'\nexport const a = signal /* (T) */ (0)\n`,
    )
    expect(out).toContain('export const a = __hmr_signal("/app/src/a.tsx", "a", signal, 0)')
  })

  it('example code in a string does not make a module save signals', async () => {
    const out = await serve('export const docs = `\nconst a = signal(0)\n`\n')
    expect(out).toBe('export const docs = `\nconst a = signal(0)\n`\n')
  })

  it('the same reading serves a store module', async () => {
    const code = `import { signal } from '@pyreon/reactivity'
// it's {
export const user: Signal<User | null> = signal<User | null>(null)
export const total = signal(0), label = signal('a, b')
export function make() {
  const inner = signal(0)
  return inner
}
`
    const out = await serve(code, '/app/src/store.ts')
    expect(shorthand(out)).toBe(
      code
        .replace('signal<User | null>(null)', 'hot_user(null)')
        .replace('total = signal(', 'total = hot_total(')
        .replace('label = signal(', 'label = hot_label('),
    )
  })
})

describe('the parse', () => {
  it('runs once for both sets of edits', async () => {
    const out = await serve(
      `import { signal, effect } from '@pyreon/reactivity'\nconst a = signal(0)\neffect(() => log(a()))\n`,
    )
    expect(shorthand(out)).toContain('const a = hot_a(0)\neffect(() => log(a()), «»)')
    expect(parses.count).toBe(1)
  })

  it('is skipped for a module without a call', async () => {
    await serve(`import type { Signal } from '@pyreon/reactivity'\nexport const read = (s: Signal<number>) => s()\n`)
    expect(parses.count).toBe(0)
  })

  it.each(['a.tsx', 'a.pyreon', 'a.ts', 'a.mts', 'a.tsx?v=1'])('reads the types of %s', (id) => {
    const code = 'const a: Signal<number> = signal<number>(0)'
    expect(readReactiveCalls(new ModuleSyntax(code, id)).calls).toHaveLength(1)
  })

  it.each(['a.jsx', 'a.js', 'a.mjs'])('reads %s', (id) => {
    expect(readReactiveCalls(new ModuleSyntax('const a = signal(0)', id)).calls).toHaveLength(1)
  })
})
