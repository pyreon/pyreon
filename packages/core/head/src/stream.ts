// Head for STREAMED documents (`@pyreon/server` `mode: 'stream'`, #5011). The
// string half lives here, with no `@pyreon/runtime-server` dependency.
//
// A streamed document's `<head>` leaves with the first chunk. Everything
// registered before that is written into it (`shell()`). A `useHead()` that
// registers later (after the shell's first wait, or inside a Suspense boundary
// that resolves after the shell) cannot change those bytes, so `update()`
// returns an inline script carrying only the DELTA since the last delivery:
// tags added or changed (by key), keys removed, the title if it changed, and
// the `<html>` / `<body>` attributes if they changed. A tag whose key did not
// change is never touched, so an inline script in the head never runs twice.
//
// Server plumbing for `@pyreon/server`: exported from `@pyreon/head/ssr`
// without a manifest entry while the streaming design settles.
import { escapeJsonForScript, isEventHandlerAttr } from '@pyreon/core'
import { isHeadAttrSafe } from './attr-guard'
import { createHeadContext, HEAD_ATTR, type HeadContextValue, type HeadEntry, type HeadTag } from './context'
import { serializeHead } from './serialize'
import { applyTitleTemplate } from './title'

/** One head tag as the applier builds it: `[tagName, attributes, text]`. */
type StreamTag = [string, Record<string, string>, string]

/** What one update carries; every field is optional (absent = unchanged). */
interface HeadDelta {
  /** The new document title (`''` when the head no longer has one). */
  t?: string
  /** Tags added or changed, each carrying its `data-pyreon-head` key. */
  s?: StreamTag[]
  /** Keys of tags removed. */
  r?: string[]
  /** The whole `<html>` attribute set head now owns (when it changed). */
  a?: Record<string, string>
  /** The whole `<body>` attribute set head now owns (when it changed). */
  b?: Record<string, string>
}

// The applier, defined ONCE per document (`window.__PHS`, like the Suspense
// swap's `__NS`) by the first update script; later updates only call it. It
// runs inline, before any module, so it is ES5-shaped and self-contained. It
// builds elements with DOM APIs (`createElement`, `setAttribute`,
// `textContent`), never `innerHTML`, so it needs no Trusted Types policy for
// markup. (A `<script>` tag delivered this way still sets script text, which
// an ENFORCED `require-trusted-types-for 'script'` policy blocks: keep inline
// scripts in the shell under Trusted Types.)
//
// - `t`: document.title.
// - `r`: the live tag with each key is removed.
// - `s`: each tag is created and replaces the live tag with its key, or is
//   appended. Each tag, and each attribute, is applied on its own: an
//   attribute an engine rejects (`setAttribute` throws) is skipped, and the
//   rest of the delta still applies. A created `<script>` runs when inserted, ONCE per delivery: a
//   script whose key changed content is replaced (and so runs) once.
// - `a` / `b`: the `<html>` / `<body>` rule of `dom.ts` `syncElementAttrs` +
//   `syncClassTokens`: names head set before and no longer sets are removed
//   (`data-pyreon-head-attrs`), `class` is a token list where head owns only
//   the tokens it ADDED (`data-pyreon-head-class`), every other attribute is
//   set. It reads the markers the shell's tags carry (`applyDocumentAttrs`).
//   PARITY: a second copy of `dom.ts`'s rule (this runs before any module, so
//   it cannot import it); `stream-attrs-parity.test.ts` runs both over the same
//   table of cases and fails when they diverge.
/** @internal Exported for the parity test only. */
export const APPLIER = `window.__PHS=function(p){var d=document,H=d.head,A=${JSON.stringify(HEAD_ATTR)},M=A+"-attrs",C=A+"-class";`
  + 'function q(k){return H.querySelector("["+A+"=\\""+(window.CSS&&CSS.escape?CSS.escape(k):k.replace(/["\\\\]/g,"\\\\$&"))+"\\"]")}'
  + 'if(p.t!==undefined)d.title=p.t;'
  + '(p.r||[]).forEach(function(k){var o=q(k);if(o)o.parentNode.removeChild(o)});'
  + 'function f(e,x,y){try{e.setAttribute(x,y)}catch(_){}}'
  + '(p.s||[]).forEach(function(g){try{var n=d.createElement(g[0]),x;for(x in g[1])f(n,x,g[1][x]);'
  + 'if(g[2])n.textContent=g[2];var o=q(g[1][A]);if(o)o.parentNode.replaceChild(n,o);else H.appendChild(n)}catch(_){}});'
  + 'function k(e,v){var o=(e.getAttribute(C)||"").split(" ").filter(Boolean),n=v.split(/\\s+/).filter(Boolean),w=[];'
  + 'o.forEach(function(t){if(n.indexOf(t)<0)e.classList.remove(t)});'
  + 'n.forEach(function(t){if(o.indexOf(t)<0&&e.classList.contains(t))return;e.classList.add(t);w.push(t)});'
  + 'if(w.length)e.setAttribute(C,w.join(" "));else e.removeAttribute(C);'
  + 'if(e.getAttribute("class")==="")e.removeAttribute("class")}'
  + 'function a(e,v){if(!e)return;var w=[],x;'
  + '(e.getAttribute(M)||"").split(",").forEach(function(y){if(!y||y in v)return;if(y==="class")k(e,"");else e.removeAttribute(y)});'
  + 'for(x in v){w.push(x);if(x==="class")k(e,v[x]);else if(e.getAttribute(x)!==v[x])f(e,x,v[x])}'
  + 'if(w.length)e.setAttribute(M,w.join(","));else e.removeAttribute(M)}'
  + 'if(p.a)a(d.documentElement,p.a);if(p.b)a(d.body,p.b)};'

// Leave the DOM as if the script was never there: it sits in the app
// container, which hydrates next.
const SELF_REMOVE = 'var c=document.currentScript;if(c&&c.parentNode)c.parentNode.removeChild(c)'

/**
 * `htmlAttrs` / `bodyAttrs` as the client may receive them. The context's
 * merge already applied the shared name and value rule (`documentAttrName` /
 * `documentAttrValue`, the rule `applyDocumentAttrs` and `syncDom` read), so
 * only the head guard is left (no event handlers, no names that break the
 * attribute list): the inline script can never set a handler or throw on a
 * malformed name.
 */
function safeAttrs(attrs: Record<string, string>, tagName: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k in attrs) {
    const v = attrs[k] as string
    if (isHeadAttrSafe(k, v, tagName, isEventHandlerAttr)) out[k] = v
  }

  return out
}

/**
 * A keyed head tag as the applier builds it, with the same attributes the
 * serializer writes (`serialize.ts` `serializeTag`): the guard, the request
 * nonce on `<script>` / `<style>` unless the tag sets its own, and the key.
 */
function streamTag(tag: HeadTag, key: string, nonce: string): StreamTag {
  const attrs: Record<string, string> = {}
  const props = tag.props as Record<string, string> | undefined
  if (props) {
    for (const k in props) {
      const v = props[k] as string
      if (isHeadAttrSafe(k, v, tag.tag, isEventHandlerAttr)) attrs[k] = v
    }
  }
  if (nonce && (tag.tag === 'script' || tag.tag === 'style') && !(props && 'nonce' in props)) attrs.nonce = nonce
  attrs[HEAD_ATTR] = key

  return [tag.tag, attrs, tag.children || '']
}

/** The current head of `ctx`, keyed: the resolved title and `key → tag`. */
function snapshot(ctx: HeadContextValue, nonce: string): { title: string | undefined; tags: Map<string, StreamTag> } {
  const titleTemplate = ctx.resolveTitleTemplate()
  let title: string | undefined
  const tags = new Map<string, StreamTag>()
  for (const tag of ctx.resolve()) {
    if (tag.tag === 'title') title = applyTitleTemplate(tag.children || '', titleTemplate)
    else if (typeof tag.key === 'string' && tag.key !== '') tags.set(tag.key, streamTag(tag, tag.key, nonce))
  }

  return { title, tags }
}

/** Element-wise, a shorter prefix first: tree order of two render positions. */
function comparePositions(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return (a[i] as number) - (b[i] as number)

  return a.length - b.length
}

/**
 * Where a registering component sits in the render (`@pyreon/runtime-server`'s
 * `_renderPosition`): its tree-order `path`, whether it is inside a Suspense
 * `fallback`, and whether its subtree is still in the document (`live`).
 */
export interface StreamPosition {
  readonly path: readonly number[]
  readonly fallback?: boolean | undefined
  live?(): boolean
}

interface RankedEntry {
  pos: StreamPosition
  entry: HeadEntry
}

/** Non-fallback entries after fallback ones (a fallback never wins a key the rest provides), then tree order. */
function compareEntries(a: RankedEntry, b: RankedEntry): number {
  const f = (b.pos.fallback ? 1 : 0) - (a.pos.fallback ? 1 : 0)

  return f !== 0 ? f : comparePositions(a.pos.path, b.pos.path)
}

/**
 * A head context whose resolution is the head of the document AFTER every
 * swap so far, as string mode and the client would compute it:
 *
 * - entries rank by RENDER POSITION (taken at an entry's first registration),
 *   not arrival order, so a shared key (title, `description`,
 *   `htmlAttrs.class`) goes to the later entry in the tree however late
 *   boundaries resolve;
 * - an entry whose subtree left the document (`live()` false: a fallback that
 *   was swapped out, a boundary's content that timed out, threw or was
 *   aborted) no longer counts, so the next update retracts it;
 * - an entry inside a fallback never overrides one outside it; a key only a
 *   fallback provides is kept while that fallback is on screen.
 *
 * Without `position`, arrival order, which equals tree order for a synchronous
 * render. `version()` moves on every registration and every liveness change,
 * so an unchanged head skips the diff.
 */
export function orderedHeadContext(position: (() => StreamPosition | undefined) | undefined): {
  ctx: HeadContextValue
  version: () => number
} {
  const entries = new Map<symbol, RankedEntry>()
  let seq = 0
  let version = 0
  let liveKey = ''
  let resolved: HeadContextValue | null = null
  const live = (): RankedEntry[] => [...entries.values()].filter((e) => e.pos.live?.() !== false)
  const checkLiveness = (): void => {
    let key = ''
    for (const e of entries.values()) key += e.pos.live?.() === false ? '0' : '1'
    if (key !== liveKey) {
      liveKey = key
      version++
      resolved = null
    }
  }
  const current = (): HeadContextValue => {
    checkLiveness()
    if (resolved === null) {
      resolved = createHeadContext()
      for (const { entry } of live().sort(compareEntries)) resolved.add(Symbol(), entry)
    }

    return resolved
  }
  const ctx: HeadContextValue = {
    add(id, entry) {
      version++
      resolved = null
      const known = entries.get(id)
      if (known) known.entry = entry
      // Outside a render (no position), after everything ranked so far.
      else entries.set(id, { pos: position?.() ?? { path: [Number.MAX_SAFE_INTEGER, seq++] }, entry })
    },
    remove(id) {
      version++
      resolved = null
      entries.delete(id)
    },
    resolve: () => current().resolve(),
    resolveTitleTemplate: () => current().resolveTitleTemplate(),
    resolveHtmlAttrs: () => current().resolveHtmlAttrs(),
    resolveBodyAttrs: () => current().resolveBodyAttrs(),
  }

  return {
    ctx,
    version: () => {
      checkLiveness()
      return version
    },
  }
}

/** What {@link createStreamHead} returns. */
export interface StreamHead {
  /** The head context every `useHead()` of the render registers with: provide it at request scope. */
  context: HeadContextValue
  /**
   * The head registered so far, serialized for the shell's `<head>`, and
   * recorded as delivered. Never throws: a head that cannot be serialized (a
   * throwing `titleTemplate`) is reported through `onError` and the shell goes
   * out with no page head, as before #5011.
   *
   * `writeDocumentAttrs` receives the `htmlAttrs` / `bodyAttrs` registered so
   * far, writes them into the shell's `<html>` / `<body>` start tags
   * (`prepareDocumentAttrs`, with the ownership markers) and says which tags
   * it wrote. Those are recorded as delivered; the others go out with the
   * first update. Without it, both go out with the first update.
   */
  shell(writeDocumentAttrs?: WriteDocumentAttrs): string
  /**
   * An inline script applying what changed since the last delivery, or `''`
   * when nothing did (or before `shell()`). Never throws.
   */
  update(): string
}

/** Writes the shell's `<html>` / `<body>` attributes; returns which of the two tags it wrote. */
export type WriteDocumentAttrs = (
  htmlAttrs: Record<string, string>,
  bodyAttrs: Record<string, string>,
) => { html: boolean; body: boolean }

export interface StreamHeadOptions {
  /** The request's CSP nonce: stamped on every emitted script and on head `<script>` / `<style>` tags. */
  nonce?: string | undefined
  /** Receives a head that could not be serialized. Defaults to `console.error`. */
  onError?: ((err: unknown) => void) | undefined
  /**
   * Where the registering component sits in the render
   * (`@pyreon/runtime-server/internal`'s `_renderPosition`). Entries resolve
   * in tree order (a shared key goes to the later entry in the tree, as in
   * string mode and on the client, however late boundaries resolve), entries
   * of a subtree that left the document are retracted, and a fallback never
   * overrides a key from outside it. Without it, arrival order.
   */
  position?: (() => StreamPosition | undefined) | undefined
}

/**
 * Head state for one streamed response: collect `useHead()` through
 * `context`, write `shell()` into the first chunk's `<head>`, and emit
 * `update()` wherever the stream may write top-level markup (after the shell,
 * after each Suspense swap, before the stream ends).
 */
export function createStreamHead(options: StreamHeadOptions = {}): StreamHead {
  const { ctx, version } = orderedHeadContext(options.position)
  const nonce = options.nonce ? options.nonce.replace(/["'<>\s]/g, '') : ''
  const report = options.onError

  // What the client has, as far as the server knows.
  let started = false
  let failed = false
  let applierSent = false
  let deliveredVersion = -1
  let deliveredTitle: string | undefined
  let deliveredTags = new Map<string, string>()
  // Until the shell writes them into its tags, the attributes are undelivered.
  let deliveredHtml = '{}'
  let deliveredBody = '{}'

  function record(title: string | undefined, tags: Map<string, StreamTag>): void {
    deliveredTitle = title
    deliveredTags = new Map()
    for (const [key, tag] of tags) deliveredTags.set(key, JSON.stringify(tag))
  }

  function delta(): HeadDelta | null {
    const { title, tags } = snapshot(ctx, nonce)
    const out: HeadDelta = {}
    let changed = false
    if (title !== deliveredTitle) {
      out.t = title ?? ''
      changed = true
    }
    const added: StreamTag[] = []
    for (const [key, tag] of tags) if (deliveredTags.get(key) !== JSON.stringify(tag)) added.push(tag)
    const removed: string[] = []
    for (const key of deliveredTags.keys()) if (!tags.has(key)) removed.push(key)
    if (added.length > 0) out.s = added
    if (removed.length > 0) out.r = removed
    const html = safeAttrs(ctx.resolveHtmlAttrs(), 'html')
    const body = safeAttrs(ctx.resolveBodyAttrs(), 'body')
    const htmlKey = JSON.stringify(html)
    const bodyKey = JSON.stringify(body)
    if (htmlKey !== deliveredHtml) out.a = html
    if (bodyKey !== deliveredBody) out.b = body
    changed ||= added.length > 0 || removed.length > 0 || out.a !== undefined || out.b !== undefined
    record(title, tags)
    deliveredHtml = htmlKey
    deliveredBody = bodyKey

    return changed ? out : null
  }

  return {
    context: ctx,
    shell(writeDocumentAttrs) {
      started = true
      try {
        const head = serializeHead(ctx.resolve(), ctx.resolveTitleTemplate(), nonce || undefined)
        const { title, tags } = snapshot(ctx, nonce)
        record(title, tags)
        const htmlAttrs = ctx.resolveHtmlAttrs()
        const bodyAttrs = ctx.resolveBodyAttrs()
        const htmlKey = JSON.stringify(safeAttrs(htmlAttrs, 'html'))
        const bodyKey = JSON.stringify(safeAttrs(bodyAttrs, 'body'))
        const written = writeDocumentAttrs?.(htmlAttrs, bodyAttrs)
        if (written?.html) deliveredHtml = htmlKey
        if (written?.body) deliveredBody = bodyKey
        // Attributes the shell's tags do not carry: the first update looks.
        deliveredVersion = deliveredHtml !== htmlKey || deliveredBody !== bodyKey ? -1 : version()

        return head
      } catch (err) {
        failed = true
        if (report) report(err)
        else console.error('[Pyreon] useHead: the streamed head could not be serialized; it was left out. Fix the throwing input (often a titleTemplate function).', err)

        return ''
      }
    },
    update() {
      if (!started || failed || version() === deliveredVersion) return ''
      deliveredVersion = version()
      let d: HeadDelta | null
      try {
        d = delta()
      } catch (err) {
        failed = true
        if (report) report(err)
        else console.error('[Pyreon] useHead: the streamed head could not be serialized; it was left out. Fix the throwing input (often a titleTemplate function).', err)

        return ''
      }
      if (d === null) return ''
      const define = applierSent ? '' : APPLIER
      applierSent = true
      const nonceAttr = nonce ? ` nonce="${nonce}"` : ''

      // Self-removal FIRST: whatever the applier does, the script never stays
      // in the app container (which hydrates next).
      return `<script${nonceAttr} data-pyreon-head-stream>${define}${SELF_REMOVE};__PHS(${escapeJsonForScript(JSON.stringify(d))})</script>`
    },
  }
}
