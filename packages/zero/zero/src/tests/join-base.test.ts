import { describe, expect, it } from 'vitest'
import { appAddress, joinBase, pathInApp, withBase } from '../join-base'

describe('joinBase', () => {
  it.each([
    ['/', '/resume', '/resume'],
    ['/', 'assets/x.js', '/assets/x.js'],
    ['/docs/', '/resume', '/docs/resume'],
    ['/docs', 'resume', '/docs/resume'],
    ['/docs', '/', '/docs/'],
    // The runtime's spelling of "no base".
    ['', '/resume', '/resume'],
    ['https://cdn.example.com/x/', '/assets/x.js', 'https://cdn.example.com/x/assets/x.js'],
    ['./', 'assets/x.js', './assets/x.js'],
  ])('%s and %s give %s', (base, path, joined) => {
    expect(joinBase(base, path)).toBe(joined)
  })
})

describe('withBase', () => {
  it.each([
    ['/about', '/docs/about'],
    ['/', '/docs/'],
    // Only a whole segment is the base.
    ['/docsearch', '/docs/docsearch'],
    ['/docs', '/docs'],
    ['/docs/about', '/docs/about'],
    ['/docs?page=2', '/docs?page=2'],
    ['/docs#top', '/docs#top'],
    ['https://example.com/a', 'https://example.com/a'],
    ['//example.com/a', '//example.com/a'],
  ])('%s becomes %s', (url, expected) => {
    expect(withBase('/docs/', url)).toBe(expected)
    expect(withBase('/docs', url)).toBe(expected)
  })

  it('changes nothing without a base', () => {
    for (const base of ['', '/']) expect(['/about', '/', '//example.com/a'].map((url) => withBase(base, url))).toEqual(['/about', '/', '//example.com/a'])
  })
})

describe('appAddress', () => {
  it.each([
    ['https://x.com', '/app/', 'https://x.com/app'],
    ['https://x.com/', '/app', 'https://x.com/app'],
    ['https://x.com/app', '/app/', 'https://x.com/app'],
    ['https://x.com/app/', '/app/', 'https://x.com/app'],
    // The name of the host and the end of another word are not the base.
    ['https://app', '/app/', 'https://app/app'],
    ['https://x.com/myapp', '/app/', 'https://x.com/myapp/app'],
    ['https://x.com/', '/', 'https://x.com'],
    ['', '/app/', '/app'],
  ])('%s and %s give %s', (origin, base, address) => {
    expect(appAddress(origin, base)).toBe(address)
  })
})

describe('pathInApp', () => {
  it.each([
    ['https://x.com/app/about?a=1#b', '/about?a=1#b'],
    ['https://x.com/about', '/about'],
    ['/app/about', '/about'],
    ['/about', '/about'],
    ['/application', '/application'],
    ['https://x.com/app', '/'],
    ['/app?p=2', '/?p=2'],
    ['https://other.com/about', undefined],
    ['//other.com/about', undefined],
    ['about', undefined],
  ])('%s is %s', (url, path) => {
    expect(pathInApp(url, 'https://x.com', '/app/')).toBe(path)
  })
})
