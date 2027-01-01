import { AUTO_FIXABLE_PYREON_CODES } from '../pyreon-migrate'
import { detectPyreonPatterns, hasPyreonPatterns } from '../pyreon-intercept'

describe('detectPyreonPatterns', () => {
  describe('for-missing-by', () => {
    it('flags <For each={...}> without a `by` prop', () => {
      const code = `
        const items = signal([1, 2, 3])
        const UI = () => <For each={items()}>{(n) => <li>{n}</li>}</For>
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toHaveLength(1)
      expect(diags[0]!.code).toBe('for-missing-by')
      expect(diags[0]!.message).toContain('throws when it mounts')
    })

    it('suggests the flagged tag itself with `by` added, keeping the author’s `each` expression', () => {
      const called = detectPyreonPatterns(`const UI = () => <For each={visible()}>{(u) => <li>{u.name}</li>}</For>`)
      expect(called[0]!.current).toBe('<For each={visible()}>')
      expect(called[0]!.suggested).toBe('<For each={visible()} by={(item) => item.id}>')

      const bare = detectPyreonPatterns(`const UI = () => <For each={rows} fallback={<p />}>{(r) => <li />}</For>`)
      expect(bare[0]!.suggested).toBe('<For each={rows} by={(item) => item.id} fallback={<p />}>')

      const member = detectPyreonPatterns(`const L = (p) => <For each={p.items} />`)
      expect(member[0]!.suggested).toBe('<For each={p.items} by={(item) => item.id} />')
    })

    it('does NOT flag <For> that carries a `by`', () => {
      const code = `
        const UI = () => <For each={items()} by={(i) => i.id}>{(i) => <li>{i.name}</li>}</For>
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'for-missing-by')).toEqual([])
    })
  })

  describe('for-with-key', () => {
    it('flags <For key={...}> as the wrong keying prop', () => {
      const code = `
        const UI = () => <For each={items()} key={(i) => i.id}>{(i) => <li>{i.name}</li>}</For>
      `
      const diags = detectPyreonPatterns(code, 'input.tsx', { isExcerpt: true })
      const withKey = diags.find((d) => d.code === 'for-with-key')
      expect(withKey).toBeDefined()
      expect(withKey!.suggested).toContain('by={')
      // Auto-fixable via `migratePyreonCode` (renames the attribute name).
      expect(withKey!.fixable).toBe(true)
    })

    it('does not ALSO flag for-missing-by when for-with-key fires', () => {
      // Otherwise consumers would see two entries for the same mistake.
      const code = `<For each={items} key={(i) => i.id}>{(i) => <li />}</For>`
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'for-missing-by')).toEqual([])
      expect(diags.filter((d) => d.code === 'for-with-key')).toHaveLength(1)
    })
  })

  describe('props-destructured', () => {
    it('flags destructured props on arrow component functions', () => {
      const code = `
        const Greeting = ({ name }: { name: string }) => <div>Hello {name}</div>
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toHaveLength(1)
      expect(diags[0]!.code).toBe('props-destructured')
      expect(diags[0]!.message).toContain('ONCE')
    })

    it('flags destructured props on function declarations that render JSX', () => {
      const code = `
        function Greeting({ name }: { name: string }) {
          return <div>Hello {name}</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'props-destructured')).toHaveLength(1)
    })

    it('does NOT flag destructured params on non-component callbacks', () => {
      const code = `
        const handler = ({ value }: { value: string }) => console.log(value)
        const reduce = ({ a, b }: { a: number; b: number }) => a + b
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'props-destructured')).toEqual([])
    })

    it('does NOT flag components that accept a single `props` parameter', () => {
      const code = `
        const Greeting = (props: { name: string }) => <div>Hello {props.name}</div>
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'props-destructured')).toEqual([])
    })
  })

  describe('props-destructured-body', () => {
    const only = (code: string) =>
      detectPyreonPatterns(code).filter((d) => d.code === 'props-destructured-body')

    it('flags `const { x } = props` in an arrow component body', () => {
      const code = `
        const Greeting = (props: { name: string }) => {
          const { name } = props
          return <div>Hello {name}</div>
        }
      `
      const diags = only(code)
      expect(diags).toHaveLength(1)
      expect(diags[0]!.code).toBe('props-destructured-body')
      expect(diags[0]!.message).toContain('ONCE')
      expect(diags[0]!.fixable).toBe(false)
    })

    it('flags it in a function-declaration component', () => {
      const code = `
        function Greeting(props: { name: string }) {
          const { name } = props
          return <div>Hello {name}</div>
        }
      `
      expect(only(code)).toHaveLength(1)
    })

    it('flags let / var / alias / default / rest / nested shapes', () => {
      const code = `
        const A = (props: any) => { let { a } = props; return <i>{a}</i> }
        const B = (props: any) => { var { b } = props; return <i>{b}</i> }
        const C = (props: any) => { const { c: cc } = props; return <i>{cc}</i> }
        const D = (props: any) => { const { d = 1 } = props; return <i>{d}</i> }
        const E = (props: any) => { const { ...rest } = props; return <i>{rest.x}</i> }
        const F = (props: any) => { const { f: { g } } = props; return <i>{g}</i> }
      `
      expect(only(code)).toHaveLength(6)
    })

    it('flags a destructure nested inside a body-scope if-block (still synchronous)', () => {
      const code = `
        const Gate = (props: any) => {
          if (props.cond) { const { x } = props; return <i>{x}</i> }
          return <i />
        }
      `
      expect(only(code)).toHaveLength(1)
    })

    it('unwraps `as` / `satisfies` / `!` / parens on the initializer', () => {
      const code = `
        const A = (props: any) => { const { a } = props as Props; return <i>{a}</i> }
        const B = (props: any) => { const { b } = (props); return <i>{b}</i> }
        const C = (props: any) => { const { c } = props!; return <i>{c}</i> }
        const D = (props: any) => { const { d } = props satisfies Props; return <i>{d}</i> }
      `
      expect(only(code)).toHaveLength(4)
    })

    it('does NOT flag `const x = props` (alias, no destructure)', () => {
      const code = `
        const Greeting = (props: any) => { const p = props; return <div>{p.name}</div> }
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag a destructure off a non-props identifier', () => {
      const code = `
        const Greeting = (props: any) => {
          const store = useStore()
          const { name } = store
          return <div>{name}{props.x}</div>
        }
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag `const { x } = props.nested` (member, out of canonical scope by design)', () => {
      const code = `
        const Greeting = (props: any) => { const { x } = props.nested; return <div>{x}</div> }
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag destructures inside nested functions (handler / effect / returned accessor)', () => {
      const code = `
        const Handler = (props: any) => {
          const onClick = () => { const { id } = props; doThing(id) }
          effect(() => { const { y } = props; track(y) })
          return <button onClick={onClick}>{() => { const { z } = props; return z }}</button>
        }
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag the returned reactive-accessor fix shape', () => {
      const code = `
        const Greeting = (props: any) =>
          (() => { const { name } = props; return <div>Hello {name}</div> })
      `
      // The body is an arrow expression returning a nested accessor — the
      // destructure lives inside the nested fn, which re-reads props.
      expect(only(code)).toEqual([])
    })

    it('does NOT flag the parameter-destructure shape (props-destructured owns it)', () => {
      const code = `
        const Greeting = ({ name }: { name: string }) => <div>Hello {name}</div>
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'props-destructured-body')).toEqual([])
      expect(diags.filter((d) => d.code === 'props-destructured')).toHaveLength(1)
    })

    it('does NOT flag non-component helpers that destructure an arg named props', () => {
      const code = `
        function mergeProps(props: any) { const { a, b } = props; return a + b }
        const reducer = (props: any) => { const { x } = props; return x }
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag a lowercase JSX-returning function (not component-shaped)', () => {
      const code = `
        const renderRow = (props: any) => { const { cell } = props; return <td>{cell}</td> }
      `
      expect(only(code)).toEqual([])
    })

    // ── Component-by-position: the anonymous arrow a HOC returns ──────────
    // Shipped gap (user-verified on 0.43): the anonymous inner component of
    // `const withLink = (W) => (props) => {…}` destructuring props in its
    // body got "No issues found" — only NAMING the inner component made the
    // detector fire. `isReturnedPropsComponent` closes it: return position +
    // first param literally `props`.
    // Bisect: remove the `|| isReturnedPropsComponent(node)` acceptance in
    // detectPropsDestructuredBody → the three FIRES specs below fail with
    // `expected [] to have a length of 1`; the named-inner + guard specs
    // still pass.

    it('flags the anonymous concise-body HOC component (the reported shape)', () => {
      const code = `
        const withLink = (W: any) => (props: any) => {
          const { href, ...rest } = props
          return <a href={href}><W {...rest} /></a>
        }
      `
      expect(only(code)).toHaveLength(1)
    })

    it('flags the anonymous block-body HOC component (`return (props) => …`)', () => {
      const code = `
        const withLink = (W: any) => {
          return (props: any) => {
            const { href } = props
            return <a href={href} />
          }
        }
      `
      expect(only(code)).toHaveLength(1)
    })

    it('flags the paren-wrapped return-position component', () => {
      const code = `
        function withCard(W: any) {
          return ((props: any) => {
            const { title } = props
            return <div>{title}<W /></div>
          })
        }
      `
      expect(only(code)).toHaveLength(1)
    })

    it('still flags the NAMED inner component (the pre-existing path)', () => {
      const code = `
        const withLink = (W: any) => {
          function Inner(props: any) {
            const { href } = props
            return <a href={href} />
          }
          return Inner
        }
      `
      expect(only(code)).toHaveLength(1)
    })

    it('does NOT flag a render-prop child callback (argument, not return position)', () => {
      const code = `
        const Page = (props: any) => (
          <DataLoader>{(props: any) => { const { row } = props; return <td>{row}</td> }}</DataLoader>
        )
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag a .map callback whose param is named props (argument position)', () => {
      const code = `
        const Cells = (props: any) => (
          <tr>{props.items.map((props: any) => { const { id } = props; return <td>{id}</td> })}</tr>
        )
      `
      expect(only(code)).toEqual([])
    })

    it('does NOT flag a returned arrow whose param is NOT named props (accepted miss)', () => {
      const code = `
        const withLink = (W: any) => (p: any) => {
          const { href } = p
          return <a href={href} />
        }
      `
      expect(only(code)).toEqual([])
    })
  })

  describe('process-dev-gate', () => {
    it('flags typeof process + NODE_ENV production gates', () => {
      const code = `
        if (typeof process !== 'undefined' && process.env.NODE_ENV !== 'production') {
          console.warn('dev only')
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toHaveLength(1)
      expect(diags[0]!.code).toBe('process-dev-gate')
      expect(diags[0]!.suggested).toContain('import.meta.env')
      expect(diags[0]!.fixable).toBe(false)
    })

    it('flags the reversed operand order', () => {
      const code = `
        const IS_DEV = process.env.NODE_ENV !== 'production' && typeof process !== 'undefined'
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'process-dev-gate')).toHaveLength(1)
    })

    it('does NOT flag plain typeof process checks (server-side code is fine)', () => {
      const code = `
        if (typeof process !== 'undefined') {
          process.exit(0)
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toEqual([])
    })
  })

  describe('empty-theme', () => {
    it('flags `.theme({})` as a no-op chain', () => {
      const code = `
        const Button = rocketstyle('button').attrs({ tag: 'button' }).theme({})
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toHaveLength(1)
      expect(diags[0]!.code).toBe('empty-theme')
      expect(diags[0]!.fixable).toBe(false)
    })

    it('does NOT flag `.theme(...)` with actual content', () => {
      const code = `
        const Button = rocketstyle('button').theme({ color: 'red' })
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toEqual([])
    })
  })

  describe('raw-add-event-listener / raw-remove-event-listener', () => {
    it('flags window.addEventListener with useEventListener suggestion', () => {
      const code = `
        const Panel = () => {
          window.addEventListener('resize', () => console.log('resize'))
          return <div />
        }
      `
      const diags = detectPyreonPatterns(code)
      const add = diags.find((d) => d.code === 'raw-add-event-listener')
      expect(add).toBeDefined()
      expect(add!.suggested).toContain('useEventListener')
    })

    it('flags document.removeEventListener', () => {
      const code = `
        document.removeEventListener('click', handler)
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.find((d) => d.code === 'raw-remove-event-listener')).toBeDefined()
    })

    it('does NOT flag addEventListener on host-owned nested paths (e.g. editor.dom)', () => {
      // `view.dom.ownerDocument...` and similar framework-host chains
      // are intentional — the rule should only flag bare window/document
      // and obvious DOM-element identifiers.
      const code = `
        view.dom.ownerDocument.addEventListener('click', h)
      `
      const diags = detectPyreonPatterns(code)
      expect(diags).toEqual([])
    })
  })

  describe('date-math-random-id', () => {
    it('flags Date.now() + Math.random() ID patterns', () => {
      const code = `
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      `
      const diags = detectPyreonPatterns(code)
      // The binary expression and any enclosing template expressions can both
      // match — dedupe by line to keep the contract observable.
      const atLine = [...new Set(diags.filter((d) => d.code === 'date-math-random-id').map((d) => d.line))]
      expect(atLine.length).toBeGreaterThanOrEqual(1)
    })

    it('flags template-literal variants', () => {
      const code = 'const id = `${Date.now()}-${Math.random()}`'
      const diags = detectPyreonPatterns(code)
      expect(diags.find((d) => d.code === 'date-math-random-id')).toBeDefined()
    })

    it('does NOT flag Date.now() alone', () => {
      const code = `const now = Date.now()`
      const diags = detectPyreonPatterns(code)
      expect(diags).toEqual([])
    })
  })

  describe('on-click-undefined', () => {
    it('flags explicit onClick={undefined}', () => {
      const code = `<button onClick={undefined}>Go</button>`
      const diags = detectPyreonPatterns(code)
      expect(diags).toHaveLength(1)
      expect(diags[0]!.code).toBe('on-click-undefined')
      expect(diags[0]!.fixable).toBe(false)
    })

    it('flags other on* handlers set to undefined', () => {
      const code = `<input onInput={undefined} />`
      const diags = detectPyreonPatterns(code)
      expect(diags.find((d) => d.code === 'on-click-undefined')).toBeDefined()
    })

    it('does NOT flag onClick={cond ? handler : undefined} (conditional is safe)', () => {
      const code = `<button onClick={condition ? handler : undefined}>Go</button>`
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'on-click-undefined')).toEqual([])
    })
  })

  describe('hasPyreonPatterns (regex pre-filter)', () => {
    it('returns true for every detected pattern', () => {
      const samples = [
        `<For each={x}>{(i) => <li />}</For>`,
        `typeof process !== 'undefined'`,
        `.theme({})`,
        `window.addEventListener('x', h)`,
        `const id = \`\${Date.now()}-\${Math.random()}\``,
        `<button onClick={undefined}>x</button>`,
        `const X = ({ name }) => <div>{name}</div>`,
      ]
      for (const s of samples) {
        expect(hasPyreonPatterns(s)).toBe(true)
      }
    })

    it('returns false for unrelated code', () => {
      expect(hasPyreonPatterns(`const x = 1 + 2`)).toBe(false)
      expect(hasPyreonPatterns(`console.log('ok')`)).toBe(false)
    })
  })

  describe('combined scenarios', () => {
    it('finds every distinct pattern in a multi-issue file', () => {
      const code = `
        const List = ({ items }) => <For each={items}>{(i) => <li />}</For>
        const flag = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'
        window.addEventListener('resize', () => {})
        const Styled = rocketstyle('div').theme({})
        const id = Date.now() + Math.random()
        const Btn = () => <button onClick={undefined}>x</button>
      `
      const diags = detectPyreonPatterns(code)
      const codes = new Set(diags.map((d) => d.code))
      expect(codes.has('for-missing-by')).toBe(true)
      expect(codes.has('props-destructured')).toBe(true)
      expect(codes.has('process-dev-gate')).toBe(true)
      expect(codes.has('raw-add-event-listener')).toBe(true)
      expect(codes.has('empty-theme')).toBe(true)
      expect(codes.has('date-math-random-id')).toBe(true)
      expect(codes.has('on-click-undefined')).toBe(true)
    })

    it('returns an empty array for idiomatic Pyreon code', () => {
      const code = `
        import { signal, effect } from '@pyreon/reactivity'
        import { useEventListener } from '@pyreon/hooks'

        const Counter = (props: { initial?: number }) => {
          const count = signal(props.initial ?? 0)
          useEventListener(window, 'keydown', () => count.update((n) => n + 1))
          return (
            <For each={items()} by={(i) => i.id}>
              {(i) => <li>{i.name}: {count()}</li>}
            </For>
          )
        }
      `
      expect(detectPyreonPatterns(code)).toEqual([])
    })
  })

  describe('fixable contract — only the auto-fixable codes are fixable:true', () => {
    // A diagnostic reports `fixable: true` ONLY when `migratePyreonCode`
    // repairs it, which only the codes in `AUTO_FIXABLE_PYREON_CODES` can be. Every other
    // code stays `fixable: false` — the fix needs human judgement, and
    // claiming otherwise would mislead a consumer wiring UX off the flag.
    it('sets fixable:true exactly for the auto-fixable codes', () => {
      const snippets = [
        `<For each={x} key={(i) => i.id}>{(i) => <li />}</For>`, // for-with-key (fixable)
        `const s = signal(0); s(1)`, // signal-write-as-call (fixable)
        `const v = (<li /> as unknown as VNodeChild)`, // as-unknown-as-vnodechild (fixable)
        `<For each={x}>{(i) => <li />}</For>`, // for-missing-by
        `const X = ({ y }) => <div>{y}</div>`, // props-destructured
        `typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'`, // process-dev-gate
        `rocketstyle('div').theme({})`, // empty-theme
        `window.addEventListener('x', h)`, // raw-add-event-listener
        `document.removeEventListener('x', h)`, // raw-remove-event-listener
        'const id = `${Date.now()}-${Math.random()}`', // date-math-random-id
        `<button onClick={undefined}>x</button>`, // on-click-undefined
      ]
      for (const code of snippets) {
        for (const d of detectPyreonPatterns(code, 'input.tsx', { isExcerpt: true })) {
          expect(d.fixable, `${d.code} fixable flag`).toBe(AUTO_FIXABLE_PYREON_CODES.has(d.code))
        }
      }
    })
  })

  describe('diagnostic shape', () => {
    it('emits 1-based line + 0-based column with trimmed current/suggested', () => {
      const code = `\n\n  <For each={items}>{(i) => <li />}</For>`
      const diags = detectPyreonPatterns(code)
      expect(diags[0]!.line).toBe(3)
      expect(diags[0]!.column).toBeGreaterThanOrEqual(0)
      expect(diags[0]!.current).not.toMatch(/^\s/)
      expect(diags[0]!.suggested).not.toMatch(/^\s/)
    })

    it('sorts diagnostics by line ascending', () => {
      const code = `
        const A = () => <button onClick={undefined} />
        const B = () => <For each={x} />
        const C = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'
      `
      const diags = detectPyreonPatterns(code)
      const lines = diags.map((d) => d.line)
      expect(lines).toEqual([...lines].sort((a, b) => a - b))
    })
  })

  describe('signal-write-as-call', () => {
    it('flags `sig(value)` when sig was declared as a signal', () => {
      const code = `
        import { signal } from '@pyreon/reactivity'
        const count = signal(0)
        function inc() { count(count() + 1) }
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'signal-write-as-call')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('signal()')
      expect(hits[0]!.suggested).toContain('count.set(')
    })

    it('does NOT flag `sig()` (zero args — that is the read API)', () => {
      const code = `
        const count = signal(0)
        function read() { return count() }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'signal-write-as-call')).toEqual([])
    })

    it('does NOT flag `sig.set(value)` (the proper write API)', () => {
      const code = `
        const count = signal(0)
        function set(v) { count.set(v) }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'signal-write-as-call')).toEqual([])
    })

    it('does NOT flag calls on identifiers that are not signal-bound', () => {
      const code = `
        const handler = (v) => console.log(v)
        handler(42)
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'signal-write-as-call')).toEqual([])
    })

    it('flags `computed(value)` shape too — same misread of the API', () => {
      const code = `
        const doubled = computed(() => count() * 2)
        function bug() { doubled(99) }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'signal-write-as-call')).toHaveLength(1)
    })
  })

  it.each([
    ['props-destructured-body', '(props) => { const { title } = props; return <h2>{title}</h2> }'],
    ['props-object-copy', '(props) => { const all = { ...props }; return <h2>{all.title}</h2> }'],
    ['props-early-return-conditional', '(props) => { if (props.loading) return <Spinner />; return <h2>{props.title}</h2> }'],
    ['static-early-return-conditional', '() => { const open = useOpen(); if (!open()) return <Spinner />; return <h2>text</h2> }'],
    ['static-return-null-conditional', '() => { const open = useOpen(); if (!open()) return null; return <h2>text</h2> }'],
  ])('%s: the function that `nativeCompat` gets is a component, also without a name', (code, component) => {
    const codes = (source: string) => detectPyreonPatterns(source).map((d) => d.code)
    expect(codes(`export default nativeCompat(${component})`)).toEqual([code])
    expect(codes(`export const Card = nativeCompat(${component})`)).toEqual([code])
    // Another function, or another argument, says nothing about what it gets.
    expect(codes(`export default draw(${component})`)).toEqual([])
    expect(codes(`export default compat.nativeCompat(Card, ${component})`)).toEqual([])
    expect(codes(`export default nativeCompat(Card, ${component})`)).toEqual([])
  })

  describe('static-return-null-conditional', () => {
    it('flags `if (cond) return null` at the top of a component body', () => {
      const code = `
        const isActive = signal(false)
        function TabPanel() {
          if (!isActive()) return null
          return <div class="panel">content</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'static-return-null-conditional')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('run ONCE')
      expect(hits[0]!.suggested).toContain('=> {')
    })

    it('flags the block-form `if (cond) { return null }` too', () => {
      const code = `
        const isOpen = signal(false)
        function Modal() {
          if (!isOpen()) {
            return null
          }
          return <div class="modal">…</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-return-null-conditional'),
      ).toHaveLength(1)
    })

    it('does NOT flag an SSR environment guard', () => {
      // `typeof document === 'undefined'` can never re-evaluate, so the rule's
      // own advice ("wrap it in a reactive accessor") was wrong here. This is
      // the shape that made the detector fire on correct framework code.
      const code = `
        const count = signal(0)
        function Toaster() {
          if (typeof document === 'undefined') return null
          return <div>{count()}</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-return-null-conditional')).toEqual([])
    })

    it('does NOT flag a guard on a reference resolved once from props/context', () => {
      const code = `
        const count = signal(0)
        function MiniMap(props) {
          const instance = props.instance ?? useContext(FlowContext)
          if (!instance) return null
          return <div>{count()}</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-return-null-conditional')).toEqual([])
    })

    it('does NOT flag non-component functions returning null', () => {
      const code = `
        function findUser(id) {
          if (!id) return null
          return { id }
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-return-null-conditional')).toEqual([])
    })

    it('does NOT flag the recommended reactive-accessor pattern', () => {
      const code = `
        function TabPanel() {
          return (() => {
            if (!isActive()) return null
            return <div>content</div>
          })
        }
      `
      const diags = detectPyreonPatterns(code)
      // The inner arrow contains the if-return-null but is itself a
      // returned reactive accessor — not the "static-return-null" shape
      // because the OUTER component's body has no top-level if-return-null.
      expect(diags.filter((d) => d.code === 'static-return-null-conditional')).toEqual([])
    })

    it('only flags ONCE per component body even when chained', () => {
      const code = `
        const a = signal(false)
        const b = signal(false)
        function MultiGuard() {
          if (!a()) return null
          if (!b()) return null
          return <div>ok</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-return-null-conditional'),
      ).toHaveLength(1)
    })
  })

  describe('static-early-return-conditional', () => {
    it('flags `if (sig()) return <JSX/>` at the top of a component body', () => {
      const code = `
        import { signal } from '@pyreon/reactivity'
        const loading = signal(true)
        function Card() {
          if (loading()) return <div id="skeleton">skeleton</div>
          return <div id="content">content</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'static-early-return-conditional')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('run ONCE')
      expect(hits[0]!.message).toContain('<Show')
      expect(hits[0]!.fixable).toBe(false)
    })

    it('flags a compound condition — `if (sig() && other) return <JSX/>`', () => {
      const code = `
        const loading = signal(true)
        function Card(props) {
          if (loading() && props.showFallback) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-early-return-conditional'),
      ).toHaveLength(1)
    })

    it('flags the negated + block forms — `if (!sig()) { return <JSX/> }`', () => {
      const code = `
        const ready = signal(false)
        function Panel() {
          if (!ready()) {
            return <Spinner />
          }
          return <div>panel</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-early-return-conditional'),
      ).toHaveLength(1)
    })

    it('flags a tracked `computed(...)` binding read in the condition', () => {
      const code = `
        const isEmpty = computed(() => items().length === 0)
        function List() {
          if (isEmpty()) return <Empty />
          return <ul>…</ul>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-early-return-conditional'),
      ).toHaveLength(1)
    })

    it('does NOT fire without a tracked signal read — props access', () => {
      const code = `
        function Card(props) {
          if (props.loading) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('does NOT fire on a non-signal function call in the condition', () => {
      const code = `
        const loading = signal(true)
        function helperFn() { return false }
        function Card() {
          if (helperFn()) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('does NOT fire on env-gated early returns — `if (import.meta.env.DEV)`', () => {
      const code = `
        const loading = signal(true)
        function DebugPanel() {
          if (import.meta.env.DEV) return <div>debug</div>
          return <div>prod</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('does NOT fire on early returns inside nested functions (handlers)', () => {
      const code = `
        const loading = signal(true)
        function Card() {
          const onClick = () => {
            if (loading()) return <Spinner />
            return <Content />
          }
          return <button onClick={onClick}>go</button>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('does NOT fire inside a returned reactive accessor (the recommended fix)', () => {
      const code = `
        const loading = signal(true)
        function Card() {
          return (() => {
            if (loading()) return <Spinner />
            return <Content />
          })
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('does NOT fire in non-component (lowercase) functions', () => {
      const code = `
        const loading = signal(true)
        function pickView() {
          if (loading()) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('leaves `if (sig()) return null` to static-return-null-conditional (no double-fire)', () => {
      // Precedence: the `return null` shape stays with the OLDER code
      // (different message + fix path); the new code fires ONLY for
      // non-null early returns. The two are mutually exclusive on the
      // then-statement shape by construction.
      const code = `
        const isOpen = signal(false)
        function Modal() {
          if (!isOpen()) return null
          return <div class="modal">…</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
      expect(
        diags.filter((d) => d.code === 'static-return-null-conditional'),
      ).toHaveLength(1)
    })

    it('fires alongside static-return-null-conditional when a component has BOTH shapes', () => {
      const code = `
        const a = signal(false)
        const b = signal(true)
        function Both() {
          if (a()) return null
          if (b()) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-return-null-conditional'),
      ).toHaveLength(1)
      expect(
        diags.filter((d) => d.code === 'static-early-return-conditional'),
      ).toHaveLength(1)
    })

    it('only flags ONCE per component body even when chained', () => {
      const code = `
        const a = signal(false)
        const b = signal(false)
        function MultiGuard() {
          if (a()) return <SpinnerA />
          if (b()) return <SpinnerB />
          return <div>ok</div>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-early-return-conditional'),
      ).toHaveLength(1)
    })

    it('passes the hasPyreonPatterns pre-filter (rides the signal-declaration line)', () => {
      // The detector requires a tracked `const x = signal(...)` binding in
      // the SAME file, so the existing `signal(`/`computed(` pre-filter
      // line already admits every file this detector could fire on.
      const code = `
        const loading = signal(true)
        function Card() {
          if (loading()) return <Spinner />
          return <Content />
        }
      `
      expect(hasPyreonPatterns(code)).toBe(true)
    })

    // ── Hook tier — `const x = useX()` bindings called zero-arg ──────────

    it('flags a zero-arg call of a hook-result binding — `const loading = useLoading()`', () => {
      const code = `
        function Card() {
          const loading = useLoading()
          if (loading()) return <Skeleton />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'static-early-return-conditional')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('loading()')
    })

    it('flags a module-scope hook binding read in a component early return', () => {
      const code = `
        const hasItems = useHasAnyItem()
        function List() {
          if (!hasItems()) return <Empty />
          return <ul>…</ul>
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'static-early-return-conditional'),
      ).toHaveLength(1)
    })

    it('does NOT fire on a const bound to a non-hook helper call', () => {
      const code = `
        function Card() {
          const loading = getLoading()
          if (loading()) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('does NOT fire on a `let`-bound hook result (may be reassigned)', () => {
      const code = `
        function Card() {
          let loading = useLoading()
          if (loading()) return <Spinner />
          return <Content />
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'static-early-return-conditional')).toEqual([])
    })

    it('hook-only file passes the hasPyreonPatterns pre-filter (const x = useX( line)', () => {
      const code = `
        function Card() {
          const loading = useLoading()
          if (loading()) return <Spinner />
          return <Content />
        }
      `
      expect(hasPyreonPatterns(code)).toBe(true)
    })
  })

  // #4254: the props spelling of the run-once early return, and copying props
  // into a plain object, both reported "No issues found".
  describe('props-early-return-conditional', () => {
    const hits = (code: string) =>
      detectPyreonPatterns(code).filter((d) => d.code === 'props-early-return-conditional')

    it('flags `if (props.x) return <JSX/>` at the top of a component body', () => {
      const found = hits(`
        export function Card(props: { loading: boolean }) {
          if (props.loading) return <p>Loading</p>
          return <div>content</div>
        }
      `)
      expect(found).toHaveLength(1)
      expect(found[0]!.line).toBe(3)
      expect(found[0]!.message).toContain('`props.loading`')
      expect(found[0]!.message).toContain('<Show when={() => props.loading}')
      expect(found[0]!.message).toContain('pyreon-lint-ignore props-early-return-conditional')
      expect(found[0]!.fixable).toBe(false)
    })

    it('flags `return null`, block, negated, optional and element-access forms', () => {
      for (const cond of ['!props.items', 'props?.hidden', "props['loading']", 'props.count > 3']) {
        expect(
          hits(`const List = (props) => {\n  if (${cond}) { return null }\n  return <ul />\n}`),
          cond,
        ).toHaveLength(1)
      }
    })

    it('uses the parameter name the component chose, and the HOC-returned shape', () => {
      expect(hits(`function Card(p) { if (p.loading) return <Spinner />\n return <div /> }`)).toHaveLength(1)
      expect(
        hits(`const withX = (W) => (props) => { if (props.off) return <W />\n return <div /> }`),
      ).toHaveLength(1)
    })

    it('flags only the first early return per component', () => {
      expect(
        hits(`function Card(props) {
          if (props.loading) return <Spinner />
          if (props.error) return <Error />
          return <div />
        }`),
      ).toHaveLength(1)
    })

    it('does NOT fire when the read is inside a handler, an effect or a returned accessor', () => {
      expect(
        hits(`function Card(props) {
          const onClick = () => { if (props.disabled) return; props.onPick() }
          effect(() => { if (props.open) return; close() })
          return () => { if (props.loading) return <Spinner />; return <div onClick={onClick} /> }
        }`),
      ).toEqual([])
    })

    it('does NOT fire on a condition that does not read props, or outside a component', () => {
      expect(hits(`function Card(props) { if (ready) return <Spinner />\n return <div /> }`)).toEqual([])
      expect(hits(`function helper(props) { if (props.x) return 1\n return <div /> }`)).toEqual([])
      expect(hits(`const Card = (props) => { if (props.x) return 1\n return 2 }`)).toEqual([])
    })

    it('leaves a condition that calls a tracked signal to the signal code (no double fire)', () => {
      const diags = detectPyreonPatterns(`const loading = signal(true)
        function Card(props) {
          if (loading() && props.showFallback) return <Spinner />
          return <Content />
        }`)
      expect(diags.map((d) => d.code)).toEqual(['static-early-return-conditional'])
    })

    it('does NOT fire for a destructured parameter (props-destructured owns it) or in Plain Mode', () => {
      expect(hits(`function Card({ loading }) { if (loading) return <Spinner />\n return <div /> }`)).toEqual([])
      expect(
        hits(`'use plain'\nfunction Card(props) { if (props.loading) return <Spinner />\n return <div /> }`),
      ).toEqual([])
    })

    it('is silenced by the shared suppression comment', () => {
      expect(
        hits(`function Leaf(props) {
          // pyreon-lint-ignore props-early-return-conditional
          if (props.depth <= 1) return <span />
          return <div />
        }`),
      ).toEqual([])
    })
  })

  describe('props-object-copy', () => {
    const hits = (code: string) =>
      detectPyreonPatterns(code).filter((d) => d.code === 'props-object-copy')

    it('flags `Object.assign({}, props, …)` in the component body', () => {
      const found = hits(`
        export function Card(props) {
          const merged = Object.assign({}, props, { extra: 1 })
          return <div title={merged.title} />
        }
      `)
      expect(found).toHaveLength(1)
      expect(found[0]!.line).toBe(3)
      expect(found[0]!.current).toBe('Object.assign({}, props, { extra: 1 })')
      expect(found[0]!.message).toContain('mergeProps(props')
      expect(found[0]!.fixable).toBe(false)
    })

    it('flags an object spread of props, first or later, through `as` casts', () => {
      expect(hits(`function Card(props) { const a = { ...props }\n return <div {...a} /> }`)).toHaveLength(1)
      expect(
        hits(`function Card(props) { const a = { size: 'md', ...(props as Props) }\n return <div {...a} /> }`),
      ).toHaveLength(1)
      expect(hits(`function Card(p) { const a = Object.assign({}, defaults, p)\n return <div {...a} /> }`)).toHaveLength(1)
    })

    it('does NOT fire on JSX spreads — onto an element or a component', () => {
      expect(
        hits(`function Card(props) { return <div {...props}><Child {...props} /></div> }`),
      ).toEqual([])
    })

    it('does NOT fire inside JSX, a handler or an effect', () => {
      expect(
        hits(`function Card(props) {
          const onClick = () => send({ ...props })
          effect(() => log(Object.assign({}, props)))
          return <Child data={{ ...props }} onClick={onClick} />
        }`),
      ).toEqual([])
    })

    it('does NOT fire on mergeProps / splitProps, on spreading something else, or with props as the target', () => {
      expect(
        hits(`function Card(props) {
          const merged = mergeProps({ size: 'md' }, props)
          const [local, rest] = splitProps(props, ['size'])
          const style = { ...base, ...props.style }
          Object.assign(props, { x: 1 })
          return <div {...rest} />
        }`),
      ).toEqual([])
    })

    it('does NOT fire outside a component', () => {
      expect(hits(`function build(props) { return { ...props, x: 1 } }`)).toEqual([])
    })
  })

  it('pre-filter admits both props shapes (#4254)', () => {
    expect(hasPyreonPatterns(`function C(props) { if (props.loading) return <p /> }`)).toBe(true)
    expect(hasPyreonPatterns(`const m = Object.assign({}, props)`)).toBe(true)
    expect(hasPyreonPatterns(`const m = { ...props }`)).toBe(true)
    expect(hasPyreonPatterns(`const m = { a: 1, ...props }`)).toBe(true)
  })

  describe('accessor-uncalled-in-template', () => {
    it('flags a computed binding interpolated UNCALLED into a template literal', () => {
      const code = `
        const itemWidth = computed(() => 100 / count())
        const style = \`width: \${itemWidth}%\`
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'accessor-uncalled-in-template')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('function SOURCE')
      expect(hits[0]!.suggested).toBe('${itemWidth()}')
      expect(hits[0]!.fixable).toBe(false)
    })

    it('flags a signal binding in a template inside JSX (auto-call does NOT reach interpolations)', () => {
      const code = `
        const itemWidth = signal(25)
        const Bar = () => <div style={\`width: \${itemWidth}%\`}>bar</div>
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'accessor-uncalled-in-template'),
      ).toHaveLength(1)
    })

    it('flags a hook-result binding WITH in-file zero-arg-call evidence', () => {
      const code = `
        const width = useItemWidth()
        const px = width()
        const style = \`\${width}px\`
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'accessor-uncalled-in-template'),
      ).toHaveLength(1)
    })

    it('flags a cast-wrapped bare accessor — `${itemWidth as never}`', () => {
      const code = `
        const itemWidth = computed(() => 10)
        const style = \`width: \${itemWidth as never}%\`
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'accessor-uncalled-in-template'),
      ).toHaveLength(1)
    })

    it('does NOT flag the called form — `${itemWidth()}`', () => {
      const code = `
        const itemWidth = computed(() => 10)
        const style = \`width: \${itemWidth()}%\`
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })

    it('does NOT flag a hook-result binding WITHOUT call evidence (may be a plain value)', () => {
      // `useId()` returns a string — interpolating it bare is CORRECT.
      const code = `
        const id = useId()
        const key = \`row-\${id}\`
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })

    it('does NOT flag untracked identifiers', () => {
      const code = `
        const name = 'world'
        const s = \`hello \${name}\`
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })

    it('does NOT flag TAGGED templates (tag functions may call interpolated fns)', () => {
      const code = `
        const itemWidth = computed(() => 10)
        const rule = css\`width: \${itemWidth}%\`
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })

    it('does NOT flag a param-shadowed name (scope-blind collector, param wins)', () => {
      const code = `
        const itemWidth = computed(() => 10)
        const labels = widths.map((itemWidth) => \`\${itemWidth}%\`)
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })

    it('does NOT flag a name re-declared elsewhere via destructuring (corpus FP shape)', () => {
      // Real-corpus FP: a compat-layer test declared `const count =
      // signal(0)` in one test and `const [count] = useState(0)` in
      // another — the `${count}` interpolation refers to the useState
      // NUMBER. Any non-accessor re-declaration makes the name ambiguous.
      const code = `
        const count = signal(0)
        function Comp() {
          const [count, setCount] = useState(0)
          return h('div', null, \`id-\${count}\`)
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })

    it('does NOT flag member access — `${obj.itemWidth}`', () => {
      const code = `
        const itemWidth = computed(() => 10)
        const s = \`\${config.itemWidth}%\`
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-template')).toEqual([])
    })
  })

  describe('accessor-uncalled-in-condition', () => {
    it('flags a bare computed binding under `!` in an if-condition (always truthy)', () => {
      const code = `
        const hasItems = computed(() => list().length > 0)
        function pickLabel() {
          if (!hasItems) return 'empty'
          return 'full'
        }
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'accessor-uncalled-in-condition')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('ALWAYS truthy')
      expect(hits[0]!.suggested).toBe('hasItems()')
      expect(hits[0]!.fixable).toBe(false)
    })

    it('flags a bare signal binding as a ternary condition', () => {
      const code = `
        const dark = signal(false)
        const theme = dark ? 'dark' : 'light'
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'accessor-uncalled-in-condition'),
      ).toHaveLength(1)
    })

    it('flags a bare binding as a top-level `&&`/`||` operand (one diag per condition)', () => {
      const code = `
        const ready = signal(false)
        const hasItems = computed(() => list().length > 0)
        function check(flag) {
          if (flag && !hasItems || ready) return 1
          return 0
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'accessor-uncalled-in-condition'),
      ).toHaveLength(1)
    })

    it('flags a hook-result binding WITH in-file zero-arg-call evidence', () => {
      const code = `
        const hasAny = useHasAnyItem()
        const snapshot = hasAny()
        function pick() {
          if (!hasAny) return null
          return snapshot
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'accessor-uncalled-in-condition'),
      ).toHaveLength(1)
    })

    it('does NOT flag the called form — `if (!hasItems())`', () => {
      const code = `
        const hasItems = computed(() => list().length > 0)
        function pick() {
          if (!hasItems()) return 'empty'
          return 'full'
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag `typeof x === "function"` checks', () => {
      const code = `
        const hasItems = computed(() => list().length > 0)
        function pick() {
          if (typeof hasItems === 'function') return 'accessor'
          return 'value'
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag `x == null` / `x != null` existence tests', () => {
      const code = `
        const hasItems = computed(() => list().length > 0)
        function pick() {
          if (hasItems == null) return 'missing'
          if (hasItems != null) return 'present'
          return 'other'
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag property access — `if (x.length)`', () => {
      const code = `
        const hasItems = computed(() => list().length > 0)
        function pick() {
          if (hasItems.length) return 1
          return 0
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag conditions inside JSX (the compiler auto-calls known signals there)', () => {
      const code = `
        const dark = signal(false)
        const App = () => <div class={dark ? 'dark' : 'light'}>x</div>
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag a hook-result binding WITHOUT call evidence (nullable handle)', () => {
      // `useRouter()` may legitimately return null — `if (!router)` is a
      // real existence test, not a truthiness misuse.
      const code = `
        const router = useRouter()
        function guard() {
          if (!router) return null
          return router.currentRoute
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag the guard shape — the name is called in the same statement', () => {
      const code = `
        const fmt = useFormatter()
        const probe = fmt()
        const label = fmt ? fmt() : '-'
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag a param-shadowed name', () => {
      const code = `
        const hasItems = computed(() => list().length > 0)
        function pick(hasItems) {
          if (!hasItems) return 'empty'
          return 'full'
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag untracked identifiers', () => {
      const code = `
        function pick(flag) {
          if (!flag) return 'off'
          return 'on'
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })

    it('does NOT flag a name re-declared elsewhere with a non-accessor initializer (corpus FP shape)', () => {
      // Real-corpus FP: `const items = signal([])` inside a component,
      // and a module-level helper doing `const items = ref.current;
      // if (!items) return` — a legit null check on the re-declared
      // LOCAL. Any non-accessor re-declaration makes the name ambiguous.
      const code = `
        function Section() {
          const items = signal([])
          return <div>{items()}</div>
        }
        function drive() {
          const items = activeItems.current
          if (!items) return
          items.set([])
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'accessor-uncalled-in-condition')).toEqual([])
    })
  })

  describe('as-unknown-as-vnodechild', () => {
    it('flags `expr as unknown as VNodeChild`', () => {
      const code = `
        function Wrapper() {
          return (<div>hi</div> as unknown as VNodeChild)
        }
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'as-unknown-as-vnodechild')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('JSX.Element')
    })

    it('does NOT flag a single `as VNodeChild` (no double-cast)', () => {
      const code = `
        function Wrapper() {
          return (something as VNodeChild)
        }
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'as-unknown-as-vnodechild')).toEqual([])
    })

    it('does NOT flag `as unknown as OtherType`', () => {
      const code = `
        const x = (foo as unknown as Whatever)
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'as-unknown-as-vnodechild')).toEqual([])
    })
  })

  describe('island-never-with-registry-entry', () => {
    it('flags a hydrateIslands key matching a hydrate: "never" island declaration', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        export const StaticBadge = island(() => import('./StaticBadge'), {
          name: 'StaticBadge',
          hydrate: 'never',
        })
        hydrateIslands({
          StaticBadge: () => import('./StaticBadge'),
        })
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'island-never-with-registry-entry')
      expect(hits).toHaveLength(1)
      expect(hits[0]!.message).toContain('StaticBadge')
      expect(hits[0]!.message).toContain("'never'")
    })

    it('does NOT flag a hydrateIslands key for a non-never island', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        export const Counter = island(() => import('./Counter'), {
          name: 'Counter',
          hydrate: 'load',
        })
        hydrateIslands({
          Counter: () => import('./Counter'),
        })
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'island-never-with-registry-entry')).toEqual([])
    })

    it('does NOT flag a never-island when no hydrateIslands call appears', () => {
      const code = `
        import { island } from '@pyreon/server'
        export const StaticBadge = island(() => import('./StaticBadge'), {
          name: 'StaticBadge',
          hydrate: 'never',
        })
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'island-never-with-registry-entry')).toEqual([])
    })

    it('does NOT flag when hydrateIslands omits never-strategy islands (canonical)', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        export const Counter = island(() => import('./Counter'), {
          name: 'Counter',
          hydrate: 'load',
        })
        export const StaticBadge = island(() => import('./StaticBadge'), {
          name: 'StaticBadge',
          hydrate: 'never',
        })
        hydrateIslands({
          Counter: () => import('./Counter'),
          // StaticBadge intentionally omitted
        })
      `
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'island-never-with-registry-entry')).toEqual([])
    })

    it('flags multiple never-islands registered in the same hydrateIslands call', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        export const A = island(() => import('./A'), { name: 'A', hydrate: 'never' })
        export const B = island(() => import('./B'), { name: 'B', hydrate: 'never' })
        hydrateIslands({
          A: () => import('./A'),
          B: () => import('./B'),
        })
      `
      const diags = detectPyreonPatterns(code)
      const hits = diags.filter((d) => d.code === 'island-never-with-registry-entry')
      expect(hits).toHaveLength(2)
      expect(hits.map((h) => h.message).join('|')).toContain('"A"')
      expect(hits.map((h) => h.message).join('|')).toContain('"B"')
    })

    it('handles string-literal property keys in hydrateIslands', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        export const X = island(() => import('./X'), { name: 'X', hydrate: 'never' })
        hydrateIslands({
          'X': () => import('./X'),
        })
      `
      const diags = detectPyreonPatterns(code)
      expect(
        diags.filter((d) => d.code === 'island-never-with-registry-entry'),
      ).toHaveLength(1)
    })

    it('does NOT flag non-string `hydrate` values (variable indirection)', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        const STRATEGY = 'never'
        export const X = island(() => import('./X'), { name: 'X', hydrate: STRATEGY })
        hydrateIslands({
          X: () => import('./X'),
        })
      `
      // The detector intentionally only recognizes string-literal hydrate
      // values — variable indirection takes us past the static-detection
      // surface into pyreon doctor --only islands-audit territory.
      const diags = detectPyreonPatterns(code)
      expect(diags.filter((d) => d.code === 'island-never-with-registry-entry')).toEqual([])
    })

    it('reports `fixable: false` (no auto-fix; manual edit required)', () => {
      const code = `
        import { island } from '@pyreon/server'
        import { hydrateIslands } from '@pyreon/server/client'
        export const X = island(() => import('./X'), { name: 'X', hydrate: 'never' })
        hydrateIslands({
          X: () => import('./X'),
        })
      `
      const diags = detectPyreonPatterns(code)
      const hit = diags.find((d) => d.code === 'island-never-with-registry-entry')
      expect(hit).toBeDefined()
      expect(hit!.fixable).toBe(false)
    })

    it('hasPyreonPatterns regex pre-filter recognizes the never-strategy form', () => {
      expect(
        hasPyreonPatterns(`island(() => import('./X'), { name: 'X', hydrate: 'never' })`),
      ).toBe(true)
    })
  })

  describe('query-options-as-function', () => {
    it('flags useQuery with an object-literal first arg', () => {
      const code = `const q = useQuery({ queryKey: ['user', id()], queryFn: fetchUser })`
      const diags = detectPyreonPatterns(code)
      const d = diags.find((x) => x.code === 'query-options-as-function')
      expect(d).toBeDefined()
      expect(d!.fixable).toBe(false)
      expect(d!.message).toContain('FUNCTION')
      expect(d!.suggested).toBe(
        "useQuery(() => ({ queryKey: ['user', id()], queryFn: fetchUser }))",
      )
    })

    it('flags useInfiniteQuery / useQueries too', () => {
      for (const hook of ['useInfiniteQuery', 'useQueries']) {
        const diags = detectPyreonPatterns(`const r = ${hook}({ queryKey: ['k'] })`)
        expect(
          diags.some((d) => d.code === 'query-options-as-function'),
        ).toBe(true)
      }
    })

    it('does NOT flag the correct function form', () => {
      const code = `const q = useQuery(() => ({ queryKey: ['user', id()], queryFn: fetchUser }))`
      const diags = detectPyreonPatterns(code)
      expect(
        diags.some((d) => d.code === 'query-options-as-function'),
      ).toBe(false)
    })

    it('does NOT flag useMutation (options are a plain object by design)', () => {
      const code = `const m = useMutation({ mutationFn: save, onSuccess })`
      const diags = detectPyreonPatterns(code)
      expect(
        diags.some((d) => d.code === 'query-options-as-function'),
      ).toBe(false)
    })

    it('does NOT flag an identifier / call options arg (unprovable)', () => {
      const code = `const a = useQuery(opts); const b = useQuery(makeOpts())`
      const diags = detectPyreonPatterns(code)
      expect(
        diags.some((d) => d.code === 'query-options-as-function'),
      ).toBe(false)
    })

    it('hasPyreonPatterns pre-filter recognizes the object-literal form', () => {
      expect(hasPyreonPatterns(`useQuery({ queryKey: ['k'] })`)).toBe(true)
      expect(hasPyreonPatterns(`useQuery(() => ({ queryKey: ['k'] }))`)).toBe(
        false,
      )
    })
  })

  describe('in the file of a compat layer', () => {
    const codes = (code: string, isCompat: boolean) => detectPyreonPatterns(code, 'input.tsx', { isCompat }).map((d) => d.code)

    it.each([
      ['For', '@pyreon/core', 'for-missing-by', 'const A = () => <For each={rows}>{draw}</For>'],
      ['useQuery', '@pyreon/query', 'query-options-as-function', "const all = useQuery({ queryKey: ['all'] })"],
      ['signal', '@pyreon/reactivity', 'signal-write-as-call', 'const count = signal(0)\ncount(1)'],
      ['computed', '@pyreon/reactivity', 'signal-write-as-call', 'const count = computed(() => 1)\ncount(1)'],
      ['VNodeChild', '@pyreon/core', 'as-unknown-as-vnodechild', 'const a = <p /> as unknown as VNodeChild'],
    ])('`%s` has to come from %s for %s', (name, from, found, code) => {
      const imported = (module: string): string => `import { ${name} } from '${module}'\n${code}`
      expect(codes(imported(from), true)).toEqual([found])
      for (const text of [code, imported('./own'), imported('@pyreon/react-compat')]) {
        expect(codes(text, true), text).toEqual([])
        expect(codes(text, false), text).toEqual([found])
      }
    })
  })
})
