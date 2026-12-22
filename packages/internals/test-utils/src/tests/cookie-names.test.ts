import { cookieNameCases } from '../cookie-names'

type Reader = (header: string, name: string) => string | undefined

/** A reader built around one way of cleaning a name; the first match wins. */
const reader =
  (clean: (name: string) => string): Reader =>
  (header, name) => {
    for (const part of header.split(';')) {
      const eq = part.indexOf('=')
      if (eq !== -1 && clean(part.slice(0, eq)) === name) return part.slice(eq + 1)
    }

    return undefined
  }

const stripBlanks = (text: string): string => text.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '')

const failing = (read: Reader, name: string): string[] =>
  cookieNameCases(name)
    .filter(({ header, expected }) => read(header, name) !== expected)
    .map(({ title }) => title)

describe('cookieNameCases', () => {
  it.each(['sid', '__Host-sid', 'SID'])('a reader that strips spaces and tabs meets every case for %s', (name) => {
    expect(failing(reader(stripBlanks), name)).toEqual([])
  })

  it('a reader that strips every kind of whitespace does not', () => {
    const titles = failing(reader((name) => name.trim()), 'sid')

    expect(titles).toContain('a no-break space before the name')
    expect(titles).toContain('a vertical tab after the name')
    expect(titles).toContain('a form feed before the name, then the cookie itself')
  })

  it('a reader that decodes the name does not, for a name with a prefix', () => {
    const decode = reader((name) => decodeURIComponent(stripBlanks(name)))

    expect(failing(decode, 'sid')).toEqual([])
    expect(failing(decode, '__Host-sid')).toEqual([
      'a percent-encoded prefix',
      'a percent-encoded prefix, then the cookie itself',
    ])
  })

  it('a reader that searches the header for the name does not', () => {
    const search: Reader = (header, name) => new RegExp(`${name}=([^;]+)`).exec(header)?.[1]

    expect(failing(search, 'sid')).toEqual(
      expect.arrayContaining(['a longer name that ends with it', 'the name inside a value']),
    )
  })
})
