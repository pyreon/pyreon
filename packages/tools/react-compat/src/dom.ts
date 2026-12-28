import type { VNodeChild } from '@pyreon/core'
/**
 * @pyreon/react-compat/dom
 *
 * Drop-in for `react-dom` AND `react-dom/client` — the Vite plugin's compat
 * mode aliases both specifiers here, so this entry carries React 19's whole
 * public surface of both: what Pyreon has a mechanism for is implemented,
 * and what it does not have (`findDOMNode`, form-action status) throws a
 * `[Pyreon]` error naming the replacement instead of failing as a missing
 * import. `REACT_DOM_SURFACE` in the tests locks the list.
 */
import { safeAttrText } from '@pyreon/core/internal'
import { isServer } from '@pyreon/reactivity'
import { hydrateRoot as pyreonHydrateRoot, mount, trackVisitorChanges } from '@pyreon/runtime-dom'
import { endRootOf, hydrateInto, renderInto, type Root, rootOf } from '@pyreon/runtime-dom/compat'

export { createPortal, version } from './index'
export { flushSync, unstable_batchedUpdates } from '@pyreon/runtime-dom/compat'

export type { Root }

/**
 * Drop-in for React 18's `createRoot(container).render(element)`. A later
 * `render` updates the tree in place.
 *
 * @example
 * import { createRoot } from "@pyreon/react-compat/dom"
 * createRoot(document.getElementById("app")!).render(<App />)
 */
export function createRoot(container: Element): Root {
  return rootOf((view) => mount(view, container as HTMLElement))
}

/**
 * React 18's `hydrateRoot(container, initialChildren)` — adopts the server
 * markup in `container` and returns a root.
 */
export function hydrateRoot(
  container: Element,
  initialChildren: VNodeChild,
  _options?: unknown,
): Root {
  // The compiler, which writes this call elsewhere, does not see an app in React mode.
  trackVisitorChanges()

  return rootOf((view) => pyreonHydrateRoot(container, view), { view: initialChildren })
}

/**
 * React 17's `render(element, container)`: done when it returns. Rendering into
 * the same container again updates the tree.
 */
export function render(element: VNodeChild, container: Element): void {
  renderInto(container, element, () => createRoot(container))
}

/** React 17's `hydrate(element, container)`. */
export function hydrate(element: VNodeChild, container: Element): void {
  hydrateInto(container, element, () => hydrateRoot(container, element))
}

/** React 17's `unmountComponentAtNode(container)` — `true` if a tree rendered by `render` / `hydrate` was removed. */
export function unmountComponentAtNode(container: Element): boolean {
  return endRootOf(container)
}

/** Removed in React 19; Pyreon has no component instances to resolve. */
export function findDOMNode(_instance: unknown): never {
  throw new Error(
    '[Pyreon] findDOMNode is not provided by @pyreon/react-compat (React 19 removed it, and Pyreon ' +
      'components have no instances to resolve). Put a ref on the element instead: ' +
      '`const el = useRef(null); <div ref={el} />`.',
  )
}

// ─── Form-action status (React 19) ───────────────────────────────────────────

/** The name `useActionState` had before React 19. */
export { useActionState as useFormState } from './index'

/** Not provided: Pyreon has no `<form action={fn}>` runtime to report on. */
export function useFormStatus(): never {
  throw new Error(
    '[Pyreon] useFormStatus is not provided by @pyreon/react-compat (there is no form-action ' +
      'runtime behind `<form action>`). Track the pending state where the submit happens — ' +
      '`const [state, submit, isPending] = useActionState(fn, init)` — and pass `isPending` down.',
  )
}

/** Not provided: see {@link useFormStatus}. */
export function requestFormReset(_form: HTMLFormElement): never {
  throw new Error(
    '[Pyreon] requestFormReset is not provided by @pyreon/react-compat (there is no form-action ' +
      'runtime). Call `form.reset()` on the element (via a ref) after your submit handler finishes.',
  )
}

// ─── Resource hints (React 19) ───────────────────────────────────────────────
// Each inserts one `<link>` / `<script>` into <head>, deduplicated by looking
// for an existing element (no module-level cache). No-ops without a document
// (SSR): the server has no head to add to here.

interface HintOptions {
  as?: string
  crossOrigin?: string
  integrity?: string
  type?: string
  fetchPriority?: 'high' | 'low' | 'auto'
  nonce?: string
  media?: string
}

function addHeadElement(
  tag: 'link' | 'script',
  key: Record<string, string>,
  extra: Record<string, string | undefined> = {},
): void {
  if (isServer) return
  let selector: string = tag
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries({ ...key, ...extra })) {
    if (v === undefined) continue
    const name = k === 'crossOrigin' ? 'crossorigin' : k === 'fetchPriority' ? 'fetchpriority' : k
    // The URL guard every other attribute goes through; these elements are
    // built without the renderer. A hint whose URL is refused is not added.
    const text = safeAttrText(tag, name, v)
    if (text === null) return
    el.setAttribute(name, text)
    if (k in key) selector += `[${k}="${CSS.escape(text)}"]`
  }
  if (document.head.querySelector(selector)) return
  if (tag === 'script') (el as HTMLScriptElement).async = true
  document.head.appendChild(el)
}

/** React 19 `preconnect(href)` → `<link rel="preconnect">`. */
export function preconnect(href: string, options: { crossOrigin?: string } = {}): void {
  addHeadElement('link', { rel: 'preconnect', href }, { crossOrigin: options.crossOrigin })
}

/** React 19 `prefetchDNS(href)` → `<link rel="dns-prefetch">`. */
export function prefetchDNS(href: string): void {
  addHeadElement('link', { rel: 'dns-prefetch', href })
}

/** React 19 `preload(href, { as })` → `<link rel="preload">`. */
export function preload(href: string, options: HintOptions): void {
  addHeadElement(
    'link',
    { rel: 'preload', href },
    {
      as: options.as,
      crossOrigin: options.crossOrigin,
      integrity: options.integrity,
      type: options.type,
      fetchPriority: options.fetchPriority,
      nonce: options.nonce,
      media: options.media,
    },
  )
}

/** React 19 `preloadModule(href)` → `<link rel="modulepreload">`. */
export function preloadModule(href: string, options: HintOptions = {}): void {
  addHeadElement(
    'link',
    { rel: 'modulepreload', href },
    { crossOrigin: options.crossOrigin, integrity: options.integrity, nonce: options.nonce },
  )
}

/**
 * React 19 `preinit(href, { as })` — loads and EXECUTES/APPLIES the resource:
 * `as: 'style'` → `<link rel="stylesheet">`, `as: 'script'` → `<script async>`.
 */
export function preinit(href: string, options: HintOptions & { as: 'style' | 'script' }): void {
  if (options.as === 'style') {
    addHeadElement(
      'link',
      { rel: 'stylesheet', href },
      {
        crossOrigin: options.crossOrigin,
        integrity: options.integrity,
        fetchPriority: options.fetchPriority,
      },
    )
  } else {
    addHeadElement(
      'script',
      { src: href },
      {
        crossOrigin: options.crossOrigin,
        integrity: options.integrity,
        nonce: options.nonce,
        fetchPriority: options.fetchPriority,
      },
    )
  }
}

/** React 19 `preinitModule(href)` → `<script type="module" async>`. */
export function preinitModule(href: string, options: HintOptions = {}): void {
  addHeadElement(
    'script',
    { src: href, type: 'module' },
    { crossOrigin: options.crossOrigin, integrity: options.integrity, nonce: options.nonce },
  )
}

// `import ReactDOM from 'react-dom'` and `'react-dom/client'`: the default import is the module itself.
export * as default from './dom'
