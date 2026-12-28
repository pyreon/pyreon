import type { NativeItem } from '@pyreon/core'
import { NATIVE_MARK } from '@pyreon/core/internal'
import { untrack } from '@pyreon/reactivity'

export type Key = string | number | null

/** What `_tpl` and `_lateNode` return for an element that is built by its mount. */
export abstract class Late {
  readonly $$pyreon = NATIVE_MARK
  readonly cleanup = null
  abstract readonly el: NativeItem['el'] | null

  constructor(private k: Key | (() => Key | undefined)) {}

  /**
   * The JSX `key`, null without one. Read once, for the first who asks: in
   * `<Show when={user}><p key={user().id}>` there is no `id` before that.
   */
  get key(): Key {
    if (typeof this.k === 'function') this.k = untrack(this.k) ?? null

    return this.k
  }
}
