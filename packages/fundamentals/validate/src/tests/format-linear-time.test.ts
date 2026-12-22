/**
 * Every built-in string format check takes time linear in the length of the
 * value. Proven by counting matcher steps (`@pyreon/test-utils/regex-steps`),
 * not with a clock: each check runs on inputs that repeat one short unit after
 * every prefix of a valid value, at two sizes, and the step count must grow in
 * proportion.
 */
import { superLinearInput } from '@pyreon/test-utils/regex-steps'
import { uninstallFormatValidator } from '../core/registry'
import { StringSchema, validateEmail } from '../primitives/string'
import { addDisposableDomains, isDisposableEmail, strictEmail, strictPhone } from '../server'
import { s } from '../v1'

// Importing `../server` installs its validators; they are measured by name below.
uninstallFormatValidator('email')
uninstallFormatValidator('phone')

type Check = (value: string) => boolean

const passes =
  (schema: StringSchema): Check =>
  (value) =>
    schema.parse(value).ok

/** Each format method with values it accepts. */
const FORMATS: Record<string, [check: Check, ...valid: string[]]> = {
  email: [passes(s.string().email()), 'a.b@c.de', 'a@ü.рф', 'a@b.xn--p1'],
  phone: [passes(s.string().phone()), '+1 (555) 01-23'],
  ip: [passes(s.string().ip()), '10.0.0.1', '1::a:2', '::ffff:1.2.3.4'],
  creditCard: [passes(s.string().creditCard()), '4242 4242 4242 4242'],
  url: [passes(s.string().url()), 'https://a.b/c?d#e'],
  uuid: [passes(s.string().uuid()), '01890a5d-ac96-774b-bcce-b302099a8057'],
  cuid2: [passes(s.string().cuid2()), 'a0b1'],
  ulid: [passes(s.string().ulid()), '01ARZ3NDEKTSV4RRFFQ69G5FAV'],
  nanoid: [passes(s.string().nanoid()), 'a_B-1'],
  emoji: [passes(s.string().emoji()), '👍🏽1'],
  base64: [passes(s.string().base64()), 'YWJjZA==', 'YWI='],
  jwt: [passes(s.string().jwt()), 'aB.c-.d_'],
  cuid: [passes(s.string().cuid()), 'cjld2cjxh'],
  base64url: [passes(s.string().base64url()), 'a-_1=='],
  cidr: [passes(s.string().cidr()), '10.0.0.0/8', '1::a/32'],
  duration: [passes(s.string().duration()), 'P1Y2M3W4DT5H6M7.8S'],
  e164: [passes(s.string().e164()), '+15550123'],
  'iso.date': [passes(s.string().iso.date()), '2026-12-22'],
  'iso.dateTime': [passes(s.string().iso.dateTime()), '2026-12-22T10:00:00.5+01:00'],
  'iso.time': [passes(s.string().iso.time()), '10:00:00.5'],
}

/** The other forms of a format: precision tiers, a scheme filter, the server validators. */
const VARIANTS: Record<string, [check: Check, ...valid: string[]]> = {
  'email html5': [(value) => validateEmail(value, 'html5'), 'a.b@c.de', 'a@ü.рф'],
  'email rfc5322': [(value) => validateEmail(value, 'rfc5322'), 'a.b@c.de', 'a@ü.рф'],
  'url with a protocol': [passes(s.string().url({ protocol: /^(?:git|mailto)$/ })), 'git:a/b.c'],
  'server email': [strictEmail, 'a.b@c.de'],
  'server phone': [strictPhone, '+1 (555) 012-34'],
}

/** String methods that check no format: length, caller-supplied text and transforms. */
const NOT_FORMATS = new Set([
  'constructor',
  'min',
  'max',
  'length',
  'nonEmpty',
  'regex',
  'startsWith',
  'endsWith',
  'includes',
  'toLowerCase',
  'toUpperCase',
  'trim',
])

// Counting the steps of a value with many patterns takes about a second of CPU time.
describe('string format checks take linear time', { timeout: 60_000 }, () => {
  it('covers every format method', () => {
    const methods = Object.getOwnPropertyNames(StringSchema.prototype).filter((name) => !name.startsWith('_') && !NOT_FORMATS.has(name))
    const iso = Object.keys(s.string().iso).map((name) => `iso.${name}`)

    expect(Object.keys(FORMATS).sort()).toEqual([...methods, ...iso].sort())
  })

  it.each(Object.entries({ ...FORMATS, ...VARIANTS }))('%s', (_name, [check, ...valid]) => {
    for (const value of valid) expect(check(value), value).toBe(true)

    expect(superLinearInput(check, valid)).toBeNull()
  })
})

describe('string.emoji() accepts one or more emoji code points', () => {
  const emoji = passes(s.string().emoji())

  it('of either emoji class, or of both', () => {
    for (const value of ['👍', '❤️', '👩🏽‍🦰', '🦰🦱🦲🦳', '🇨🇿', '1️⃣']) expect(emoji(value), value).toBe(true)
  })

  it('and nothing else', () => {
    for (const value of ['', 'a', '👍a', 'a👍', '👍 👍']) expect(emoji(value), value).toBe(false)
  })
})

describe('isDisposableEmail', () => {
  it('looks up a bounded number of characters, however many labels the domain has', () => {
    const lookedUp = (labels: number) => {
      const has = vi.spyOn(Set.prototype, 'has')
      try {
        expect(isDisposableEmail(`a@${'b.'.repeat(labels)}example.com`)).toBe(false)

        return has.mock.calls.reduce((sum, [domain]) => sum + String(domain).length, 0)
      } finally {
        has.mockRestore()
      }
    }

    expect(lookedUp(1000)).toBe(lookedUp(100))
  })

  it('finds a listed domain below any number of labels, and a longer one added later', () => {
    const long = `${'long-'.repeat(12)}name.test`

    expect(isDisposableEmail(`a@${'b.'.repeat(1000)}mailinator.com`)).toBe(true)
    expect(isDisposableEmail(`a@x.${long}`)).toBe(false)
    addDisposableDomains([long.toUpperCase()])
    expect(isDisposableEmail(`a@x.${long}`)).toBe(true)
    expect(isDisposableEmail(`a@x${long}`)).toBe(false)
  })
})
