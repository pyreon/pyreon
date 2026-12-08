import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { readPosts } from '../../../vite-plugins/blog'
import blogCopy from '../../site/content/pages/channels/blog.json'
import { COVER_WIDTHS, coverVariants } from '../cover'

const PUBLIC = resolve(__dirname, '../../../public')
const posts = readPosts(resolve(__dirname, '../../content/blog'), blogCopy.bench.more).map((p) => ({
  slug: String(p.data.slug),
  cover: typeof p.data.cover === 'string' ? p.data.cover : '',
}))

describe('coverVariants', () => {
  it('names one WebP per width next to the PNG', () => {
    expect(coverVariants('/blog/covers/components-run-once.png')).toEqual(
      COVER_WIDTHS.map((width) => ({ width, src: `/blog/covers/components-run-once-${width}.webp` })),
    )
  })

  it('has no variants for an image outside the covers folder', () => {
    expect(coverVariants('/images/other.png')).toBeNull()
    expect(coverVariants('https://example.com/blog/covers/a.png')).toBeNull()
  })
})

describe('the cover files of every post', () => {
  it('every post names a cover in the covers folder', () => {
    const outside = posts.filter((p) => coverVariants(p.cover) === null).map((p) => p.slug)

    expect(outside).toEqual([])
  })

  it('every cover PNG and each of its WebP variants exists (run `bun scripts/blog-cover-variants.ts` after adding a cover)', () => {
    const missing: string[] = []
    for (const post of posts) {
      const cover = post.cover
      for (const src of [cover, ...(coverVariants(cover) ?? []).map((v) => v.src)]) {
        if (!existsSync(resolve(PUBLIC, `.${src}`))) missing.push(src)
      }
    }

    expect(missing).toEqual([])
  })

  it('no cover file is left without a post', () => {
    const slugs = new Set(posts.map((p) => p.slug))
    const orphans = readdirSync(resolve(PUBLIC, 'blog/covers'))
      .filter((f) => f.endsWith('.png'))
      .map((f) => f.slice(0, -4))
      .filter((slug) => !slugs.has(slug))

    expect(orphans).toEqual([])
  })
})
