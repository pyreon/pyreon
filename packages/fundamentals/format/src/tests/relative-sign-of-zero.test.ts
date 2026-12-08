/**
 * #4934: the direction of a relative time survives a value that rounds to zero. Under a second in the past is `-0` seconds, which
 * `Intl.RelativeTimeFormat` says in the past tense ("0 seconds ago"); under a second in the future is `+0` ("in 0 seconds"). Exactly
 * `base` has no direction and follows Intl's own `format(0)`: "in 0 seconds", or "now" with `numeric: 'auto'`. A zero in the
 * calendar tiers (the same calendar day) has no direction either: "in 0 days", or "today".
 */
import { createFormatter, formatRelativeTo, relativeFormatter } from '../core'
import { formatRelativeTo as formatRelativeToReactive } from '../index'

const BASE = Date.UTC(2026, 10, 18, 12, 0, 0)
const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H
const always = { locale: 'en-US', timeZone: 'UTC', numeric: 'always' } as const
const auto = { locale: 'en-US', timeZone: 'UTC', numeric: 'auto' } as const
const SUB_SECOND = [1, 400, 999] as const

describe('formatRelativeTo keeps the direction of a sub-second distance', () => {
  it.each(SUB_SECOND)('%d ms in the past is "0 seconds ago" with numeric: always, as Intl says -0', (ms) => {
    expect(new Intl.RelativeTimeFormat('en-US', { numeric: 'always' }).format(-0, 'second')).toBe('0 seconds ago')
    expect(formatRelativeTo(BASE - ms, BASE, always)).toBe('0 seconds ago')
  })

  it.each(SUB_SECOND)('%d ms in the future is "in 0 seconds" with numeric: always', (ms) => {
    expect(formatRelativeTo(BASE + ms, BASE, always)).toBe('in 0 seconds')
  })

  it.each(SUB_SECOND)('%d ms either way is "now" with numeric: auto (the default)', (ms) => {
    expect(formatRelativeTo(BASE - ms, BASE, auto)).toBe('now')
    expect(formatRelativeTo(BASE + ms, BASE, auto)).toBe('now')
    expect(formatRelativeTo(BASE - ms, BASE, { locale: 'en-US', timeZone: 'UTC' })).toBe('now')
  })

  it('exactly base has no direction: Intl\'s format(0), "in 0 seconds" or "now", also when the subtraction gives -0', () => {
    expect(formatRelativeTo(BASE, BASE, always)).toBe('in 0 seconds')
    expect(formatRelativeTo(BASE, BASE, auto)).toBe('now')
    // -0 - 0 is -0: two equal instants must not read as the past because of how the epoch was written.
    expect(formatRelativeTo(new Date(-0), new Date(0), always)).toBe('in 0 seconds')
  })

  it('the same calendar day has no direction: "in 0 days" / "today", whichever side of the base the time of day is', () => {
    expect(formatRelativeTo('2026-11-18', BASE, always)).toBe('in 0 days')
    expect(formatRelativeTo('2026-11-18', BASE, auto)).toBe('today')
    expect(formatRelativeTo('2026-11-18', Date.UTC(2026, 10, 18, 0, 0, 0), always)).toBe('in 0 days')
    expect(formatRelativeTo('2026-11-18', Date.UTC(2026, 10, 18, 23, 59, 59), always)).toBe('in 0 days')
  })

  it('every entry point agrees: the reactive formatRelativeTo, createFormatter().relativeTo and relativeFormatter', () => {
    expect(formatRelativeToReactive(BASE - 400, BASE, always)).toBe('0 seconds ago')
    expect(createFormatter({ locale: 'en-US', timeZone: 'UTC' }).relativeTo(BASE - 400, BASE, { numeric: 'always' })).toBe('0 seconds ago')
    expect(relativeFormatter({ ...always, base: BASE })(BASE - 400)).toBe('0 seconds ago')
    expect(relativeFormatter({ ...always, base: BASE })(BASE + 400)).toBe('in 0 seconds')
  })
})

describe('in every unit, a past instant reads as the past and a future one as the future', () => {
  // Offsets that land in every tier: seconds, minutes, hours, days, weeks, months, years, and the edges between them.
  const offsets = [1, 400, 999, S, 1500, 59 * S + 999, M, 90 * S, 59 * M + 59 * S, H, 23 * H + 59 * M, D, 36 * H, 6 * D, 7 * D, 20 * D, 29 * D, 45 * D, 200 * D, 364 * D, 400 * D, 3 * 365 * D]

  it.each(offsets)('%d ms', (ms) => {
    expect(formatRelativeTo(BASE - ms, BASE, always)).toMatch(/ ago$/)
    expect(formatRelativeTo(BASE + ms, BASE, always)).toMatch(/^in /)
  })
})
