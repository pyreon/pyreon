/**
 * @vitest-environment happy-dom
 *
 * Every prop of `<Image>`, `<OptimizedImage>`, a `createImage()` component and `<NoOptimize>`
 * follows a value that changes after mount: the page then looks like a page mounted with the
 * new value, with the preload in `<head>` (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import type { VNode, VNodeChild } from '@pyreon/core'
import { HeadProvider } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import type { Finding, Samples } from '@pyreon/test-utils/follows'
import { follows, summary } from '@pyreon/test-utils/follows'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { ImageProps, ImageUrlProps, OptimizedImageProps } from '../image'
import { createImage, Image, OptimizedImage } from '../image'
import type { ProcessedImage } from '../image-plugin'
import { NoOptimize } from '../no-optimize'

/** IntersectionObserver for which every element is in view, or none. */
let inView = true

class SimpleObserver {
  constructor(private seen: IntersectionObserverCallback) {}

  observe(): void {
    if (inView)
      {queueMicrotask(() =>
        this.seen([{ isIntersecting: true } as IntersectionObserverEntry], this as never),
      )}
  }

  disconnect(): void {}
}

beforeAll(() => vi.stubGlobal('IntersectionObserver', SimpleObserver))

beforeEach(() => {
  inView = true
  document.body.replaceChildren()
})

afterAll(() => vi.unstubAllGlobals())

const around = (content: VNodeChild): VNode => {
  document.head.replaceChildren()
  return h(HeadProvider, null, content)
}

const processed = (
  name: string,
  width: number,
  formats: ProcessedImage['formats'] = [],
): ProcessedImage => ({
  src: `/${name}.jpg`,
  srcset: `/${name}-640.jpg 640w`,
  width,
  height: 300,
  placeholder: `data:image/png;base64,${name}`,
  formats,
  sources: [],
})

const webp = (name: string) => ({ type: 'image/webp', srcset: `/${name}.webp 640w` })
const avif = (name: string) => ({ type: 'image/avif', srcset: `/${name}.avif 640w` })
const srcset = '/one-640.jpg 640w'

/** Props every way to render an image has. */
const plain = {
  src: { values: ['/one.jpg', '/two.jpg'], optional: false },
  alt: ['one', 'two'],
  width: { values: [400, 200], optional: false },
  height: { values: [300, 100], optional: false },
  loading: ['lazy', 'eager'],
  priority: [false, true],
  class: ['one', 'two'],
  style: ['color: red', 'margin: 2px'],
  decoding: ['async', 'sync'],
  crossorigin: ['anonymous', 'use-credentials'],
} satisfies Partial<Samples<ImageUrlProps>>

const every: Samples<ImageUrlProps> = {
  ...plain,
  sizes: { values: ['50vw', '20vw'], with: { srcset } },
  srcset: [srcset, [{ src: '/two-320.jpg', width: 320 }]],
  formats: [[webp('one')], [avif('two'), webp('two')]],
  placeholder: ['/one-blur.jpg', '/two-blur.jpg'],
  fit: ['cover', 'contain'],
  raw: 'read when the image is mounted: it chooses the elements',
  optimize: 'read when the image is mounted: it chooses the elements',
}

/** What an app's own frame around the image does with the props it is given. */
const Framed = createImage((props) =>
  h(
    'figure',
    { ref: props.containerRef, class: () => props.class, style: () => props.containerStyle },
    () => props.placeholder,
    () => props.image,
  ),
)

const { optimize: _, ...forFramed } = every

const base = { src: '/one.jpg', alt: 'one', width: 400, height: 300 }

/** `fresh`, the page of a new lazy image, after the image has been shown. */
const shownIn = (fresh: string): string =>
  fresh
    .replace(/(alt="one".* src=)"[^"]*"/, (_all, start) => `${start}"/one.jpg"`)
    .replace(/(alt="one".* opacity: )0/, (_all, start) => `${start}1`)
    .replace(/(alt="" .* opacity: )1/, (_all, start) => `${start}0; pointer-events: none`)

/**
 * The one exception to "looks like a new page": an image that was the eager one and is a lazy
 * one again was shown, and stays shown. The address stays, the image is visible, and its
 * placeholder is not.
 */
const staysShown = [
  'loading: JSX and h(), eager to lazy, stays shown',
  'priority: JSX and h(), eager to lazy, stays shown',
]

const named = (finding: Finding): Finding => {
  const { prop, step, page, fresh } = finding
  const eagerToLazy = /^(loading|priority)$/.test(prop) && step === 'changed and back'

  return eagerToLazy && page === shownIn(fresh)
    ? { ...finding, step: 'eager to lazy, stays shown' }
    : finding
}

/** One `<Image>` in the page, with an address that can change. */
const shown = (props: Omit<ImageUrlProps, 'src'>) => {
  const src = signal('/one.jpg')
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const live = {
    ...props,
    get src() {
      return src()
    },
  }
  mount(around(h(Image, live)), root)

  return { root, change: (next: string) => src.set(next) }
}

const settled = () => new Promise((resolve) => setTimeout(resolve))

const check = async <Props>(
  component: unknown,
  samples: Partial<Samples<Props>>,
  props: Partial<Props>,
): Promise<string[]> =>
  summary((await follows<Props>(component, samples, { around, props })).map(named))

it('<Image> follows every prop', async () => {
  expect(await check<ImageUrlProps>(Image, every, base)).toEqual([])
})

it('a createImage() component follows every prop', async () => {
  expect(await check<ImageProps>(Framed, forFramed, base)).toEqual([])
})

it.each([
  ['', {}],
  [', raw', { raw: true }],
  [', optimize={false}', { optimize: false }],
])('<Image%s> refuses a script as its address, also later', async (_name, props) => {
  const { root, change } = shown({ ...base, ...props })
  await settled()
  expect(root.innerHTML).toContain('/one.jpg')

  change('javascript:alert(1)')
  await settled()
  expect(root.innerHTML).not.toMatch(/one\.jpg|javascript/)
})

it('<Image> shows the placeholder again until a changed image has loaded', async () => {
  const { root, change } = shown({ ...base, placeholder: '/one-blur.jpg' })
  const [blur, image] = root.querySelectorAll('img') as unknown as [
    HTMLImageElement,
    HTMLImageElement,
  ]
  const load = () => image.dispatchEvent(new Event('load'))
  const shows = () => (image.style.opacity === '1' ? 'image' : blur.style.opacity === '1' && 'blur')
  await settled()
  expect(shows()).toBe('blur')

  load()
  expect(shows()).toBe('image')

  change('/two.jpg')
  expect(shows()).toBe('blur')

  load()
  expect(shows()).toBe('image')
})

/** The props that make an image the eager one, and then a lazy one. */
const eagerThenLazy = [
  ['priority', true, false],
  ['loading', 'eager', 'lazy'],
] as const

/** An `<Image>` outside of the view whose address and `name` can change. */
const slide = (name: string, eager: unknown, lazy: unknown) => {
  inView = false
  const src = signal<string | null | undefined>('/one.jpg')
  const value = signal(eager)
  const props = Object.defineProperties(
    { ...base, placeholder: '/one-blur.jpg' },
    { src: { get: src, enumerable: true }, [name]: { get: value, enumerable: true } },
  )
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  const image = () => root.querySelectorAll('img')[1]!

  return {
    root,
    src,
    image,
    page: () => around(h(Image, props)),
    makeLazy: () => value.set(lazy),
    load: () => image().dispatchEvent(new Event('load')),
    shows: () =>
      `${image().style.opacity === '1' ? 'image' : 'blur'} ${image().getAttribute('src')}`,
  }
}

it.each(eagerThenLazy)('<Image> that has loaded stays, %s %s -> %s', async (...change) => {
  const { root, page, load, makeLazy, shows } = slide(...change)
  mount(page(), root)
  load()
  makeLazy()
  await settled()
  expect(shows()).toBe('image /one.jpg')
})

it.each(eagerThenLazy)(
  '<Image> from the server that loaded before the page woke up stays, %s %s -> %s',
  async (...change) => {
    const { root, page, image, src, load, makeLazy, shows } = slide(...change)
    root.innerHTML = await renderToString(page())
    const shown = image()
    // Every write of the address, not only the last one.
    const writes = new MutationObserver(() => {})
    writes.observe(shown, { attributes: true, attributeFilter: ['src'], attributeOldValue: true })
    hydrateRoot(root, page())
    const addresses = writes.takeRecords().map((record) => record.oldValue)
    expect(addresses.filter((address) => address !== '/one.jpg')).toEqual([])

    makeLazy()
    expect(writes.takeRecords()).toHaveLength(0)
    expect(image()).toBe(shown)
    expect(shows()).toBe('image /one.jpg')

    // A new address has not loaded: it waits for its own event.
    src.set('/two.jpg')
    expect(shows()).toBe('blur /two.jpg')

    load()
    expect(shows()).toBe('image /two.jpg')
  },
)

it.each(eagerThenLazy)(
  '<Image> that has no address yet shows its placeholder, %s %s -> %s',
  (...change) => {
    for (const none of [undefined, null, '']) {
      const { root, page, src, makeLazy, shows } = slide(...change)
      src.set(none)
      mount(page(), root)
      makeLazy()
      expect(shows()).toMatch('blur')
    }
  },
)

it.each([
  ['raw', plain, { raw: true }],
  ['optimize={false}', plain, { optimize: false }],
  [
    'priority with a srcset',
    {
      ...plain,
      priority: [true, false],
      sizes: ['50vw', '20vw'],
      srcset: [srcset, '/two-320.jpg 320w'],
      loading: 'priority decides',
    },
    { priority: true, srcset },
  ],
  [
    'priority with formats',
    {
      formats: [[webp('one')], [avif('two')]],
      src: { values: ['/one.jpg', 'https://cdn.example/two.jpg'], optional: false },
    },
    { priority: true, formats: [webp('one')] },
  ],
  ['formats', { sizes: ['50vw', '20vw'] }, { formats: [webp('one')], srcset }],
  [
    'a placeholder',
    { loading: ['lazy', 'eager'], priority: [false, true] },
    { placeholder: '/one-blur.jpg' },
    staysShown,
  ],
] as [string, Partial<Samples<ImageUrlProps>>, Partial<ImageUrlProps>, string[]?][])(
  '<Image>, %s',
  async (_name, samples, props, differs = []) => {
    expect(await check<ImageUrlProps>(Image, samples, { ...base, ...props })).toEqual(differs)
  },
)

it('<Image> that has not come into view yet', async () => {
  inView = false
  expect(
    await check<ImageUrlProps>(
      Image,
      { loading: ['lazy', 'eager'], priority: [false, true], alt: ['one', 'two'] },
      base,
    ),
  ).toEqual(staysShown)
})

it.each([
  ['', {}],
  [', optimize={false}', { optimize: false }],
  [', priority', { priority: true }],
])('<Image> with a descriptor%s', async (_name, props) => {
  const src = {
    values: [processed('one', 400), processed('two', 200)] as const,
    optional: false as const,
  }
  expect(
    await check<{ src: ProcessedImage }>(Image, { src }, { alt: 'one', ...props } as never),
  ).toEqual([])
})

it('<Image> between a URL and a descriptor', async () => {
  const src = {
    values: ['/one.jpg', processed('two', 200, [webp('two')])] as const,
    optional: false as const,
  }
  expect(
    await check<{ src: ProcessedImage }>(Image, { src }, {
      alt: 'one',
      width: 400,
      height: 300,
    } as never),
  ).toEqual([])
})

it('<OptimizedImage> follows every prop', async () => {
  const samples: Samples<OptimizedImageProps> = {
    source: { values: [processed('one', 400), processed('two', 200)], optional: false },
    alt: every.alt,
    sizes: every.sizes,
    loading: every.loading,
    priority: every.priority,
    class: every.class,
    style: every.style,
    fit: every.fit,
    decoding: every.decoding,
    crossorigin: every.crossorigin,
    raw: every.raw,
  }
  expect(
    await check<OptimizedImageProps>(OptimizedImage, samples, {
      source: processed('one', 400),
      alt: 'one',
    }),
  ).toEqual(staysShown)
})

it('<NoOptimize> follows every prop', async () => {
  const samples: Samples<Parameters<typeof NoOptimize>[0]> = {
    disabled: 'read when the images in it are mounted, as `optimize`',
    children: ['one', 'two'],
  }
  expect(await check(NoOptimize, samples, {})).toEqual([])
})
