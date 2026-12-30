import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { transformJSX } from '@pyreon/compiler'
import { describe, expect, it } from 'vitest'
import { allRules } from '../rules/index'
import { applyFixes, lintFile } from '../runner'
import type { Diagnostic, RuleEntry } from '../types'

/**
 * `pyreon/consistent-signal-read`. The contract that matters most is the fix:
 * it may only rewrite a read where the compiler emits the SAME code for both
 * forms, so every fixed case is compiled before and after and compared.
 */

const ID = 'pyreon/consistent-signal-read'
const HEAD = `import { signal, computed } from '@pyreon/reactivity'\n`

function lint(source: string, form?: 'called' | 'bare', file = '/p/src/a.tsx'): Diagnostic[] {
  const rules: Record<string, RuleEntry> = { [ID]: form ? ['warn', { form }] : 'warn' }
  return lintFile(file, source, allRules, { rules }).diagnostics.filter((d) => d.ruleId === ID)
}

/**
 * The compiled output, with the one known difference folded: a component prop
 * written `value={sig()}` takes the direct tier `_rpd(sig)`, while the bare
 * `value={sig}` gets the generic `_rp(() => sig())`. Both are reactive props
 * reading the same signal; `_rpd` additionally lets the child skip an effect.
 */
function compiled(source: string): string {
  return transformJSX(source, 'a.tsx')
    .code.replace(/_rpd\(([\w$]+)\)/g, '_rp(() => $1())')
    .replace(/\b_rpd\b/g, '_rp')
}

/** Fix, check the rule is satisfied in one pass, and that the compiled output did not change. */
function fixSame(body: string, form?: 'called' | 'bare'): string {
  const src = HEAD + body
  const diags = lint(src, form)
  expect(diags.length, 'expected a finding').toBeGreaterThan(0)
  const out = applyFixes(src, diags)
  expect(lint(out, form), 'one --fix pass must satisfy the rule').toEqual([])
  expect(compiled(out), 'the fix must not change the compiled output').toBe(compiled(src))

  return out.slice(HEAD.length)
}

const flagged = (body: string, form?: 'called' | 'bare', file?: string) =>
  lint(HEAD + body, form, file).map((d) => ({
    fixable: d.fix !== undefined,
    text: (HEAD + body).slice(d.span.start, d.span.end),
  }))

describe('pyreon/consistent-signal-read — form: called (default)', () => {
  it.each([
    [
      'JSX child',
      `const count = signal(0)\nexport const A = () => <div>{count}</div>`,
      `<div>{count()}</div>`,
    ],
    [
      'component child',
      `const count = signal(0)\nexport const A = () => <Text>{count}</Text>`,
      `<Text>{count()}</Text>`,
    ],
    [
      'DOM attribute',
      `const busy = signal(false)\nexport const A = () => <button disabled={busy}>x</button>`,
      `disabled={busy()}`,
    ],
    [
      'class object',
      `const on = signal(false)\nexport const A = () => <div class={{ active: on }} />`,
      `{ active: on() }`,
    ],
    [
      'style object',
      `const color = signal('red')\nexport const A = () => <div style={{ color: color }} />`,
      `{ color: color() }`,
    ],
    [
      'template literal',
      `const n = signal(0)\nexport const A = () => <div title={\`n=\${n}\`} />`,
      '`n=${n()}`',
    ],
    [
      'ternary',
      `const n = signal(0)\nexport const A = () => <div>{n > 0 ? 'pos' : 'zero'}</div>`,
      `n() > 0`,
    ],
    [
      'logical',
      `const open = signal(false)\nexport const A = () => <div>{open && <span />}</div>`,
      `open() && <span />`,
    ],
    [
      'argument of a call in JSX',
      `const n = signal(0)\nexport const A = () => <div>{String(n)}</div>`,
      `String(n())`,
    ],
    [
      'computed',
      `const n = signal(1)\nconst d = computed(() => n() * 2)\nexport const A = () => <div>{d}</div>`,
      `{d()}`,
    ],
    [
      'signal declared in a component',
      `export function A() {\n  const c = signal(0)\n  return <i>{c}</i>\n}`,
      `<i>{c()}</i>`,
    ],
    [
      'type layer',
      `const n = signal(0)\nexport const A = () => <div>{n as unknown as number}</div>`,
      `n() as unknown`,
    ],
    [
      'component prop inside an expression',
      `const name = signal('a')\nexport const A = () => <Comp value={name + '!'} />`,
      `value={name() + '!'}`,
    ],
  ])('%s: fixed to the called form, same compiled output', (_, body, expected) => {
    expect(fixSame(body)).toContain(expected)
  })

  it('reports the whole value of a component prop without a fix (a two-way binding on native)', () => {
    expect(
      flagged(`const draft = signal('')\nexport const A = () => <Field value={draft} />`),
    ).toEqual([{ fixable: false, text: 'draft' }])
    expect(
      flagged(`const pick = signal(0)\nexport const A = () => <Picker getValue={pick} />`),
    ).toEqual([{ fixable: false, text: 'pick' }])
  })

  it.each([
    ['For', 'each', `<For each={items} by={(x) => x}>{(x) => <i>{x}</i>}</For>`],
    ['Show', 'when', `<Show when={items}><i /></Show>`],
    ['Match', 'when', `<Switch><Match when={items}><i /></Match></Switch>`],
  ])('reports <%s %s> without a fix (a package built without the compiler needs the signal)', (_, prop, jsx) => {
    const [found, ...others] = lint(`${HEAD}const items = signal([1])\nexport const A = () => ${jsx}`)
    expect(others).toEqual([])
    expect(found!.fix).toBeUndefined()
    expect(found!.message).toContain(`\`${prop}={items()}\` is read once`)
  })

  // The compiler reads a bare signal inside a function nested in JSX on every
  // element path, so the fix is safe there too — compiled before and after.
  it.each([
    ['handler on a component', `<Button onClick={() => n.set(n + 1)}>+</Button>`, 'n.set(n() + 1)'],
    ['handler on a template element', `<button onClick={() => console.log(n)}>x</button>`, 'console.log(n())'],
    ['handler on a childless element', `<div onClick={() => n.set(n + 1)} />`, 'n.set(n() + 1)'],
    ['handler on a spread-carrying element', `<b {...rest} onClick={() => use(n)}>x</b>`, 'use(n())'],
    ['ref callback', `<i ref={(el) => { el.title = String(n) }} />`, 'String(n())'],
    ['render prop', `<List render={() => n + 1} />`, 'n() + 1'],
    ['function child of a component', `<Box>{() => n + 1}</Box>`, 'n() + 1'],
    ['two levels deep', `<Button onClick={() => [1].forEach(() => use(n))} />`, 'use(n())'],
  ])('a bare signal inside a function in JSX — %s: fixed, same compiled output', (_, jsx, expected) => {
    expect(fixSame(`const n = signal(0)\nconst rest = {}\nexport const A = () => ${jsx}`)).toContain(expected)
  })

  it.each([
    ['called read', `const n = signal(0)\nexport const A = () => <div>{n()}</div>`],
    ['accessor', `const n = signal(0)\nexport const A = () => <div>{() => n()}</div>`],
    [
      'signal API',
      `const n = signal(0)\nexport const A = () => <button onClick={() => n.set(n() + 1)}>{n.peek()}</button>`,
    ],
    [
      'object shorthand (identity)',
      `const n = signal(0)\nexport const A = () => <Comp data={{ n }} />`,
    ],
    ['spread', `const bag = signal({})\nexport const A = () => <Comp {...bag} />`],
    ['handler value', `const h = signal(0)\nexport const A = () => <Comp onPick={h} />`],
    ['ref value', `const el = signal(null)\nexport const A = () => <div ref={el} />`],
    ['outside JSX', `const n = signal(0)\nexport const f = () => console.log(n)`],
    [
      'let binding (not tracked by the compiler)',
      `let n = signal(0)\nexport const A = () => <div>{n}</div>`,
    ],
    ['object field', `const s = { n: signal(0) }\nexport const A = () => <div>{s.n}</div>`],
    [
      'hook result',
      `const { data } = useQuery(() => ({}))\nexport const A = () => <div>{data}</div>`,
    ],
    ['parameter', `export function Row(n: () => number) {\n  return <div>{n}</div>\n}`],
    ['imported name', `import { n } from './store'\nexport const A = () => <div>{n}</div>`],
    [
      'name bound twice (scope-blind collection)',
      `const n = signal(0)\nexport function A() {\n  const n = 5\n  return <div>{n}</div>\n}`,
    ],
    [
      'createSelector result',
      `import { createSelector } from '@pyreon/reactivity'\nconst s = signal(1)\nconst isSel = createSelector(s)\nexport const A = () => <div>{isSel}</div>`,
    ],
  ])('leaves %s alone', (_, body) => {
    expect(flagged(body)).toEqual([])
  })

  it('sees only value reads: declarations, keys, labels, types and exports are not reads', () => {
    const body = [
      'const n = signal(0)',
      'type T = typeof n',
      'export { n }',
      'class Box {',
      '  n = 1',
      '}',
      'const o = { n: 1 }',
      'const read = () => n',
      'n: for (const x of [1]) {',
      '  break n',
      '}',
      'export const A = () => <div xlink:href={n}>{[n, , o.n]}</div>',
    ].join('\n')
    expect(flagged(body).map((f) => f.text)).toEqual(['n', 'n'])
  })

  it('leaves writes and typeof alone inside JSX', () => {
    expect(
      flagged(
        `const n = signal(0)\nexport const A = () => <i onClick={() => (n = 1 as never)}>{typeof n}</i>`,
      ),
    ).toEqual([])
  })

  it('treats every other binding form as ambiguous (scope-blind collection)', () => {
    const shapes = [
      `const { n } = { n: 1 }`,
      `const { ...n } = {}`,
      `const [, n] = [0, 1]`,
      `const [n = 1] = []`,
      `const [...n] = []`,
      `class n {}`,
      `try {} catch (n) {}`,
      `import n from './n'`,
      `import * as n from './n'`,
      `function f(n: number) { return n }`,
      `class C { constructor(private n: number) {} }`,
    ]
    for (const shape of shapes) {
      expect(
        flagged(`const n = signal(0)\n${shape}\nexport const A = () => <div>{n}</div>`),
        shape,
      ).toEqual([])
    }
  })

  it('skips test files and Plain Mode files', () => {
    const body = `const n = signal(0)\nexport const A = () => <div>{n}</div>`
    expect(flagged(body, undefined, '/p/src/a.test.tsx')).toEqual([])
    expect(flagged(body, undefined, '/p/src/__tests__/a.tsx')).toEqual([])
    expect(flagged(`'use plain'\n${body}`)).toEqual([])
  })

  it('skips files the Pyreon compiler does not lower (a foreign JSX source, a compat project)', () => {
    const body = `const n = signal(0)\nexport const A = () => <div>{n}</div>`
    expect(lint(`/** @jsxImportSource react */\n${HEAD}${body}`)).toEqual([])
    expect(lint(`/** @jsxImportSource @pyreon/core */\n${HEAD}${body}`)).toHaveLength(1)
    // The JSX transform reads that comment above the first statement only.
    expect(lint(`${HEAD}/** @jsxImportSource react */\n${body}`)).toHaveLength(1)

    const dir = mkdtempSync(join(tmpdir(), 'csr-compat-'))
    try {
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ dependencies: { '@pyreon/react-compat': '*' } }),
      )
      expect(flagged(body, undefined, join(dir, 'src', 'a.tsx'))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('pyreon/consistent-signal-read — form: bare', () => {
  it.each([
    ['JSX child', `const n = signal(0)\nexport const A = () => <div>{n()}</div>`, `<div>{n}</div>`],
    [
      'DOM attribute',
      `const busy = signal(false)\nexport const A = () => <button disabled={busy()}>x</button>`,
      `disabled={busy}`,
    ],
    ['fragment child', `const n = signal(0)\nexport const A = () => <>{n()}</>`, `<>{n}</>`],
    [
      'component child',
      `const n = signal(0)\nexport const A = () => <Text>{n()}</Text>`,
      `<Text>{n}</Text>`,
    ],
  ])('%s: fixed to the bare form, same compiled output', (_, body, expected) => {
    expect(fixSame(body, 'bare')).toContain(expected)
  })

  it('goes by the import: called form and bare form', () => {
    for (const [form, read] of [['bare', 'n()'], ['called', 'n']] as const) {
      const use = `const n = signal(0)\nexport const A = () => <p>{${read}}</p>`
      expect(lint(HEAD + use, form)[0]?.fix, form).toBeDefined()
      expect(lint(use, form).map((d) => d.fix), form).toEqual([undefined])
      expect(lint(`import { signal } from 'alien-signals'\n${use}`, form), form).toEqual([])
    }
  })

  it.each([
    [
      'component prop (bare would not type-check)',
      `const n = signal('a')\nexport const A = () => <Comp value={n()} />`,
    ],
    [
      'expression (bare would not type-check)',
      `const n = signal(0)\nexport const A = () => <div>{n() + 1}</div>`,
    ],
    [
      'style value',
      `const c = signal('red')\nexport const A = () => <div style={{ color: c() }} />`,
    ],
    [
      'handler body',
      `const n = signal(0)\nexport const A = () => <button onClick={() => n.set(n() + 1)}>x</button>`,
    ],
    ['accessor', `const n = signal(0)\nexport const A = () => <div>{() => n()}</div>`],
    ['bare already', `const n = signal(0)\nexport const A = () => <div>{n}</div>`],
    ['ambiguous name', `import { n } from './x'\nexport const A = () => <div>{n()}</div>`],
  ])('leaves %s alone', (_, body) => {
    expect(flagged(body, 'bare')).toEqual([])
  })
})
