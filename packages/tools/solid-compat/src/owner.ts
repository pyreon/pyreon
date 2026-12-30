/** Who ends what is made now: the innermost effect, memo, root, component or part of a page, as in Solid. */
import { type ComponentFn, h, nativeCompat, onUnmount, type VNode, type VNodeChild } from '@pyreon/core'
import {
  batch,
  computed,
  type EffectScope,
  effectScope,
  getContextOwner,
  getCurrentScope,
  runUntracked,
  runWithContextOwner,
  setCurrentScope,
} from '@pyreon/reactivity'
import { _currentScope, _disposeAll, _ownerScope, _recordOwned, _requestOwner } from '@pyreon/reactivity/internal'
import { hasNodes, nodeList } from './nodes'
import { counted, readCount } from './reads'

/** Solid's name for it. */
export type Owner = EffectScope

type Cleanup = () => void

export abstract class Owned {
  #made: Cleanup[] = []
  #cleanups: Cleanup[] = []
  #scope: EffectScope | undefined

  /** What it reads makes no `<Suspense>` wait. */
  readonly isQuiet: boolean = false

  /** The scope that `getOwner()` gives out. */
  abstract scope(): EffectScope

  /** A scope for an owner that has none. It lasts as long as what the owner has made until now. */
  protected ownScope(): EffectScope {
    if (this.#scope) return this.#scope
    const scope = (this.#scope = effectScope())
    scope._parent = getContextOwner()
    this.add(() => {
      this.#scope = undefined
      scope.dispose()
    })

    return scope
  }

  /** The end of something that was made, or a cleanup of the app: those run after all that was made. */
  add(end: Cleanup, isCleanup = false): void {
    if (isCleanup) this.#cleanups.push(end)
    else this.#made.push(end)
  }

  get isEmpty(): boolean {
    return this.#made.length + this.#cleanups.length === 0
  }

  /** End what was made, the last one first. */
  end(): void {
    if (this.isEmpty) return
    const ends = [...this.#cleanups, ...this.#made].reverse()
    this.#made = []
    this.#cleanups = []
    runUntracked(() => _disposeAll(ends))
  }
}

let owner: Owned | null = null

export const currentOwner = (): Owned | null => owner

export function runOwned<T>(by: Owned | null, fn: () => T): T {
  const outer = owner
  owner = by
  try {
    return fn()
  } finally {
    owner = outer
  }
}

/** The runs of an effect or a memo, or the requests of a resource. What one of them makes ends before the next. */
export class Runs extends Owned {
  override readonly isQuiet: boolean

  constructor(isQuiet = false) {
    super()
    this.isQuiet = isQuiet
  }

  run<T>(fn: () => T): T {
    return runOwned(this, fn)
  }

  override scope(): EffectScope {
    return this.ownScope()
  }
}

// ─── Content ─────────────────────────────────────────────────────────────────

/** What the body of a component or an expression of a page makes. */
class Content extends Owned {
  /** A server has no scope for a component. */
  override scope(): EffectScope {
    return getCurrentScope() ?? getContextOwner() ?? this.ownScope()
  }

  /** End with the component that is made now, after the components in it. */
  endWithComponent(): void {
    const end = (): void => this.end()
    onUnmount(end)
    // Whoever builds the page ends it when the build fails.
    _recordOwned(end)
  }
}

/** The last one that had nothing to end. Most content makes nothing, so it costs nothing. */
let spare: Content | undefined

/** Runs `make`, and gives `keep` what it returned with the owner of what it made, or with none when there is nothing to end. */
function runContent(make: () => VNodeChild, keep: (content: VNodeChild, own?: Content) => VNodeChild): VNodeChild {
  const own = spare ?? new Content()
  spare = undefined
  let content: VNodeChild
  try {
    content = runOwned(own, make)
  } catch (error) {
    own.end()
    throw error
  }
  if (own.isEmpty) {
    spare = own

    return keep(content)
  }
  // Nothing is unmounted on a server: all ends with the request.
  const request = _requestOwner()
  request?.add(() => own.end())

  return keep(content, request ? undefined : own)
}

/** Run the body of a component of the app. */
export const runBody = (body: () => VNodeChild): VNodeChild =>
  runContent(body, (content, own) => {
    own?.endWithComponent()

    return content
  })

/**
 * Make content that is no component: that of a row of a list, or of the function in a `<Show>`. What `make` makes ends when the
 * content is taken away, after the components in it.
 */
export const ownContent = (make: () => VNodeChild): VNodeChild => runContent(make, endAfter)

const endAfter = (content: VNodeChild, own?: Content): VNodeChild => (own ? h(Ended, { own, content }) : content)

/**
 * What a `<Show>` in the running expression shows, without the part around it that ends it: `by` does that from now on. The server
 * has no such part, and both have to send and take the same list.
 */
function contentIn(content: VNodeChild, by?: Content): VNodeChild {
  let shown = content
  while ((shown as VNode | null)?.type === Ended) {
    const part = (shown as VNode).props as unknown as { own: Content; content: VNodeChild }
    by?.add(() => part.own.end())
    shown = part.content
  }

  return shown
}

const Ended = /* @__PURE__ */ nativeCompat(({ own, content }: { own: Content; content: VNodeChild }): VNodeChild => {
  own.endWithComponent()

  return content
})

/**
 * An expression of a page. It is an owner, as in Solid: what it makes ends when it is evaluated again. In a list that it gives,
 * JSX that was in the last one keeps its nodes: see `nodes.ts`.
 */
export function ownExpression(make: () => VNodeChild): () => VNodeChild {
  let list: VNodeChild
  const run = (): VNodeChild => {
    const before = readCount()

    return runContent(make, (content, made) => {
      if (readCount() === before || !hasNodes(contentIn(content))) return endAfter(content, made)
      let first: { content: VNodeChild; own: Content | undefined } | undefined = { content, own: made }
      const shown = nodeList((showList) => {
        const given = first
        first = undefined
        const own = given?.own ?? new Content()
        const next = (): VNodeChild => {
          own.end()

          return contentIn(runOwned(own, make), own)
        }

        return endAfter(showList(given && contentIn(given.content, own), next), _requestOwner() ? undefined : own)
      })
      // Each place of a page starts to count its rows anew, so a server makes the list again for the next one.
      if (!_requestOwner()) list = shown

      return shown
    })
  }

  return () => list ?? run()
}

/** Marks a component of this layer that Pyreon mounts as it is. It gets its children as a live prop, as those of the app do. */
export const ofLayer = <C extends ComponentFn<never>>(component: C): C => Object.assign(nativeCompat(component), { isOfLayer: true })

/** The children of such a component, as an expression of the page: it follows what they read. */
export const childrenOf = (props: { children?: VNodeChild }): VNodeChild => ownExpression(() => props.children ?? null)

// ─── Roots ───────────────────────────────────────────────────────────────────

/** Runs in a scope that somebody holds: that of a root, or one that `getOwner()` gave out. */
class Held extends Owned {
  readonly #scope: EffectScope

  constructor(scope: EffectScope) {
    super()
    this.#scope = scope
  }

  override scope(): EffectScope {
    return this.#scope
  }

  override add(end: Cleanup, isCleanup?: boolean): void {
    const isFirst = this.isEmpty
    super.add(end, isCleanup)
    if (isFirst) this.#scope.add(() => this.end())
  }
}

function runHere<T>(scope: EffectScope | null, fn: () => T): T {
  const outer = getCurrentScope()
  setCurrentScope(scope)
  try {
    return runOwned(scope && new Held(scope), fn)
  } finally {
    setCurrentScope(outer)
  }
}

function runIn<T>(scope: EffectScope | null, fn: () => T): T {
  let result!: T
  // Its effects wait for the end of `fn`, and nothing around it follows what it reads.
  batch(() => {
    result = runHere(scope, () => runUntracked(fn))
  })

  return result
}

/** Run `fn` as a part of the running code whose contexts may be others. What it makes ends with that. */
export function runInPart<T>(fn: () => T): T {
  const scope = effectScope()
  scope._parent = getContextOwner()
  runAtEnd(() => scope.dispose())

  return runWithContextOwner(scope, () => runHere(scope, fn))
}

/**
 * Solid's `createRoot`: what `fn` makes belongs to nobody around it and lasts until `dispose()`.
 */
export function createRoot<T>(fn: (dispose: () => void) => T, detachedOwner?: Owner | null): T {
  const scope = effectScope()
  scope._parent = detachedOwner ?? getContextOwner()

  return runIn(scope, () => fn(() => scope.dispose()))
}

/** Solid's `getOwner`. Keep it for `runWithOwner`, for example after an `await`. */
export function getOwner(): Owner | null {
  return owner ? owner.scope() : getCurrentScope()
}

/** Solid's `runWithOwner`: what `fn` makes belongs to `by`, and it finds the contexts of that place. */
export function runWithOwner<T>(by: Owner | null, fn: () => T): T {
  return runWithContextOwner(by, () => runIn(by, fn))
}

/**
 * Give `end` to the owner of the running code, or else to the scope or the server request around it. `false` when nothing owns
 * it, for example at the top level of a module.
 */
export function runAtEnd(end: Cleanup, isCleanup?: boolean): boolean {
  const scope = owner ? null : _ownerScope()
  owner?.add(end, isCleanup)
  scope?.add(end)

  return owner !== null || scope !== null
}

/** What `make` makes ends with nobody but the owner that is told to. The component that is mounted now may only be the first reader. */
export function withoutScope<T>(make: () => T): T {
  const outer = _currentScope()
  setCurrentScope(null)
  try {
    return make()
  } finally {
    setCurrentScope(outer)
  }
}

/** A value that is computed when somebody reads it, and tells its readers only of another one. It ends with its owner. */
export function derived<T>(fn: () => T): () => T {
  // Nothing changes during a render on a server.
  if (_requestOwner()) return counted(() => runUntracked(fn))
  const made = withoutScope(() => computed(fn))
  runAtEnd(() => made.dispose())

  return counted(made)
}
