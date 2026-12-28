import { onMount, onUnmount } from '@pyreon/core'
import type { Signal } from '@pyreon/reactivity'
import { batch, effect, signal } from '@pyreon/reactivity'
import { type VirtualItem, Virtualizer, type VirtualizerOptions } from '@tanstack/virtual-core'
import { deferDetachedMeasurement, guardDetachedSize } from './detached-measure'
import { createItemRegistry, type VirtualItemMeasurement } from './item-registry'
import type { LoadMore, MoreController, MoreHost, VirtualMoreOptions } from './more-types'

/** What both hooks return. */
export interface ReactiveVirtualizer<TScrollElement extends Element | Window, TItemElement extends Element> {
  instance: Virtualizer<TScrollElement, TItemElement>
  virtualItems: Signal<VirtualItem[]>
  totalSize: Signal<number>
  isScrolling: Signal<boolean>
  item: (index: number) => VirtualItemMeasurement
}

/**
 * A scroll element can be handed over while it is still DETACHED from the live document — Pyreon builds a template
 * into an inert fragment (the `<template>` element's own document) and inserts it after `onMount` has run, which is
 * the normal case for a routed page. TanStack reads `scrollElement.ownerDocument.defaultView` when it attaches its
 * observers, and that is `null` in an inert document, so it attached NO ResizeObserver and no scroll listener: the
 * scroll rect stayed 0×0 and the list rendered zero rows while `totalSize` was still right. `_willUpdate` skips an
 * unchanged element, so nothing ever retried. Re-attach once the element is in the document.
 */
const isDetached = (el: Element | Window): boolean => 'isConnected' in el && !el.isConnected

/** A plain variable that a `ref` has not written yet is `undefined`, whatever the type says. */
const scrollElementOf = (inst: { options: { getScrollElement: () => Element | Window | null } }): Element | Window | null =>
  inst.options.getScrollElement() ?? null

/**
 * Where a `loadMore()` value plugs in. The loader is attached on the first value seen (its code comes with the value,
 * so a list that never pages does not carry it), keeps its state across later values, and starts checking only once
 * mounted, so a server render never fetches. A raw source passed as `more` attaches nothing; a dev error (once per
 * list) names the fix.
 */
function moreSlot(host: MoreHost) {
  // `null`: a raw source was reported (development only), so the error is logged once.
  let ctl: MoreController | null | undefined
  let mounted = false

  return {
    sync(value: LoadMore | undefined, count: number): void {
      if (value !== undefined && ctl == null) {
        if (typeof value._attach === 'function') {
          ctl = value._attach(host)
          if (mounted) ctl.mount()
        } else if (process.env.NODE_ENV !== 'production' && ctl === undefined) {
          ctl = null
          console.error(
            `[Pyreon] ${host.hook}: \`more\` takes loadMore(source) from @pyreon/virtual, not the source itself — ` +
              'write `more: loadMore(query)`.',
          )
        }
      }
      ctl?.update(value, count)
    },
    mount(): void {
      mounted = true
      ctl?.mount()
    },
    dispose: (): void => ctl?.dispose(),
  }
}

/**
 * The shared core of `useVirtualizer` and `useWindowVirtualizer` — they
 * differed only in their platform defaults, and had drifted into two copies.
 *
 * - `options()` is read ONCE per pass. It used to be called three times at
 *   setup (spread into the constructor options, cached, then again in the
 *   effect), so a caller doing work in it — or reading signals it did not
 *   mean to — paid for it three times.
 * - Each pass builds the options FRESH from the platform defaults plus the
 *   current user options, instead of spreading the previous pass's
 *   `instance.options` underneath. The merge kept any key the user stopped
 *   returning (a conditional `getItemKey`, `rangeExtractor`, `onChange`)
 *   alive forever.
 */
export function createReactiveVirtualizer<
  TScrollElement extends Element | Window,
  TItemElement extends Element,
>(
  defaults: Partial<VirtualizerOptions<TScrollElement, TItemElement>>,
  options: () => (Partial<VirtualizerOptions<TScrollElement, TItemElement>> & VirtualMoreOptions) | undefined,
  hook: string,
): readonly [ReactiveVirtualizer<TScrollElement, TItemElement>, follow: () => void] {
  const virtualItems = signal<VirtualItem[]>([])
  const totalSize = signal(0)
  const isScrolling = signal(false)
  const registry = createItemRegistry()

  let instance: Virtualizer<TScrollElement, TItemElement> | undefined
  // Latest user options, so the onChange forwarder never reads a stale closure.
  let latestUserOpts: Partial<VirtualizerOptions<TScrollElement, TItemElement>> & VirtualMoreOptions = {}

  // Single emission point: pull the instance's current state into all reactive
  // surfaces (coarse signals + fine-grained per-index registry) in one batch.
  const emit = (): void => {
    const inst = instance
    /* v8 ignore next — TanStack does not notify from inside its constructor;
       defensive, since `instance` is only assigned once construction returns. */
    if (!inst) return
    batch(() => {
      const items = inst.getVirtualItems()
      virtualItems.set(items)
      totalSize.set(inst.getTotalSize())
      isScrolling.set(inst.isScrolling)
      registry.sync(items)
    })
  }

  const build = (
    user: Partial<VirtualizerOptions<TScrollElement, TItemElement>>,
  ): VirtualizerOptions<TScrollElement, TItemElement> =>
    ({
      ...defaults,
      ...user,
      measureElement: guardDetachedSize(user.measureElement),
      onChange: (inst: Virtualizer<TScrollElement, TItemElement>, sync: boolean) => {
        emit()
        latestUserOpts.onChange?.(inst, sync)
      },
    }) as VirtualizerOptions<TScrollElement, TItemElement>

  // `more: loadMore(source)`: the loader's code comes with the value (`more.ts`), not from here.
  const more = moreSlot({ visible: virtualItems, list: () => instance!, hook })

  // Track reactive options: when signals inside options() change, update the
  // virtualizer. The first run constructs it.
  const follow = (): void => {
    const user = options()
    if (!user) return
    latestUserOpts = user
    if (instance === undefined) {
      instance = new Virtualizer<TScrollElement, TItemElement>(build(user))
      deferDetachedMeasurement(instance)
    } else {
      instance.setOptions(build(user))
    }
    instance._willUpdate()
    emit()
    more.sync(user.more, instance.options.count)
  }
  const watch = effect(follow)

  // Lifecycle: mount observers, clean up on unmount.
  let mountCleanup: (() => void) | undefined
  let unmounted = false

  /**
   * Attaches once the scroll element is there AND in the document: asked on the microtask after mount (the common
   * case), then frame by frame for a bounded time. Only an element that has not come by then is reported.
   * `stale`: the list was attached to a detached element at mount, so it has to attach again.
   */
  const attachWhenReady = (inst: Virtualizer<TScrollElement, TItemElement>, frames: number, stale: boolean): void => {
    if (unmounted) return
    const el = scrollElementOf(inst)
    if (el === null || isDetached(el)) {
      if (frames <= 0) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            el === null
              ? `[Pyreon] ${hook}: getScrollElement() returned null after mount, so the list renders ZERO rows. ` +
                  'Return the scroll container — e.g. a ref wired with `ref={...}` on the element, or a signal the ref writes — ' +
                  'and make sure it is mounted by the time this component is.'
              : `[Pyreon] ${hook}: the scroll element is still detached from the document after mount, so the list renders ZERO rows. ` +
                  'Insert the scroll container into the document (or return it from getScrollElement only once it is).',
          )
        }

        return
      }
      requestAnimationFrame(() => attachWhenReady(inst, frames - 1, stale))
      return
    }
    // A signal that a `ref` writes re-runs the options effect, which has attached the element already.
    if (!stale && inst.scrollElement === el) return
    // Drop the observers attached against the inert document and attach them for real.
    // (`_didMount`'s disposer IS TanStack's `cleanup()`, which is otherwise private.)
    mountCleanup?.()
    inst._willUpdate()
    emit()
  }

  onMount(() => {
    const inst = instance!
    mountCleanup = inst._didMount()
    inst._willUpdate()
    emit()
    // An element that is missing now is not missing for good: it can come with content that is shown later.
    const el = scrollElementOf(inst)
    if (el === null || isDetached(el)) {
      queueMicrotask(() => attachWhenReady(inst, 60, el !== null))
    }
    more.mount()

    return undefined
  })

  onUnmount(() => {
    unmounted = true
    watch.dispose()
    more.dispose()
    mountCleanup?.()
  })

  return [{ instance: instance!, virtualItems, totalSize, isScrolling, item: registry.item }, follow]
}
