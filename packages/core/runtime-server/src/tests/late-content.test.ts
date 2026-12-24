/** HTML as the content of a `<template>`: it ends where the renderer ends it, and holds what a page would. */
import { type DefaultTreeAdapterTypes, parse, parseFragment, serialize } from 'parse5'
import { ErrorBoundary, h, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { expectSubQuadratic } from '@pyreon/test-utils'
import { renderToStream } from '../index'
import { templateContent } from '../late-content'

describe('templateContent', () => {
  test.each([
    ['HTML without a template', '<b>a</b>', '<b>a</b>'],
    ['a template', '<div><template><p>a</p></template></div>', '<div><template><p>a</p></template></div>'],
    ['a template in a template', '<template><template>a</template></template>b', '<template><template>a</template></template>b'],
    ['an end tag that closes nothing', '<b>a</b></template><i>b</i>', '<b>a</b></template-><i>b</i>'],
    ['an end tag with attributes', '</template a="b>c" d>e', '</template- a="b>c" d>e'],
    ['an end tag behind a sign', 'a <</template>b', 'a <</template->b'],
    ['an end tag in capitals', '<TEMPLATE>a</TEMPLATE></Template\n>b', '<TEMPLATE>a</TEMPLATE></template-\n>b'],
    ['one end tag too many', '<template>a</template></template>b', '<template>a</template></template->b'],
    ['a template that is not closed', '<template>a', '<template>a</template>'],
    ['an end tag in a comment', '<!-- </template> -->a</template>', '<!-- </template> -->a</template->'],
    ['a comment that ends at once', '<!--></template><!-- -->', '<!--></template-><!-- -->'],
    ['an end tag in an attribute', '<a title="</template>">b</a></template>', '<a title="</template>">b</a></template->'],
    ['an end tag in a script', '<script>"</template>"</script>a</template>', '<script>"</template>"</script>a</template->'],
    ['a template in a script', '<script>"<template>"</script>a</template>', '<script>"<template>"</script>a</template->'],
    ['an element with a longer name', '<template-list></template-list>', '<template-list></template-list>'],
    ['an end tag in a style', '<style>a::after{content:"</template>"}</style>', '<style>a::after{content:"</template>"}</style>'],
    ['an end tag in the <style> of an <svg>', '<svg><style>a</template>b</style></svg>', '<svg><style>a</template->b</style></svg>'],
    ['an end tag in the <script> of an <svg>', '<svg><script>a</template>b</script></svg>', '<svg><script>a</template->b</script></svg>'],
    ['an end tag in the <title> of an <svg>', '<svg><title>a</template>b</title></svg>', '<svg><title>a</template->b</title></svg>'],
    ['an end tag in a <textarea> of a <math>', '<math><textarea>a</template>b</textarea></math>', '<math><textarea>a</template->b</textarea></math>'],
    ['an end tag in a <style> behind an <svg>', '<svg><g/></svg><style></template></style>', '<svg><g/></svg><style></template></style>'],
    ['an end tag in a <style> behind an empty <svg>', '<svg/><style></template></style>', '<svg/><style></template></style>'],
    ['an end tag in a <style> in a <foreignObject>', '<svg><foreignObject><style></template></style></foreignObject></svg>', '<svg><foreignObject><style></template></style></foreignObject></svg>'],
    ['an end tag in a <style> in the <title> of an <svg>', '<svg><title><style></template></style></title></svg>', '<svg><title><style></template></style></title></svg>'],
    ['an end tag in a <title> in a <mi>', '<math><mi><title></template></title></mi></math>', '<math><mi><title></template></title></mi></math>'],
    ['a <template> of an <svg>, which ends with it', '<svg><template></svg></template>b', '<svg><template></svg></template->b'],
    ['a <template> in a <foreignObject>, which does not', '<svg><foreignObject><template></svg></template>b', '<svg><foreignObject><template></svg></template>b'],
    ['a quote in the name of an attribute', '<a b"c></template><a b"c>', '<a b"c></template-><a b"c>'],
  ])('%s', (_name, html, content) => {
    expect(templateContent(html)).toBe(content)
  })

  test('ends where it ends, whatever the raw HTML holds', () => {
    const PARTS = [
      '<template>', '</template>', '</template a=">">', '<!--', '-->', '<script>', '</script>', '<title>', '</title>', '<b a="', '"', "'", '>', '<',
      ' a=', '/', '</', '<?', '<!', 'text', '<b>', '</b>', '<!--$-->', '<TEMPLATE x>', '</Template >',
    ]
    // What a piece of a page leaves open is its own: a comment, a text element, a tag.
    const isClosed = (html: string): boolean => {
      const page = parse(`<!DOCTYPE html><body><main>${html}</main><p id="end"></p>`)
      const all: DefaultTreeAdapterTypes.ChildNode[] = []
      const walk = (node: DefaultTreeAdapterTypes.ParentNode): void => {
        for (const child of node.childNodes) {
          all.push(child)
          if ('childNodes' in child) walk(child)
          if ('content' in child) walk(child.content)
        }
      }
      walk(page)

      return all.some((node) => 'attrs' in node && node.attrs.some((attr) => attr.value === 'end') && node.parentNode?.nodeName === 'body')
    }
    let seed = 7
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    let checked = 0
    for (let i = 0; i < 20_000; i++) {
      const raw = Array.from({ length: 1 + next(8) }, () => PARTS[next(PARTS.length)]).join('')
      if (!isClosed(raw)) continue
      checked++
      const page = parse(`<!DOCTYPE html><body><template>${templateContent(raw)}</template><p></p>`)
      const body = (page.childNodes[1] as DefaultTreeAdapterTypes.Element).childNodes[1] as DefaultTreeAdapterTypes.Element
      expect(body.childNodes.map((node) => node.nodeName), JSON.stringify(raw)).toEqual(['template', 'p'])
    }
    expect(checked).toBeGreaterThan(5000)
  })

  test('holds what the page would, with an end tag anywhere in elements of HTML, SVG and MathML', () => {
    let seed = 11
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    const pick = <T>(list: readonly T[]): T => list[next(list.length)]!
    const HTML = ['b', 'div', 'style', 'script', 'title', 'textarea', 'template', 'xmp', 'svg', 'math']
    const TEXT = ['style', 'script', 'title', 'textarea', 'xmp']
    // The elements each kind of parent holds: the ones of SVG and MathML that hold HTML again are in them.
    const IN: Record<string, readonly string[]> = {
      svg: ['g', 'style', 'script', 'title', 'textarea', 'desc', 'foreignObject', 'svg'],
      math: ['mrow', 'style', 'script', 'title', 'textarea', 'mi', 'mtext'],
    }
    const text = (): string => pick(['a', '"', "'", '</template>', '</template a=">">', '<!--</template>-->', ' '])
    const write = (kind: string, depth: number): string =>
      Array.from({ length: next(4) }, () => {
        if (depth === 0 || next(3) === 0) return text()
        const tag = pick(IN[kind] ?? HTML)
        // `<div>` in a `<b>` and a `<b>` in it are formatting rules of their own.
        const open = `<${tag}${pick(['', ' a="</template>"', " b='>'"])}>`
        if (kind === 'html' && TEXT.includes(tag)) return `${open}${text()}${text()}</${tag}>`
        const inside = tag === 'svg' || tag === 'math' ? tag : kind === 'svg' && ['title', 'desc', 'foreignObject'].includes(tag) || kind === 'math' && ['mi', 'mtext'].includes(tag) ? 'html' : kind

        return `${open}${write(inside, depth - 1)}</${tag}>`
      }).join('')
    let renamed = 0
    for (let i = 0; i < 20_000; i++) {
      const raw = write('html', 4)
      const content = templateContent(raw)
      if (content !== raw) renamed++
      const [template, ...rest] = parseFragment(`<template>${content}</template>`).childNodes
      expect(rest, raw).toEqual([])
      const page = parseFragment(`<main>${raw}</main>`).childNodes[0] as DefaultTreeAdapterTypes.Element
      expect(serialize((template as DefaultTreeAdapterTypes.Template).content), raw).toBe(serialize(page))
    }
    expect(renamed).toBeGreaterThan(5000)
  })

  test('takes a time that grows with the length', () => {
    for (const part of ['<template>', '</template>', '<!--', '<a b="', "<a b='", '<a b= ', '<script>', '<svg>', '<svg><template>', '</svg>', '=', '= "', '<']) {
      const both = (n: number): void => {
        templateContent(`</template>${part.repeat(n)}`)
        templateContent(`</template>${part.repeat(n / 2)}${'</math>'.repeat(n / 2)}`)
      }
      expectSubQuadratic(both, 4000, { label: part, samples: 3 })
    }
  }, 60_000)
})

/** Each late part of a stream: the elements its `<template>` holds, and what stands behind it: its script. */
async function lateParts(page: VNodeChild): Promise<string[]> {
  let html = ''
  const reader = renderToStream(page as never).pipeThrough(new TextDecoderStream()).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) html += part.value
  const nodes: DefaultTreeAdapterTypes.ChildNode[] = []
  const walk = (node: DefaultTreeAdapterTypes.ParentNode): void => {
    for (const child of node.childNodes) {
      nodes.push(child)
      if ('childNodes' in child) walk(child)
    }
  }
  walk(parseFragment(html))

  return nodes.flatMap((node) => {
    if (node.nodeName !== 'template' || !('content' in node)) return []
    const siblings = node.parentNode!.childNodes
    const behind = siblings[siblings.indexOf(node) + 1]?.nodeName

    // The place of a late part is a `<template>` too, with nothing in it.
    return node.content.childNodes.length === 0 ? [] : [`${serialize(node.content).replace(/<!--.*?-->/g, '')} ${behind}`]
  })
}

describe('raw HTML in a late part of a page', () => {
  const STYLE = 'a</template>b'
  const raw = (html: string): VNodeChild => h('div', { dangerouslySetInnerHTML: { __html: html } })
  const Late = (async (props: { children?: VNodeChild }) => {
    await new Promise((resolve) => setTimeout(resolve, 1))

    return props.children ?? null
  }) as unknown as ComponentFn
  const Fails = (async () => {
    await new Promise((resolve) => setTimeout(resolve, 1))
    throw new Error('late')
  }) as unknown as ComponentFn

  // The first is raw HTML with an `<svg>`, the others stand in one of the page.
  const PLACES: Record<string, [place: (late: VNodeChild) => VNodeChild, content: VNodeChild, html: string]> = {
    'with an <svg>': [(late) => h('div', null, late), raw(`<svg><style>${STYLE}</style></svg>`), '<div><svg><style>ab</style></svg></div>'],
    'in an <svg>': [
      (late) => h('svg', null, late),
      h('style', { dangerouslySetInnerHTML: { __html: STYLE } }),
      '<svg><style>ab</style></svg>',
    ],
    'in a <math>': [
      (late) => h('math', null, late),
      h('title', { dangerouslySetInnerHTML: { __html: STYLE } }),
      '<math><title>ab</title></math>',
    ],
  }

  test.each(Object.entries(PLACES))('%s: the content is complete', async (_name, [place, content, html]) => {
    const page = h('main', null, place(h(Suspense, { fallback: 'wait' }, h(Late, null, content))), h('p', null, 'after'))
    expect(await lateParts(page)).toEqual([`${html} script`])
  })

  test.each(Object.entries(PLACES))('%s: the fallback for a late error is complete', async (_name, [place, content, html]) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const page = h('main', null, place(h(ErrorBoundary, { fallback: () => content }, h(Fails, null))), h('p', null, 'after'))
    expect(await lateParts(page)).toEqual([`${html} script`])
  })
})
