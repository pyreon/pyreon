/**
 * Every prop of the blog components follows a value that changes after mount, like the other components in `follows.test.ts`.
 * A post keeps its slug when its title changes, so a list that is keyed by the slug fails here.
 */
import { follows, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import {
  Byline,
  type BylineProps,
  CallToAction,
  type CallToActionProps,
  CoverImage,
  type CoverImageProps,
  NewsletterForm,
  type NewsletterFormProps,
  Pagination,
  type PaginationProps,
  PostCard,
  type PostCardProps,
  PostDate,
  type PostDateProps,
  PostEnd,
  type PostEndProps,
  PostHeader,
  type PostHeaderProps,
  PostList,
  type PostListProps,
  PostMeta,
  type PostMetaProps,
  PostNav,
  type PostNavProps,
  RelatedPosts,
  type RelatedPostsProps,
  ShareLinks,
  type ShareLinksProps,
  TagList,
  type TagListProps,
} from '../blog/components'
import type { BlogPost } from '../blog/posts'

const sweep = async <P>(component: unknown, samples: Samples<P>, props: Record<string, unknown> = {}): Promise<string[]> =>
  summary(await follows<P>(component, samples, { props }))

const names = ['one', 'two'] as const
const locale = ['en-US', 'de-DE'] as const
const size = [{ width: 1, height: 1 }, { width: 2, height: 2 }] as const

const post = (title: string, more: Partial<BlogPost> = {}): BlogPost => ({
  slug: 'post',
  url: '/blog/post',
  title,
  description: title,
  date: new Date('2026-11-16T12:00:00Z'),
  updated: undefined,
  tags: [{ name: title, slug: 'tag', url: '/blog/tags/tag' }],
  cover: { src: '/one.png', alt: title },
  authors: [{ name: 'Ada', url: `/${title}` }],
  canonical: undefined,
  excerpt: title,
  wordCount: 100,
  readingMinutes: 1,
  entry: {} as BlogPost['entry'],
  ...more,
})

/** The same post before and after an edit. */
const first = post('one')
const edited = post('two', { updated: new Date('2026-12-01T12:00:00Z'), readingMinutes: 2 })
const shown = { values: [first, edited], optional: false } as const
const lists = { values: [[first], [edited]], optional: false } as const

it('<CoverImage>, <PostDate>, <TagList> and <Byline>', async () => {
  const cover: Samples<CoverImageProps> = { cover: { values: [first.cover, edited.cover], optional: false }, class: names, size, loading: ['lazy', 'eager'] }
  expect(await sweep(CoverImage, cover, { cover: first.cover, class: 'one' })).toEqual([])
  const date: Samples<PostDateProps> = { date: { values: [first.date, edited.updated], optional: false }, locale }
  expect(await sweep(PostDate, date, { date: first.date })).toEqual([])
  const tags: Samples<TagListProps> = { tags: { values: [first.tags, edited.tags], optional: false }, label: names, class: names }
  expect(await sweep(TagList, tags, { tags: first.tags })).toEqual([])
  const byline: Samples<BylineProps> = { authors: { values: [first.authors, edited.authors], optional: false } }
  expect(await sweep(Byline, byline)).toEqual([])
})

it('<PostMeta>, <PostCard>, <PostList> and <PostHeader>', async () => {
  const meta: Samples<PostMetaProps> = { post: shown, locale, byline: [true, false] }
  expect(await sweep(PostMeta, meta, { post: first })).toEqual([])
  const card: Samples<PostCardProps> = { post: shown, locale, coverSize: size }
  expect(await sweep(PostCard, card, { post: first })).toEqual([])
  const list: Samples<PostListProps> = { posts: lists, locale, coverSize: size, empty: { values: names, with: { posts: [] } } }
  expect(await sweep(PostList, list, { posts: [first] })).toEqual([])
  const header: Samples<PostHeaderProps> = {
    post: shown,
    locale,
    back: [{ href: '/one', label: 'one' }, { href: '/two', label: 'two' }],
    status: ['draft', 'scheduled'],
  }
  expect(await sweep(PostHeader, header, { post: first })).toEqual([])
})

it('<Pagination>, <PostNav> and <RelatedPosts>', async () => {
  const pages: Samples<PaginationProps> = {
    page: { values: [1, 2], optional: false },
    pageCount: { values: [1, 3], optional: false },
    href: { values: [(page: number) => `/a/${page}`, (page: number) => `/b/${page}`], optional: false },
  }
  expect(await sweep(Pagination, pages, { page: 1, pageCount: 3, href: (page: number) => `/${page}` })).toEqual([])
  const near: Samples<PostNavProps> = { previous: [first, edited], next: [first, edited] }
  expect(await sweep(PostNav, near)).toEqual([])
  const related: Samples<RelatedPostsProps> = { posts: lists, locale, heading: names }
  expect(await sweep(RelatedPosts, related, { posts: [first] })).toEqual([])
})

it('<ShareLinks>, <NewsletterForm>, <CallToAction> and <PostEnd>', async () => {
  const share: Samples<ShareLinksProps> = {
    url: { values: names, optional: false },
    title: { values: names, optional: false },
    mastodonInstance: names,
    label: names,
  }
  expect(await sweep(ShareLinks, share, { url: 'one', title: 'one' })).toEqual([])
  const action = '/subscribe'
  const letter: Samples<NewsletterFormProps> = {
    action: ['/one', '/two'],
    emailName: { values: names, with: { action } },
    hidden: { values: [{ list: 'one' }, { list: 'two' }], with: { action } },
    heading: { values: names, with: { action } },
    description: { values: names, with: { action } },
    submitLabel: { values: names, with: { action } },
  }
  expect(await sweep(NewsletterForm, letter)).toEqual([])
  const box: Samples<CallToActionProps> = {
    heading: { values: names, optional: false },
    text: names,
    command: names,
    links: [[{ label: 'one', href: '/link' }], [{ label: 'two', href: '/link' }]],
  }
  expect(await sweep(CallToAction, box, { heading: 'one' })).toEqual([])
  const end: Samples<PostEndProps> = {
    url: { values: names, optional: false },
    title: { values: names, optional: false },
    cta: [{ heading: 'one' }, { heading: 'two' }],
    share: [false, { mastodonInstance: 'one' }],
    feedPath: names,
    newsletter: [{ action, heading: 'one' }, { action, heading: 'two' }],
  }
  expect(await sweep(PostEnd, end, { url: 'one', title: 'one' })).toEqual([])
})
