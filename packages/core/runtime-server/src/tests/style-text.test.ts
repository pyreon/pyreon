/** CSS as the content of a `<style>`: no `<` in it opens a tag, and the rules stay the same. */
import { h } from '@pyreon/core'
import { renderToString } from '../index'
import { styleText } from '../style-text'

describe('styleText', () => {
  test.each([
    ['CSS without the sign', 'a { color: red }', 'a { color: red }'],
    ['a sign that opens no tag', '@media (width < 400px) { a { content: "<" } }', '@media (width < 400px) { a { content: "<" } }'],
    ['a string', 'a { content: "<b>" }', 'a { content: "\\3c b>" }'],
    ['a string in single quotes', "a { content: '</b>' }", "a { content: '\\3c /b>' }"],
    ['a string with a quote in it', 'a { content: "\\"<b>" }', 'a { content: "\\"\\3c b>" }'],
    ['a string that is not closed', 'a { content: "<b>\n} b { content: "<i>" }', 'a { content: "\\3c b>\n} b { content: "\\3c i>" }'],
    ['a sign that is escaped already', 'a { content: "\\<b>" } .\\<b { top: 0 }', 'a { content: "\\3c b>" } .\\3c b { top: 0 }'],
    ['a backslash before the sign', 'a { content: "\\\\<b>" }', 'a { content: "\\\\\\3c b>" }'],
    ['a url', 'a { background: url(data:image/svg+xml,<svg/>) }', 'a { background: url(data:image/svg+xml,\\3c svg/>) }'],
    ['a url with a string', 'a { background: url("<svg/>") }', 'a { background: url("\\3c svg/>") }'],
    ['a comment', '/* it\'s <b> */ a { top: 0 }', '/* it\'s \\3c b> */ a { top: 0 }'],
    ['a range in a media query', '@media (400px<width) { a { top: 0 } }', '@media (400px< width) { a { top: 0 } }'],
    ['a range behind a comment with a quote', "/* it's */@media (400px<width){a{content:'<b>'}}", "/* it's */@media (400px< width){a{content:'\\3c b>'}}"],
    ['a range behind a comment and a `*`', '/* a */*{top:0}@media (400px<width){a{top:0}}', '/* a */*{top:0}@media (400px< width){a{top:0}}'],
    ['a type of a property', '@property --a { syntax: "<length>" }', '@property --a { syntax: "\\3c length>" }'],
  ])('%s', (_name, css, text) => {
    expect(styleText(css)).toBe(text)
  })

  test('is what a <style> of the app holds', async () => {
    const css = '@media (400px<width) { a { content: "<b>" } }'
    expect(await renderToString(h('style', null, css))).toBe(`<style>${styleText(css)}</style>`)
  })

  test('takes a time that grows with the length', () => {
    for (const part of ['"', "'", '"\\"', '/*', 'url(', '\\', '<', '"<']) {
      const start = performance.now()
      expect(styleText(`${part.repeat(200_000)}<b`)).not.toMatch(/<b$/)
      expect(performance.now() - start, part).toBeLessThan(5000)
    }
  })
})
