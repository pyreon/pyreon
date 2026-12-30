/**
 * @vitest-environment happy-dom
 *
 * `<Meta>` follows every prop: a value that changes after mount changes the tags in
 * `<head>` (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { HeadProvider } from '@pyreon/head'
import type { Samples } from '@pyreon/test-utils/follows'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import type { MetaProps } from '../meta'
import { Meta } from '../meta'

const around = (content: VNodeChild): VNodeChild => {
  document.title = ''
  document.head.replaceChildren()

  return h(HeadProvider, null, content)
}

/** The place of a tag in `<head>` says nothing: one that is given later stands at the end. */
const inAnyOrder = (page: string): string => page.split('\n').sort().join('\n')

const check = async (names: Partial<Samples<MetaProps>>, props: Partial<MetaProps> = {}): Promise<string[]> => {
  const findings = await follows<MetaProps>(Meta, names, { around, props })

  return summary(findings.filter(({ page, fresh }) => inAnyOrder(page) !== inAnyOrder(fresh)))
}

const video = { with: { video: 'https://example.com/a.mp4' } }
const article = { with: { type: 'article' } }
const template = { with: { ogTemplate: 'default' } }
const locales = ['en', 'de']

const samples: Samples<MetaProps> = {
  // Without a title the tab keeps the last one.
  title: { values: ['one', 'two'], optional: false },
  description: ['one', 'two'],
  canonical: ['https://example.com/one', 'https://example.com/two'],
  image: ['/one.png', '/two.png'],
  imageAlt: ['one', 'two'],
  imageWidth: [1, 2],
  imageHeight: [1, 2],
  type: ['website', 'article'],
  siteName: ['one', 'two'],
  twitterCard: ['summary', 'app'],
  twitterSite: ['@one', '@two'],
  twitterCreator: ['@one', '@two'],
  locale: ['en_US', 'de_DE'],
  alternateLocales: [[{ locale: 'en', url: '/en' }], [{ locale: 'de', url: '/de' }]],
  robots: ['index', 'noindex'],
  noIndex: [false, true],
  publishedTime: { values: ['2026-01-01', '2026-01-02'], ...article },
  modifiedTime: { values: ['2026-01-01', '2026-01-02'], ...article },
  author: ['one', 'two'],
  tags: { values: [['one'], ['two', 'three']], ...article },
  jsonLd: [{ '@type': 'Thing' }, { '@type': 'Person' }],
  extra: [[{ name: 'x', content: 'one' }], [{ name: 'x', content: 'two' }]],
  video: ['https://example.com/a.mp4', 'https://example.com/a.webm'],
  videoWidth: { values: [1, 2], ...video },
  videoHeight: { values: [1, 2], ...video },
  audio: ['/one.mp3', '/two.mp3'],
  i18n: {
    values: [
      { locales, defaultLocale: 'en' },
      { locales, defaultLocale: 'de' },
    ],
    with: { origin: 'https://example.com', canonical: 'https://example.com/one' },
  },
  origin: {
    values: ['https://example.com', 'https://example.org'],
    with: { i18n: { locales, defaultLocale: 'en' } },
  },
  autoCanonical: 'read when the component is mounted: it decides whether the page asks for its route',
  favicon: [{ source: './one.svg' }, { source: './one.svg', darkSource: './two.svg' }],
  ogTemplate: ['one', 'two'],
  ogImageDir: { values: ['one', 'two'], ...template },
  ogImageFormat: { values: ['png', 'jpeg'], ...template },
  children: ['one', 'two'],
}

it('<Meta> follows every prop', async () => {
  expect(await check(samples)).toEqual([])
})

it('<Meta> follows a prop beside a title that is a function', async () => {
  const { description, image, robots } = samples
  expect(await check({ description, image, robots }, { title: () => 'x' })).toEqual([])
})
