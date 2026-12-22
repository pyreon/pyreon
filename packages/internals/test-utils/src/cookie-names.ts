// ─── One contract for every reader of a `Cookie` header ──────────────────────
//
// Several packages read a cookie by name (zero's signed cookies and locale,
// `useCookie`, auth, the scaffolded session), each with its own few lines,
// because some run in the browser and some only on a server. They must agree
// with the browser on which cookie has a name: it strips spaces and tabs
// around a name and nothing else, and it applies the `__Host-` and
// `__Secure-` rules to the name exactly as it was written.
//
// The cases live here once, as data, so each reader's own suite runs all of
// them and a new reader starts with the full list.

export interface CookieNameCase {
  readonly title: string
  /** The `Cookie` header (or `document.cookie`) to read from. */
  readonly header: string
  /** The value under the name; `undefined` when no cookie has that name. */
  readonly expected: string | undefined
}

/** Whitespace to JavaScript (`trim()`, `\s`), part of the name to a browser. */
const PART_OF_THE_NAME: ReadonlyArray<readonly [label: string, char: string]> = [
  ['a no-break space', '\u00a0'],
  ['a vertical tab', '\v'],
  ['a form feed', '\f'],
]

/**
 * What a reader must return for `name`, header by header. Every value is a
 * plain word, so a reader that decodes values needs no special handling, and
 * every character fits a header (Latin-1).
 *
 * Run it for a plain name and, if the reader takes any name, for one with a
 * prefix: `cookieNameCases('__Host-sid')` adds the percent-encoded prefix.
 *
 * @example
 * it.each(cookieNameCases('sid'))('$title', ({ header, expected }) => {
 *   expect(read(header, 'sid') ?? undefined).toBe(expected)
 * })
 */
export function cookieNameCases(name: string): CookieNameCase[] {
  const upper = name.toUpperCase()
  const otherCase = upper === name ? name.toLowerCase() : upper
  const cases: CookieNameCase[] = [
    { title: 'the only cookie', header: `${name}=mine`, expected: 'mine' },
    { title: 'between other cookies', header: `a=1; ${name}=mine; b=2`, expected: 'mine' },
    { title: 'no space after the separator', header: `a=1;${name}=mine`, expected: 'mine' },
    { title: 'spaces and tabs around the name', header: `a=1; \t ${name} \t=mine`, expected: 'mine' },
    { title: 'the first of two cookies with the name', header: `${name}=mine; ${name}=other`, expected: 'mine' },
    { title: 'no cookies', header: '', expected: undefined },
    { title: 'the name without a value', header: `a=1; ${name}; b=2`, expected: undefined },
    { title: 'a longer name that ends with it', header: `x${name}=other; x-${name}=other`, expected: undefined },
    { title: 'a longer name that starts with it', header: `${name}x=other; ${name}-x=other`, expected: undefined },
    { title: 'the name in another letter case', header: `${otherCase}=other`, expected: undefined },
    { title: 'the name inside a value', header: `a=${name}=other`, expected: undefined },
  ]
  for (const [label, char] of PART_OF_THE_NAME) {
    cases.push(
      { title: `${label} before the name`, header: `${char}${name}=other`, expected: undefined },
      { title: `${label} before the name, after a separator`, header: `a=1; ${char}${name}=other`, expected: undefined },
      { title: `${label} after the name`, header: `${name}${char}=other`, expected: undefined },
      {
        title: `${label} before the name, then the cookie itself`,
        header: `${char}${name}=other; ${name}=mine`,
        expected: 'mine',
      },
    )
  }
  if (name.startsWith('__')) {
    const encoded = `%5F%5F${name.slice(2)}`
    cases.push(
      { title: 'a percent-encoded prefix', header: `${encoded}=other`, expected: undefined },
      { title: 'a percent-encoded prefix, then the cookie itself', header: `${encoded}=other; ${name}=mine`, expected: 'mine' },
    )
  }

  return cases
}
