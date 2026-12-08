import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { parseFrontmatter } from '@pyreon/zero-content/plugin'
import { resolve } from 'node:path'
import { readPosts } from '../../../vite-plugins/blog'
import blogCopy from '../../site/content/pages/channels/blog.json'
import { estimateWords, plannedPosts, upNext, UP_NEXT_CARDS, splitUpNext, type PlannedPost } from '../planned'

const POSTS = resolve(__dirname, '../../content/blog')
const posts = readPosts(POSTS, blogCopy.bench.more)
const at = (day: string) => Date.parse(day)

describe('plannedPosts', () => {
  it('before the first post, every post is planned, soonest first', () => {
    const planned = plannedPosts(posts, at('2026-11-12'))
    expect(planned).toHaveLength(readdirSync(POSTS).filter((f) => f.endsWith('.md')).length)
    expect(planned[0]?.date).toBe('2026-11-16')
    const days = planned.map((p) => p.date)
    expect([...days].sort()).toEqual(days)
  })

  it('a post leaves the plan on its date, and nothing is planned once every date has passed', () => {
    const before = plannedPosts(posts, at('2026-11-15T23:59:59Z'))
    const on = plannedPosts(posts, at('2026-11-16'))
    expect(before.length - on.length).toBe(1)
    expect(before[0]?.title).toMatch(/^Your component runs once/)
    expect(on.some((p) => p.title === before[0]?.title)).toBe(false)
    expect(plannedPosts(posts, at('2099-01-01'))).toEqual([])
  })

  it('carries only what a planned card shows: never the slug, the URL or the body', () => {
    for (const p of plannedPosts(posts, at('2026-11-12'))) {
      expect(Object.keys(p).sort()).toEqual(['date', 'description', 'readingMinutes', 'tags', 'title'])
      expect(p.title.length).toBeGreaterThan(10)
      expect(p.description.length).toBeGreaterThan(20)
      expect(p.tags.length).toBeGreaterThan(0)
      expect(p.readingMinutes).toBeGreaterThanOrEqual(1)
    }
  })

  it('never plans a draft or a post without a date', () => {
    const files = [
      { data: { title: 'Draft', description: 'd', date: '2030-01-01', draft: true }, body: 'x' },
      { data: { title: 'Undated', description: 'd' }, body: 'x' },
      { data: { title: 'Later', description: 'd', date: '2030-01-01', tags: ['a'] }, body: 'one two three' },
    ]
    expect(plannedPosts(files, at('2026-01-01')).map((p) => p.title)).toEqual(['Later'])
  })
})

describe('upNext', () => {
  it('drops a planned post whose title is already published', () => {
    const planned = plannedPosts(posts, at('2026-11-12'))
    const first = planned[0]?.title as string
    expect(upNext(planned, [first]).map((p) => p.title)).not.toContain(first)
    expect(upNext(planned, [])).toHaveLength(planned.length)
  })
})

describe('splitUpNext', () => {
  const post = (n: number): PlannedPost => ({ title: `Post ${n}`, description: 'd', date: `2030-01-${String(n).padStart(2, '0')}`, tags: ['a'], readingMinutes: 1 })
  const many = Array.from({ length: 30 }, (_, i) => post(i + 1))

  it('shows the soonest posts as cards and counts the rest, with the day the last one is due', () => {
    const split = splitUpNext(many)
    expect(split.shown).toEqual(many.slice(0, UP_NEXT_CARDS))
    expect(split.more).toBe(30 - UP_NEXT_CARDS)
    expect(split.last).toBe('2030-01-30')
  })

  it('shows every post and no count when they fit', () => {
    for (const n of [0, 1, UP_NEXT_CARDS]) {
      const split = splitUpNext(many.slice(0, n))
      expect(split.shown).toHaveLength(n)
      expect(split).toMatchObject({ more: 0, last: null })
    }
  })

  it('one post beyond the cards is counted, not shown', () => {
    expect(splitUpNext(many.slice(0, UP_NEXT_CARDS + 1))).toMatchObject({ more: 1, last: post(UP_NEXT_CARDS + 1).date })
  })
})

describe('readPosts', () => {
  it('reads a post as its page compiles it: a ::: bench block counts its "more" link', () => {
    // The post page gets the link from blogBench(); a planned card that did not
    // count it showed 7 min for an 8-minute post.
    const files = readdirSync(POSTS).filter((f) => f.endsWith('.md')).sort()
    const i = files.findIndex((f) => readFileSync(resolve(POSTS, f), 'utf8').includes('::: bench'))
    expect(i).toBeGreaterThanOrEqual(0)
    const raw = parseFrontmatter(readFileSync(resolve(POSTS, files[i] as string), 'utf8')).content
    expect(posts[i]?.body).toContain(blogCopy.bench.more)
    expect(estimateWords(posts[i]?.body ?? '')).toBeGreaterThan(estimateWords(raw))
  })
})

describe('estimateWords', () => {
  it('counts prose, inline code and code blocks; not link targets, images, raw HTML or fence info', () => {
    expect(estimateWords('Hello [the docs](https://example.com/a/b) world')).toBe(4)
    expect(estimateWords('![alt text here](/x.png) one')).toBe(1)
    expect(estimateWords('<div class="x">two words</div>')).toBe(2)
    expect(estimateWords('a `<Show when>` b')).toBe(4)
    expect(estimateWords('```tsx\n<div>{count()}</div>\n```')).toBe(3)
    expect(estimateWords("don't stop")).toBe(2)
  })
})
