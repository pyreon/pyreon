import { _wrapSpread, type VNode, type VNodeChild } from '@pyreon/core'
import { _createVNode, _liveAttr } from '@pyreon/core/internal'
import { getContextOwner, runUntracked, type Signal, signal, type SubscriberHost } from '@pyreon/reactivity'
import { _b, _contentOwner, _recordOwned, _renderBind, _runVerify, _sampleReads } from '@pyreon/reactivity/internal'
import { bindSpread, contentOf, copyAttrs, EVENT_RE, type SpreadAccessor } from './props'

type Attrs = Record<string, unknown>

/** What the element's attributes say now: each spread read at its place, the last write of a name wins. */
function readAttrs(own: Attrs): Attrs {
  const now: Attrs = {}
  for (const name of Object.keys(own)) {
    const spread = name.startsWith('_spread') ? ((own[name] as () => Attrs | null | undefined)() ?? {}) : null
    copyAttrs(now, spread ?? own, spread ? undefined : [name])
  }

  return now
}

/** A source's value; one that cannot be asked for it never equals itself. */
const valueOf = (host: SubscriberHost): unknown =>
  typeof host === 'function' ? (host as unknown as () => unknown)() : Number.NaN

/**
 * Compiler-emitted: an element with a spread whose argument reads something
 * live, `<input {...getInputProps()} id="a" />`. The compiler hands over the
 * element with each spread as `_spreadN={() => getInputProps()}`, at its place
 * among the attributes. Attributes written by name keep the one value they were
 * created with.
 *
 * The spreads are read here, as a plain spread is, and nothing subscribes: an
 * element that never mounts leaves nothing behind. Its `ref` starts the one
 * binding that reads them again when a source changes and ends it at the
 * unmount. The mount itself reads them again only when a source changed since,
 * or cannot tell (a `createSelector` key). The names of the first read are
 * live attributes, each written only when its value is another one or a source
 * of its own changed; that binding adds the names that appear later, removes
 * them when they go, and applies the element's own `ref`.
 *
 * `children` go through a signal of their own, which tells its reader only
 * about another value. Each change makes a new object, but the children in it
 * are mostly the same ones, and an element that built them again would lose
 * what was typed into them. Their own binding fills it at the first read: the
 * binding of the `ref` starts after the children are mounted, and JSX behind a
 * getter is new on every read.
 */
export function _liveSpread(of: VNode): VNode {
  const own = of.props as Attrs
  let sources: SubscriberHost[] | null = []
  const first = _sampleReads(() => readAttrs(own), sources)
  let attrs: Attrs
  if (sources.length > 0) {
    const seen = runUntracked(() => sources!.map(valueOf))
    const state = signal(first)
    const attr = (name: string): unknown => {
      if (EVENT_RE.test(name)) return _liveAttr(name, () => state()[name])
      // What a function or a getter reads, its OWN sources, tells `moved` and not
      // the attribute's binding. So the binding knows them from a change of the
      // spread, also when both change at once. It hears of them through a signal,
      // which queues it behind the spread: a function that the call no longer
      // returns (`user() ? { title: () => user().name } : {}`) does not run again.
      const reads: SubscriberHost[] = []
      let all: Attrs
      let again: Signal<number> | undefined
      const place = getContextOwner()
      const owner = _contentOwner()
      // In state 3 it is only asked where it belongs (`_placeOf` in @pyreon/reactivity).
      const moved = () => void (_b.f === 3 ? (_b.q = [owner, place]) : again?.update((n) => n + 1))
      // An attribute by name may hold an accessor, also one that gives another:
      // both are called here, because this stands where the attribute is.
      const read = () => {
        const value = Object.hasOwn(all, name) ? all[name] : undefined
        const inner = typeof value === 'function' ? value() : value

        return typeof inner === 'function' ? inner() : inner
      }
      const accessor: SpreadAccessor = () => {
        all = state()
        if (!again) {
          const from = Object.getOwnPropertyDescriptor(all, name)
          if (!from?.get && typeof from?.value !== 'function') return from?.value
          again = signal(0)
          const end = () => _runVerify(moved, reads, () => {}, null)
          ends.push(end)
          _recordOwned(endAll)
        }
        again()

        return _runVerify(moved, reads, read, null)
      }
      // An equal value is not written again when only the spread was read again,
      // for another name: that would undo what the user did since (`value`,
      // `checked`, `open`) or load again (`src`, HTML). When a source of its own
      // changed it is written, as by name, so an app that corrects what the user
      // types gets its value. `again` counts those changes, and each binding knows
      // the number it saw: an element shown twice has two of them.
      accessor._spread = () => {
        let last: unknown = accessor
        let known = 0

        return (value) => {
          const content = contentOf(name, value)
          const now = again?.peek() ?? 0
          const same = now === known && Object.is(content, last)
          last = content
          known = now

          return same
        }
      }

      return accessor
    }
    const ends: (() => void)[] = []
    const kids = signal<unknown>(undefined)
    let stopKids: (() => void) | undefined
    const children = (): unknown => {
      stopKids ??= _renderBind(() => kids.set(state().children))

      return kids()
    }
    let stop: (() => void) | undefined
    // How many copies of the element are shown: the last one to go ends it.
    let shown = 0
    // One end for the whole element: the component around it keeps the last one that was
    // recorded, and that has to cover the children and the attributes too.
    const endAll = (): void => {
      stop?.()
      stopKids?.()
      stop = stopKids = undefined
      shown = 0
      for (const end of ends) end()
    }
    attrs = {}
    for (const name in first) {
      if (name !== 'ref' && name !== 'key') copyAttrs(attrs, { [name]: name === 'children' ? children : attr(name) })
    }
    attrs.ref = (el: Element | null) => {
      if (!el) {
        if (--shown < 1) endAll()

        return
      }
      shown++
      stop?.()
      _recordOwned(endAll)
      stop = bindSpread(el, () => {
        // The first mount takes the first read, unless a source changed since.
        if (sources?.some((host, i) => valueOf(host) !== seen[i]) ?? true) state.set(readAttrs(own))
        sources = null
        const all = state.peek()
        const late: Attrs = {}
        copyAttrs(late, all, Object.keys(all).filter((name) => name === 'ref' || !Object.hasOwn(first, name)))

        return late
      })
    }
  } else attrs = _wrapSpread(first, 1) as Attrs
  const inside = of.children?.length || attrs.children === undefined ? of.children : [attrs.children as VNodeChild]

  return _createVNode(of.type, attrs, inside, (first.key as VNode['key'] | undefined) ?? null)
}
