/* oxlint-disable complexity -- a fuzz interpreter: one switch over generated op and node kinds, kept together so a seed reads top to bottom. */
/**
 * Ownership fuzz: an effect or binding never runs while a run that OWNS it is
 * pending in the same flush.
 *
 * A watcher created during another watcher's run is owned by it: an effect's
 * inner effects, and the bindings a boundary (`<Show>`, `<For>`, a reactive
 * child) mounts — runtime-dom mounts those inside `runUntracked` and hands their
 * disposers to the boundary's cleanup. When one write reaches both, the owner
 * must run first: its run may dispose the child, and a child that runs first
 * sees the state its owner is about to tear down (`user()!.email` after
 * `user.set(null)`, the case that crashed the write, review of #4715).
 *
 * Programs are generated as data from a seed (the generator of the #4715
 * review's differential fuzz, cleaned up), then executed. Besides plain
 * effects, render bindings, selectors, listeners, scopes, batches and
 * throwing computeds, they build BOUNDARIES: an owner (an effect or a render
 * binding) that mounts children while its gate holds — inner effects, render
 * bindings and static `_bind` bindings created in its run or inside
 * `runUntracked` with `onCleanup` disposal — possibly nested.
 *
 * Oracles, checked after every op (reference model over the signal values,
 * not the implementation):
 *   - DOOMED: a child ran while its owner's gate no longer held.
 *   - OWNER_PENDING: a child ran while its owner was marked (queued, not run).
 *   - EXTRA_RUN (programs whose effects never write): a watcher ran more than
 *     once for one op.
 *   - GLITCH: a read of a predictable node returned something else.
 *   - STALE (programs whose effects never write): a live top-level effect's
 *     last view differs from what it would read now.
 *   - DIRTY_STATE: the queue, batch depth or tracking frame is not clean.
 *   - LEAK: a signal or computed still has an edge after teardown.
 *
 * Knobs (env): REACTIVITY_OWNERSHIP_FUZZ_CASES (default 400),
 * REACTIVITY_OWNERSHIP_FUZZ_STEPS (default 40), REACTIVITY_OWNERSHIP_FUZZ_SEED
 * (replay one seed). The default runs in a few seconds; CI-scale runs set
 * the case count (10,000 locally for the PR that added it).
 */
import { describe, expect, it } from 'vitest'
import {
  batch,
  createSelector,
  effect,
  effectScope,
  onCleanup,
  renderEffect,
  setErrorHandler,
  signal,
  untrack,
} from '../index'
import { _closeBatch, _openBatch } from '../internal'
import { computed } from '../computed'
import { _bind } from '../effect'
import { _b, _q, _t, runUntracked } from '../graph'

const env = process.env as Record<string, string | undefined>
const CASES = Number(env.REACTIVITY_OWNERSHIP_FUZZ_CASES ?? 400)
const STEPS = Number(env.REACTIVITY_OWNERSHIP_FUZZ_STEPS ?? 40)
const ONLY = env.REACTIVITY_OWNERSHIP_FUZZ_SEED

const F_DIRTY = 1
const F_PENDING = 2
const F_DISPOSED = 16

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Fn =
  | { k: 'sum'; a: number; b: number }
  | { k: 'branch'; c: number; a: number; b: number }
  | { k: 'gate'; a: number; t: number }
  | { k: 'collapse'; a: number }
  | { k: 'repeat'; a: number; b: number }
  | { k: 'throwIf'; a: number; v: number }
  | { k: 'eqParity'; a: number; b: number }
  | { k: 'untrackB'; a: number; b: number }

interface Child {
  /**
   * `effect` / `render` / `bind`: watchers (under the owner-first invariant).
   * `text` / `listener` / `selrow`: DIRECT-TIER entries, as `_bindText`, a
   * `subscribe()` listener and a selector-ternary row mount them: they run in
   * the direct tier, possibly once before the owner that removes them.
   */
  kind: 'effect' | 'render' | 'bind' | 'text' | 'listener' | 'selrow'
  /** Created in the owner's run (`effect` children only) or inside `runUntracked`. */
  untracked: boolean
  reads: number[]
  nested: Boundary | null
}

interface Boundary {
  owner: 'effect' | 'render'
  gate: number
  parity: number
  children: Child[]
}

interface ESpec {
  kind: 'effect' | 'render'
  c: number
  a: number
  b: number
  sel: number | null
  write: { when: number; s: number; v: number } | null
  cleanup: boolean
  throwWhen: number | null
  scope: number | null
}

type Op =
  | { o: 'set'; s: number; v: number }
  | { o: 'trigger'; s: number }
  | { o: 'batch'; sets: { s: number; v: number }[]; readMid: number | null; pair: boolean }
  | { o: 'effect'; spec: ESpec }
  | { o: 'boundary'; spec: Boundary }
  | { o: 'disposeE'; e: number }
  | { o: 'scope' }
  | { o: 'stopScope'; sc: number }
  | { o: 'read'; n: number }
  | { o: 'disposeC'; c: number }
  | { o: 'sub'; s: number; readN: number | null }
  | { o: 'unsub'; l: number }

interface Program {
  S: number
  comps: Fn[]
  ops: Op[]
  writes: boolean
}

function gen(seed: number): Program {
  const r = rng(seed)
  const ri = (n: number): number => Math.floor(r() * n)
  const writes = seed % 3 === 2
  const S = 2 + ri(4)
  const C = 1 + ri(6)
  const comps: Fn[] = []
  for (let i = 0; i < C; i++) {
    const any = (): number => ri(S + i)
    const p = r()
    if (p < 0.2) comps.push({ k: 'sum', a: any(), b: any() })
    else if (p < 0.38) comps.push({ k: 'branch', c: any(), a: any(), b: any() })
    else if (p < 0.5) comps.push({ k: 'gate', a: any(), t: ri(3) })
    else if (p < 0.62) comps.push({ k: 'collapse', a: any() })
    else if (p < 0.7) comps.push({ k: 'throwIf', a: any(), v: ri(4) })
    else if (p < 0.8) comps.push({ k: 'eqParity', a: any(), b: any() })
    else if (p < 0.88) comps.push({ k: 'untrackB', a: any(), b: any() })
    else comps.push({ k: 'repeat', a: any(), b: any() })
  }
  const N = S + C
  const node = (): number => ri(N)
  const boundary = (level: number): Boundary => {
    const children: Child[] = []
    const n = 1 + ri(3)
    for (let i = 0; i < n; i++) {
      const kind = (['effect', 'render', 'bind', 'effect', 'render', 'text', 'listener', 'selrow'] as const)[ri(8)]!
      const reads = [node()]
      if (r() < 0.6) reads.push(node())
      children.push({
        kind,
        untracked: kind !== 'effect' || r() < 0.5,
        reads,
        nested: level < 2 && r() < 0.25 ? boundary(level + 1) : null,
      })
    }

    return { owner: r() < 0.6 ? 'effect' : 'render', gate: node(), parity: ri(2), children }
  }
  const ops: Op[] = []
  let nE = 0
  let nSc = 0
  let nL = 0
  for (let i = 0; i < STEPS; i++) {
    const p = r()
    if (p < 0.3) ops.push({ o: 'set', s: ri(S), v: ri(4) })
    else if (p < 0.34) ops.push({ o: 'trigger', s: ri(S) })
    else if (p < 0.46) {
      const sets: { s: number; v: number }[] = []
      for (let j = 1 + ri(3); j > 0; j--) sets.push({ s: ri(S), v: ri(4) })
      ops.push({ o: 'batch', sets, readMid: r() < 0.4 ? S + ri(C) : null, pair: r() < 0.5 })
    } else if (p < 0.56 || nE === 0) {
      const kind = r() < 0.25 ? 'render' : 'effect'
      ops.push({
        o: 'effect',
        spec: {
          kind,
          c: node(),
          a: node(),
          b: node(),
          sel: r() < 0.2 ? ri(4) : null,
          write: writes && r() < 0.35 ? { when: ri(4), s: ri(S), v: ri(4) } : null,
          cleanup: kind === 'effect' && r() < 0.4,
          throwWhen: kind === 'effect' && r() < 0.1 ? ri(4) : null,
          scope: r() < 0.3 && nSc > 0 ? ri(nSc) : null,
        },
      })
      nE++
    } else if (p < 0.7) {
      ops.push({ o: 'boundary', spec: boundary(0) })
      nE++
    } else if (p < 0.74) ops.push({ o: 'disposeE', e: ri(nE) })
    else if (p < 0.77) {
      ops.push({ o: 'scope' })
      nSc++
    } else if (p < 0.8 && nSc > 0) ops.push({ o: 'stopScope', sc: ri(nSc) })
    else if (p < 0.88) ops.push({ o: 'read', n: S + ri(C) })
    else if (p < 0.9) ops.push({ o: 'disposeC', c: ri(C) })
    else if (p < 0.96) {
      ops.push({ o: 'sub', s: ri(S), readN: r() < 0.5 ? S + ri(C) : null })
      nL++
    } else if (nL > 0) ops.push({ o: 'unsub', l: ri(nL) })
  }

  return { S, comps, ops, writes }
}

interface Result {
  violations: string[]
  ops: number
  childRuns: number
  directEarly: number
}

function run(seed: number): Result {
  const prog = gen(seed)
  const { S, comps } = prog
  if (env.REACTIVITY_OWNERSHIP_FUZZ_DUMP)
    // oxlint-disable-next-line no-console
    {console.log(
      JSON.stringify({ S, comps, ops: prog.ops.map((o, i) => ({ i, ...o })) }).replace(
        /\{"i"/g,
        '\n{"i"',
      ),
    )}
  const violations: string[] = []
  const trace = env.REACTIVITY_OWNERSHIP_FUZZ_TRACE !== undefined
  // oxlint-disable-next-line no-console
  const tr = (m: string): void => void (trace && console.log(`[op ${opIndex}] ${m}`))
  // MAX_PASSES drops the rest of a flush (an effect ping-pong in a program
  // whose effects write): what it dropped is stale by design from then on,
  // so the value oracles stop for this program.
  let dropped = false
  const flag = (what: string): void => {
    tr(`!! ${what}`)
    if (dropped && (what.startsWith('DOOMED') || what.startsWith('STALE'))) return
    if (violations.length < 20) violations.push(`${what} (seed ${seed}, op ${opIndex})`)
  }
  let opIndex = -1
  let childRuns = 0
  let directEarly = 0
  setErrorHandler(() => {})
  const sigs = Array.from({ length: S }, () => signal(0))
  const sel = createSelector(() => sigs[0]!())
  const disposedC = new Set<number>()
  const tainted = new Set<number>()
  comps.forEach((f, i) => {
    if (f.k === 'throwIf' || f.k === 'eqParity' || f.k === 'untrackB') tainted.add(S + i)
  })
  const depsOf = (f: Fn): number[] =>
    Object.values(f).filter((x): x is number => typeof x === 'number')
  const isTainted = (n: number): boolean => {
    if (n < S) return false
    if (tainted.has(n) || disposedC.has(n - S)) return true
    const f = comps[n - S]!

    return (f.k === 'gate' ? [f.a] : depsOf(f)).some(isTainted)
  }
  const ref = (i: number): number => {
    if (i < S) return sigs[i]!.peek()
    const f = comps[i - S]!
    switch (f.k) {
      case 'sum':
        return (ref(f.a) + ref(f.b)) % 4
      case 'branch':
        return ref(f.c) % 2 ? ref(f.a) : ref(f.b)
      case 'gate':
        return ref(f.a) > f.t ? ref(f.a) : 0
      case 'collapse':
        return ref(f.a) % 2
      case 'repeat':
        return (ref(f.a) * 2 + ref(f.b)) % 4
      default:
        return Number.NaN
    }
  }
  const cfn: (() => number)[] = []
  const rd = (i: number): number => {
    try {
      return i < S ? sigs[i]!() : cfn[i - S]!()
    } catch {
      return -1
    }
  }
  const glitch = (tag: string, n: number, v: number): void => {
    if (n < S || v === -1 || isTainted(n)) return
    const want = ref(n)
    if (want !== v) flag(`GLITCH ${tag} n${n} got ${v} want ${want}`)
  }
  comps.forEach((f) => {
    let body: () => number
    let opts: { equals: (a: number, b: number) => boolean } | undefined
    switch (f.k) {
      case 'sum':
        body = () => (rd(f.a) + rd(f.b)) % 4
        break
      case 'branch':
        body = () => (rd(f.c) % 2 ? rd(f.a) : rd(f.b))
        break
      case 'gate':
        body = () => {
          const x = rd(f.a)

          return x > f.t ? x : 0
        }
        break
      case 'collapse':
        body = () => rd(f.a) % 2
        break
      case 'repeat':
        body = () => {
          const a = rd(f.a)
          const b = rd(f.b)
          rd(f.a)

          return (a * 2 + b) % 4
        }
        break
      case 'throwIf':
        body = () => {
          const x = rd(f.a)
          if (x === f.v) throw new Error('computed throws')

          return x
        }
        break
      case 'eqParity':
        body = () => (rd(f.a) + rd(f.b)) % 4
        opts = { equals: (x, y) => x % 2 === y % 2 }
        break
      case 'untrackB':
        body = () => (rd(f.a) + untrack(() => rd(f.b))) % 4
        break
    }
    cfn.push(computed(body, opts))
  })

  // Runs per watcher in the current op (EXTRA_RUN), keyed by a stable id.
  let runsThisOp = new Map<string, number>()
  const countRun = (id: string): void => {
    const n = (runsThisOp.get(id) ?? 0) + 1
    runsThisOp.set(id, n)
    if (n > 1 && !prog.writes) flag(`EXTRA_RUN ${id} ran ${n} times in one op`)
  }

  let nextId = 0
  // A render-binding owner has no cleanup window: what it mounts goes to the
  // list it disposes before its next run (as runtime-dom's boundaries do).
  let collectInto: (() => void)[] | null = null
  const own = (d: () => void): void => {
    if (collectInto !== null) collectInto.push(d)
    else onCleanup(d)
  }
  // Every disposer ever made, for the teardown (each is idempotent).
  const all: (() => void)[] = []
  /** The running node, read inside a run (the owner of what it creates). */
  const runningNode = (): { _f: number } | null => (_t.e ?? null) as { _f: number } | null

  const mountBoundary = (spec: Boundary, id: string): (() => void) => {
    const ownerBody = (): void => {
      countRun(id)
      const ownerNode = runningNode()
      const open = rd(spec.gate) % 2 === spec.parity
      tr(`owner ${id} gate=${rd(spec.gate)} open=${open}`)
      if (!open) return
      spec.children.forEach((ch, ci) => {
        const cid = `${id}.${ci}.${nextId++}`
        // The child may run only while the gate its owner checked still holds,
        // and never while its owner is marked but has not run.
        const childBody = (): void => {
          childRuns++
          countRun(cid)
          tr(`child ${cid} ownerF=${ownerNode?._f} gate=${untrack(() => rd(spec.gate))}`)
          if (
            ownerNode !== null &&
            (ownerNode._f & F_DISPOSED) === 0 &&
            (ownerNode._f & (F_DIRTY | F_PENDING)) !== 0
          )
            {flag(`OWNER_PENDING ${cid}`)}
          if (untrack(() => rd(spec.gate)) % 2 !== spec.parity) flag(`DOOMED ${cid}`)
          for (const n of ch.reads) glitch(cid, n, rd(n))
          // A nested boundary belongs to the child effect that mounted it.
          if (ch.nested !== null && ch.kind === 'effect')
            {onCleanup(mountBoundary(ch.nested, `${cid}.b${nextId++}`))}
        }
        // A direct-tier entry runs user code that reads other state (its
        // owner's gate, as a listener reading `user().name` would). It must
        // never run after its disposer ran (WRITE_AFTER_DISPOSE). It has no
        // owner and runs before effects, so it CAN run while its owner is
        // about to remove it: that is the documented exposure (as on the
        // pre-graph core), counted, not flagged.
        let disposed = false
        const write = (): void => {
          childRuns++
          if (disposed) flag(`WRITE_AFTER_DISPOSE ${ch.kind} ${cid}`)
          if (untrack(() => rd(spec.gate)) % 2 !== spec.parity) directEarly++
        }
        const create = (): void => {
          let d: () => void
          if (ch.kind === 'text' || ch.kind === 'listener' || ch.kind === 'selrow') {
            const n = ch.reads[0] as number
            let off: () => void
            if (ch.kind === 'selrow') off = sel.subscribe(n % 4, write)
            else if (ch.kind === 'listener') off = sigs[n % S]!.subscribe(write)
            else off = (n < S ? sigs[n]! : (cfn[n - S] as unknown as { direct(f: () => void): () => void })).direct(write)
            d = () => {
              disposed = true
              off()
            }
            own(d)
          } else if (ch.kind === 'effect') {
            const e = effect(childBody)
            d = () => e.dispose()
            // An inner effect of an effect owner is already disposed by it.
            if (ch.untracked || spec.owner === 'render') own(d)
          } else {
            d = ch.kind === 'render' ? renderEffect(childBody) : _bind(childBody)
            own(d)
          }
          all.push(d)
        }
        if (ch.untracked) runUntracked(create)
        else create()
      })
    }
    if (spec.owner === 'effect') {
      const e = effect(() => {
        const prev = collectInto
        collectInto = null
        try {
          ownerBody()
        } finally {
          collectInto = prev
        }
      })
      const d = (): void => e.dispose()
      all.push(d)

      return d
    }
    // A render-binding owner: its children are disposed through an explicit
    // list (a render binding has no cleanup window), as runtime-dom does.
    let disposers: (() => void)[] = []
    const d = renderEffect(() => {
      for (const x of disposers) x()
      disposers = []
      const prev = collectInto
      collectInto = disposers
      try {
        ownerBody()
      } finally {
        collectInto = prev
      }
    })

    const dd = (): void => {
      d()
      for (const x of disposers) x()
    }
    all.push(dd)

    return dd
  }

  const handles: (() => void)[] = []
  const scopes: ReturnType<typeof effectScope>[] = []
  const unsubs: (() => void)[] = []
  const topLevel: {
    id: number
    spec: ESpec
    seen: number[] | null
    dead: boolean
    scope: number | null
  }[] = []
  const deadScopes = new Set<number>()

  const mkEffect = (spec: ESpec, idx: number): (() => void) => {
    const id = `E${idx}`
    const rec = { id: idx, spec, seen: null as number[] | null, dead: false, scope: spec.scope }
    topLevel.push(rec)
    const body = (): (() => void) | undefined => {
      // A selector read is updated by the selector's own effect, which runs in
      // the same flush after a write that reached both: an effect reading a
      // selector and a changed node runs once for each (by design, not owned).
      if (spec.sel === null) countRun(id)
      const v0 = rd(spec.c)
      tr(`effect ${id} v0=${v0} sigs=${sigs.map((x) => x.peek())}`)
      glitch(id, spec.c, v0)
      const x = v0 % 2 ? rd(spec.a) : rd(spec.b)
      glitch(id, v0 % 2 ? spec.a : spec.b, x)
      const seen = [v0, x]
      if (spec.sel !== null) seen.push(sel(spec.sel) ? 1 : 0)
      rec.seen = seen
      if (spec.throwWhen !== null && v0 === spec.throwWhen) throw new Error('effect throws')
      if (spec.write !== null && v0 === spec.write.when) sigs[spec.write.s]!.set(spec.write.v)
      if (spec.cleanup) return () => {}

      return undefined
    }
    const create = (): (() => void) => {
      if (spec.kind === 'render') return renderEffect(body as () => void)
      const e = effect(body)

      return () => e.dispose()
    }
    const sc = spec.scope !== null ? scopes[spec.scope] : undefined
    if (sc !== undefined) {
      if (deadScopes.has(spec.scope as number)) rec.dead = true
      const d = sc.runInScope(create)

      return () => {
        rec.dead = true
        d()
      }
    }
    const d = create()

    return () => {
      rec.dead = true
      d()
    }
  }

  const staleCheck = (): void => {
    if (prog.writes) return
    for (const rec of topLevel) {
      if (rec.dead || rec.seen === null) continue
      if (rec.scope !== null && deadScopes.has(rec.scope)) continue
      const { spec } = rec
      if ([spec.c, spec.a, spec.b].some(isTainted)) continue
      const v0 = ref(spec.c)
      const want = [v0, ref(v0 % 2 ? spec.a : spec.b)]
      if (spec.sel !== null) want.push(sigs[0]!.peek() === spec.sel ? 1 : 0)
      if (want.join() !== rec.seen.join()) flag(`STALE E${rec.id} saw [${rec.seen}] want [${want}]`)
    }
  }

  const warn = console.warn
  const error = console.error
  const onMax =
    (orig: (...a: unknown[]) => void) =>
    (...a: unknown[]): void => {
      if (/MAX_PASSES/.test(String(a[0]))) dropped = true
      else orig(...a)
    }
  console.warn = onMax(warn)
  console.error = onMax(error)
  try {
    for (const op of prog.ops) {
      opIndex++
      runsThisOp = new Map()
      try {
        switch (op.o) {
          case 'set':
            sigs[op.s]!.set(op.v)
            break
          case 'trigger':
            sigs[op.s]!.trigger()
            break
          case 'batch': {
            const body = (): void => {
              for (const s of op.sets) sigs[s.s]!.set(s.v)
              if (op.readMid !== null) glitch('mid', op.readMid, rd(op.readMid))
            }
            inWindow(op.pair, body)
            break
          }
          case 'effect': {
            const idx = handles.length
            handles.push(() => {})
            handles[idx] = mkEffect(op.spec, idx)
            break
          }
          case 'boundary': {
            const idx = handles.length
            handles.push(() => {})
            handles[idx] = mountBoundary(op.spec, `B${idx}`)
            break
          }
          case 'disposeE':
            handles[op.e]?.()
            break
          case 'scope':
            scopes.push(effectScope())
            break
          case 'stopScope':
            deadScopes.add(op.sc)
            scopes[op.sc]?.stop()
            break
          case 'read':
            glitch('read', op.n, rd(op.n))
            break
          case 'disposeC':
            disposedC.add(op.c)
            ;(cfn[op.c] as unknown as { dispose(): void }).dispose()
            break
          case 'sub':
            unsubs.push(
              sigs[op.s]!.subscribe(() => {
                if (op.readN !== null) glitch('listener', op.readN, rd(op.readN))
              }),
            )
            break
          case 'unsub':
            unsubs[op.l]?.()
            break
        }
      } catch {
        // A render binding's or a listener's error reaches the writer; the
        // oracles below still hold for everything else.
      }
      if (_q.length !== 0 || _b.d !== 0 || _t.e !== null || _t.n !== null) flag('DIRTY_STATE')
      staleCheck()
    }
  } finally {
    console.warn = warn
    console.error = error
  }

  for (const d of handles) d()
  for (const d of all) d()
  for (const s of scopes) s.stop()
  for (const u of unsubs) u()
  for (const c of cfn) (c as unknown as { dispose(): void }).dispose()
  sel.dispose()
  sigs.forEach((s, i) => {
    const h = s as unknown as { _sh: unknown; _d1: unknown; _d: Set<unknown> | null }
    if (h._sh !== null || h._d1 !== null || (h._d !== null && h._d.size > 0))
      {flag(`LEAK signal ${i}`)}
  })

  return { violations, ops: prog.ops.length, childRuns, directEarly }
}

/**
 * Half the fuzz's batch windows go through `_openBatch`/`_closeBatch`
 * (`@pyreon/store`'s `patch()`): the flush that pair closes must keep every
 * oracle, as `batch()`'s does.
 */
function inWindow(pair: boolean, body: () => void): void {
  if (!pair) return batch(body)
  _openBatch()
  try {
    body()
  } finally {
    _closeBatch()
  }
}

describe('ownership fuzz — an owner runs before what it owns', () => {
  it(`${ONLY !== undefined ? `seed ${ONLY}` : `${CASES} programs × ${STEPS} ops`}: no violation of any oracle`, () => {
    const seeds = ONLY !== undefined ? [Number(ONLY)] : Array.from({ length: CASES }, (_, i) => i)
    const failures: string[] = []
    let childRuns = 0
    let directEarly = 0
    for (const seed of seeds) {
      const res = run(seed)
      childRuns += res.childRuns
      directEarly += res.directEarly
      failures.push(...res.violations)
      if (failures.length >= 20) break
    }
    setErrorHandler((err) => {
      throw err
    })
    expect(failures).toEqual([])
    // The generator must actually exercise children (a vacuous pass proves nothing).
    if (ONLY === undefined) expect(childRuns).toBeGreaterThan(CASES)
    // The direct-tier axis must reach its exposure (an entry running while
    // its owner is about to remove it), or it tests nothing.
    if (ONLY === undefined) expect(directEarly).toBeGreaterThan(0)
  })
})
