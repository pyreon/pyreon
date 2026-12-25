/**
 * The context owner of a `computed()` created during a server render (#5360).
 *
 * In a browser a computed keeps the context owner it was created under and
 * resolves `useContext()` there, wherever it is read. A server render has no
 * owners: context is a stack of `provide()` frames that is only right for the
 * component rendering NOW. Without an owner of its own a computed read further
 * down the tree resolved the reader's providers, so the server sent one value
 * and hydration computed another.
 *
 * A `FrameOwner` is the owner a browser would have had at that place: it holds
 * one component's frames and points at the owner of the frames below. It is
 * built only when a computed is created, once per providing component, so a
 * render without computeds pays nothing for it.
 *
 * It belongs to ONE request. It is stopped when the request ends, and it counts
 * as stopped for a reader in another request (a computed kept in a module
 * variable): such a reader resolves its own context, never this visitor's.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { runWithHooks } from '@pyreon/core/internal'
import { EffectScope, getContextOwner, runWithContextOwner } from '@pyreon/reactivity'
import { _noteRequestRead } from '@pyreon/reactivity/internal'

type Frame = Map<symbol, unknown>

/** No component's setup is running. Above every real stack length. */
const NO_SETUP = 0x3fffffff

/** What a request keeps for its frame owners. */
export interface FrameHost {
  readonly stack: Frame[]
  readonly scope: EffectScope
  /** Owners already built, by the top frame each stands for. Shared by a request's forks. */
  readonly owners: Map<Frame, FrameOwner>
  /** Stack length at the start of the component setup that is running, or `NO_SETUP`. */
  setupBase: number
  /** The owner of the component whose setup is running, once one was needed. */
  setupOwner: FrameOwner | null
}

let activeScope: () => EffectScope | undefined = () => undefined

/** Installed once by the renderer: the scope of the request in the current async context. */
export function setActiveScopeReader(fn: () => EffectScope | undefined): void {
  activeScope = fn
}

export class FrameOwner extends EffectScope {
  /** The stack, while the component's setup still runs and can provide more. */
  private open: Frame[] | null

  constructor(
    /** The scope of its request, until that ends: what a computed answered there is kept under it. */
    private request: EffectScope | null,
    parent: FrameOwner | null,
    /** Index of the lowest frame this owner stands for. */
    readonly base: number,
    /** The top frame it stands for: what the cache and `describes` compare. */
    public top: Frame | null,
    open: Frame[] | null,
  ) {
    super()
    this._parent = parent
    this._contexts = top
    this.open = open
  }

  /** Whether it answers the code that runs now: only in its own request, while that is open. */
  override _isLive(): boolean {
    return super._isLive() && activeScope() === this.request
  }

  /** Context is what the current request provided, so a computed that reads it here keeps no value either. */
  override lookupContext(id: symbol): { found: boolean; value: unknown } {
    _noteRequestRead()
    if (this.open !== null) this.collect(this.open)

    return super.lookupContext(id)
  }

  /** Never writes into a provided frame: the application may share that Map between requests. */
  override provideContext(id: symbol, value: unknown): void {
    this._contexts = new Map(this._contexts ?? [])
    this._contexts.set(id, value)
  }

  /** Everything the component provided so far, as one map (a browser owner holds them the same way). */
  private collect(stack: Frame[]): void {
    const all: Frame = new Map()
    for (let i = this.base; i < stack.length; i++) for (const [id, value] of stack[i]!) all.set(id, value)
    this._contexts = all
  }

  /** The setup returned: no later `provide()` belongs to this component. */
  close(): void {
    if (this.open === null) return
    this.collect(this.open)
    this.top = this.open[this.open.length - 1] ?? null
    this.open = null
  }

  /** Holds nothing of its request any more, for a computed that the application keeps. */
  override dispose(): void {
    super.dispose()
    this.request = null
    this.top = null
    this.open = null
  }

  /** Whether this owner is the one for the stack position `index` (a frame Map can be pushed at several places). */
  describes(stack: readonly Frame[], index: number): boolean {
    let i = index
    for (let o: FrameOwner | null = this; o !== null; o = o._parent as FrameOwner | null) {
      if (stack[i] !== o.top) return false
      i = o.base - 1
    }

    return i < 0
  }
}

function newOwner(host: FrameHost, parent: FrameOwner | null, base: number, top: Frame | null, open: Frame[] | null) {
  const owner = new FrameOwner(host.scope, parent, base, top, open)
  // Released with the request, so a computed that outlives it retains no visitor's values.
  host.scope.add(() => owner.dispose())

  return owner
}

/** The owner for everything below `stack[index]`, building the ones that are missing. */
function ownerAt(host: FrameHost, index: number): FrameOwner | null {
  const { stack, owners } = host
  let owner: FrameOwner | null = null
  let from = index
  for (; from >= 0; from--) {
    const known = owners.get(stack[from]!)
    if (known !== undefined && known.describes(stack, from)) {
      owner = known
      break
    }
  }
  for (let i = from + 1; i <= index; i++) {
    const top = stack[i]!
    owner = newOwner(host, owner, i, top, null)
    owners.set(top, owner)
  }

  return owner
}

/** Whether the renderer is calling application code outside a setup right now (see `callInRender`). */
let inRender = false

/**
 * Call application code the renderer resolves outside a component's setup: an
 * accessor child, a prop function, a row of `<For>`. In a browser it runs under
 * the owner of its place in the tree, so a computed created there gets one here
 * too. Everything else (a loader, an async component after its `await`) runs
 * with no owner on both sides. The flag never spans an `await`, so it needs no
 * async context.
 *
 * THE RULE for the renderer: whatever is a function because the page wrote one
 * goes through here, never `fn()`. That is each value tested with
 * `typeof x === 'function'` that is not a component (`runSetup` calls those): a
 * child, an only child, the whole page, the content of a boundary, a fallback, a
 * prop, the list and the rows of `<For>`. A direct call shows no error: a computed
 * made in the function silently takes the value of a provider further down. A
 * list's `by` is called directly, it only returns a key. Each kind has a
 * test: "made by a function that is …" in `computed-context.test.ts`.
 */
export function callInRender<T>(fn: () => T): T
export function callInRender<A, T>(fn: (arg: A) => T, arg: A): T
export function callInRender(fn: (arg?: unknown) => unknown, arg?: unknown): unknown {
  const outer = inRender
  inRender = true
  try {
    // The page can hand over a signal itself, and that warns about any argument.
    return arguments.length > 1 ? fn(arg) : fn()
  } finally {
    inRender = outer
  }
}

/** The context owner of a computed created now, or `null` where a browser has none either. */
export function currentFrameOwner(host: FrameHost | undefined): FrameOwner | null {
  if (host === undefined || (host.setupBase === NO_SETUP && !inRender) || !host.scope._isLive()) return null
  const { stack, setupBase } = host
  if (stack.length <= setupBase) return ownerAt(host, stack.length - 1)
  // The component provided before it created the computed: it is the owner
  // itself, and what it provides later in the same setup counts too.
  if (host.setupOwner === null) {
    host.setupOwner = newOwner(host, ownerAt(host, setupBase - 1), setupBase, null, stack)
  }

  return host.setupOwner
}

/** The fields a new request, or a fork of one, starts with. */
export function frameHostFields(): Pick<FrameHost, 'setupBase' | 'setupOwner'> {
  return { setupBase: NO_SETUP, setupOwner: null }
}

/** Run a component's setup, so that `currentFrameOwner` can tell its frames from its ancestors'. */
export function runSetup(host: FrameHost | undefined, component: ComponentFn, props: Props): VNodeChild {
  if (host === undefined) return runWithHooks(component, props).vnode
  const { setupBase, setupOwner, stack } = host
  host.setupBase = stack.length
  host.setupOwner = null
  try {
    return runWithHooks(component, props).vnode
  } finally {
    const own = host.setupOwner as FrameOwner | null
    if (own !== null) {
      own.close()
      if (own.top !== null) host.owners.set(own.top, own)
    }
    host.setupBase = setupBase
    host.setupOwner = setupOwner
  }
}

/** Whether the code running now is the body of a computed that resolves context at its creation place. */
export function insideFrameOwner(): boolean {
  return getContextOwner() instanceof FrameOwner
}

/**
 * Render at the READER's place. Compiled JSX in a computed's body renders its
 * component holes right there; a browser mounts them where the value is read,
 * and their `provide()` frames belong on the stack of that place.
 */
export function atReader<T>(render: () => T): T {
  return runWithContextOwner(null, render)
}
