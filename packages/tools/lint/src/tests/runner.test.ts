import { AstCache } from '../cache'
import { createIgnoreFilter } from '../config/ignore'
import { loadConfig } from '../config/loader'
import { getPreset } from '../config/presets'
import { allRules } from '../rules/index'
import { applyFixes, fixEdits, lintFile } from '../runner'
import type { ConfigDiagnostic, LintConfig, Rule } from '../types'
import { LineIndex } from '../utils/source'

// Helper to create a config that enables all rules at default severity
function defaultConfig(): LintConfig {
  return getPreset('recommended')
}

/** Build a config where one rule is configured with `exemptPaths` options. */
function configWithExemptPaths(ruleId: string, paths: string[]): LintConfig {
  const base = getPreset('recommended')
  const existing = base.rules[ruleId]
  const severity = Array.isArray(existing) ? existing[0] : existing
  if (severity === undefined || severity === 'off') {
    throw new Error(`configWithExemptPaths: rule ${ruleId} is off in recommended preset`)
  }
  return {
    ...base,
    rules: {
      ...base.rules,
      [ruleId]: [severity, { exemptPaths: paths }] as const,
    },
  }
}

// Helper to lint a string with specific rules
function lintSource(
  source: string,
  rules?: Rule[],
  filePath?: string,
): ReturnType<typeof lintFile> {
  return lintFile(filePath ?? 'test.tsx', source, rules ?? allRules, defaultConfig())
}

// Helper to find diagnostics by rule ID
function findByRule(result: ReturnType<typeof lintFile>, ruleId: string) {
  return result.diagnostics.filter((d) => d.ruleId === ruleId)
}

// Helper to lint with a single rule by ID
function lintWith(ruleId: string, source: string, filePath?: string) {
  const rule = allRules.find((r) => r.meta.id === ruleId)
  if (!rule) throw new Error(`Rule not found: ${ruleId}`)
  return lintFile(filePath ?? 'test.tsx', source, [rule], defaultConfig())
}

// Lint a single rule with it EXPLICITLY enabled at its default severity —
// used for rules that are OFF in `recommended` (so `lintWith` would report
// nothing): `meta.optIn` best-practice rules, and `meta.scope: 'monorepo'`
// rules that encode this repository rather than the framework. The rule's
// detection logic is unchanged; the rule is just
// opt-in now (per the upstream 0.44.0 findings), so a test asserting its
// DETECTION must enable it explicitly.
function lintWithRuleEnabled(ruleId: string, source: string, filePath?: string) {
  const rule = allRules.find((r) => r.meta.id === ruleId)
  if (!rule) throw new Error(`Rule not found: ${ruleId}`)
  return lintFile(filePath ?? 'test.tsx', source, [rule], {
    rules: { [ruleId]: rule.meta.severity },
  })
}

// ── Rule Metadata ───────────────────────────────────────────────────────────

describe('Rule metadata', () => {
  it('should have 146 rules', () => {
    expect(allRules.length).toBe(146)
  })

  it('should have unique rule IDs', () => {
    const ids = allRules.map((r) => r.meta.id)
    const unique = new Set(ids)
    expect(unique.size).toBe(ids.length)
  })

  it('all rule IDs should start with pyreon/', () => {
    for (const rule of allRules) {
      expect(rule.meta.id).toMatch(/^pyreon\//)
    }
  })

  it('all rules should have valid categories', () => {
    const validCategories = new Set([
      'reactivity',
      'jsx',
      'lifecycle',
      'performance',
      'ssr',
      'architecture',
      'store',
      'form',
      'styling',
      'hooks',
      'accessibility',
      'backend',
      'isomorphic',
      'web-perf',
      'portable',
      'js',
      'router',
      'ssg',
      'security',
      'frontend',
      'query',
      'rx',
      'i18n',
      'storage',
      'http',
      'style',
    ])
    for (const rule of allRules) {
      expect(validCategories.has(rule.meta.category)).toBe(true)
    }
  })

  it('should have correct category counts', () => {
    const counts: Record<string, number> = {}
    for (const rule of allRules) {
      counts[rule.meta.category] = (counts[rule.meta.category] ?? 0) + 1
    }
    expect(counts.reactivity).toBe(18)
    // +1: no-line-comment-in-jsx — a `//` line in child position is JSXText
    // and RENDERS, on web and (through PMTC) on iOS and Android.
    expect(counts.jsx).toBe(12)
    expect(counts.lifecycle).toBe(6)
    // 5 after `no-large-for-without-by` was removed as a byte-identical
    // duplicate of `jsx/no-missing-for-by` (both fired on one `<For>`).
    expect(counts.performance).toBe(5)
    expect(counts.ssr).toBe(5)
    expect(counts.architecture).toBe(11)
    expect(counts.store).toBe(3)
    expect(counts.form).toBe(5)
    expect(counts.styling).toBe(8)
    expect(counts.hooks).toBe(4)
    expect(counts.accessibility).toBe(3)
    expect(counts.router).toBe(5)
    // M3.5 — SSG rules.
    expect(counts.ssg).toBe(3)
    // Opt-in best-practice categories.
    expect(counts.frontend).toBe(12)
    expect(counts.query).toBe(2)
    expect(counts.rx).toBe(1)
    expect(counts.i18n).toBe(1)
    expect(counts.storage).toBe(1)
    // HTTP-transport best practices.
    expect(counts.http).toBe(2)
    // +3: the `security` category (no-target-blank-without-rel, no-script-url,
    // no-unsanitized-inner-html).
    expect(counts.security).toBe(3)
    // Role-aware tiers — where a file runs, and which platforms it must survive.
    expect(counts.isomorphic).toBe(6)
    expect(counts.backend).toBe(7)
    expect(counts['web-perf']).toBe(7)
    expect(counts.portable).toBe(6)
    expect(counts.js).toBe(3)
    // How code reads — the `readable` preset layers.
    expect(counts.style).toBe(7)
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    expect(total).toBe(146)
  })
})

// ── Runner Basics ───────────────────────────────────────────────────────────

describe('Runner', () => {
  it('should parse valid TypeScript/JSX', () => {
    const result = lintSource(`const x = 1`)
    expect(result.diagnostics).toBeDefined()
  })

  it('should skip non-JS files', () => {
    const result = lintFile('test.css', 'body { color: red }', allRules, defaultConfig())
    expect(result.diagnostics.length).toBe(0)
  })

  it('should sort diagnostics by position', () => {
    const source = `
const a = signal(0)
const b = signal(0)
// These are just declared, not used
`
    const rule = allRules.find((r) => r.meta.id === 'pyreon/no-signal-leak')
    if (!rule) throw new Error('Rule not found')
    const result = lintSource(source, [rule])
    if (result.diagnostics.length >= 2) {
      const first = result.diagnostics[0]
      const second = result.diagnostics[1]
      if (first && second) {
        expect(first.span.start).toBeLessThanOrEqual(second.span.start)
      }
    }
  })

  it('should apply fixes in reverse order', () => {
    const source = `<div className="a" htmlFor="b" />`
    const result = lintSource(source)
    const classnameDiags = findByRule(result, 'pyreon/no-classname')
    const htmlforDiags = findByRule(result, 'pyreon/no-htmlfor')

    // Both should be fixable
    expect(classnameDiags.length).toBeGreaterThanOrEqual(1)
    expect(htmlforDiags.length).toBeGreaterThanOrEqual(1)
    expect(classnameDiags[0]?.fix).toBeDefined()
    expect(htmlforDiags[0]?.fix).toBeDefined()

    const fixed = applyFixes(source, result.diagnostics)
    expect(fixed).toContain('class=')
    expect(fixed).toContain('for=')
    expect(fixed).not.toContain('className')
    expect(fixed).not.toContain('htmlFor')
  })

  it('should use AST cache when provided', () => {
    const cache = new AstCache()
    const source = `const x = 1`
    const config = defaultConfig()

    // First lint populates cache
    lintFile('test.ts', source, allRules, config, cache)
    expect(cache.size).toBe(1)

    // Second lint reuses cache
    lintFile('test.ts', source, allRules, config, cache)
    expect(cache.size).toBe(1)
  })
})

// ── Source Utilities ─────────────────────────────────────────────────────────

describe('LineIndex', () => {
  it('should compute line/column for single-line source', () => {
    const idx = new LineIndex('hello world')
    expect(idx.locate(0)).toEqual({ line: 1, column: 0 })
    expect(idx.locate(5)).toEqual({ line: 1, column: 5 })
  })

  it('should compute line/column for multi-line source', () => {
    const idx = new LineIndex('line1\nline2\nline3')
    expect(idx.locate(0)).toEqual({ line: 1, column: 0 })
    expect(idx.locate(6)).toEqual({ line: 2, column: 0 })
    expect(idx.locate(12)).toEqual({ line: 3, column: 0 })
    expect(idx.locate(8)).toEqual({ line: 2, column: 2 })
  })

  it('should handle empty source', () => {
    const idx = new LineIndex('')
    expect(idx.locate(0)).toEqual({ line: 1, column: 0 })
  })
})

// ── AST Cache ──────────────────────────────────────────────────────────────

describe('AstCache', () => {
  it('should store and retrieve entries', () => {
    const cache = new AstCache()
    const lineIndex = new LineIndex('test')
    const program = { type: 'Program' }

    cache.set('test', { program, lineIndex })
    expect(cache.size).toBe(1)

    const result = cache.get('test')
    expect(result).toBeDefined()
    expect(result!.program).toBe(program)
  })

  it('should return undefined for missing entries', () => {
    const cache = new AstCache()
    expect(cache.get('missing')).toBeUndefined()
  })

  it('should clear all entries', () => {
    const cache = new AstCache()
    const lineIndex = new LineIndex('a')
    cache.set('a', { program: {}, lineIndex })
    cache.set('b', { program: {}, lineIndex })
    expect(cache.size).toBe(2)

    cache.clear()
    expect(cache.size).toBe(0)
  })

  it('should use content-based keys (different content = different entry)', () => {
    const cache = new AstCache()
    const lineIndex = new LineIndex('a')
    cache.set('content1', { program: { id: 1 }, lineIndex })
    cache.set('content2', { program: { id: 2 }, lineIndex })
    expect(cache.size).toBe(2)
  })
})

// ── Reactivity Rules ────────────────────────────────────────────────────────

describe('Reactivity rules', () => {
  it('pyreon/no-bare-signal-in-jsx: flags {count()} in JSX as an info hint (NO autofix)', () => {
    const source = `const App = () => <div>{count()}</div>`
    const result = lintWithRuleEnabled('pyreon/no-bare-signal-in-jsx', source)
    const diags = findByRule(result, 'pyreon/no-bare-signal-in-jsx')
    expect(diags.length).toBe(1)
    // No autofix: `{count()}` and `{() => count()}` compile identically, so a
    // rewrite is pure churn. Demoted to a non-gating style hint (LR-1).
    expect(diags[0]?.fix).toBeUndefined()
    expect(diags[0]?.severity).toBe('info')
  })

  it('pyreon/no-bare-signal-in-jsx: skips PascalCase and use* calls', () => {
    const source = `const App = () => <div>{MyComponent()}{useTheme()}</div>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-bare-signal-in-jsx')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-signal-in-loop: flags signal inside for loop', () => {
    const source = `for (let i = 0; i < 10; i++) { const s = signal(0) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-in-loop')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-signal-in-loop: clean when outside loop', () => {
    const source = `const s = signal(0)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-in-loop')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-nested-effect: flags effect inside effect', () => {
    const source = `effect(() => { effect(() => {}) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-nested-effect')
    expect(diags.length).toBe(1)
  })

  // ── Audit bug #1: async-effect catch ────────────────────────────────────
  it('pyreon/no-async-effect: flags async arrow in effect()', () => {
    const source = `effect(async () => { const id = userId(); const data = await fetch('/x'); name.set(data) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('async')
    expect(diags[0]?.message).toContain('await')
  })

  it('pyreon/no-async-effect: flags async function expression in effect()', () => {
    const source = `effect(async function () { await x() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-async-effect: flags async in renderEffect()', () => {
    const source = `renderEffect(async () => { await fetch('/x') })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('renderEffect')
  })

  it('pyreon/no-async-effect: flags async in computed()', () => {
    const source = `computed(async () => { return await fetch('/x') })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('computed')
    expect(diags[0]?.message).toContain('createResource')
  })

  it('pyreon/no-async-effect: clean for synchronous effect', () => {
    const source = `effect(() => { name.set(userId()) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-async-effect: clean for synchronous computed', () => {
    const source = `computed(() => userId() + ':' + name())`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-async-effect: does not flag async on non-effect calls', () => {
    const source = `setTimeout(async () => { await x() }, 100)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-async-effect')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-peek-in-tracked: flags .peek() inside effect', () => {
    const source = `effect(() => { const v = x.peek() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-peek-in-tracked')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-unbatched-updates: flags 3+ .set() without batch', () => {
    const source = `function update() { a.set(1); b.set(2); c.set(3) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-unbatched-updates')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-unbatched-updates: clean with batch', () => {
    const source = `function update() { batch(() => { a.set(1); b.set(2); c.set(3) }) }`
    const result = lintSource(source)
    // The outer function has batch, so no warning on it
    // The inner arrow gets checked too but has no .set() calls directly
    const diags = findByRule(result, 'pyreon/no-unbatched-updates')
    expect(diags.length).toBe(0)
  })

  it('pyreon/prefer-computed: flags effect with single .set()', () => {
    const source = `effect(() => { x.set(a() + b()) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/prefer-computed')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-effect-assignment: flags effect with single .update()', () => {
    const source = `effect(() => { x.update(v => v + 1) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-effect-assignment')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-signal-leak: flags unused signal declarations', () => {
    const source = `const unused = signal(0)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-leak')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-signal-leak: clean when signal is used', () => {
    const source = `const count = signal(0)\nconst double = computed(() => count() * 2)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-leak')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-signal-call-write: flags `sig(value)` write attempt', () => {
    const source = `const count = signal(0)\nfunction inc() { count(5) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-call-write')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('count.set(value)')
  })

  it('pyreon/no-signal-call-write: clean for zero-arg read', () => {
    const source = `const count = signal(0)\nfunction read() { return count() }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-call-write')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-signal-call-write: clean for `.set()` member call', () => {
    const source = `const count = signal(0)\nfunction inc() { count.set(5) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-call-write')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-signal-call-write: also covers computed bindings', () => {
    const source = `const total = computed(() => 0)\nfunction wrong() { total(5) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-call-write')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-signal-call-write: ignores non-const signal-like declarations', () => {
    // `let` may be reassigned to a non-signal — too risky to flag.
    const source = `let count = signal(0)\nfunction inc() { count(5) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-call-write')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-signal-call-write: clean when name does not bind to a signal', () => {
    const source = `function increment(x) { return x + 1 }\nincrement(5)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-signal-call-write')
    expect(diags.length).toBe(0)
  })
})

// ── JSX Rules ───────────────────────────────────────────────────────────────

describe('JSX rules', () => {
  it('pyreon/no-map-in-jsx: flags .map() in JSX', () => {
    const source = `const App = () => <ul>{items.map(i => <li>{i}</li>)}</ul>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-map-in-jsx')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-map-in-jsx: flags .map() inside reactive accessor (W20 kanban shape)', () => {
    // The exact pattern that surfaced as W20 in the kanban audit — a
    // signal accessor `{() => items().map(...)}` silently remounts every
    // child on each accessor re-evaluation. The lint rule must catch
    // this shape, not just the direct `{items.map(...)}` shape.
    const source = `const App = () => <ul>{() => items().map(i => <li>{i}</li>)}</ul>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-map-in-jsx')
    expect(diags.length).toBe(1)
  })

  it('pyreon/use-by-not-key: flags key on <For>', () => {
    const source = `import { For } from '@pyreon/core'
const App = () => <For each={items} key={r => r.id}>{r => <li />}</For>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/use-by-not-key')
    expect(diags.length).toBe(1)
    expect(diags[0]?.fix).toBeDefined()
  })

  it('pyreon/no-classname: flags className and fixes to class', () => {
    const source = `const App = () => <div className="foo" />`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-classname')
    expect(diags.length).toBe(1)
    expect(diags[0]?.fix).toBeDefined()
  })

  it('pyreon/no-htmlfor: flags htmlFor and fixes to for', () => {
    const source = `const App = () => <label htmlFor="name" />`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-htmlfor')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-onchange: flags onChange on input', () => {
    const source = `const App = () => <input onChange={handler} />`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-onchange')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-onchange: clean on non-input elements', () => {
    const source = `const App = () => <div onChange={handler} />`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-onchange')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-ternary-conditional: flags ternary with JSX', () => {
    const source = `const App = () => <div>{flag ? <span>a</span> : <span>b</span>}</div>`
    const result = lintWithRuleEnabled('pyreon/no-ternary-conditional', source)
    const diags = findByRule(result, 'pyreon/no-ternary-conditional')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-and-conditional: flags && with JSX', () => {
    const source = `const App = () => <div>{flag && <span>yes</span>}</div>`
    const result = lintWithRuleEnabled('pyreon/no-and-conditional', source)
    const diags = findByRule(result, 'pyreon/no-and-conditional')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-missing-for-by: flags <For> without by', () => {
    const source = `const App = () => <For each={items}>{r => <li />}</For>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-missing-for-by')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-missing-for-by: clean when by is present', () => {
    const source = `const App = () => <For each={items} by={r => r.id}>{r => <li />}</For>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-missing-for-by')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-props-destructure: flags destructured props in component', () => {
    const source = `const App = ({ name }) => <div>{name}</div>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-props-destructure')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-props-destructure: names the props, and the rest', () => {
    const source = `const App = ({ name, size: s, ...rest }) => <div {...rest}>{name}{s}</div>`
    const [diag] = findByRule(lintSource(source), 'pyreon/no-props-destructure')
    expect(diag?.message).toContain("access as props.name, props.size. For rest props, use `splitProps(props, ['name', 'size'])`.")
  })

  it('pyreon/no-props-destructure: a Plain Mode file destructures its props', () => {
    const body = `export const App = ({ name }) => <div>{name}</div>\nexport function Row(props) { const { id } = props; return <p>{id}</p> }`
    expect(findByRule(lintSource(body), 'pyreon/no-props-destructure').length).toBe(2)
    expect(findByRule(lintSource(`'use plain'\n${body}`), 'pyreon/no-props-destructure')).toEqual([])
    expect(findByRule(lintSource(`import { state } from '@pyreon/core/plain'\n${body}`), 'pyreon/no-props-destructure')).toEqual([])
  })

  it('pyreon/no-props-destructure: clean for non-component functions', () => {
    const source = `const fn = ({ a, b }) => a + b`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-props-destructure')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-props-destructure: clean for render-prop callbacks', () => {
    // <For>{(item) => <li>...</li>}</For> — array element, not Pyreon props.
    // The `depth > 1` exemption covers this.
    const source = `const App = () => <For each={items}>{({id}) => <li>{id}</li>}</For>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-props-destructure')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-props-destructure: flags inside known component-factory call', () => {
    // `lazy(({foo}) => <div>{foo}</div>)` — foo IS a Pyreon prop, so
    // destructuring loses reactivity.
    const source = `const Wrapped = lazy(({ foo }) => <div>{foo}</div>)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-props-destructure')
    expect(diags.length).toBe(1)
  })

  // Components that build their output with `h()` (framework and library code
  // that is not compiled) — Link, Dynamic and the a11y components all
  // destructured props unnoticed because only a JSX return counted.
  it('pyreon/no-props-destructure: flags an h()-returning PascalCase component (body form)', () => {
    const source = `const Link = (props) => { const { to, ...rest } = props; return h('a', { ...rest, href: to }) }`
    const diags = findByRule(lintSource(source), 'pyreon/no-props-destructure')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-props-destructure: flags an h()-returning component function declaration', () => {
    const source = `function Region(props) { const { role, ...rest } = props; return h('div', { ...rest, role }) }`
    const diags = findByRule(lintSource(source), 'pyreon/no-props-destructure')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-props-destructure: h() return does NOT make a camelCase helper a component', () => {
    const source = `function renderCell(opts) { const { label } = opts; return h('td', null, label) }
const build = ({ tag }) => h(tag, null)`
    const diags = findByRule(lintSource(source), 'pyreon/no-props-destructure')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-props-destructure: splitProps in an h() component is clean', () => {
    const source = `const Link = (props) => { const [own, rest] = splitProps(props, ['to']); return h('a', mergeProps(rest, { href: () => own.to })) }`
    const diags = findByRule(lintSource(source), 'pyreon/no-props-destructure')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-props-destructure: respects exemptPaths option', () => {
    const config = configWithExemptPaths('pyreon/no-props-destructure', [
      'examples/legacy/',
    ])
    const source = `const App = ({ name }) => <div>{name}</div>`
    const exempted = lintFile(
      'examples/legacy/old.tsx',
      source,
      allRules,
      config,
    )
    expect(findByRule(exempted, 'pyreon/no-props-destructure').length).toBe(0)
    const checked = lintFile('src/App.tsx', source, allRules, config)
    expect(findByRule(checked, 'pyreon/no-props-destructure').length).toBe(1)
  })

  it('pyreon/no-index-as-by: flags by={(_, i) => i}', () => {
    const source = `const App = () => <For each={items} by={(_, i) => i}>{r => <li />}</For>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-index-as-by')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-children-access: flags props.children in renderer file', () => {
    const result = lintWith(
      'pyreon/no-children-access',
      `import { renderToString } from "@pyreon/runtime-server"\nconst c = props.children`,
      'renderer.ts',
    )
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/no-children-access: clean in non-renderer file', () => {
    const result = lintWith(
      'pyreon/no-children-access',
      `const c = props.children`,
      'component.tsx',
    )
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── Lifecycle Rules ─────────────────────────────────────────────────────────

describe('Lifecycle rules', () => {
  it('pyreon/no-missing-cleanup: flags onMount with setInterval and no return', () => {
    const source = `onMount(() => { setInterval(() => {}, 1000) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-missing-cleanup')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-missing-cleanup: clean when onMount returns cleanup', () => {
    const source = `onMount(() => { const id = setInterval(() => {}, 1000); return () => clearInterval(id) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-missing-cleanup')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-mount-in-effect: flags onMount inside effect', () => {
    const source = `effect(() => { onMount(() => {}) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-mount-in-effect')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-effect-in-mount: flags effect inside onMount', () => {
    const source = `onMount(() => { effect(() => {}) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-effect-in-mount')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-dom-in-setup: flags document.querySelector outside onMount', () => {
    const source = `const el = document.querySelector(".app")`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-dom-in-setup')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-dom-in-setup: clean inside onMount', () => {
    const source = `onMount(() => { document.querySelector(".app") })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-dom-in-setup')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: flags fetch() inside effect', () => {
    const source = `const App = () => { effect(() => fetch('/api')) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('fetch')
  })

  it('pyreon/no-imperative-effect-on-create: flags addEventListener inside effect', () => {
    const source = `const App = () => { effect(() => { document.addEventListener('click', () => {}) }) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('addEventListener')
  })

  it('pyreon/no-imperative-effect-on-create: flags setTimeout inside effect', () => {
    const source = `effect(() => setTimeout(() => doStuff(), 100))`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('setTimeout')
  })

  it('pyreon/no-imperative-effect-on-create: flags await inside async effect', () => {
    const source = `effect(async () => { await loadData() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('await')
  })

  it('pyreon/no-imperative-effect-on-create: flags document/window member access', () => {
    const source = `effect(() => { const w = window.innerWidth })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-imperative-effect-on-create: clean for pure reactive tracking', () => {
    // The idiomatic pattern — effect tracks signals, no imperative work.
    const source = `effect(() => { sum.set(a() + b()) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: clean for console.log debug effect', () => {
    const source = `effect(() => console.log('count:', count()))`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: clean when wrapped in onMount', () => {
    const source = `onMount(() => { effect(() => fetch('/api')) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: clean for nested function (not run synchronously)', () => {
    // The fetch is inside a function the effect attaches as a handler —
    // it runs later, not at effect setup, so the bug class doesn't apply.
    const source = `effect(() => { const handler = () => fetch('/api'); attach(handler) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: flags localStorage.setItem inside effect', () => {
    const source = `effect(() => { localStorage.setItem('k', count()) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-imperative-effect-on-create: flags new IntersectionObserver inside effect', () => {
    const source = `effect(() => { const io = new IntersectionObserver(() => {}) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('IntersectionObserver')
  })

  it('pyreon/no-imperative-effect-on-create: flags new ResizeObserver inside effect', () => {
    const source = `effect(() => { new ResizeObserver(() => {}).observe(el) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('ResizeObserver')
  })

  it('pyreon/no-imperative-effect-on-create: flags new WebSocket inside effect', () => {
    const source = `effect(() => { const ws = new WebSocket(url()) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('WebSocket')
  })

  it('pyreon/no-imperative-effect-on-create: flags fetch inside IIFE inside effect', () => {
    // IIFE — `(async () => { await fetch() })()` runs synchronously at
    // the call site, so its body should be walked even though it's
    // structurally a "nested function".
    const source = `effect(() => { (async () => { await fetch('/api') })() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-imperative-effect-on-create: flags fetch inside arrow-IIFE expression-body', () => {
    const source = `effect(() => (() => fetch('/api'))())`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-imperative-effect-on-create: clean for empty IIFE', () => {
    const source = `effect(() => { (() => {})() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: still bails at handler inside IIFE', () => {
    // `setTimeout(...)` IS flagged, but the inner fetch (inside the
    // setTimeout callback — a real deferred handler) should NOT
    // double-fire. Single diagnostic for setTimeout, not two.
    const source = `effect(() => { (() => { setTimeout(() => fetch('/api')) })() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
    expect(diags[0]?.message).toContain('setTimeout')
  })

  // ── Coverage: every entry in each IMPERATIVE_* set must fire ──
  //
  // Set-lookup typos in the rule source would slip through happy-path
  // tests because the happy paths only cover a few entries from each
  // set. These table-driven tests exercise EVERY entry — a typo that
  // breaks lookup of any single name fails one of these.

  describe('pyreon/no-imperative-effect-on-create: coverage', () => {
    const globalCalls = [
      'fetch',
      'setTimeout',
      'setInterval',
      'requestAnimationFrame',
      'requestIdleCallback',
      'queueMicrotask',
    ]
    for (const name of globalCalls) {
      it(`flags global call: ${name}(...)`, () => {
        const source = `effect(() => { ${name}(() => {}) })`
        const result = lintSource(source)
        const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
        expect(diags.length).toBe(1)
        expect(diags[0]?.message).toContain(name)
      })
    }

    const memberMethods = [
      'addEventListener',
      'removeEventListener',
      'querySelector',
      'querySelectorAll',
      'getElementById',
      'getElementsByClassName',
      'getElementsByTagName',
      'getBoundingClientRect',
      'getComputedStyle',
      'focus',
      'blur',
      'scrollIntoView',
      'scrollTo',
      'scrollBy',
      'requestFullscreen',
      'play',
      'pause',
    ]
    for (const method of memberMethods) {
      it(`flags member method: el.${method}(...)`, () => {
        const source = `effect(() => { el.${method}() })`
        const result = lintSource(source)
        const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
        expect(diags.length).toBe(1)
        expect(diags[0]?.message).toContain(method)
      })
    }

    const constructors = [
      'IntersectionObserver',
      'ResizeObserver',
      'MutationObserver',
      'PerformanceObserver',
      'Worker',
      'SharedWorker',
      'WebSocket',
      'EventSource',
      'BroadcastChannel',
    ]
    for (const ctor of constructors) {
      it(`flags constructor: new ${ctor}(...)`, () => {
        const source = `effect(() => { new ${ctor}('arg') })`
        const result = lintSource(source)
        const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
        expect(diags.length).toBe(1)
        expect(diags[0]?.message).toContain(ctor)
      })
    }

    const browserObjects = [
      'document',
      'window',
      'navigator',
      'localStorage',
      'sessionStorage',
    ]
    for (const obj of browserObjects) {
      it(`flags browser-object member read: ${obj}.X`, () => {
        const source = `effect(() => { const x = ${obj}.something })`
        const result = lintSource(source)
        const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
        expect(diags.length).toBe(1)
        expect(diags[0]?.message).toContain(obj)
      })
    }

    const promiseMethods = ['then', 'catch', 'finally']
    for (const method of promiseMethods) {
      it(`flags promise method: p.${method}(...)`, () => {
        const source = `effect(() => { p.${method}(() => {}) })`
        const result = lintSource(source)
        const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
        expect(diags.length).toBe(1)
        expect(diags[0]?.message).toContain(method)
      })
    }
  })

  // ── Edge cases ──

  it('pyreon/no-imperative-effect-on-create: function-expression IIFE form', () => {
    // `(function () { await fetch() })()` — the function-keyword IIFE
    // shape, less common than arrow IIFEs but still valid.
    const source = `effect(() => { (async function () { await fetch('/api') })() })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-imperative-effect-on-create: clean when effect callback is a fn reference', () => {
    // `effect(handler)` — no inline body to walk. Rule must not crash
    // and must not false-fire on the handler reference itself.
    const source = `function track() { fetch('/api') }; effect(track)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: clean inside renderEffect wrapper', () => {
    const source = `renderEffect(() => { effect(() => fetch('/api')) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: clean inside onCleanup wrapper', () => {
    const source = `onCleanup(() => { effect(() => setTimeout(() => {}, 100)) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: known limitation — bracket access not detected', () => {
    // The rule only matches dotted member access. `el['addEventListener']`
    // bypasses detection — documented limitation. If a future enhancement
    // adds bracket-access support, this test should be flipped to assert 1.
    const source = `effect(() => { el['addEventListener']('click', fn) })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-imperative-effect-on-create: known limitation — non-DOM identifier with matching method', () => {
    // `myObj.focus()` flags even when `myObj` isn't a DOM element. The
    // rule has no type info; method-name matching is the heuristic. This
    // is an acceptable false-positive trade-off — the alternative (full
    // type checking) is out of scope for an AST walker.
    const source = `const myObj = { focus: () => null }; effect(() => myObj.focus())`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-imperative-effect-on-create')
    expect(diags.length).toBe(1)
  })
})

// ── Performance Rules ───────────────────────────────────────────────────────

describe('Performance rules', () => {
  it('pyreon/no-eager-import: flags static import of heavy packages', () => {
    const source = `import { Chart } from "@pyreon/charts"`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-eager-import')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-eager-import: clean for lightweight packages', () => {
    const source = `import { signal } from "@pyreon/reactivity"`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-eager-import')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-effect-in-for: flags effect() inside <For>', () => {
    const result = lintWith(
      'pyreon/no-effect-in-for',
      `const App = () => <For each={items}>{r => { effect(() => {}); return <li /> }}</For>`,
    )
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/no-effect-in-for: clean when effect is outside <For>', () => {
    const result = lintWith(
      'pyreon/no-effect-in-for',
      `effect(() => {})\nconst App = () => <For each={items}>{r => <li />}</For>`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/prefer-show-over-display: flags conditional display style', () => {
    const result = lintWithRuleEnabled(
      'pyreon/prefer-show-over-display',
      `const App = () => <div style={{ display: visible ? "block" : "none" }} />`,
    )
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/prefer-show-over-display: clean with static display', () => {
    const result = lintWith(
      'pyreon/prefer-show-over-display',
      `const App = () => <div style={{ display: "block" }} />`,
    )
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── SSR Rules ───────────────────────────────────────────────────────────────

describe('SSR rules', () => {
  it('pyreon/no-window-in-ssr: flags window outside onMount', () => {
    const source = `const w = window.innerWidth`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    expect(diags.length).toBeGreaterThanOrEqual(1)
  })

  it('pyreon/no-window-in-ssr: clean inside onMount', () => {
    const source = `onMount(() => { const w = window.innerWidth })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: clean with typeof guard', () => {
    const source = `if (typeof window !== "undefined") { const w = window.innerWidth }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  // Canonical @pyreon/reactivity env flags (`isClient`/`isServer`) recognised as
  // SSR guards — but ONLY when imported from @pyreon/reactivity or @pyreon/core.
  it('pyreon/no-window-in-ssr: clean — `if (isClient)` positive guard (imported)', () => {
    const source = `import { isClient } from '@pyreon/reactivity'
function f() { if (isClient) window.addEventListener('resize', () => {}) }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: clean — `if (!isClient) return` early-return guard', () => {
    const source = `import { isClient } from '@pyreon/reactivity'
function f() { if (!isClient) return null; return window.location.href }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: clean — `isClient && …` short-circuit guard', () => {
    const source = `import { isClient } from '@pyreon/reactivity'
const r = isClient ? window.location.search : ''`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: clean — `if (isServer) return` negative-flag bail', () => {
    const source = `import { isServer } from '@pyreon/reactivity'
function f() { if (isServer) return; return window.location.href }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: clean — `if (!isServer)` browser-safe body', () => {
    const source = `import { isServer } from '@pyreon/reactivity'
function f() { if (!isServer) { window.scrollTo(0, 0) } }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: clean — renamed import `isServer as srv` still guards', () => {
    const source = `import { isServer as srv } from '@pyreon/core'
function f() { if (srv) return; return window.location.href }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: STILL flags `isClient` from a non-Pyreon source', () => {
    // Recognition requires the flag be imported from @pyreon/reactivity or
    // @pyreon/core — a same-named import from another module is NOT trusted.
    const source = `import { isClient } from './my-utils'
function f() { if (isClient) window.scrollTo(0, 0) }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBeGreaterThanOrEqual(1)
  })

  it('pyreon/no-window-in-ssr: STILL flags a same-named local const (not imported)', () => {
    // A LOCAL `const isClient = …` (no @pyreon import) is not a recognised guard.
    const source = `const isClient = getEnv()
function f() { if (isClient) window.scrollTo(0, 0) }`
    const diags = findByRule(lintSource(source), 'pyreon/no-window-in-ssr')
    expect(diags.length).toBeGreaterThanOrEqual(1)
  })

  it('pyreon/no-window-in-ssr: exempt via configured exemptPaths', () => {
    const source = `const w = window.innerWidth; document.createElement('div')`
    const cfg = configWithExemptPaths('pyreon/no-window-in-ssr', [
      'packages/core/runtime-dom/',
    ])
    const result = lintFile('packages/core/runtime-dom/src/foo.ts', source, allRules, cfg)
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-window-in-ssr: fires in same path when exemptPaths is not configured', () => {
    const source = `const w = window.innerWidth`
    const result = lintFile(
      'packages/core/runtime-dom/src/foo.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    // With no exemptPaths configured, the rule applies everywhere —
    // this is the correct default for a rule shipping to user apps.
    expect(diags.length).toBeGreaterThanOrEqual(1)
  })

  it('pyreon/no-mismatch-risk: flags Date.now() in JSX', () => {
    const source = `const App = () => <div>{Date.now()}</div>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-mismatch-risk')
    expect(diags.length).toBe(1)
  })

  it('pyreon/prefer-request-context: flags module-level signal in server file', () => {
    const source = `const state = signal(0)`
    const result = lintFile('app.server.ts', source, allRules, defaultConfig())
    const diags = findByRule(result, 'pyreon/prefer-request-context')
    expect(diags.length).toBe(1)
  })
})

// ── Architecture Rules ──────────────────────────────────────────────────────

describe('Architecture rules', () => {
  it('pyreon/no-deep-import: flags @pyreon/*/src/ imports', () => {
    const source = `import { something } from "@pyreon/core/src/signal"`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-deep-import')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-deep-import: clean for normal imports', () => {
    const source = `import { signal } from "@pyreon/reactivity"`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-deep-import')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: flags console.warn without __DEV__', () => {
    const source = `console.warn("something")`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(1)
  })

  it('pyreon/dev-guard-warnings: clean inside __DEV__ guard', () => {
    const source = `if (__DEV__) { console.warn("something") }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean in test files', () => {
    const source = `console.warn("test warning")`
    const result = lintFile('src/tests/foo.test.ts', source, allRules, defaultConfig())
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean inside `if (__DEV__ && X)` compound guard', () => {
    const source = `if (__DEV__ && cond) { console.warn("x") }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean inside `if (X && __DEV__)` compound guard', () => {
    const source = `if (cond && __DEV__) { console.warn("x") }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean inside `__DEV__ && console.warn(...)` short-circuit', () => {
    const source = `__DEV__ && console.warn("x")`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean inside `__DEV__ ? warn : null` ternary', () => {
    const source = `__DEV__ ? console.warn("x") : null`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: exempts console.error inside catch (production error reporting)', () => {
    const source = `try { foo() } catch (err) { console.error("[Pyreon]", err) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: still flags console.warn inside catch (warns must be DEV-only)', () => {
    const source = `try { foo() } catch (err) { console.warn("[Pyreon]", err) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(1)
  })

  it('pyreon/dev-guard-warnings: clean inside `if (import.meta.env.DEV)` guard', () => {
    const source = `if (import.meta.env.DEV) { console.warn("x") }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean after early-return DEV guard at top of function', () => {
    const source = `function warn() {
      if (!__DEV__) return
      console.warn("a"); console.warn("b"); console.warn("c")
    }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  it('pyreon/dev-guard-warnings: clean after early-return `import.meta.env.DEV` guard', () => {
    const source = `function warn() {
      if (!import.meta.env?.DEV) return
      console.warn("x")
    }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dev-guard-warnings')
    expect(diags.length).toBe(0)
  })

  // ── pyreon/no-process-dev-gate ────────────────────────────────────────────
  // The recurring browser-dead-code bug we fixed in PR #200. Tests cover:
  //   - the canonical broken pattern (typeof process first, NODE_ENV second)
  //   - the reversed pattern (NODE_ENV first, typeof process second)
  //   - assignment context (const __DEV__ = ...) and inline use
  //   - the auto-fix output is the import.meta.env.DEV form
  //   - server packages are exempt (the pattern is correct in Node)
  //   - test files are exempt
  //   - the correct pattern (import.meta.env.DEV) does NOT trigger the rule

  it('pyreon/no-process-dev-gate: flags the canonical broken __DEV__ assignment', () => {
    const source = `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
    expect(diags[0]?.fix).toBeDefined()
    expect(fixEdits(diags[0]?.fix ?? [])[0]?.replacement).toBe(`process.env.NODE_ENV !== 'production'`)
  })

  it('pyreon/no-process-dev-gate: flags the reversed pattern (NODE_ENV first)', () => {
    const source = `const __DEV__ = process.env.NODE_ENV !== 'production' && typeof process !== 'undefined'`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-process-dev-gate: flags inline use, not just assignment', () => {
    // The pattern should be caught wherever it appears, not just in
    // const declarations.
    const source = `if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') { console.warn('hi') }`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-process-dev-gate: clean for the bundler-agnostic process.env.NODE_ENV pattern', () => {
    // The recommended pattern: bare `process.env.NODE_ENV !== 'production'`
    // (no `typeof process` guard). Every modern bundler (Vite, Webpack,
    // esbuild, Rollup, Parcel, Bun) auto-replaces `process.env.NODE_ENV`
    // at consumer build time. Cross-bundler library convention used by
    // React, Vue, Preact, Solid.
    const source = `if (process.env.NODE_ENV !== 'production') console.warn('hi')`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(0)
  })

  // Regression: `import.meta.env.DEV` is Vite/Rolldown-specific. In a
  // Pyreon library shipped to consumers using Webpack (Next.js), esbuild,
  // Rollup, Parcel, or Bun, `import.meta.env.DEV` is undefined and dev
  // warnings never fire — even in development. PR #200 made this the
  // recommended replacement for the broken `typeof process` compound;
  // that direction was wrong for library code. The bundler-agnostic
  // standard is bare `process.env.NODE_ENV !== 'production'`.
  it('pyreon/no-process-dev-gate: flags `import.meta.env.DEV` Vite-tied pattern', () => {
    const source = `const __DEV__ = import.meta.env?.DEV === true`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
    expect(fixEdits(diags[0]?.fix ?? [])[0]?.replacement).toBe(`(process.env.NODE_ENV !== 'production')`)
  })

  it('pyreon/no-process-dev-gate: flags bare `import.meta.env.DEV` truthy check', () => {
    const source = `if (import.meta.env?.DEV) console.warn('hi')`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-process-dev-gate: flags negated `!import.meta.env.DEV` early-return', () => {
    const source = `function f() { if (!import.meta.env?.DEV) return; console.warn('hi') }`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-process-dev-gate: flags `(import.meta as ViteMeta).env?.DEV === true` cast variant', () => {
    const source = `interface ViteMeta { env?: { DEV?: boolean } }
const __DEV__ = (import.meta as ViteMeta).env?.DEV === true`
    const result = lintFile(
      'packages/ui-system/styler/src/sheet.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
    expect(fixEdits(diags[0]?.fix ?? [])[0]?.replacement).toBe(`(process.env.NODE_ENV !== 'production')`)
  })

  it('pyreon/no-process-dev-gate: does NOT flag `process.env.NODE_ENV` (the recommended pattern)', () => {
    const source = `const __DEV__ = process.env.NODE_ENV !== 'production'`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(0)
  })

  // Regression: the optional-chaining variant `process?.env?.NODE_ENV` was
  // silently missed. ESTree wraps `process?.env?.NODE_ENV` in a
  // `ChainExpression` containing nested `MemberExpression` nodes with
  // `optional: true`, but the original rule only matched plain
  // `MemberExpression`. The bug shipped to `packages/ui-system/ui-core/src/context.tsx`
  // — a real browser package whose dev warning was dead code in production.
  it('pyreon/no-process-dev-gate: flags optional-chaining variant (process?.env?.NODE_ENV)', () => {
    const source = `const __DEV__ = typeof process !== 'undefined' && process?.env?.NODE_ENV !== 'production'`
    const result = lintFile(
      'packages/ui-system/ui-core/src/context.tsx',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
    expect(fixEdits(diags[0]?.fix ?? [])[0]?.replacement).toBe(`process.env.NODE_ENV !== 'production'`)
  })

  it('pyreon/no-process-dev-gate: flags partial optional-chaining (process.env?.NODE_ENV)', () => {
    const source = `const __DEV__ = typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production'`
    const result = lintFile(
      'packages/ui-system/ui-core/src/context.tsx',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-process-dev-gate: exempt via configured exemptPaths (server-only code)', () => {
    const source = `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'`
    const cfg = configWithExemptPaths('pyreon/no-process-dev-gate', [
      'packages/core/server/',
    ])
    const result = lintFile('packages/core/server/src/handler.ts', source, allRules, cfg)
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-process-dev-gate: exemptPaths covers multiple directories', () => {
    const source = `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'`
    const cfg = configWithExemptPaths('pyreon/no-process-dev-gate', [
      'packages/core/runtime-server/',
      'packages/zero/',
      'packages/tools/vite-plugin/',
    ])
    for (const path of [
      'packages/core/runtime-server/src/index.ts',
      'packages/zero/zero/src/logger.ts',
      'packages/tools/vite-plugin/src/index.ts',
    ]) {
      const result = lintFile(path, source, allRules, cfg)
      const diags = findByRule(result, 'pyreon/no-process-dev-gate')
      expect(diags.length, `expected ${path} to be exempt`).toBe(0)
    }
  })

  it('pyreon/no-process-dev-gate: exempts test files', () => {
    const source = `const __DEV__ = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'`
    const result = lintFile(
      'packages/core/runtime-dom/src/tests/transition.test.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-process-dev-gate: does NOT flag isolated typeof process check', () => {
    // A bare `typeof process !== 'undefined'` (e.g., for SSR detection) is
    // fine — it's the COMBINATION with NODE_ENV check that flags as a dev
    // gate. This protects against false positives on legitimate isomorphic code.
    const source = `if (typeof process !== 'undefined') { console.log('node') }`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-process-dev-gate: does NOT flag isolated NODE_ENV check', () => {
    // Bare NODE_ENV check (without the typeof process guard) is also fine
    // — it's not the dead-in-browser pattern.
    const source = `if (process.env.NODE_ENV !== 'production') { /* ... */ }`
    const result = lintFile(
      'packages/core/runtime-dom/src/transition.ts',
      source,
      allRules,
      defaultConfig(),
    )
    const diags = findByRule(result, 'pyreon/no-process-dev-gate')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-process-dev-gate: codebase-wide check — all browser packages are clean', async () => {
    // Meta-test: scan every browser-package source file and assert NONE
    // of them contain the broken pattern. If a future PR introduces a
    // new file with `typeof process !== 'undefined' && process.env...`
    // anywhere in the browser packages, this test fails immediately
    // (in addition to the per-file lint rule firing on `bun run lint`).
    //
    // The lint rule by itself is the primary defence — this meta-test
    // is the safety net for cases where someone might disable the rule
    // for a single file or commit. The two layers together make the
    // bug class impossible to reintroduce silently.
    const fs = await import('node:fs')
    const path = await import('node:path')

    // Resolve the workspace root by walking up from this test file.
    // This test file lives at `packages/tools/lint/src/tests/runner.test.ts`,
    // so 5 levels up gets us to the workspace root.
    const workspaceRoot = path.resolve(import.meta.dirname, '../../../../..')

    // The list of source roots to scan. Mirrors the lint rule's
    // SERVER_PACKAGE_PATTERNS exemption — these are the BROWSER-running
    // packages that must be clean.
    const browserPackageRoots = [
      'packages/core/core/src',
      'packages/core/runtime-dom/src',
      'packages/core/router/src',
      'packages/core/head/src',
      'packages/fundamentals/flow/src',
      'packages/fundamentals/code/src',
      'packages/fundamentals/charts/src',
      'packages/fundamentals/document/src',
      'packages/fundamentals/form/src',
      'packages/fundamentals/hooks/src',
      'packages/fundamentals/store/src',
      'packages/fundamentals/state-tree/src',
      'packages/ui-system/styler/src',
      'packages/ui-system/unistyle/src',
      'packages/ui-system/elements/src',
      'packages/ui-system/rocketstyle/src',
      'packages/ui-system/coolgrid/src',
      'packages/ui-system/kinetic/src',
      'packages/ui-system/document-primitives/src',
      'packages/ui-system/connector-document/src',
      'packages/ui/components/src',
      'packages/ui/primitives/src',
    ]

    // Recursively walk a directory and collect all .ts/.tsx files
    // (excluding tests).
    function walk(dir: string, out: string[] = []): string[] {
      let entries: import('node:fs').Dirent[]
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        // Directory may not exist (e.g., new package not yet created).
        // The test should pass — this is a clean state.
        return out
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          // Skip test directories — the lint rule exempts them and
          // they may legitimately use `process` for test env detection.
          if (
            entry.name === 'tests' ||
            entry.name === '__tests__' ||
            entry.name === 'test' ||
            entry.name === 'node_modules' ||
            entry.name === 'dist' ||
            entry.name === 'lib'
          ) {
            continue
          }
          walk(full, out)
        } else if (
          (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
          !entry.name.endsWith('.d.ts') &&
          !entry.name.includes('.test.') &&
          !entry.name.includes('.spec.')
        ) {
          out.push(full)
        }
      }
      return out
    }

    const offenders: string[] = []
    // The exact pattern we forbid. We use a strict regex that requires
    // the FULL combined pattern including the `&&` and the NODE_ENV
    // check, which only appears in actual buggy code (not isolated
    // typeof process or NODE_ENV checks).
    const brokenPattern =
      /typeof\s+process\s*!==\s*['"]undefined['"]\s*&&\s*process\.env\.NODE_ENV\s*!==\s*['"]production['"]/

    // Strip comments before matching — explanation comments in fixed
    // files (e.g., `flow/src/layout.ts:warnIgnoredOptions`) legitimately
    // mention the bad pattern as documentation. We only care about
    // executable code.
    function stripComments(source: string): string {
      return source
        .replace(/\/\*[\s\S]*?\*\//g, '') // block comments
        .replace(/^\s*\/\/.*$/gm, '') // line comments at start of line
        .replace(/([^:])\/\/.*$/gm, '$1') // trailing line comments (avoid breaking URLs)
    }

    for (const root of browserPackageRoots) {
      const absRoot = path.join(workspaceRoot, root)
      const files = walk(absRoot)
      for (const file of files) {
        const source = fs.readFileSync(file, 'utf-8')
        const codeOnly = stripComments(source)
        if (brokenPattern.test(codeOnly)) {
          offenders.push(path.relative(workspaceRoot, file))
        }
      }
    }

    // If this fails, the offending files are listed. Each one needs
    // the broken pattern replaced with `import.meta.env?.DEV === true`
    // (or the inline `if (!import.meta.env?.DEV) return` form). See
    // `packages/fundamentals/flow/src/layout.ts:warnIgnoredOptions`
    // for the reference implementation.
    expect(
      offenders,
      `Browser-package source files with the broken \`typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'\` dev gate. ` +
        `This pattern is dead code in real Vite browser bundles because Vite does not polyfill \`process\`. ` +
        `Replace with \`const __DEV__ = import.meta.env?.DEV === true\`. ` +
        `See pyreon/no-process-dev-gate lint rule for details.`,
    ).toEqual([])
  })

  it('pyreon/no-error-without-prefix: flags throw without [Pyreon]', () => {
    const source = `throw new Error("something went wrong")`
    // `scope: 'monorepo'` — off in `recommended`, so enable it explicitly.
    const result = lintWithRuleEnabled('pyreon/no-error-without-prefix', source)
    const diags = findByRule(result, 'pyreon/no-error-without-prefix')
    expect(diags.length).toBe(1)
    expect(diags[0]?.fix).toBeDefined()
  })

  it('pyreon/no-error-without-prefix: clean with [Pyreon] prefix', () => {
    const source = `throw new Error("[Pyreon] something went wrong")`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-error-without-prefix')
    expect(diags.length).toBe(0)
  })
})

// ── Store Rules ─────────────────────────────────────────────────────────────

describe('Store rules', () => {
  it('pyreon/no-duplicate-store-id: flags duplicate IDs', () => {
    const source = `
defineStore("counter", () => {})
defineStore("counter", () => {})
`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-duplicate-store-id')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-duplicate-store-id: clean with unique IDs', () => {
    const source = `
defineStore("counter", () => {})
defineStore("user", () => {})
`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-duplicate-store-id')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-mutate-store-state: flags store.signal.set() inside a component', () => {
    const result = lintWith(
      'pyreon/no-mutate-store-state',
      `function MyComp() { userStore.count.set(5) }`,
    )
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/no-mutate-store-state: clean for non-store .set()', () => {
    const result = lintWith('pyreon/no-mutate-store-state', `count.set(5)`)
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-store-outside-provider: flags store hooks in server files without provider', () => {
    const result = lintWith(
      'pyreon/no-store-outside-provider',
      `useCounterStore()`,
      'app.server.ts',
    )
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/no-store-outside-provider: clean when provider is imported', () => {
    const result = lintWith(
      'pyreon/no-store-outside-provider',
      `import { runWithRequestContext } from "@pyreon/reactivity"\nuseCounterStore()`,
      'app.server.ts',
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-store-outside-provider: clean in non-server files', () => {
    const result = lintWith('pyreon/no-store-outside-provider', `useCounterStore()`, 'app.tsx')
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── Form Rules ──────────────────────────────────────────────────────────────

describe('Form rules', () => {
  it('pyreon/no-submit-without-validation: flags useForm with onSubmit but no validators', () => {
    const source = `const form = useForm({ initialValues: {}, onSubmit: () => {} })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-submit-without-validation')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-submit-without-validation: clean with validators', () => {
    const source = `const form = useForm({ initialValues: {}, onSubmit: () => {}, validators: {} })`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-submit-without-validation')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-unregistered-field: flags useField without register()', () => {
    const result = lintWith('pyreon/no-unregistered-field', `const name = useField(form, "name")`)
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('register')
  })

  it('pyreon/no-unregistered-field: clean when register is called', () => {
    const result = lintWith(
      'pyreon/no-unregistered-field',
      `const name = useField(form, "name")\nname.register()`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  // #5098 review: only a @pyreon/form binding; the message names what breaks.
  it('pyreon/no-id-with-register-spread: an id after the spread names labelProps and focus, not aria-describedby', () => {
    const result = lintWith(
      'pyreon/no-id-with-register-spread',
      `import { useForm } from '@pyreon/form'\nexport function F() { const form = useForm({}); return <input {...form.register('email')} id="email" /> }`,
      'a.tsx',
    )
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('`labelProps().for` points at an id the field no longer has')
    expect(result.diagnostics[0]!.message).not.toContain('aria-describedby')
  })

  it('pyreon/no-id-with-register-spread: a name before the spread is lost; one after it is fine', () => {
    const run = (attrs: string, from = '@pyreon/form') =>
      lintWith(
        'pyreon/no-id-with-register-spread',
        `import { useForm } from '${from}'\nexport function F() { const form = useForm({}); return <input ${attrs} /> }`,
        'a.tsx',
      ).diagnostics
    const before = run(`name="mail" {...form.register('email')}`)
    expect(before.length).toBe(1)
    expect(before[0]!.message).toContain('Write `name` after the spread')
    expect(run(`id="e" name="mail" {...form.register('email')}`).length).toBe(2)
    expect(run(`name="mail" {...(form.register('email') as any)}`).length).toBe(1)
    expect(run(`{...form.register('email')} name="mail"`).length).toBe(0)
    expect(run(`name="a" {...form.register('email')} name="mail"`).length).toBe(0)
    expect(run(`name="mail" {...form.register('email')}`, 'react-hook-form').length).toBe(0)
  })

  it('pyreon/no-id-with-register-spread: useField suggests field.labelProps(); a destructured register is checked', () => {
    const field = lintWith(
      'pyreon/no-id-with-register-spread',
      `import { useField } from '@pyreon/form'\nexport function F() { const email = useField('email'); return <input id="e" {...email.register()} /> }`,
      'a.tsx',
    )
    expect(field.diagnostics[0]!.message).toContain('email.labelProps()')
    const destructured = lintWith(
      'pyreon/no-id-with-register-spread',
      `import { useForm } from '@pyreon/form'\nexport function F() { const { register } = useForm({}); return <input id="e" {...register('e')} /> }`,
      'a.tsx',
    )
    expect(destructured.diagnostics.length).toBe(1)
  })

  it('pyreon/no-id-with-register-spread: react-hook-form (a compat project) is not reported', () => {
    for (const body of ['const { register } = useForm(); return <input id="email" {...register(\'email\')} />', 'const form = useForm(); return <input id="email" {...form.register(\'email\')} />']) {
      const result = lintWith(
        'pyreon/no-id-with-register-spread',
        `import { useForm } from 'react-hook-form'\nexport function F() { ${body} }`,
        'a.tsx',
      )
      expect(result.diagnostics.length).toBe(0)
    }
  })

  it('pyreon/prefer-field-array: flags signal([]) in form files', () => {
    const result = lintWith(
      'pyreon/prefer-field-array',
      `import { useForm } from "@pyreon/form"\nconst items = signal([])`,
    )
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('useFieldArray')
  })

  it('pyreon/prefer-field-array: clean when not in form file', () => {
    const result = lintWith('pyreon/prefer-field-array', `const items = signal([])`)
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── Styling Rules ───────────────────────────────────────────────────────────

describe('Styling rules', () => {
  it('pyreon/no-inline-style-object: flags style={{...}} in JSX', () => {
    const source = `const App = () => <div style={{ color: "red" }} />`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-inline-style-object')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-dynamic-styled: flags styled() inside function', () => {
    const source = `function App() { const Box = styled("div"); return null }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-dynamic-styled')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-dynamic-styled: clean at module level', () => {
    const source = `const Box = styled("div")`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-dynamic-styled')
    expect(diags.length).toBe(0)
  })

  it('pyreon/prefer-cx: flags string concatenation in class attribute', () => {
    const result = lintWith('pyreon/prefer-cx', `const App = () => <div class={"foo " + bar} />`)
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('cx()')
  })

  it('pyreon/prefer-cx: flags template literal in class attribute', () => {
    const result = lintWith('pyreon/prefer-cx', 'const App = () => <div class={`foo ${bar}`} />')
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/prefer-cx: clean with plain string class', () => {
    const result = lintWith('pyreon/prefer-cx', `const App = () => <div class="foo bar" />`)
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-theme-outside-provider: flags useTheme() without provider import', () => {
    const result = lintWithRuleEnabled(
      'pyreon/no-theme-outside-provider',
      `const theme = useTheme()`,
    )
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/no-theme-outside-provider: clean when PyreonUI is imported', () => {
    const result = lintWith(
      'pyreon/no-theme-outside-provider',
      `import { PyreonUI } from "@pyreon/ui-core"\nconst theme = useTheme()`,
    )
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── Hooks Rules ─────────────────────────────────────────────────────────────

describe('Hooks rules', () => {
  it('pyreon/no-raw-addeventlistener: flags .addEventListener()', () => {
    const source = `el.addEventListener("click", handler)`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-raw-addeventlistener')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-raw-addeventlistener: exempt via configured exemptPaths', () => {
    const source = `el.addEventListener("click", handler)`
    const cfg = configWithExemptPaths('pyreon/no-raw-addeventlistener', [
      'packages/core/runtime-dom/',
      'packages/fundamentals/hooks/',
    ])
    for (const path of [
      'packages/core/runtime-dom/src/delegate.ts',
      'packages/fundamentals/hooks/src/useClickOutside.ts',
    ]) {
      const result = lintFile(path, source, allRules, cfg)
      const diags = findByRule(result, 'pyreon/no-raw-addeventlistener')
      expect(diags.length, `expected ${path} to be exempt`).toBe(0)
    }
  })

  it('pyreon/no-raw-setinterval: flags setInterval inside a component (outside onMount)', () => {
    const source = `function MyComp() { setInterval(() => {}, 1000) }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-raw-setinterval')
    expect(diags.length).toBe(1)
  })

  it('pyreon/no-raw-setinterval: exempt via configured exemptPaths', () => {
    // Wrap in a component so component-context fires; exemptPaths then overrides.
    const source = `function useInterval() { setInterval(() => callback(), d) }`
    const cfg = configWithExemptPaths('pyreon/no-raw-setinterval', [
      'packages/fundamentals/hooks/',
    ])
    const result = lintFile(
      'packages/fundamentals/hooks/src/useInterval.ts',
      source,
      allRules,
      cfg,
    )
    const diags = findByRule(result, 'pyreon/no-raw-setinterval')
    expect(diags.length).toBe(0)
  })

  it('pyreon/no-raw-localstorage: flags localStorage.getItem() inside a component', () => {
    const source = `function MyComp() { const v = localStorage.getItem("key") }`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-raw-localstorage')
    expect(diags.length).toBe(1)
  })
})

// ── Accessibility Rules ─────────────────────────────────────────────────────

describe('Accessibility rules', () => {
  it('pyreon/dialog-a11y: flags <dialog> without aria-label', () => {
    const source = `const App = () => <dialog><p>Hello</p></dialog>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dialog-a11y')
    expect(diags.length).toBe(1)
  })

  it('pyreon/dialog-a11y: clean with aria-label', () => {
    const source = `const App = () => <dialog aria-label="My dialog"><p>Hello</p></dialog>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/dialog-a11y')
    expect(diags.length).toBe(0)
  })

  it('pyreon/overlay-a11y: flags <Overlay> without role', () => {
    const source = `const App = () => <Overlay><p>Hello</p></Overlay>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/overlay-a11y')
    expect(diags.length).toBe(1)
  })

  it('pyreon/overlay-a11y: clean with role', () => {
    const source = `const App = () => <Overlay role="dialog"><p>Hello</p></Overlay>`
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/overlay-a11y')
    expect(diags.length).toBe(0)
  })

  it('pyreon/toast-a11y: flags Toast component without role or aria-live', () => {
    const result = lintWith('pyreon/toast-a11y', `const App = () => <ToastItem message="hello" />`)
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('role')
  })

  it('pyreon/toast-a11y: clean with role attribute', () => {
    const result = lintWith(
      'pyreon/toast-a11y',
      `const App = () => <ToastItem role="alert" message="hello" />`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/toast-a11y: clean with aria-live attribute', () => {
    const result = lintWith(
      'pyreon/toast-a11y',
      `const App = () => <ToastItem aria-live="polite" message="hello" />`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/toast-a11y: skips Toaster container', () => {
    const result = lintWith('pyreon/toast-a11y', `const App = () => <Toaster />`)
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/toast-a11y: skips non-toast PascalCase components', () => {
    const result = lintWith('pyreon/toast-a11y', `const App = () => <Button />`)
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── Router Rules ────────────────────────────────────────────────────────────

describe('Router rules', () => {
  it('pyreon/no-href-navigation: flags <a href> in router file', () => {
    const result = lintWith(
      'pyreon/no-href-navigation',
      `import { Link } from "@pyreon/router"\nconst App = () => <a href="/about">About</a>`,
    )
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('<Link>')
  })

  it('pyreon/no-href-navigation: clean for external URLs', () => {
    const result = lintWith(
      'pyreon/no-href-navigation',
      `import { Link } from "@pyreon/router"\nconst App = () => <a href="https://example.com">External</a>`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-href-navigation: clean for anchor links', () => {
    const result = lintWith(
      'pyreon/no-href-navigation',
      `import { Link } from "@pyreon/router"\nconst App = () => <a href="#section">Jump</a>`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-href-navigation: clean without router import', () => {
    const result = lintWith(
      'pyreon/no-href-navigation',
      `const App = () => <a href="/about">About</a>`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-imperative-navigate-in-render: flags navigate() in component body', () => {
    const result = lintWith(
      'pyreon/no-imperative-navigate-in-render',
      `const App = () => { navigate("/home"); return <div /> }`,
    )
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('infinite')
  })

  it('pyreon/no-imperative-navigate-in-render: clean inside onMount', () => {
    const result = lintWith(
      'pyreon/no-imperative-navigate-in-render',
      `const App = () => { onMount(() => { navigate("/home") }); return <div /> }`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-imperative-navigate-in-render: clean in non-component', () => {
    const result = lintWith(
      'pyreon/no-imperative-navigate-in-render',
      `const handle = () => { navigate("/home") }`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-missing-fallback: flags route config without catch-all', () => {
    const result = lintWith(
      'pyreon/no-missing-fallback',
      `import { Router } from "@pyreon/router"\nconst routes = [{ path: "/", component: Home }, { path: "/about", component: About }]`,
    )
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('catch-all')
  })

  it('pyreon/no-missing-fallback: clean with catch-all route', () => {
    const result = lintWith(
      'pyreon/no-missing-fallback',
      `import { Router } from "@pyreon/router"\nconst routes = [{ path: "/", component: Home }, { path: "*", component: NotFound }]`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/no-missing-fallback: clean without router import', () => {
    const result = lintWith(
      'pyreon/no-missing-fallback',
      `const routes = [{ path: "/", component: Home }]`,
    )
    expect(result.diagnostics.length).toBe(0)
  })

  it('pyreon/prefer-use-is-active: flags location.pathname === comparison', () => {
    const result = lintWith(
      'pyreon/prefer-use-is-active',
      `const active = location.pathname === "/admin"`,
    )
    expect(result.diagnostics.length).toBe(1)
    expect(result.diagnostics[0]!.message).toContain('useIsActive')
  })

  it('pyreon/prefer-use-is-active: flags route.path === comparison', () => {
    const result = lintWith('pyreon/prefer-use-is-active', `const active = route.path === "/admin"`)
    expect(result.diagnostics.length).toBe(1)
  })

  it('pyreon/prefer-use-is-active: clean for unrelated comparisons', () => {
    const result = lintWith('pyreon/prefer-use-is-active', `const active = name === "admin"`)
    expect(result.diagnostics.length).toBe(0)
  })
})

// ── Config Loading ──────────────────────────────────────────────────────────

describe('Config loading', () => {
  it('loadConfig returns null when no config file exists', () => {
    // Use a path where there's definitely no config
    const result = loadConfig('/tmp/nonexistent-pyreon-dir-12345')
    expect(result).toBeNull()
  })
})

// ── Ignore Filter ───────────────────────────────────────────────────────────

describe('Ignore filter', () => {
  it('createIgnoreFilter returns a function', () => {
    const filter = createIgnoreFilter('/tmp/nonexistent-pyreon-dir-12345')
    expect(typeof filter).toBe('function')
  })

  it('filter returns false for paths when no ignore files exist', () => {
    const filter = createIgnoreFilter('/tmp/nonexistent-pyreon-dir-12345')
    expect(filter('/tmp/nonexistent-pyreon-dir-12345/src/app.ts')).toBe(false)
  })
})

// ── Presets ─────────────────────────────────────────────────────────────────

describe('Presets', () => {
  it('recommended should include all rules (opt-in ones forced off)', () => {
    const config = getPreset('recommended')
    expect(Object.keys(config.rules).length).toBe(146)
    // Opt-in best-practice rules are present as keys but disabled.
    for (const rule of allRules) {
      if (rule.meta.optIn === true) {
        expect(config.rules[rule.meta.id]).toBe('off')
      }
    }
  })

  it('strict should promote all warns to errors', () => {
    const recommended = getPreset('recommended')
    const strict = getPreset('strict')
    for (const [id, sev] of Object.entries(recommended.rules)) {
      if (sev === 'warn') {
        expect(strict.rules[id]).toBe('error')
      }
    }
  })

  it('app should disable library-specific rules', () => {
    const app = getPreset('app')
    expect(app.rules['pyreon/dev-guard-warnings']).toBe('off')
    expect(app.rules['pyreon/no-error-without-prefix']).toBe('off')
    expect(app.rules['pyreon/no-circular-import']).toBe('off')
    expect(app.rules['pyreon/no-cross-layer-import']).toBe('off')
  })

  it('app preset KEEPS no-process-dev-gate enabled (browser bug, not a lib-only concern)', () => {
    // The browser-dead-code bug hits user-facing code regardless of
    // whether the project is a library or an app. Apps that build for
    // the browser still need the warning.
    const app = getPreset('app')
    expect(app.rules['pyreon/no-process-dev-gate']).toBe('error')
  })

  it('lib should have architecture rules as error', () => {
    const lib = getPreset('lib')
    // `no-circular-import` / `no-cross-layer-import` are `scope: 'monorepo'`
    // — they hardcode this repo's layer order, so no consumer preset enables
    // them, `lib` included. This repo opts back in via `.pyreonlintrc.json`.
    expect(lib.rules['pyreon/no-circular-import']).toBe('off')
    expect(lib.rules['pyreon/no-cross-layer-import']).toBe('off')
    expect(lib.rules['pyreon/dev-guard-warnings']).toBe('error')
    expect(lib.rules['pyreon/no-process-dev-gate']).toBe('error')
  })
})

// ── Component-context detection (B-rules) ──────────────────────────────────
//
// Four rules only matter inside a component or hook setup body. They no
// longer rely on `isTestFile` path heuristics — the
// `createComponentContextTracker()` utility detects the semantic context
// directly. Module-level + utility-function callsites are exempt by design;
// test callbacks (anonymous arrows passed to `it()`) are exempt because
// they aren't named like a component or hook.

describe('component-context exemption (rules that only fire inside components/hooks)', () => {
  const cases: Array<[string, string]> = [
    ['pyreon/no-raw-setinterval', `setInterval(() => {}, 100)`],
    ['pyreon/no-dynamic-styled', `function helper() { styled('div')\`color:red\` }`],
    ['pyreon/no-raw-localstorage', `localStorage.getItem('k')`],
    ['pyreon/no-mutate-store-state', `store.count.set(5)`],
  ]

  for (const [rule, source] of cases) {
    it(`${rule}: silent at module scope (no component on the stack)`, () => {
      const result = lintSource(source)
      const diags = findByRule(result, rule)
      expect(diags.length).toBe(0)
    })

    it(`${rule}: silent in plain utility function (PascalCase / use-prefix not present)`, () => {
      const wrapped = `function doStuff() { ${source} }`
      const result = lintSource(wrapped)
      const diags = findByRule(result, rule)
      expect(diags.length).toBe(0)
    })

    it(`${rule}: silent in a test callback (anonymous arrow)`, () => {
      const wrapped = `it('does the thing', () => { ${source} })`
      const result = lintSource(wrapped)
      const diags = findByRule(result, rule)
      expect(diags.length).toBe(0)
    })

    it(`${rule}: fires inside a PascalCase component`, () => {
      const wrapped = `function MyComp() { ${source} }`
      const result = lintSource(wrapped)
      const diags = findByRule(result, rule)
      expect(diags.length).toBeGreaterThanOrEqual(1)
    })

    it(`${rule}: fires inside a use-prefixed hook`, () => {
      const wrapped = `function useThing() { ${source} }`
      const result = lintSource(wrapped)
      const diags = findByRule(result, rule)
      expect(diags.length).toBeGreaterThanOrEqual(1)
    })

    it(`${rule}: fires inside an arrow-form component (\`const MyComp = () => …\`)`, () => {
      const wrapped = `const MyComp = () => { ${source} }`
      const result = lintSource(wrapped)
      const diags = findByRule(result, rule)
      expect(diags.length).toBeGreaterThanOrEqual(1)
    })

    it(`${rule}: fires inside an arrow-form hook (\`const useFoo = () => …\`)`, () => {
      const wrapped = `const useFoo = () => { ${source} }`
      const result = lintSource(wrapped)
      const diags = findByRule(result, rule)
      expect(diags.length).toBeGreaterThanOrEqual(1)
    })
  }
})

// Arrow-form hook implementations are now correctly detected by
// `no-theme-outside-provider` (fixes a silent bug where the rule ignored
// the most common React/Solid hook idiom).
describe('no-theme-outside-provider: arrow-form hook implementation', () => {
  it('silent inside `const useFoo = (...) => { useTheme() }` (hook delegates provider to caller)', () => {
    const source = `
      import { useTheme } from '@pyreon/styler'
      export const useThemeValue = (path) => {
        const theme = useTheme()
        return theme?.[path]
      }
    `
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-theme-outside-provider')
    expect(diags.length).toBe(0)
  })

  it('still fires inside a non-hook arrow function calling useTheme', () => {
    const source = `
      import { useTheme } from '@pyreon/styler'
      export const getColor = () => useTheme()?.colors?.primary
    `
    const result = lintWithRuleEnabled('pyreon/no-theme-outside-provider', source)
    const diags = findByRule(result, 'pyreon/no-theme-outside-provider')
    expect(diags.length).toBeGreaterThanOrEqual(1)
  })
})

// `no-window-in-ssr` recognizes the const-captured typeof guard idiom:
// `const isBrowser = typeof window !== 'undefined'; if (isBrowser) { window.X }`.
describe('no-window-in-ssr: const-captured typeof guard', () => {
  it('silent under `if (isBrowser)` after `const isBrowser = typeof window !== "undefined"`', () => {
    const source = `
      const isBrowser = typeof window !== 'undefined'
      if (isBrowser) {
        window.addEventListener('online', () => {})
      }
    `
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    expect(diags.length).toBe(0)
  })

  it('still fires when the const is not a typeof check', () => {
    const source = `
      const isBrowser = true
      if (isBrowser) {
        window.addEventListener('online', () => {})
      }
    `
    const result = lintSource(source)
    const diags = findByRule(result, 'pyreon/no-window-in-ssr')
    expect(diags.length).toBeGreaterThanOrEqual(1)
  })
})

// `no-window-in-ssr` precision improvements introduced alongside the hooks
// anti-pattern cleanup. Each block targets one of the silent-false-positive
// sources previously caused by oxc's visitor not passing `parent`.
describe('no-window-in-ssr: precision (oxc no-parent fixes)', () => {
  it('silent when `typeof X` is the expression itself (the mention of X is not a global ref)', () => {
    const source = `const t = typeof window`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for member-expression property names (x.addEventListener)', () => {
    const source = `function f(x) { x.addEventListener('click', () => {}) }`
    const result = lintSource(source)
    // `addEventListener` is a property name, not a global — must not fire.
    // (`x` is also not a browser global.)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for object-property keys ({ document: 1 })', () => {
    const source = `const o = { document: 1, window: 2 }`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for import-specifier names', () => {
    const source = `import { window as w } from './foo'`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for TS type-position identifiers (let x: Window)', () => {
    const source = `let x: Window | null = null`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  // A type in an `as` / `satisfies` expression has no TSTypeAnnotation
  // wrapper, so a type LITERAL's member, a function type's parameter and a
  // `typeof` query there were visited as value identifiers.
  it('silent for a type-literal member named like a global (`as { window?: number }`)', () => {
    const source = `declare const p: unknown\nconst o = p as Record<string, unknown> & { window?: number; document: string }`
    expect(findByRule(lintSource(source), 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for a function-type parameter named like a global', () => {
    const source = `declare const g: unknown\nconst f = g as (window: number) => void`
    expect(findByRule(lintSource(source), 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for a `typeof` type query in an `as` expression', () => {
    const source = `declare const g: unknown\nconst f = g as typeof window`
    expect(findByRule(lintSource(source), 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('still fires on the VALUE half of an `as` expression', () => {
    const source = `const w = (window as unknown as { x: number }).x`
    expect(findByRule(lintSource(source), 'pyreon/no-window-in-ssr').length).toBe(1)
  })

  it('silent under early-return-on-typeof guard', () => {
    const source = `
      function load() {
        if (typeof window === 'undefined') return
        window.addEventListener('online', () => {})
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent under OR-chained early-return-on-typeof guard', () => {
    const source = `
      function load() {
        if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return
        const o = new IntersectionObserver(() => {})
        window.addEventListener('online', () => {})
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent inside onUnmount / onCleanup / renderEffect', () => {
    const source = `
      onUnmount(() => { window.removeEventListener('x', () => {}) })
      onCleanup(() => { document.body.style.overflow = '' })
      renderEffect(() => { const w = window.innerWidth })
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent in ternary consequent of typeof check', () => {
    const source = `const w = typeof window !== 'undefined' ? window.innerWidth : 0`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('still fires for the negated form body (safety check on testIsTypeofGuard split)', () => {
    // `if (typeof window === 'undefined') { window.X }` — the body is the
    // SSR-fallback branch, NOT a browser-safe zone. Must fire.
    const source = `
      if (typeof window === 'undefined') {
        const w = window.innerWidth
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })
})

// ── Precision fix: field-captured typeof (shape a) ──────────────────────────
// `this.isSSR = typeof document === 'undefined'` / class-field
// `isSSR = typeof document === 'undefined'` / `obj.ready = typeof window
// !== 'undefined'` are SSR-guard bindings — extends the existing
// const-captured-typeof idiom to member-assignment / class-field captures.
// Real-world FP source: @pyreon/styler StyleSheet.isSSR pattern.
describe('no-window-in-ssr: field-captured typeof guard (shape a)', () => {
  it('DOES NOT FIRE: class field `isSSR = typeof document === "undefined"` + `if (this.isSSR) return`', () => {
    const source = `
      class Sheet {
        isSSR = typeof document === 'undefined'
        insert() {
          if (this.isSSR) return
          const el = document.createElement('style')
          document.head.appendChild(el)
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: ctor `this.isSSR = typeof document === "undefined"` + `if (!this.isSSR) {…}`', () => {
    const source = `
      class Sheet {
        isSSR
        constructor() { this.isSSR = typeof document === 'undefined' }
        sync() {
          if (!this.isSSR) {
            const el = document.querySelector('style')
            if (el) el.remove()
          }
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: positive `obj.ready = typeof window !== "undefined"` + `if (obj.ready) {…}`', () => {
    const source = `
      const obj = {}
      obj.ready = typeof window !== 'undefined'
      function f() {
        if (obj.ready) {
          window.addEventListener('resize', () => {})
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: positive field + `if (!this.ready) return` early-return form', () => {
    const source = `
      class W {
        ready = typeof window !== 'undefined'
        m() {
          if (!this.ready) return
          const x = window.innerWidth
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  // Polarity must be respected — wrong-polarity guard is NOT a guard.
  it('FIRES: negative field but body under `if (this.isSSR) {…}` (the SSR branch — NOT browser-safe)', () => {
    const source = `
      class Sheet {
        isSSR = typeof document === 'undefined'
        m() {
          if (this.isSSR) {
            const el = document.createElement('style')
          }
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })

  it('FIRES: field captured from a non-typeof value (plain boolean) — not a guard', () => {
    const source = `
      class Sheet {
        isSSR = false
        m() {
          if (!this.isSSR) {
            const el = document.createElement('style')
          }
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })

  it('FIRES: field-captured typeof but completely unguarded use elsewhere', () => {
    const source = `
      class Sheet {
        isSSR = typeof document === 'undefined'
        m() {
          const el = document.createElement('style')
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })
})

// ── Precision fix: head guard covers nested closures (shape b) ───────────────
// A function-head early-return typeof guard protects the ENTIRE function
// body INCLUDING nested function/closure expressions defined within it —
// even when the guard's consequent block has statements before the
// terminating return (the SSR-fallback "build a noop result then return"
// idiom). Real-world FP source: @pyreon/dnd useSortable.
describe('no-window-in-ssr: head guard covers nested closures (shape b)', () => {
  it('DOES NOT FIRE: nested closure use under simple `if (typeof document === "undefined") return`', () => {
    const source = `
      function useThing() {
        if (typeof document === 'undefined') return
        function ref(el) {
          const handler = () => {
            const focused = document.activeElement
          }
          el.addEventListener('keydown', handler)
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: dnd useSortable shape — multi-stmt guard block + deeply nested closure', () => {
    const source = `
      function useSortable(options) {
        if (typeof document === 'undefined') {
          const noop = (_el) => {}
          return {
            containerRef: noop,
            itemRef: () => noop,
            activeId: () => null,
          }
        }
        function containerRef(el) {
          const keyHandler = (e) => {
            const focused = document.activeElement
            if (!focused) return
          }
          el.addEventListener('keydown', keyHandler)
        }
        return { containerRef }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: multi-stmt guard block ending in `throw`', () => {
    const source = `
      function startClient() {
        if (typeof window === 'undefined') {
          const msg = 'startClient must run in a browser'
          throw new Error(msg)
        }
        const root = window.document.getElementById('app')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('FIRES: nested closure use with NO head guard (genuinely unguarded)', () => {
    const source = `
      function useThing() {
        function ref(el) {
          const handler = () => {
            const focused = document.activeElement
          }
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })

  it('FIRES: guard consequent block does NOT terminate (falls through to body in SSR)', () => {
    // `if (typeof document === 'undefined') { log('ssr') }` — no return/throw,
    // so the function continues into the browser-only code even on the
    // server. Genuinely unguarded; must still fire.
    const source = `
      function useThing() {
        if (typeof document === 'undefined') {
          const noop = () => {}
        }
        const focused = document.activeElement
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })
})

// ── Precision fix: early-return OR-disjunct + positive typeof===literal ──────
// Closely related to shape (b)'s early-return-guard family. Real-world FP
// sources: @pyreon/core defer.ts `if (!el || typeof IntersectionObserver
// === 'undefined') return`, and @pyreon/flow `if (typeof
// cancelAnimationFrame === 'function') cancelAnimationFrame(id)`.
describe('no-window-in-ssr: early-return OR-disjunct + positive typeof===literal', () => {
  it('DOES NOT FIRE: `if (!el || typeof IntersectionObserver === "undefined") return` then use', () => {
    const source = `
      function setupVisible(el, startLoad) {
        if (!el || typeof IntersectionObserver === 'undefined') {
          startLoad()
          return () => {}
        }
        const obs = new IntersectionObserver(() => {})
        obs.observe(el)
        return () => obs.disconnect()
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: positive `if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id)`', () => {
    const source = `
      function caf(id) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id)
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('DOES NOT FIRE: positive `typeof X === "function"` ternary test', () => {
    const source = `
      function raf(cb) {
        return typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : 0
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('FIRES: OR early-return where NO disjunct is a negated-typeof of the used global', () => {
    // `if (!el || cond) return` — neither disjunct asserts `document` exists,
    // so the later `document.activeElement` is genuinely unguarded.
    const source = `
      function f(el, cond) {
        if (!el || cond) return
        const x = document.activeElement
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })

  it('FIRES: `typeof X === "undefined"` as a POSITIVE-form test is NOT positive', () => {
    // `if (typeof document === 'undefined') { document.X }` — body is the
    // SSR-fallback branch. The new `=== 'function'|'object'` recognition
    // must NOT leak into accepting `=== 'undefined'`.
    const source = `
      if (typeof document === 'undefined') {
        const el = document.createElement('div')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })
})

// Additional precision: `IS_BROWSER && active()` as ternary/if test — the
// LogicalAnd short-circuits so the body only runs when the typeof-derived
// const is truthy. Common pattern in Portal/Overlay conditional rendering.
describe('no-window-in-ssr: logical-and guards with typeof-derived const', () => {
  it('silent under `IS_BROWSER && cond()` ternary test', () => {
    const source = `
      const IS_BROWSER = typeof window !== 'undefined'
      const vnode = IS_BROWSER && cond() ? document.body : null
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent under `cond() && IS_BROWSER` ternary test (either side)', () => {
    const source = `
      const IS_BROWSER = typeof window !== 'undefined'
      const vnode = cond() && IS_BROWSER ? document.body : null
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('fires when neither side is a typeof guard', () => {
    const source = `
      const vnode = flag && cond() ? document.body : null
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })
})

// The `render` VNode-producing helper from `@pyreon/ui-core` takes a
// ComponentFn/string/VNode and returns a VNodeChild — its call sites in JSX
// always produce a VNode, not a signal value. Exempted from the bare-signal
// heuristic.
describe('no-bare-signal-in-jsx: render() helper exemption', () => {
  it('silent for render(content, props) in JSX text', () => {
    const source = `const App = () => <div>{render(own.trigger, { active: true })}</div>`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-bare-signal-in-jsx').length).toBe(0)
  })

  it('still fires for other bare identifiers in JSX text', () => {
    const source = `const App = () => <div>{count()}</div>`
    const result = lintWithRuleEnabled('pyreon/no-bare-signal-in-jsx', source)
    expect(findByRule(result, 'pyreon/no-bare-signal-in-jsx').length).toBeGreaterThanOrEqual(1)
  })

  it('silent for h() hyperscript in JSX text (VNode-producing helper)', () => {
    const source = `const App = () => <Show>{h('span', null, 'y')}</Show>`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-bare-signal-in-jsx').length).toBe(0)
  })

  it('silent for cloneVNode() in JSX text (VNode-producing helper)', () => {
    const source = `const App = (props) => <Show>{cloneVNode(props.children, { ref: r })}</Show>`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-bare-signal-in-jsx').length).toBe(0)
  })
})

// `no-window-in-ssr` — `watch()` from @pyreon/reactivity and
// `requestAnimationFrame` are safe contexts: their callbacks only fire
// after initial setup / inside a browser frame. watch is handled
// precisely: only the 2nd arg (callback) is safe, the 1st (source) is
// evaluated at setup and stays under normal analysis.
describe('no-window-in-ssr: watch() and requestAnimationFrame safe contexts', () => {
  it('silent in the callback arg of watch(source, callback)', () => {
    const source = `
      watch(() => stage(), (s) => {
        cancelAnimationFrame(frameId)
      })
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('FIRES for browser globals in the SOURCE arg of watch (setup-time)', () => {
    // The source arg runs at setup to track signals — browser globals there
    // would break SSR. Only the 2nd-arg callback is deferred.
    const source = `
      watch(() => window.innerWidth, (w) => {})
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })

  it('silent inside requestAnimationFrame callback', () => {
    const source = `
      requestAnimationFrame(() => {
        const w = window.innerWidth
      })
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })
})

// `no-window-in-ssr` — parameter-shadowing and typeof-derived const via
// logical-and chains. Driven by false-positives surfaced in @pyreon/router.
describe('no-window-in-ssr: parameter shadowing + typeof-derived AND chains', () => {
  it('silent when a function parameter named `location` shadows the global', () => {
    const source = `
      function push(location) {
        if (typeof location === 'string') return location.toUpperCase()
        return JSON.stringify(location)
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('still fires when the global is used in a sibling scope without shadowing', () => {
    const source = `
      function push(location) { return location }
      const hostname = window.location.hostname
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })

  it('silent under `if (useVT)` when useVT binds from `_isBrowser && ... && typeof X === "function"`', () => {
    const source = `
      const _isBrowser = typeof window !== 'undefined'
      const useVT = _isBrowser && meta && typeof document.startViewTransition === 'function'
      if (useVT) {
        document.startViewTransition(() => {})
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for destructured parameter named `location`', () => {
    const source = `
      function route({ location, path }) { return location + path }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for `typeofConst ? global() : fallback` ternary (PyreonUI shape)', () => {
    const source = `
      const _isBrowser = typeof window !== 'undefined' && typeof matchMedia === 'function'
      const prefersDark = _isBrowser ? matchMedia('(prefers-color-scheme: dark)').matches : false
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent when a browser-global name is shadowed by a top-level import binding', () => {
    // `import { history } from '@codemirror/commands'` — every later
    // `history` identifier in the file is the import, not `window.history`.
    const source = `
      import { history } from '@codemirror/commands'
      const ext = history()
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for default-import binding shadowing a browser global', () => {
    const source = `
      import history from '@codemirror/commands'
      const ext = history()
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for namespace-import binding shadowing a browser global', () => {
    const source = `
      import * as location from './location-utils'
      const x = location()
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent under `if (handler)` when handler is bound via `_isBrowser ? fn : null`', () => {
    // Ternary-derived bindings: `handler` is only non-null when the guard
    // was truthy, so `if (handler)` implicitly asserts the guard held.
    const source = `
      const _isBrowser = typeof window !== 'undefined'
      const handler = _isBrowser ? (e) => e.preventDefault() : null
      if (handler) {
        window.addEventListener('beforeunload', handler)
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent under `if (h)` when h is bound via `_isBrowser && mode === X ? fn : null`', () => {
    const source = `
      const _isBrowser = typeof window !== 'undefined'
      const h = _isBrowser && mode === 'history' ? () => {} : null
      if (h) { window.addEventListener('popstate', h) }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })
})

// Inline suppression — both the long-form and short-form syntaxes are accepted.
describe('inline suppression comments', () => {
  it('suppresses next-line diagnostic via `// pyreon-lint-ignore <rule-id>`', () => {
    const source = [
      'const x = signal(0)',
      '// pyreon-lint-ignore pyreon/no-peek-in-tracked',
      'const c = computed(() => x.peek())',
    ].join('\n')
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-peek-in-tracked').length).toBe(0)
  })

  it('suppresses next-line diagnostic via `// pyreon-lint-disable-next-line <rule-id>` (alias)', () => {
    const source = [
      'const x = signal(0)',
      '// pyreon-lint-disable-next-line pyreon/no-peek-in-tracked',
      'const c = computed(() => x.peek())',
    ].join('\n')
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-peek-in-tracked').length).toBe(0)
  })

  it('still fires when the suppression comment names a different rule', () => {
    const source = [
      'const x = signal(0)',
      '// pyreon-lint-disable-next-line pyreon/no-window-in-ssr',
      'const c = computed(() => x.peek())',
    ].join('\n')
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-peek-in-tracked').length).toBeGreaterThanOrEqual(1)
  })

  it('bare suppression (no rule id) suppresses ALL diagnostics on the next line', () => {
    const source = [
      'const x = signal(0)',
      '// pyreon-lint-disable-next-line',
      'const c = computed(() => x.peek())',
    ].join('\n')
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-peek-in-tracked').length).toBe(0)
  })

  it('does NOT match typoed variants like `// pyreon-lint-ignored` (word-boundary)', () => {
    const source = [
      'const x = signal(0)',
      '// pyreon-lint-ignored pyreon/no-peek-in-tracked',
      'const c = computed(() => x.peek())',
    ].join('\n')
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-peek-in-tracked').length).toBeGreaterThanOrEqual(1)
  })
})

// Early-return guards with `throw` (not just `return`) — common in entry-point
// functions like `startClient` that hard-fail in SSR rather than silently
// no-op. Both `no-window-in-ssr` and `no-dom-in-setup` recognise the form.
describe('early-return guards: throw terminator', () => {
  it('no-window-in-ssr silent under `if (typeof X === "undefined") throw …` early-return', () => {
    const source = `
      function startClient() {
        if (typeof document === 'undefined') throw new Error('browser only')
        const el = document.body
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('no-dom-in-setup silent under `if (typeof document === "undefined") return` at function head', () => {
    const source = `
      function loadScript() {
        if (typeof document === 'undefined') return
        const x = document.getElementById('app')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBe(0)
  })

  it('no-dom-in-setup silent under `if (typeof window === "undefined") throw …` early-return', () => {
    const source = `
      function init() {
        if (typeof window === 'undefined') throw new Error('browser only')
        const x = document.querySelector('#app')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBe(0)
  })

  it('no-dom-in-setup silent under `if (isServer) return` head guard (canonical SSR primitive)', () => {
    // Consistency with pyreon/prefer-isserver, which pushes the typeof guard above
    // TO `isServer` — the rule must accept `isServer` as the same head guard or the
    // two rules contradict.
    const source = `
      import { isServer } from '@pyreon/reactivity'
      function loadScript() {
        if (isServer) return
        const x = document.getElementById('app')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBe(0)
  })

  it('no-dom-in-setup silent under `if (!isClient) return` head guard', () => {
    const source = `
      import { isClient } from '@pyreon/reactivity'
      function loadScript() {
        if (!isClient) return
        const x = document.querySelector('#app')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBe(0)
  })

  it('no-dom-in-setup still fires without an early-return guard', () => {
    const source = `
      function init() {
        const x = document.querySelector('#app')
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBeGreaterThanOrEqual(1)
  })

  it('no-window-in-ssr does NOT fire on `fetch` (universal in Node 18+/Bun/Deno/browsers/edge)', () => {
    const source = `
      async function loadJson(url) {
        const res = await fetch(url)
        return res.json()
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })
})

// Typeof-guard functions — `function isBrowser() { return typeof window !==
// 'undefined' }` is structurally a typeof check at its call sites. Common
// pattern in storage adapters and SSR-aware utilities. Conventional names
// (`isBrowser`/`isClient`/`isServer`/`isSSR`) are pre-seeded so cross-module
// imports work without follow-the-import analysis.
describe('no-window-in-ssr: typeof-guard functions', () => {
  it('silent under `if (!isBrowser()) return` early-return (locally-defined)', () => {
    const source = `
      function isBrowser() { return typeof window !== 'undefined' }
      function getStorage() {
        if (!isBrowser()) return null
        return window.localStorage
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent under `if (isBrowser())` positive guard (arrow form)', () => {
    const source = `
      const isBrowser = () => typeof window !== 'undefined'
      function attach() {
        if (isBrowser()) {
          window.addEventListener('storage', () => {})
        }
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent under `!isBrowser()` even when imported (name-based fallback)', () => {
    const source = `
      import { isBrowser } from './utils'
      function getStorage() {
        if (!isBrowser()) return null
        return window.localStorage
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('silent for a function with AND-chained typeof body', () => {
    const source = `
      function isBrowser() {
        return typeof window !== 'undefined' && typeof document !== 'undefined'
      }
      function read() {
        if (!isBrowser()) return null
        return document.cookie
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
  })

  it('still fires for a non-conventional function name with no typeof body', () => {
    const source = `
      function notAGuard() { return true }
      function getStorage() {
        if (!notAGuard()) return null
        return window.localStorage
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
  })
})

// `no-imperative-navigate-in-render` — navigate calls inside nested
// functions (event handlers, effect callbacks, ref callbacks) are deferred
// execution and must not be flagged.
describe('no-imperative-navigate-in-render: deferred-execution callbacks', () => {
  it('silent when router.push is inside an event handler assigned to a local const', () => {
    const source = `
      const Link = (props) => {
        const handleClick = (e) => {
          router.push(props.to)
        }
        return <a onClick={handleClick} />
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-imperative-navigate-in-render').length).toBe(0)
  })

  it('silent when navigate is inside a setTimeout callback', () => {
    const source = `
      const Comp = (props) => {
        setTimeout(() => { navigate('/home') }, 100)
        return <div />
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-imperative-navigate-in-render').length).toBe(0)
  })

  it('still fires for router.push directly in component body', () => {
    const source = `
      const Comp = (props) => {
        router.push('/elsewhere')
        return <div />
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-imperative-navigate-in-render').length).toBeGreaterThanOrEqual(1)
  })

  it('fires when a nested fn is DEFINED and immediately CALLED in the render body', () => {
    // `const fn = () => router.push(); fn()` — the navigate runs synchronously
    // on every render (same infinite-loop bug as a direct call).
    const source = `
      const Comp = (props) => {
        const goHome = () => router.push('/home')
        goHome()
        return <div />
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-imperative-navigate-in-render').length).toBeGreaterThanOrEqual(1)
  })

  it('silent when a nested fn containing navigate is defined but NOT called synchronously', () => {
    // Defined-and-stored pattern — the navigate never runs during render.
    const source = `
      const Comp = (props) => {
        const goHome = () => navigate('/home')
        return <a onClick={goHome} />
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-imperative-navigate-in-render').length).toBe(0)
  })
})

// `no-dom-in-setup` — recognises `requestAnimationFrame`, `onUnmount`,
// `onCleanup`, `renderEffect` as safe contexts (post-mount browser only).
describe('no-dom-in-setup: expanded safe-context set', () => {
  it('silent inside requestAnimationFrame callback', () => {
    const source = `
      requestAnimationFrame(() => {
        const el = document.getElementById('x')
      })
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBe(0)
  })

  it('silent inside onCleanup / onUnmount / renderEffect', () => {
    const source = `
      onCleanup(() => { document.querySelector('.x') })
      onUnmount(() => { document.getElementById('y') })
      renderEffect(() => { document.getElementsByClassName('z') })
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/no-dom-in-setup').length).toBe(0)
  })
})

// `dev-guard-warnings` — conventional name-based flag recognition. The rule
// can't follow cross-module imports to verify a binding really resolves to
// `import.meta.env.DEV`, so well-known dev-flag identifiers (`__DEV__`,
// `IS_DEV`, `IS_DEVELOPMENT`, `isDev`) are recognised by name.
describe('dev-guard-warnings: dev-flag identifier conventions', () => {
  it('silent under `if (!IS_DEVELOPMENT) return` early-return guard', () => {
    const source = `
      function devWarn(msg) {
        if (!IS_DEVELOPMENT) return
        console.warn(msg)
      }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBe(0)
  })

  it('silent under `IS_DEV && console.warn(...)` logical-and guard', () => {
    const source = `IS_DEV && console.warn('hello')`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBe(0)
  })

  it('still fires without any guard', () => {
    const source = `console.warn('no guard')`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBeGreaterThanOrEqual(1)
  })

  it('silent under locally-bound dev flag: `const D = import.meta.env.DEV === true; if (D) { console.warn(…) }`', () => {
    const source = `
      const D = import.meta.env.DEV === true
      if (D) { console.warn('boom') }
    `
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBe(0)
  })

  it('user-supplied `devFlagNames` extends the default set', () => {
    const source = `
      if (__DEBUG__) { console.warn('hello') }
      // Built-ins still work:
      if (__DEV__) { console.warn('world') }
    `
    const base = getPreset('recommended')
    const existing = base.rules['pyreon/dev-guard-warnings']
    const severity = Array.isArray(existing) ? existing[0] : existing
    const cfg: LintConfig = {
      ...base,
      rules: {
        ...base.rules,
        'pyreon/dev-guard-warnings': [severity as 'error', { devFlagNames: ['__DEBUG__'] }],
      },
    }
    const result = lintFile('src/foo.ts', source, allRules, cfg)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBe(0)
  })

  it('unknown identifier does NOT act as a guard (negative case)', () => {
    const source = `if (random_flag) { console.warn('hi') }`
    const result = lintSource(source)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBeGreaterThanOrEqual(1)
  })
})

// ── Test-file heuristic (C-rules) ────────────────────────────────────────────
//
// Three rules can't distinguish "intentional test stub" from "real production
// usage" purely from the AST (the rule's premise is intent-dependent: did
// you forget validation, did you mean to duplicate this id, did you mean
// to leave the field unregistered). For these we keep an explicit test-file
// heuristic and document it as such — a `// pyreon-lint-disable-next-line`
// is the right tool for intentional exceptions in production code.
//
// `no-circular-import` also keeps file-path skip but for a different reason —
// tests don't ship as part of the layered production dep graph, so the
// layer-order discipline genuinely doesn't apply to them. Categorical, not
// a heuristic.

describe('test-file heuristic (rules that intentionally skip *.test.* files)', () => {
  const cases: Array<[string, string, string]> = [
    ['pyreon/no-submit-without-validation', 'src/tests/form.test.tsx', `useForm({ onSubmit: () => {} })`],
    ['pyreon/no-duplicate-store-id', 'src/tests/store.test.ts', `defineStore('a', () => {}); defineStore('a', () => {})`],
    ['pyreon/no-unregistered-field', 'src/tests/form.test.ts', `const f = useField(form, 'x')`],
    ['pyreon/no-circular-import', 'packages/core/runtime-dom/src/tests/integration.test.ts', `import { renderToString } from '@pyreon/runtime-server'`],
  ]

  for (const [rule, filePath, source] of cases) {
    it(`${rule}: exempt in ${filePath}`, () => {
      const result = lintFile(filePath, source, allRules, defaultConfig())
      const diags = findByRule(result, rule)
      expect(diags.length).toBe(0)
    })
  }
})

// ── Rule options schema validation ───────────────────────────────────────────

describe('rule options schema', () => {
  beforeEach(async () => {
    const { _resetConfigDiagnosticsCache } = await import('../runner')
    _resetConfigDiagnosticsCache()
  })

  it('wrong-typed option disables the rule + surfaces a config diagnostic', () => {
    // `exemptPaths` declared as string[]; user passes a string. Cast via
    // JSON.parse so we exercise the runtime validator (TypeScript would
    // otherwise reject the literal at compile time).
    const badOptions = JSON.parse(
      `{"exemptPaths":"packages/core/runtime-dom/"}`,
    ) as Record<string, unknown>
    const cfg: LintConfig = {
      rules: { 'pyreon/no-window-in-ssr': ['error', badOptions] },
    }
    const source = `const w = window.innerWidth`
    const sink: ConfigDiagnostic[] = []
    const result = lintFile(
      'packages/core/runtime-dom/src/foo.ts',
      source,
      allRules,
      cfg,
      undefined,
      sink,
    )
    // Rule disabled → no file diagnostic for this rule (even though the
    // source WOULD trip it with a valid config).
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
    // Config diagnostic surfaces in the sink (not just stderr).
    expect(sink.some((d) => d.severity === 'error' && d.message.includes('must be string[]'))).toBe(
      true,
    )
  })

  it('unknown option surfaces a warning diagnostic but keeps the rule enabled', () => {
    const cfg: LintConfig = {
      rules: {
        'pyreon/no-window-in-ssr': [
          'error',
          { typo: 'oops', exemptPaths: ['packages/core/runtime-dom/'] },
        ],
      },
    }
    const source = `const w = window.innerWidth`
    const sink: ConfigDiagnostic[] = []
    const result = lintFile(
      'packages/core/runtime-dom/src/foo.ts',
      source,
      allRules,
      cfg,
      undefined,
      sink,
    )
    // Rule still works (real exemptPaths still applied).
    expect(findByRule(result, 'pyreon/no-window-in-ssr').length).toBe(0)
    // Warning surfaces.
    expect(sink.some((d) => d.severity === 'warn' && d.message.includes('unknown option "typo"'))).toBe(
      true,
    )
  })

  it('schema-less rules accept any options without validation diagnostics', () => {
    // `no-map-in-jsx` has no schema — options pass through.
    const cfg: LintConfig = {
      rules: { 'pyreon/no-map-in-jsx': ['warn', { whatever: [1, 2, 3] }] },
    }
    const source = `const X = () => <div>{items.map(i => <span>{i}</span>)}</div>`
    const sink: ConfigDiagnostic[] = []
    const result = lintFile('src/Foo.tsx', source, allRules, cfg, undefined, sink)
    expect(findByRule(result, 'pyreon/no-map-in-jsx').length).toBeGreaterThanOrEqual(1)
    expect(sink.length).toBe(0)
  })

  it('config diagnostics flow through `lint()` to LintResult.configDiagnostics', async () => {
    // End-to-end: `lint()` on a tmp dir with bad config → result has the diagnostic.
    const { tmpdir } = await import('node:os')
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-lint-cfg-bad-'))
    try {
      writeFileSync(join(dir, '.pyreonlintrc.json'), JSON.stringify({
        preset: 'recommended',
        rules: { 'pyreon/no-window-in-ssr': ['error', { exemptPaths: 'oops-not-array' }] },
      }))
      writeFileSync(join(dir, 'foo.ts'), `const w = window.innerWidth`)

      const { lint } = await import('../lint')
      const result = lint({ paths: [dir], config: join(dir, '.pyreonlintrc.json') })
      expect(result.configDiagnostics.length).toBeGreaterThanOrEqual(1)
      expect(result.configDiagnostics.some((d) => d.message.includes('must be string[]'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ── CLI --rule-options parser ────────────────────────────────────────────────

describe('parseRuleOptionsOverride (CLI flag parser)', () => {
  let parser: typeof import('../cli-helpers').parseRuleOptionsOverride
  beforeAll(async () => {
    parser = (await import('../cli-helpers')).parseRuleOptionsOverride
  })

  it('parses valid `id={"key":[...]}` payload', () => {
    const sink: Record<string, Record<string, unknown>> = {}
    parser(`pyreon/no-window-in-ssr={"exemptPaths":["src/foundation/"]}`, sink)
    expect(sink['pyreon/no-window-in-ssr']).toEqual({ exemptPaths: ['src/foundation/'] })
  })

  it('rejects malformed JSON (logs to stderr, leaves sink untouched)', () => {
    const errs: string[] = []
    const orig = console.error
    console.error = (...a: unknown[]) => errs.push(a.map(String).join(' '))
    try {
      const sink: Record<string, Record<string, unknown>> = {}
      parser(`pyreon/foo={not json}`, sink)
      expect(Object.keys(sink).length).toBe(0)
      expect(errs.some((e) => e.includes('invalid JSON'))).toBe(true)
    } finally {
      console.error = orig
    }
  })

  it('rejects non-object JSON payload (e.g. an array)', () => {
    const errs: string[] = []
    const orig = console.error
    console.error = (...a: unknown[]) => errs.push(a.map(String).join(' '))
    try {
      const sink: Record<string, Record<string, unknown>> = {}
      parser(`pyreon/foo=[1,2,3]`, sink)
      expect(Object.keys(sink).length).toBe(0)
      expect(errs.some((e) => e.includes('expected JSON object'))).toBe(true)
    } finally {
      console.error = orig
    }
  })

  it('ignores empty value', () => {
    const sink: Record<string, Record<string, unknown>> = {}
    parser(undefined, sink)
    parser('', sink)
    expect(Object.keys(sink).length).toBe(0)
  })

  it('ignores value missing the `=` separator', () => {
    const sink: Record<string, Record<string, unknown>> = {}
    parser('pyreon/foo-no-eq', sink)
    expect(Object.keys(sink).length).toBe(0)
  })

  it('preserves rule IDs that contain `=` after the first separator', () => {
    const sink: Record<string, Record<string, unknown>> = {}
    parser(`pyreon/x={"foo":"a=b=c"}`, sink)
    expect(sink['pyreon/x']).toEqual({ foo: 'a=b=c' })
  })
})

// ── CLI ruleOptionsOverrides → lint() integration ───────────────────────────

describe('lint() ruleOptionsOverrides (CLI --rule-options pathway)', () => {
  it('CLI options override merge on top of file-config options', async () => {
    const { tmpdir } = await import('node:os')
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-lint-cli-opts-'))
    try {
      // No rc file — just CLI override.
      writeFileSync(join(dir, 'foo.tsx'), `const w = window.innerWidth`)
      const { lint } = await import('../lint')

      // Without override → rule fires.
      const before = lint({ paths: [dir] })
      const beforeCount = before.files.flatMap((f) => f.diagnostics)
        .filter((d) => d.ruleId === 'pyreon/no-window-in-ssr').length
      expect(beforeCount).toBeGreaterThanOrEqual(1)

      // With CLI override exempting the dir → rule silent.
      const after = lint({
        paths: [dir],
        ruleOptionsOverrides: {
          'pyreon/no-window-in-ssr': { exemptPaths: [dir] },
        },
      })
      const afterCount = after.files.flatMap((f) => f.diagnostics)
        .filter((d) => d.ruleId === 'pyreon/no-window-in-ssr').length
      expect(afterCount).toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ── /examples/ regression assertion ─────────────────────────────────────────
//
// This PR moves the `/examples/` skip out of `dev-guard-warnings` rule source
// (Pyreon convention, not universal) and into the monorepo's own
// `.pyreonlintrc.json`. Without that config, the rule now fires inside
// `/examples/`. This test pins that behavior change so future readers see
// it intentionally regressed for users who relied on the implicit skip.

describe('dev-guard-warnings: /examples/ skip moved to config', () => {
  it('fires in /examples/ when no exemptPaths are configured', () => {
    const source = `console.warn("oops")`
    const result = lintFile(
      'examples/my-app/src/index.tsx',
      source,
      allRules,
      defaultConfig(),
    )
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBeGreaterThanOrEqual(1)
  })

  it('silent in /examples/ when configured via exemptPaths', () => {
    const source = `console.warn("oops")`
    const cfg = configWithExemptPaths('pyreon/dev-guard-warnings', ['examples/'])
    const result = lintFile('examples/my-app/src/index.tsx', source, allRules, cfg)
    expect(findByRule(result, 'pyreon/dev-guard-warnings').length).toBe(0)
  })
})

// ── End-to-end: .pyreonlintrc.json round-trip ────────────────────────────────

describe('config-file round-trip', () => {
  it('loads tuple-form rule entries from .pyreonlintrc.json and applies exemptPaths', async () => {
    const { tmpdir } = await import('node:os')
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'pyreon-lint-cfg-'))
    try {
      // Write a config that uses the tuple form.
      writeFileSync(
        join(dir, '.pyreonlintrc.json'),
        JSON.stringify({
          preset: 'recommended',
          rules: {
            'pyreon/no-window-in-ssr': ['error', { exemptPaths: ['src/foundation/'] }],
          },
        }),
      )

      const { loadConfig } = await import('../config/loader')
      const loaded = loadConfig(dir)
      expect(loaded).toBeTruthy()
      expect(loaded?.rules?.['pyreon/no-window-in-ssr']).toBeInstanceOf(Array)

      // Build a runtime config from the loaded file + exercise the rule.
      const base = getPreset('recommended')
      const runtimeCfg: LintConfig = {
        ...base,
        rules: { ...base.rules, ...loaded?.rules },
      }

      // In an exempt path — rule silent.
      const exempt = lintFile(
        'src/foundation/raw-window.ts',
        `const w = window.innerWidth`,
        allRules,
        runtimeCfg,
      )
      expect(findByRule(exempt, 'pyreon/no-window-in-ssr').length).toBe(0)

      // Outside the exempt path — rule fires.
      const fires = lintFile(
        'src/components/Hero.tsx',
        `const w = window.innerWidth`,
        allRules,
        runtimeCfg,
      )
      expect(findByRule(fires, 'pyreon/no-window-in-ssr').length).toBeGreaterThanOrEqual(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ── pyreon/require-browser-smoke-test ─────────────────────────────────────
//
// Locks in the durability of the T1.1 browser smoke harness. Without this
// rule, any new browser-running package can quietly ship without smoke
// coverage and we drift back to the world before T1.1.

describe('pyreon/require-browser-smoke-test', () => {
  // Helpers shared by the suite — set up a fake MONOREPO with a
  // `.agents/rules/browser-packages.json` at the root and a fake
  // package under `packages/<name>/`. The rule discovers the JSON by
  // walking upward from the linted file, so we mirror that structure.
  async function setupFakePackage(opts: {
    pkgName: string
    withBrowserTest: boolean
    browserPackagesOverride?: string[]
  }): Promise<{ rootDir: string; indexPath: string; pkgDir: string; cleanup: () => void }> {
    const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const rule = await import('../rules/architecture/require-browser-smoke-test')

    // Reset the module-level cache so earlier tests' JSON doesn't leak in.
    rule._resetBrowserPackagesCache()

    const rootDir = mkdtempSync(join(tmpdir(), 'pyreon-require-browser-smoke-'))
    mkdirSync(join(rootDir, '.agents', 'rules'), { recursive: true })
    const packages = opts.browserPackagesOverride ?? [
      '@pyreon/runtime-dom',
      '@pyreon/router',
      '@pyreon/head',
      '@pyreon/flow',
      '@pyreon/code',
      '@pyreon/charts',
      '@pyreon/document-primitives',
      '@pyreon/connector-document',
      '@pyreon/elements',
      '@pyreon/styler',
      '@pyreon/unistyle',
      '@pyreon/rocketstyle',
      '@pyreon/coolgrid',
      '@pyreon/kinetic',
      '@pyreon/ui-components',
      '@pyreon/ui-primitives',
      '@pyreon/ui-theme',
      '@pyreon/react-compat',
      '@pyreon/preact-compat',
      '@pyreon/vue-compat',
      '@pyreon/solid-compat',
    ]
    writeFileSync(
      join(rootDir, '.agents', 'rules', 'browser-packages.json'),
      JSON.stringify({ packages }),
    )

    const pkgDir = join(rootDir, 'packages', opts.pkgName.replace('@pyreon/', ''))
    mkdirSync(join(pkgDir, 'src'), { recursive: true })
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({ name: opts.pkgName, version: '0.0.0' }),
    )
    const indexPath = join(pkgDir, 'src', 'index.ts')
    writeFileSync(indexPath, `export const x = 1\n`)
    if (opts.withBrowserTest) {
      writeFileSync(
        join(pkgDir, 'src', 'mount.browser.test.ts'),
        `import { it } from 'vitest'; it('ok', () => {})\n`,
      )
    }
    return {
      rootDir,
      pkgDir,
      indexPath,
      cleanup: () => {
        rule._resetBrowserPackagesCache()
        rmSync(rootDir, { recursive: true, force: true })
      },
    }
  }

  it('reports an error when a browser package ships no .browser.test.* file', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom', // a real browser package name
      withBrowserTest: false,
    })
    try {
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        fake.indexPath,
      )
      const diags = findByRule(result, 'pyreon/require-browser-smoke-test')
      expect(diags.length).toBe(1)
      expect(diags[0]?.message).toMatch(/no `\*\.browser\.test/)
      expect(diags[0]?.message).toMatch(/@pyreon\/runtime-dom/)
    } finally {
      fake.cleanup()
    }
  })

  it('passes when the package has at least one .browser.test.ts file', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom',
      withBrowserTest: true,
    })
    try {
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        fake.indexPath,
      )
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      fake.cleanup()
    }
  })

  it('skips packages not in the browser-categorized list', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/server', // server-only, not categorized
      withBrowserTest: false,
    })
    try {
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        fake.indexPath,
      )
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      fake.cleanup()
    }
  })

  it('runs only on src/index.ts — internal files are skipped', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom',
      withBrowserTest: false,
    })
    try {
      const { writeFileSync } = await import('node:fs')
      const { join } = await import('node:path')
      const internalPath = join(fake.pkgDir, 'src', 'internal.ts')
      writeFileSync(internalPath, `export const y = 2\n`)
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const y = 2`,
        internalPath,
      )
      // Internal file → no report (rule short-circuits).
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      fake.cleanup()
    }
  })

  it('additionalPackages option opts new packages into the requirement', async () => {
    const fake = await setupFakePackage({
      pkgName: '@my-org/my-browser-pkg', // not in the default list
      withBrowserTest: false,
    })
    try {
      const cfg: LintConfig = {
        rules: {
          'pyreon/require-browser-smoke-test': [
            'error',
            { additionalPackages: ['@my-org/my-browser-pkg'] },
          ],
        },
      }
      const result = lintFile(
        fake.indexPath,
        `export const x = 1`,
        allRules,
        cfg,
      )
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(1)
    } finally {
      fake.cleanup()
    }
  })

  it('exemptPaths option opts packages out of the requirement', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom',
      withBrowserTest: false,
    })
    try {
      const cfg: LintConfig = {
        rules: {
          'pyreon/require-browser-smoke-test': [
            'error',
            { exemptPaths: [fake.pkgDir] },
          ],
        },
      }
      const result = lintFile(
        fake.indexPath,
        `export const x = 1`,
        allRules,
        cfg,
      )
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      fake.cleanup()
    }
  })

  // ── Edge cases for the directory walker + single-source-of-truth ──────

  it('finds a .browser.test.tsx file (not just .ts extension)', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom',
      withBrowserTest: false,
    })
    try {
      const { writeFileSync } = await import('node:fs')
      const { join } = await import('node:path')
      writeFileSync(
        join(fake.pkgDir, 'src', 'mount.browser.test.tsx'),
        `export {}`,
      )
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        fake.indexPath,
      )
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      fake.cleanup()
    }
  })

  it('finds a browser test nested deep inside src/', async () => {
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom',
      withBrowserTest: false,
    })
    try {
      const { mkdirSync, writeFileSync } = await import('node:fs')
      const { join } = await import('node:path')
      const deep = join(fake.pkgDir, 'src', 'a', 'b', 'c', 'd')
      mkdirSync(deep, { recursive: true })
      writeFileSync(join(deep, 'nested.browser.test.ts'), `export {}`)
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        fake.indexPath,
      )
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      fake.cleanup()
    }
  })

  it('skips node_modules / lib / dist / dotfolders when scanning', async () => {
    // A package has NO real browser test but its node_modules contains
    // transitive browser tests (e.g. a dependency's dist). The rule must
    // not count those — they're not this package's contract.
    const fake = await setupFakePackage({
      pkgName: '@pyreon/runtime-dom',
      withBrowserTest: false,
    })
    try {
      const { mkdirSync, writeFileSync } = await import('node:fs')
      const { join } = await import('node:path')
      const nm = join(fake.pkgDir, 'node_modules', 'some-dep', 'src')
      mkdirSync(nm, { recursive: true })
      writeFileSync(join(nm, 'fake.browser.test.ts'), `export {}`)
      const lib = join(fake.pkgDir, 'lib')
      mkdirSync(lib, { recursive: true })
      writeFileSync(join(lib, 'built.browser.test.ts'), `export {}`)
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        fake.indexPath,
      )
      // Still reports missing — node_modules/lib contents don't count.
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(1)
    } finally {
      fake.cleanup()
    }
  })

  it('falls back to empty list when browser-packages.json is absent (safe default)', async () => {
    // A consumer repo that uses @pyreon/lint but doesn't ship the JSON.
    // The rule should become a no-op (or only fire on explicit
    // additionalPackages) so it doesn't false-positive every index.ts.
    const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const rule = await import('../rules/architecture/require-browser-smoke-test')
    rule._resetBrowserPackagesCache()

    const rootDir = mkdtempSync(join(tmpdir(), 'pyreon-lint-no-json-'))
    try {
      const pkgDir = join(rootDir, 'packages', 'runtime-dom')
      mkdirSync(join(pkgDir, 'src'), { recursive: true })
      writeFileSync(
        join(pkgDir, 'package.json'),
        JSON.stringify({ name: '@pyreon/runtime-dom' }),
      )
      const indexPath = join(pkgDir, 'src', 'index.ts')
      writeFileSync(indexPath, `export const x = 1`)
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        indexPath,
      )
      // No JSON found → empty list → rule stays silent.
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      rule._resetBrowserPackagesCache()
      rmSync(rootDir, { recursive: true, force: true })
    }
  })

  it('malformed browser-packages.json falls back to empty (no crash, no false positives)', async () => {
    const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const rule = await import('../rules/architecture/require-browser-smoke-test')
    rule._resetBrowserPackagesCache()

    const rootDir = mkdtempSync(join(tmpdir(), 'pyreon-lint-bad-json-'))
    try {
      mkdirSync(join(rootDir, '.agents', 'rules'), { recursive: true })
      writeFileSync(
        join(rootDir, '.agents', 'rules', 'browser-packages.json'),
        `{ not valid json`,
      )
      const pkgDir = join(rootDir, 'packages', 'runtime-dom')
      mkdirSync(join(pkgDir, 'src'), { recursive: true })
      writeFileSync(
        join(pkgDir, 'package.json'),
        JSON.stringify({ name: '@pyreon/runtime-dom' }),
      )
      const indexPath = join(pkgDir, 'src', 'index.ts')
      writeFileSync(indexPath, `export const x = 1`)
      const result = lintWithRuleEnabled(
        'pyreon/require-browser-smoke-test',
        `export const x = 1`,
        indexPath,
      )
      // Parse failure → empty list → rule stays silent (no crash).
      expect(findByRule(result, 'pyreon/require-browser-smoke-test').length).toBe(0)
    } finally {
      rule._resetBrowserPackagesCache()
      rmSync(rootDir, { recursive: true, force: true })
    }
  })
})

describe('config diagnostics — the paths that are not the happy one', () => {
  /** A config whose rule options are the wrong SHAPE, so validation rejects. */
  function badOptionsConfig(): LintConfig {
    const base = getPreset('recommended')
    return {
      ...base,
      rules: {
        ...base.rules,
        'pyreon/no-window-in-ssr': ['error', { exemptPaths: 'not-an-array' }],
      },
    } as LintConfig
  }

  it('DEDUPES within a caller-supplied sink across files', () => {
    // A repo-wide run lints thousands of files against ONE config. Without the
    // dedupe the reader gets the same "your config is wrong" line once per
    // file, which buries every real finding under it.
    const sink: ConfigDiagnostic[] = []
    const cfg = badOptionsConfig()
    lintFile('src/A.tsx', 'const w = window.innerWidth', allRules, cfg, undefined, sink)
    const afterFirst = sink.length
    lintFile('src/B.tsx', 'const w = window.innerWidth', allRules, cfg, undefined, sink)
    expect(afterFirst).toBeGreaterThanOrEqual(1)
    expect(sink.length).toBe(afterFirst)
  })

  it('falls back to stderr when there is NO sink — standalone lintFile still reports', () => {
    // `lintFile` is public API. Called without a sink it must not swallow a
    // broken config: silence there reads as "the rule found nothing", which is
    // the opposite of what happened.
    const errs: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((m) => void errs.push(String(m)))
    try {
      lintFile('src/A.tsx', 'const w = window.innerWidth', allRules, badOptionsConfig())
    } finally {
      spy.mockRestore()
    }
    expect(errs.some((m) => m.includes('[pyreon-lint]') && m.includes('must be string[]'))).toBe(
      true,
    )
  })

  it('reports one parse-error diagnostic — rather than throwing or passing — on unparseable source', () => {
    // One syntactically broken file must not take down a whole-repo run, and
    // must not come back clean either: oxc returns a partial program, so the
    // rules would find little in it and the run would say "no problems".
    const out = lintFile('src/Broken.tsx', 'const = = = <<<', allRules, defaultConfig())
    expect(out.diagnostics.map((d) => [d.ruleId, d.severity])).toEqual([
      ['pyreon-lint/parse-error', 'error'],
    ])
    expect(out.filePath).toBe('src/Broken.tsx')
  })
})
