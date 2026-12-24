/**
 * Subscription-teardown profiling target — the instrument for the `dispose 500
 * rows` loss measured in the effect-heavy-list scenario (Pyreon 172µs vs Solid
 * 40µs).
 *
 * It mounts an ABLATION LADDER: seven arms that each strictly remove one layer
 * from the benched shape, so the differences between adjacent arms decompose
 * the total into named costs. A CPU profile alone gives function self-time,
 * which attributes but does not ADD UP; the ladder is what makes the model
 * falsifiable — if the components do not sum to the measured total, the model
 * is wrong and the cost is somewhere nobody has looked.
 *
 * Arms (all 500 rows, all disposed by the same `mount()` teardown the bench
 * calls):
 *
 *   A_full     component + effect() + reactive text bind   ← the benched shape
 *   B_noEffect component +            reactive text bind
 *   C_noBind   component + effect() + STATIC text
 *   D_bare     component +            STATIC text
 *   E_noComp   NO components — 500 plain <span> vnodes via mount()
 *   F_scope    NO DOM — 500 bare effect()s in one EffectScope, scope.dispose()
 *   G_solid    SolidJS's equivalent, for the mechanism comparison
 *
 * Differences:
 *   A − B  = the per-row `effect()` (create + dispose)
 *   A − C  = the per-row reactive text bind
 *   D − E  = the component wrapper (scope alloc + unmount closure + hooks)
 *   E      = Pyreon's DOM mount/cleanup floor
 *   F      = pure reactivity teardown, DOM excluded
 *
 * NOT part of the timed fair bench — measurement scaffolding only, loaded
 * exclusively behind `?profileDispose=1`.
 */
import { _rp, _rpd, For as _For, h as ph, type VNodeChild } from '@pyreon/core'
import { effect, effectScope, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { createComponent, createEffect, createSignal } from 'solid-js'
import { insert, render as solidRender, template } from 'solid-js/web'
import { PyreonFxList } from './scenario-effects-pyreon'

const ROWS = 500

interface Sink {
  values: number[]
  runs: number
}
const makeSink = (): Sink => ({ values: new Array<number>(ROWS).fill(-1), runs: 0 })

// ─── Pyreon row components — one per ablation arm ────────────────────────────
// Each is its OWN component function so the compiler lowers each shape
// independently and no arm pays for a branch another arm needs.

function RowFull(props: { value: () => number; index: number; sink: Sink }): VNodeChild {
  effect(() => {
    const v = props.value()
    props.sink.values[props.index] = v
    props.sink.runs++
  })
  return <span class="fx-row">{() => props.value()}</span>
}

function RowNoEffect(props: { value: () => number }): VNodeChild {
  return <span class="fx-row">{() => props.value()}</span>
}

// ── The IDIOMATIC compiled shape: the prop holds the VALUE (`<Row value={sig()} />`)
// and the row reads `{props.value}`. The compiler lowers the parent side to
// `_rpd(sig)` (a branded thunk carrying the signal's direct tier) and this child
// side to `_bindProp(props, "value", …)`, which binds through the getter.
// Arms J/K below hand the parent-side thunk to `ph()` exactly as the compiler
// emits it, because a bare signal call only lowers to `_rpd` when the signal is
// a known declaration in scope — a 500-signal loop is not that shape — and the
// emit is locked separately (compiler `reactive-prop-direct-tier-emit`).
function RowFullD(props: { value: number; index: number; sink: Sink }): VNodeChild {
  effect(() => {
    const v = props.value
    props.sink.values[props.index] = v
    props.sink.runs++
  })
  return <span class="fx-row">{props.value}</span>
}

function RowNoBind(props: { value: () => number; index: number; sink: Sink }): VNodeChild {
  effect(() => {
    const v = props.value()
    props.sink.values[props.index] = v
    props.sink.runs++
  })
  return <span class="fx-row">x</span>
}

function RowBare(): VNodeChild {
  return <span class="fx-row">x</span>
}

// Arms H and I deliberately REUSE `RowNoEffect` and `RowFull` above — the same
// component, the same `value` prop name, the same `{() => props.value()}` bind.
// The ONLY difference is what gets passed: arms B/A pass `() => s()`, a plain
// wrapper; arms H/I pass the signal `s` itself.
//
// That isolation is the whole point. `_bindText` routes through the O(1) `_d1`
// direct-updater tier when its source exposes `.direct` — i.e. when it IS a
// signal or computed — and falls back to a fully-tracked `renderEffect` (whose
// teardown is a hashed `Set.delete`) when handed an opaque callable. A Pyreon
// signal already satisfies the `() => number` contract the shared row shape
// asks for, so the wrapper is not required by the contract; it only strips the
// capability. If the census flips 500 -> 0 with the component held constant,
// the cost is a fast-path MISS, not an architectural floor.

// ─── Arm builders ────────────────────────────────────────────────────────────

type Arm = { mount: () => () => void; name: string }

export function setupDisposeProfile(hosts: Record<string, HTMLElement>): void {
  const sink = makeSink()
  const sigs = Array.from({ length: ROWS }, () => signal(-1))
  const rows = sigs.map((s) => ({ value: () => s() }))

  const solidSigs = Array.from({ length: ROWS }, () => createSignal(-1))
  // Emit-faithful to babel-preset-solid 1.9.15, the same shape as the effects
  // scenario's Solid arm (scenario-effects.ts documents the diffed source).
  const solidTmpl = template('<span class=fx-row>')
  const solidListTmpl = template('<div class=fx-list>')

  const arms: Record<string, Arm> = {
    A_full: {
      name: 'A_full',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          children.push(
            ph(RowFull as never, { value: (rows[i] as { value: () => number }).value, index: i, sink }),
          )
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.A as HTMLElement)
      },
    },
    B_noEffect: {
      name: 'B_noEffect',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          children.push(ph(RowNoEffect as never, { value: (rows[i] as { value: () => number }).value }))
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.B as HTMLElement)
      },
    },
    C_noBind: {
      name: 'C_noBind',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          children.push(
            ph(RowNoBind as never, { value: (rows[i] as { value: () => number }).value, index: i, sink }),
          )
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.C as HTMLElement)
      },
    },
    D_bare: {
      name: 'D_bare',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) children.push(ph(RowBare as never, {}))
        return mount(ph('div', { class: 'fx-list' }, children), hosts.D as HTMLElement)
      },
    },
    E_noComp: {
      name: 'E_noComp',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) children.push(ph('span', { class: 'fx-row' }, 'x'))
        return mount(ph('div', { class: 'fx-list' }, children), hosts.E as HTMLElement)
      },
    },
    F_scope: {
      name: 'F_scope',
      mount: () => {
        // Pure reactivity: 500 effects in ONE scope, no components, no DOM.
        const scope = effectScope()
        scope.runInScope(() => {
          for (let i = 0; i < ROWS; i++) {
            const get = (rows[i] as { value: () => number }).value
            effect(() => {
              const v = get()
              sink.values[i] = v
              sink.runs++
            })
          }
        })
        return () => scope.dispose()
      },
    },
    // Same component as arm B; the prop is the SIGNAL, not a wrapper.
    H_directBind: {
      name: 'H_directBind',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          children.push(ph(RowNoEffect as never, { value: sigs[i] }))
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.H as HTMLElement)
      },
    },
    // Same component as arm A; the prop is the SIGNAL, not a wrapper.
    I_directFull: {
      name: 'I_directFull',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          children.push(ph(RowFull as never, { value: sigs[i], index: i, sink }))
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.I as HTMLElement)
      },
    },
    // J: arm A's shape, idiomatic compiled form — `_rpd(sig)` + `_bindProp` (direct tier).
    J_rpdFull: {
      name: 'J_rpdFull',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          children.push(ph(RowFullD as never, { value: _rpd(sigs[i] as never), index: i, sink }))
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.J as HTMLElement)
      },
    },
    // K: the SAME row + parent, but the pre-lever wrap `_rp(() => sig())` — the control.
    K_rpFull: {
      name: 'K_rpFull',
      mount: () => {
        const children: VNodeChild[] = []
        for (let i = 0; i < ROWS; i++) {
          const s = sigs[i] as () => number
          children.push(ph(RowFullD as never, { value: _rp(() => s()), index: i, sink }))
        }
        return mount(ph('div', { class: 'fx-list' }, children), hosts.K as HTMLElement)
      },
    },
    G_solid: {
      name: 'G_solid',
      mount: () => {
        function SolidRow(props: { index: number }): Node {
          const [get] = solidSigs[props.index] as [() => number, (v: number) => void]
          createEffect(() => {
            const v = get()
            sink.values[props.index] = v
            sink.runs++
          })
          return (() => {
            const _el$ = solidTmpl()
            insert(_el$, get)
            return _el$
          })()
        }
        function SolidList(): Node {
          const children: Node[] = []
          for (let i = 0; i < ROWS; i++) {
            children.push(createComponent(SolidRow, { index: i }) as Node)
          }
          return (() => {
            const _el$2 = solidListTmpl()
            insert(_el$2, children)
            return _el$2
          })()
        }
        return solidRender(() => createComponent(SolidList, {}) as Node, hosts.G as HTMLElement)
      },
    },
  }

  // NAMED function statements per arm so the CPU profile carries stable
  // functionNames the driver keys subtree attribution on. A shared generic
  // `dispose(arm)` would put every arm under ONE frame and make the
  // attribution useless — the whole point is per-arm subtrees.
  let liveA: (() => void) | null = null
  let liveB: (() => void) | null = null
  let liveC: (() => void) | null = null
  let liveD: (() => void) | null = null
  let liveE: (() => void) | null = null
  let liveF: (() => void) | null = null
  let liveG: (() => void) | null = null
  let liveH: (() => void) | null = null
  let liveI: (() => void) | null = null

  function __mountA(): void { liveA = (arms.A_full as Arm).mount() }
  function __disposeA(): void { (liveA as () => void)(); liveA = null }
  function __mountB(): void { liveB = (arms.B_noEffect as Arm).mount() }
  function __disposeB(): void { (liveB as () => void)(); liveB = null }
  function __mountC(): void { liveC = (arms.C_noBind as Arm).mount() }
  function __disposeC(): void { (liveC as () => void)(); liveC = null }
  function __mountD(): void { liveD = (arms.D_bare as Arm).mount() }
  function __disposeD(): void { (liveD as () => void)(); liveD = null }
  function __mountE(): void { liveE = (arms.E_noComp as Arm).mount() }
  function __disposeE(): void { (liveE as () => void)(); liveE = null }
  function __mountF(): void { liveF = (arms.F_scope as Arm).mount() }
  function __disposeF(): void { (liveF as () => void)(); liveF = null }
  function __mountG(): void { liveG = (arms.G_solid as Arm).mount() }
  function __disposeG(): void { (liveG as () => void)(); liveG = null }
  function __mountH(): void { liveH = (arms.H_directBind as Arm).mount() }
  function __disposeH(): void { (liveH as () => void)(); liveH = null }
  function __mountI(): void { liveI = (arms.I_directFull as Arm).mount() }
  function __disposeI(): void { (liveI as () => void)(); liveI = null }
  let liveJ: (() => void) | null = null
  let liveK: (() => void) | null = null
  // L: the SCENARIO BOARD's own shape, verbatim — `scenario-effects.ts`'s
  // pyreonTarget: rows carry the SIGNAL (`{ value: s }`), mounted through the
  // compiled `PyreonFxList` component. Exists because the board read 125µs
  // while arm A read ~35µs wall on the same reactivity build; whichever of the
  // two differences (signal-as-prop, the compiled list component) carries the
  // gap shows up here, attributed.
  const boardRows = sigs.map((s) => ({ value: s }))
  let liveL: (() => void) | null = null
  function __mountL(): void { liveL = mount(ph(PyreonFxList as never, { rows: boardRows, sink }), hosts.L as HTMLElement) }
  function __disposeL(): void { (liveL as () => void)(); liveL = null }
  function __mountJ(): void { liveJ = (arms.J_rpdFull as Arm).mount() }
  function __disposeJ(): void { (liveJ as () => void)(); liveJ = null }
  function __mountK(): void { liveK = (arms.K_rpFull as Arm).mount() }
  function __disposeK(): void { (liveK as () => void)(); liveK = null }

  const mounters: Record<string, () => void> = {
    A: __mountA, B: __mountB, C: __mountC, D: __mountD, E: __mountE, F: __mountF, G: __mountG,
    H: __mountH, I: __mountI, J: __mountJ, K: __mountK, L: __mountL,
  }
  const disposers: Record<string, () => void> = {
    A: __disposeA, B: __disposeB, C: __disposeC, D: __disposeD, E: __disposeE, F: __disposeF, G: __disposeG,
    H: __disposeH, I: __disposeI, J: __disposeJ, K: __disposeK, L: __disposeL,
  }

  ;(globalThis as Record<string, unknown>).__disposeBench = {
    mount: (arm: string) => (mounters[arm] as () => void)(),
    dispose: (arm: string) => (disposers[arm] as () => void)(),
    /** Rows currently in an arm's host — the correctness gate for mount/dispose. */
    rowCount: (arm: string) =>
      arm === 'F' ? sink.runs : (hosts[arm] as HTMLElement).querySelectorAll('span.fx-row').length,
    /**
     * REACTIVITY gate — load-bearing, not decoration.
     *
     * The census reads arm H as performing ZERO hashed deletes, and the
     * conclusion drawn from that (the text bind reached the O(1) `_d1` direct
     * tier) is indistinguishable from the failure mode where the bind never
     * subscribed at all. A binding that is simply DEAD also deletes nothing.
     * So every arm that claims a reactive text bind must prove it renders the
     * CURRENT value after a tick; an arm with static text reports null and is
     * exempt by construction.
     */
    boundText: (arm: string) => {
      const el = (hosts[arm] as HTMLElement).querySelector('span.fx-row')
      return el ? el.textContent : null
    },
    /** Drive every arm's subscriptions so a teardown has real state to tear down. */
    tick: (v: number) => {
      for (let i = 0; i < ROWS; i++) {
        ;(sigs[i] as ReturnType<typeof signal<number>>).set(v + i)
        ;(solidSigs[i] as [() => number, (n: number) => void])[1](v + i)
      }
    },
    arms: Object.keys(mounters),
  }
}
