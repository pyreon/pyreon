/**
 * #5011 — the inline script a streamed page emits after a late Suspense
 * boundary changed the head (`headUpdateScript`). It must bring the live
 * `<head>` and `<html>` / `<body>` attributes to the resolved head, keyed like
 * `syncDom`, so the client's first sync ADOPTS what it wrote: no duplicate
 * tags after hydration, and attributes the client can later remove.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '../index'
import { serializeHead } from '../serialize'
import { createHeadCollector, headUpdateScript } from '../ssr'

/** Run the script body the way the browser would (inline, no module). */
function runInline(script: string): void {
  const body = script.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '')
  new Function(body)()
}

/** What a streamed render of `input` collects, through the real collector + renderer. */
async function collect(input: UseHeadInput) {
  const { renderToString } = await import('@pyreon/runtime-server')
  function Page() {
    useHead(input)
    return h('p', null)
  }
  const collector = createHeadCollector()
  await renderToString(collector.wrap(h(Page, null)))

  return collector.render()
}

afterEach(() => {
  document.head.innerHTML = ''
  document.title = ''
  for (const el of [document.documentElement, document.body]) {
    for (const a of [...el.attributes]) el.removeAttribute(a.name)
  }
  document.body.innerHTML = ''
})

describe('headUpdateScript', () => {
  it('replaces the shell head with the late head, keyed, and sets the title', async () => {
    // The shell carried these (as the server wrote them into <head>).
    const shell = await collect({ title: 'Shell', meta: [{ name: 'description', content: 'shell' }, { name: 'robots', content: 'index' }] })
    document.head.innerHTML = shell.head
    document.title = 'Shell'

    const late = await collect({ title: 'Late', meta: [{ name: 'description', content: 'late' }], link: [{ rel: 'canonical', href: 'https://x.dev/a' }] })
    runInline(headUpdateScript(late))
    expect(document.title).toBe('Late')
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('late')
    // Not in the resolved head any more: removed, as syncDom would.
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull()
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://x.dev/a')
  })

  it('hydration adopts what the script wrote: no duplicate tags', async () => {
    const late = await collect({ title: 'Late', meta: [{ name: 'description', content: 'late' }], htmlAttrs: { lang: 'cs' } })
    runInline(headUpdateScript(late))
    const container = document.createElement('div')
    document.body.appendChild(container)
    function Page() {
      useHead({ title: 'Late', meta: [{ name: 'description', content: 'late' }], htmlAttrs: { lang: 'cs' } })
      return h('p', null)
    }
    const dispose = mount(h(HeadProvider, { context: createHeadContext(), children: h(Page, null) }), container)
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.documentElement.getAttribute('lang')).toBe('cs')
    dispose()
    // The client owns what the script wrote, so it removes it on unmount.
    expect(document.documentElement.getAttribute('lang')).toBeNull()
  })

  it('sets <html> / <body> attributes with the ownership marker; never an event handler', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    runInline(
      headUpdateScript({
        head: '',
        htmlAttrs: { lang: 'cs', onclick: 'alert(1)', 'bad name': 'x' },
        bodyAttrs: { 'data-page': 'home', hidden: true as unknown as string, gone: undefined as unknown as string },
      }),
    )
    warn.mockRestore()
    expect(document.documentElement.getAttribute('lang')).toBe('cs')
    expect(document.documentElement.hasAttribute('onclick')).toBe(false)
    expect(document.documentElement.getAttribute('data-pyreon-head-attrs')).toBe('lang')
    expect(document.body.getAttribute('data-page')).toBe('home')
    expect(document.body.getAttribute('hidden')).toBe('')
    expect(document.body.hasAttribute('gone')).toBe(false)
  })

  it('carries the nonce and cannot be broken out of', () => {
    const script = headUpdateScript({ head: serializeHead([{ tag: 'title', key: 'title', children: '</script><script>alert(1)</script>' }]), htmlAttrs: {}, bodyAttrs: {} }, 'n"1')
    expect(script.startsWith('<script nonce="n1" data-pyreon-head-stream>')).toBe(true)
    expect(script.slice(0, -'</script>'.length)).not.toContain('</script')
  })
})
