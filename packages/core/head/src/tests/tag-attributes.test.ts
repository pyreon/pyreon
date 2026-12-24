import { h } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import type { LinkTag, MetaTag, ScriptTag, StyleTag, UseHeadInput, WithDataAttributes } from '../index'
import { useHead } from '../index'
import { renderWithHead } from '../ssr'

// The tag types name the standard attributes one by one, so that a typo is an error. What every
// element may carry (`id`, `data-*`) and what decides about loading (`nonce`, `blocking`) has to be
// in them as well: the serializer writes all of it.
const analytics: WithDataAttributes<ScriptTag> = {
  src: 'https://cdn.example.com/analytics.js',
  id: 'analytics',
  'data-domain': 'example.com',
  nonce: 'own',
  blocking: 'render',
}

const font: WithDataAttributes<LinkTag> = { rel: 'preload', href: '/a.woff2', as: 'font', id: 'font', 'data-face': 'text', nonce: 'own', blocking: 'render' }
const theme: WithDataAttributes<MetaTag> = { name: 'theme-color', content: '#fff', id: 'theme', 'data-scheme': 'light' }
const critical: WithDataAttributes<StyleTag> = { children: 'a{color:red}', id: 'critical', 'data-from': 'theme' }

// An app may keep its tags in types of its own. `useHead()` takes them, also without any `data-*`.
interface OwnScript {
  src: string
}

interface OwnMeta {
  name: string
  content: string
  [attribute: string]: string | undefined
}

const ownScript: OwnScript = { src: '/own.js' }
const ownMeta: OwnMeta = { name: 'author', content: 'Ada' }
const own: UseHeadInput = { script: [ownScript], meta: [ownMeta] }
const buildOwnTags = (): { script: OwnScript[]; meta: OwnMeta[] } => ({ script: [ownScript], meta: [ownMeta] })
const built: UseHeadInput = { script: buildOwnTags().script, meta: buildOwnTags().meta }

// A value that is not there today: no attribute, and no type error.
interface OwnNonce {
  src: string
  id?: string | undefined
  nonce?: string | undefined
  blocking?: string | undefined
}

const requestNonce = (): string | undefined => undefined
const absent = { id: requestNonce(), nonce: requestNonce(), blocking: requestNonce() }
const withNonce = { src: '/own.js', ...absent }
const withOwnNonce: OwnNonce = withNonce

const notToday: UseHeadInput[] = [
  { script: [withNonce], link: [{ rel: 'icon', href: '/i.svg', ...absent }], meta: [{ name: 'author', content: 'Ada', ...absent }] },
  { script: [withOwnNonce] },
]

// @ts-expect-error a misspelled attribute is still an error
const typo: UseHeadInput = { script: [{ scr: '/app.js' }] }
// @ts-expect-error also next to a data attribute
const typoWithData: UseHeadInput = { script: [{ scr: '/app.js', 'data-domain': 'example.com' }] }
// @ts-expect-error a data attribute is text, like every attribute here
const number: UseHeadInput = { script: [{ 'data-count': 1 }] }

describe('attributes every head tag takes', () => {
  it('writes id, data-*, nonce and blocking', async () => {
    const Page = () => {
      useHead({ script: [analytics], link: [font], meta: [theme], style: [critical] })

      return h('main', null)
    }
    const { head } = await renderWithHead(h(Page, null), { nonce: 'request' })
    expect(head).toContain('<script src="https://cdn.example.com/analytics.js" id="analytics" data-domain="example.com" nonce="own" blocking="render" defer=""')
    expect(head).toContain('id="font" data-face="text" nonce="own" blocking="render"')
    expect(head).toContain('id="theme" data-scheme="light"')
    expect(head).toContain('<style id="critical" data-from="theme" nonce="request"')
  })

  it.each([own, built])('takes the tags of an app that has types of its own for them', async (input) => {
    const Page = () => {
      useHead(input)

      return h('main', null)
    }
    const { head } = await renderWithHead(h(Page, null))
    expect(head).toContain('<script src="/own.js"')
    expect(head).toContain('<meta name="author" content="Ada"')
  })

  it.each(notToday)('writes no attribute for a value that is undefined', async (input) => {
    const Page = () => {
      useHead(input)

      return h('main', null)
    }
    const { head } = await renderWithHead(h(Page, null))
    expect(head).toContain('<script src="/own.js" defer=""')
    expect(head).not.toMatch(/ (id|nonce|blocking)=|undefined/)
  })

  it('keeps the types strict', () => {
    expect([typo, typoWithData, number]).toHaveLength(3)
  })
})
