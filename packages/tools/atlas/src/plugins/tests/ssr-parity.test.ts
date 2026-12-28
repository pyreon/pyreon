/**
 * The SSR-parity check, against the REAL framework.
 *
 * Deliberately not a mocked runtime. The whole value of this check is that it
 * sees what the runtime sees — a stubbed `renderToString` would let the test
 * pass while the real pipeline silently reported a serene zero, which is the
 * exact failure shape the check exists to prevent.
 */
import { createUniqueId, h } from '@pyreon/core'
import { hydrateRoot, mount, onHydrationMismatch } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { checkSsrParity, describeMismatch, normalizeHtml, ssrParityPlugin } from '../ssr-parity'
import { ensureDom } from '../../verify/dom'
import type { MountRuntime } from '../../verify/harness'

/** Finding messages as one string — assertions read the prose, not the shape. */
function messages(check: { findings?: readonly { message: string }[] } | undefined): string {
  return (check?.findings ?? []).map((f) => f.message).join(' ')
}


// The same DOM acquisition the plugin performs. Not `@vitest-environment
// happy-dom`: that would give the TEST a document while the plugin installs
// its own, so a bug in `ensureDom` would stay invisible here.
beforeAll(async () => {
  const dom = await ensureDom()
  if (!dom.ok) throw new Error(`no DOM for the parity test: ${dom.reason}`)
})

const runtime: MountRuntime = {
  h: h as MountRuntime['h'],
  mount: mount as unknown as MountRuntime['mount'],
  registerErrorHandler: (() => () => {}) as MountRuntime['registerErrorHandler'],
  renderToString: renderToString as unknown as NonNullable<MountRuntime['renderToString']>,
  hydrateRoot: hydrateRoot as unknown as NonNullable<MountRuntime['hydrateRoot']>,
  onHydrationMismatch: onHydrationMismatch as unknown as NonNullable<MountRuntime['onHydrationMismatch']>,
}

const containers = (): [Element, Element] => [
  document.createElement('div'),
  document.createElement('div'),
]

describe('normalizeHtml', () => {
  it('strips framework markers, which differ legitimately between the two paths', () => {
    // Hydration leaves anchors a fresh client mount has no reason to emit in
    // the same places. Comparing them raw would report a difference on every
    // scenario carrying a `<For>` or an accessor — i.e. most of them.
    expect(normalizeHtml('<div><!--pyreon--><span>a</span><!--$--></div>')).toBe(
      '<div><span>a</span></div>',
    )
  })

  it('leaves NO residual `<!--` behind', () => {
    // CodeQL's incomplete-multi-character-sanitization finding. One pass of
    // `/<!--[^>]*-->/g` consumes the CLOSED comment and leaves the trailing
    // opener untouched — the residue is exactly the token being stripped,
    // which is the shape of every single-pass replace.
    //
    // (My first attempt at this test used a NESTED comment and passed against
    // the broken regex too, because `[^>]*` cannot cross the inner `>`. A
    // trailing opener is the case that actually distinguishes them.)
    expect(normalizeHtml('<!-- a --><!--')).not.toContain('<!--')
  })

  it('drops an UNTERMINATED comment rather than emitting it', () => {
    expect(normalizeHtml('<div><!-- never closed')).toBe('<div>')
  })

  it('is LINEAR on pathological input', () => {
    // The polynomial-regex finding. `[^>]*` between two literals backtracks on
    // many `<!--` runs, so a component emitting bad markup could stall the
    // scan rather than fail it. A budget rather than a shape assertion,
    // because "does not backtrack" is only observable as time.
    // 60k openers: the linear scan finishes in single-digit ms, the
    // backtracking regex takes seconds. A wide margin on purpose — at 20k the
    // broken version came in at 927ms against a 1000ms budget, which is a
    // coin-flip rather than a test.
    const nasty = `${'<!--'.repeat(60000)}<div>x</div>`
    const started = Date.now()
    const out = normalizeHtml(nasty)
    expect(Date.now() - started).toBeLessThan(500)
    expect(out).not.toContain('<!--')
  })

  it('keeps whitespace INSIDE text, which a mismatch really does corrupt', () => {
    expect(normalizeHtml('<p>a  b</p>')).toBe('<p>a  b</p>')
    expect(normalizeHtml('<p>a</p>\n  <p>b</p>')).toBe('<p>a</p><p>b</p>')
  })
})

describe('describeMismatch', () => {
  it('names the type, the path and both sides', () => {
    expect(describeMismatch({ type: 'text', path: 'root > p', expected: 'a', actual: 'b' })).toBe(
      'text at root > p: expected a, DOM had b',
    )
  })

  it('survives a context missing every field', () => {
    // Runs on a verdict path; a malformed context must not throw and lose the
    // whole scenario's verdict.
    expect(() => describeMismatch(undefined)).not.toThrow()
    expect(describeMismatch({})).toContain('mismatch')
  })
})

describe('checkSsrParity', () => {
  it('does not blame a component for the process-wide unique-id counter', async () => {
    // Three renders (SSR, hydrate, fresh mount) mint three ids from ONE
    // counter. Before the normalizer canonicalized the number, every
    // `createUniqueId()` user (ui-components' Combobox, Tree) failed parity
    // with a diff that named nothing but `pyreon-2` vs `pyreon-3`.
    const WithId = () => {
      const id = createUniqueId()
      return h('div', {}, h('input', { 'aria-controls': `${id}-listbox` }), h('ul', { id: `${id}-listbox` }))
    }
    const [a, b] = containers()
    const verdict = await checkSsrParity(runtime, WithId as never, {}, a, b)
    expect(verdict.status).toBe('pass')
  })

  it('PASSES a component that renders identically on both sides', async () => {
    const Good = (props: { label: string }) => h('button', {}, props.label)
    const [a, b] = containers()
    const verdict = await checkSsrParity(runtime, Good as never, { label: 'Save' }, a, b)

    expect(verdict.status).toBe('pass')
    expect(verdict.findings ?? []).toEqual([])
  })

  it('materializes seeded layout blocks BEFORE rendering — the marker is not a vnode', async () => {
    // A derived scenario for a layout container carries `children` as the
    // JSON blocks marker. Handed to `h()` as a prop it reaches the renderer as
    // an object with no `props`, and `renderToString` throws — reported as the
    // COMPONENT failing SSR. Both sides must materialize it the way the mount
    // harness does.
    const Stack = (props: { children?: unknown }) => h('div', { class: 'stack' }, props.children as never)
    const [a, b] = containers()
    const verdict = await checkSsrParity(
      runtime,
      Stack as never,
      { children: { __atlasContent: 'blocks', count: 2 } },
      a,
      b,
    )
    // Before the fix this was `ssr-render-threw` — the marker reached
    // `renderToString` as a prop. A pass with no findings is the whole claim:
    // the containers are detached scratch space the check disposes itself.
    expect(verdict.status).toBe('pass')
    expect(verdict.findings ?? []).toEqual([])
  })

  it('FAILS a component whose render is not deterministic', async () => {
    // A component that renders something different each time it runs cannot
    // hydrate: the server's HTML and the client's expectation disagree by
    // construction. `Math.random()`, `Date.now()` and per-render ids are the
    // real-world shapes; a counter is the same bug, made deterministic so the
    // test cannot flake.
    //
    // NOT a `typeof window` component, which is the other classic SSR bug:
    // see the caveat in ../ssr-parity.ts — this check runs in one process with
    // DOM globals installed, so both sides see a browser and agree.
    let renders = 0
    const Divergent = () => h('span', {}, `render-${(renders += 1)}`)
    const [a, b] = containers()
    const verdict = await checkSsrParity(runtime, Divergent as never, {}, a, b)

    expect(verdict.status).toBe('fail')
    // Oracle 1's shape specifically — the runtime's own channel, with a path.
    expect(messages(verdict)).toContain('expected render-2, DOM had render-1')
  })

  it('FAILS on an SSR/client divergence the mismatch channel never reports', async () => {
    // ORACLE 2, isolated. The runtime's channel is stubbed SILENT, so oracle 1
    // cannot fire — exactly the "agreement on broken" shape the fuzz work
    // named, where SSR and hydrate reach the same wrong DOM and report zero
    // mismatches. Without this oracle the check would pass loudest on the bugs
    // it exists to find.
    const silent: MountRuntime = {
      ...runtime,
      onHydrationMismatch: (() => () => {}) as NonNullable<MountRuntime['onHydrationMismatch']>,
      // Hydrates something structurally different from what a client mount
      // builds, without saying so.
      hydrateRoot: ((container: Element) => {
        container.innerHTML = '<span>server-only</span>'
        return () => {}
      }) as NonNullable<MountRuntime['hydrateRoot']>,
    }
    const Good = () => h('span', {}, 'client-only')
    const [a, b] = containers()
    const verdict = await checkSsrParity(silent, Good as never, {}, a, b)

    expect(verdict.status).toBe('fail')
    expect(messages(verdict)).toContain('differs from a fresh client mount')
  })

  describe('attribute ORDER is not a difference (#3799)', () => {
    // The stand-in runtime from the issue: hydration and a fresh mount produce
    // the same attribute MAP in different insertion orders, silently.
    const stub = (hydratedHtml: string, clientHtml: string): MountRuntime => ({
      ...runtime,
      renderToString: (async () => hydratedHtml) as unknown as NonNullable<MountRuntime['renderToString']>,
      onHydrationMismatch: (() => () => {}) as NonNullable<MountRuntime['onHydrationMismatch']>,
      hydrateRoot: ((container: Element) => {
        container.innerHTML = hydratedHtml
        return () => {}
      }) as NonNullable<MountRuntime['hydrateRoot']>,
      mount: ((_n: unknown, container: Element) => {
        container.innerHTML = clientHtml
        return () => {}
      }) as unknown as MountRuntime['mount'],
    })
    const run = async (hy: string, cl: string) => {
      const [a, b] = containers()
      return checkSsrParity(stub(hy, cl), (() => null) as never, {}, a, b)
    }

    it('PASSES when only the attribute order differs (top level and nested)', async () => {
      const v = await run(
        '<canvas role="img" class="chart"><b id="x" title="t"></b></canvas>',
        '<canvas class="chart" role="img"><b title="t" id="x"></b></canvas>',
      )
      expect(v.status).toBe('pass')
    })

    it('still FAILS when a class VALUE differs', async () => {
      const v = await run('<i role="img" class="a"></i>', '<i class="b" role="img"></i>')
      expect(v.status).toBe('fail')
    })

    it('still FAILS when class token order differs (kept strict deliberately)', async () => {
      const v = await run('<i class="a b"></i>', '<i class="b a"></i>')
      expect(v.status).toBe('fail')
    })

    it('still FAILS on a missing attribute, changed text, or child order', async () => {
      expect((await run('<i role="img" class="a"></i>', '<i class="a"></i>')).status).toBe('fail')
      expect((await run('<i class="a">x</i>', '<i class="a">y</i>')).status).toBe('fail')
      expect((await run('<p></p><i></i>', '<i></i><p></p>')).status).toBe('fail')
    })

    it('does not mutate the live containers', async () => {
      const [a, b] = containers()
      await checkSsrParity(
        stub('<i role="img" class="c"></i>', '<i class="c" role="img"></i>'),
        (() => null) as never,
        {},
        a,
        b,
      )
      // the mock mount writes b; a was written by hydrate — neither re-sorted
      expect(a.innerHTML).toBe('<i role="img" class="c"></i>')
      expect(b.innerHTML).toBe('<i class="c" role="img"></i>')
    })
  })

  it('FAILS, rather than throws, when the renderer throws', async () => {
    const Boom = () => {
      throw new Error('render exploded')
    }
    const [a, b] = containers()
    const verdict = await checkSsrParity(runtime, Boom as never, {}, a, b)

    expect(verdict.status).toBe('fail')
    expect(messages(verdict)).toContain('render exploded')
  })

  it('SKIPS with a reason when the project has no SSR renderer', async () => {
    // A component library with no SSR story is legitimate. Skipping with the
    // reason keeps it distinguishable from a component that FAILS to hydrate —
    // the distinction the whole verdict model is built on.
    const noSsr: MountRuntime = { ...runtime }
    delete (noSsr as { renderToString?: unknown }).renderToString
    const [a, b] = containers()
    const verdict = await checkSsrParity(noSsr, ((): unknown => h('i', {}, 'x')) as never, {}, a, b)

    expect(verdict.status).toBe('skip')
    expect(messages(verdict)).toContain('@pyreon/runtime-server')
  })

  it('unregisters its mismatch collector, on the pass AND the throw path', async () => {
    // Asserted on the REGISTRATION, not on a later verdict. A leaked collector
    // writes into the array of a call that already returned, so it is a
    // RETENTION leak and produces no wrong verdict — a bisect proved the
    // obvious "does a later check see stale findings?" test passes with
    // `stop()` deleted. Counting subscribe/unsubscribe is the level at which
    // the contract is actually observable.
    let open = 0
    const counting = (): MountRuntime => ({
      ...runtime,
      onHydrationMismatch: ((handler: (c: unknown) => void) => {
        void handler
        open += 1
        return () => {
          open -= 1
        }
      }) as NonNullable<MountRuntime['onHydrationMismatch']>,
    })

    const Good = () => h('em', {}, 'stable')
    const [a1, b1] = containers()
    await checkSsrParity(counting(), Good as never, {}, a1, b1)
    expect(open).toBe(0)

    // And when hydration itself throws — the path where an early return could
    // skip the cleanup.
    const throwing: MountRuntime = {
      ...counting(),
      hydrateRoot: (() => {
        throw new Error('hydrate exploded')
      }) as NonNullable<MountRuntime['hydrateRoot']>,
    }
    const [a2, b2] = containers()
    const verdict = await checkSsrParity(throwing, Good as never, {}, a2, b2)

    expect(verdict.status).toBe('fail')
    expect(open).toBe(0)
  })
})

describe('a component that loads its data on the server', () => {
  const Loads = async (): Promise<unknown> => {
    const response = await fetch('https://api.example.com/user?token=secret')
    return h('p', {}, await response.text())
  }

  it('fails naming the closed request, not its own code', async () => {
    const { ssrParity } = await ssrParityPlugin({ runtime }).verify!({
      scenario: { id: 'loads--default', component: 'Loads', name: 'Default', args: {}, source: 'authored' },
      component: { name: 'Loads', controls: [], axes: [], scenarios: [], tags: [], component: Loads as never },
    })
    expect(ssrParity?.status).toBe('fail')
    expect(ssrParity?.findings?.map(({ code }) => code)).toEqual(['ssr-render-threw', 'requests-suppressed'])
    expect(ssrParity?.findings?.[0]?.message).toBe(
      'renderToString waits for GET https://api.example.com/user, and Atlas closed that request',
    )
    expect(ssrParity?.findings?.[0]?.fix).toContain('allowRequests')
  })
})

describe('framework warnings on the parity path (audit 2026-09)', () => {
  it('reports a `[Pyreon]` warning the render/hydrate emitted as a finding on ssrParity', async () => {
    const plugin = ssrParityPlugin({ runtime })
    const component = (): unknown => h('a', { href: 'javascript:alert(1)' }, 'x')
    const result = await plugin.verify!({
      scenario: { id: 'probe--default', component: 'Probe', name: 'Default', args: {}, source: 'authored' },
      component: { name: 'Probe', controls: [], axes: [], scenarios: [], tags: [], component: component as never },
    })
    const found = result.ssrParity?.findings?.find((f) => f.code === 'framework-warning')
    expect(found?.message).toContain('rendered to a string and hydrated')
    expect(found?.message).toContain('Blocked unsafe URL')
  })
})
