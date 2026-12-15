import { describe, expect, it } from 'vitest'
import { duePosts, missingPosts } from '../../../../../scripts/blog-due'

const post = (name: string, head: string) => ({
  name,
  source: `---\n${head}\n---\n\nBody with date: 2020-01-01\n`,
})

const NOON = new Date('2026-12-15T12:00:00Z')

describe('blog-due', () => {
  it('lists posts dated today or in the last two weeks, oldest first', () => {
    const files = [
      post('today.md', 'title: "T"\ndate: 2026-12-15\nslug: today-slug'),
      post('last-week.md', 'date: 2026-12-08'),
      post('tomorrow.md', 'date: 2026-12-16'),
      post('old.md', 'date: 2026-11-16'),
    ]

    expect(duePosts(files, NOON)).toEqual(['last-week', 'today-slug'])
  })

  it('counts the day from 00:00 UTC, like the docs build', () => {
    const files = [post('p.md', 'date: 2026-12-16')]

    expect(duePosts(files, new Date('2026-12-15T23:59:59Z'))).toEqual([])
    expect(duePosts(files, new Date('2026-12-16T00:00:00Z'))).toEqual(['p'])
  })

  it('leaves out drafts and files without a date', () => {
    const files = [
      post('draft.md', 'date: 2026-12-14\ndraft: true'),
      post('undated.md', 'title: x'),
      { name: 'plain.md', source: 'date: 2026-12-14' },
    ]

    expect(duePosts(files, NOON)).toEqual([])
  })

  it('reads a quoted date and a date with a time', () => {
    expect(
      duePosts(
        [post('q.md', 'date: "2026-12-14"'), post('t.md', 'date: 2026-12-15T09:00:00Z')],
        NOON,
      ),
    ).toEqual(['q', 't'])
  })

  it('treats only a 404 as missing, so an outage starts no deploy', async () => {
    const codes: Record<string, number> = { live: 200, gone: 404, down: 503, limited: 429 }
    const status = async (url: string): Promise<number> =>
      codes[url.split('/').at(-2) as string] as number

    expect(await missingPosts(Object.keys(codes), status)).toEqual(['gone'])
  })
})
