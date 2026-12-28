/**
 * `followEchoFields`: which posted values may stay in a re-rendered page, read
 * from the finished HTML. Every page is also fed in two pieces cut at EVERY
 * index, because a stream may cut anywhere.
 */
import { describe, expect, it } from 'vitest'
import { followEchoFields } from '../echo-fields'

const TYPED = 'hunter2 & "co"'
const ATTR = 'hunter2 &amp; &quot;co&quot;'
const POSTED = { tajne: TYPED, email: 'ada@example.com' }

function follow(pieces: string[], posted: Record<string, string> | undefined = POSTED) {
  const fields = followEchoFields(() => posted)
  const html = pieces.map((piece) => fields.write(piece)).join('') + fields.end()

  return { html, shown: Object.keys(posted ?? {}).filter((name) => fields.isShown(name)) }
}

/** The answer for `page`, the same wherever it is cut. */
function everyCut(page: string, posted?: Record<string, string>) {
  const whole = follow([page], posted)
  for (let i = 1; i < page.length; i++) expect(follow([page.slice(0, i), page.slice(i)], posted), `cut at ${i}`).toEqual(whole)
  expect(follow([...page], posted)).toEqual(whole)

  return whole
}

describe('a posted value in a field for a secret', () => {
  it.each([
    ['type first', `<input type="password" name="tajne" value="${ATTR}" id="x">`],
    ['type last', `<input value="${ATTR}" id="x" name="tajne" type="password">`],
    ['closed like XML', `<input type="password" name="tajne" value="${ATTR}" />`],
    ['upper case', `<INPUT TYPE="PassWord" NAME="tajne" VALUE="${ATTR}">`],
    ['single quotes and spaces', `<input type = 'password' name = 'tajne' value = 'hunter2 &amp; "co"'>`],
    ['no quotes', '<input type=password name=tajne value=hunter2>'],
    ['a > in an attribute before it', `<input placeholder="a > b" type="password" name="tajne" value="${ATTR}">`],
    ['written twice', `<input type="password" name="tajne" value="x" value="${ATTR}">`],
    ['the type written twice: the first one counts', `<input type="password" type="text" name="tajne" value="${ATTR}">`],
    ['a web component', `<sl-input name="tajne" type="password" value="${ATTR}"></sl-input>`],
    ['a web component with autocomplete', `<md-outlined-text-field name="tajne" autocomplete="one-time-code" value="${ATTR}">`],
    ['without a name', `<input type="password" value="${ATTR}">`],
    ['under another name', `<input type="password" name="other" value="${ATTR}">`],
    ['another value under its name', '<input type="password" name="tajne" value="HUNTER2">'],
    ['a password shown as text', `<input type="text" autocomplete="section-a new-password" name="tajne" value="${ATTR}">`],
    ['after a letter that grows in lower case', `<p>İİİİ</p><input type="password" name="tajne" value="${ATTR}">`],
    ['after a comment that holds a tag', `<!--$--><!-- <input name="tajne"> --><!--><input type="password" name="tajne" value="${ATTR}">`],
    ['after a comment that ends with --!>', `<!-- a --!><input type="password" name="tajne" value="${ATTR}">`],
    ['after the short comments', `<!---><!----><!----!><input type="password" name="tajne" value="${ATTR}">`],
    ['after a script and a textarea that hold a tag', `<script>if (a<b) "<input name=tajne>"</script><textarea><input name="tajne"></textarea><input type="password" name="tajne" value="${ATTR}">`],
    ['in a template of a streamed part', `<template id="p1"><input type="password" name="tajne" value="${ATTR}"></template>`],
  ])('is taken out: %s', (_case, page) => {
    const { html, shown } = everyCut(page)
    expect(html).not.toMatch(/hunter2/i)
    expect(shown).toEqual([])
    // Nothing else of the page changes.
    expect(html).toBe(page.replaceAll(/\s*\bvalue\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, ''))
  })

  it('a field shown as text elsewhere on the page does not open the name again', () => {
    const text = '<input name="tajne" value="x">'
    const secret = '<input type="password" name="tajne">'
    expect(everyCut(text + secret).shown).toEqual([])
    expect(everyCut(secret + text).shown).toEqual([])
  })

  it('a tag the page never ends is not sent', () => {
    expect(follow([`<p>a</p><input name="tajne" value="${ATTR}`]).html).toBe('<p>a</p>')
    expect(everyCut('1 < 2 <').html).toBe('1 < 2 <')
  })
})

describe('what stays as the page wrote it', () => {
  it.each([
    ['a stored key the app shows in a password field', '<input type="password" name="apiKey" value="sk-stored-1">'],
    ['a password field without a value', '<input type="password" name="tajne" value="">'.replace(' value=""', '')],
    ['a script, a style, a comment', '<script>"<input type=password name=tajne value=hunter2>"</script><style>a>b{}</style><!-- - -- > -->'],
    ['as before: a comment the page never ends', '<p>a</p><!-- <input type="password" name="tajne"> --!'],
    ['text that looks like a tag', '<p>a <b and 3 < 4 and <3 </p>'],
    ['a value with a >', '<input name="email" value="a>b" ><p title="x>y">é 漢字 İ</p>'],
  ])('%s', (_case, page) => {
    expect(everyCut(page).html).toBe(page)
  })

  it('no posted value read, no change', () => {
    const page = `<input type="password" name="tajne" value="${ATTR}">`
    const fields = followEchoFields(() => undefined)
    expect(fields.write(page) + fields.end()).toBe(page)
  })
})

describe('the browser gets a value only for a field that is on the page', () => {
  it.each([
    ['input', '<input name="email">', ['email']],
    ['hidden input', '<input type="hidden" name="email">', ['email']],
    ['textarea', '<textarea name="email">x</textarea>', ['email']],
    ['select', '<select name="email"></select>', ['email']],
    ['an escaped name', '<input name="a&amp;b">', ['a&b']],
    ['a web component', '<sl-input name="email" autocomplete="email"></sl-input>', []],
    ['no field', '<p>ada@example.com</p>', []],
    ['another element with a name', '<meta name="email"><button name="email"></button>', []],
    ['inside a script', '<script><input name="email"></script>', []],
    ['inside a comment', '<!--<input name="email">-->', []],
    ['as before: inside a comment that starts with !>', '<!--!><input name="email">--><!---!><input name="email">-->', []],
  ])('%s', (_case, page, names) => {
    expect(everyCut(page, { email: 'ada@example.com', 'a&b': 'x' }).shown).toEqual(names)
  })
})

it('a page of long tags, comments and scripts is read in linear time', () => {
  const start = performance.now()
  const long = 'x'.repeat(200_000)
  follow([`<p title="${long}"><!--${long}--><script>${long}</script><${long}>`, '<'.repeat(200_000)])
  expect(performance.now() - start).toBeLessThan(2000)
})
