// Head for STREAMED documents (`@pyreon/server` `mode: 'stream'`). The string
// half lives here, with no `@pyreon/runtime-server` dependency.
//
// A streamed document's `<head>` leaves with the shell. Everything registered
// before the shell flushes is written into it (`createHeadCollector` +
// `renderToStream({ shellPrefix })`). A `useHead()` inside a Suspense boundary
// that resolves AFTER the shell left cannot change those bytes, so it is
// delivered by `headUpdateScript`: an inline script, emitted after the
// boundary's chunk, that brings the live `<head>` and the `<html>` / `<body>`
// attributes to the resolved head, keyed exactly like `syncDom` (`dom.ts`), so
// the client's first sync adopts what it wrote instead of duplicating it.
import { escapeJsonForScript, isEventHandlerAttr } from '@pyreon/core'
import { isHeadAttrSafe } from './attr-guard'
import { HEAD_ATTR } from './context'

/** The serialized head a streamed render has collected so far. */
export interface CollectedHead {
  /** `serializeHead()` output: every keyed tag, stamped `data-pyreon-head`. */
  head: string
  htmlAttrs: Record<string, string>
  bodyAttrs: Record<string, string>
}

// The applier, kept small and ES5-shaped: it runs inline, before any module.
// p.h: serialized head; p.a / p.b: <html> / <body> attributes.
// - <title> sets document.title.
// - A keyed tag replaces the live tag with the same key unless identical, or
//   is appended; live keyed tags the resolved head no longer has are removed.
//   A <script> is re-created so it executes (template content is inert).
// - Attributes: the ones previously written (data-pyreon-head-attrs) and no
//   longer present are removed, the rest set, the marker rewritten: the same
//   bookkeeping `syncDom` continues from.
// - The script removes itself.
const APPLY = `(function(p){var d=document,H=d.head,A=${JSON.stringify(HEAD_ATTR)},t=d.createElement("template"),k={};`
  + 't.innerHTML=p.h;'
  + 'Array.prototype.slice.call(t.content.children).forEach(function(n){'
  + 'if(n.tagName==="TITLE"){d.title=n.textContent;return}'
  + 'var y=n.getAttribute(A);if(y===null)return;k[y]=1;'
  + 'var o=H.querySelector("["+A+"=\\""+CSS.escape(y)+"\\"]");'
  + 'if(o&&o.outerHTML===n.outerHTML)return;'
  + 'if(n.tagName==="SCRIPT"){var s=d.createElement("script");'
  + 'for(var i=0;i<n.attributes.length;i++)s.setAttribute(n.attributes[i].name,n.attributes[i].value);'
  + 's.text=n.text;n=s}'
  + 'if(o)o.parentNode.replaceChild(n,o);else H.appendChild(n)});'
  + 'Array.prototype.slice.call(H.querySelectorAll("["+A+"]")).forEach(function(e){if(!k[e.getAttribute(A)])e.parentNode.removeChild(e)});'
  + 'function a(e,v){if(!e)return;var m=A+"-attrs",w=[];'
  + '(e.getAttribute(m)||"").split(",").forEach(function(x){if(x&&!(x in v))e.removeAttribute(x)});'
  + 'for(var x in v){if(e.getAttribute(x)!==v[x])e.setAttribute(x,v[x]);w.push(x)}'
  + 'if(w.length)e.setAttribute(m,w.join(","));else e.removeAttribute(m)}'
  + 'a(d.documentElement,p.a);a(d.body,p.b);'
  // Leave the DOM as if it was never there: it sits inside the app container,
  // which hydrates next.
  + 'var c=d.currentScript;if(c&&c.parentNode)c.parentNode.removeChild(c)})'

/**
 * `htmlAttrs` / `bodyAttrs` as the client may receive them: the head guard
 * (no event handlers, no names that break the attribute list) and the element
 * renderer's value rule (`null` / `undefined` / `false` skipped, `true` → `''`,
 * anything else `String()`-ed), so the inline script can never set a handler
 * or throw on a malformed name.
 */
function safeAttrs(attrs: Record<string, unknown>, tagName: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k in attrs) {
    const raw = attrs[k]
    if (raw === null || raw === undefined || raw === false) continue
    const v = raw === true ? '' : String(raw)
    if (isHeadAttrSafe(k, v, tagName, isEventHandlerAttr)) out[k] = v
  }

  return out
}

/**
 * An inline `<script>` that brings the client's `<head>` and `<html>` /
 * `<body>` attributes to `collected`. `@pyreon/server` emits it in stream mode
 * after a chunk during which `useHead()` registrations changed the head the
 * shell already sent. The CSP nonce, when given, is stamped on it. Crawlers
 * that do not run scripts see only the head the shell carried.
 *
 * @example
 * push(headUpdateScript(collector.render(), nonce))
 */
export function headUpdateScript(collected: CollectedHead, nonce?: string): string {
  const payload = JSON.stringify({
    h: collected.head,
    a: safeAttrs(collected.htmlAttrs, 'html'),
    b: safeAttrs(collected.bodyAttrs, 'body'),
  })
  const safeNonce = nonce ? nonce.replace(/["'<>\s]/g, '') : ''
  const nonceAttr = safeNonce ? ` nonce="${safeNonce}"` : ''

  return `<script${nonceAttr} data-pyreon-head-stream>${APPLY}(${escapeJsonForScript(payload)})</script>`
}
