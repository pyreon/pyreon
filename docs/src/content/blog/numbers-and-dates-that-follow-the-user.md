---
title: "Change the language once. Every price, date and size on the page follows"
description: "Your app prints numbers and dates in a dozen places. @pyreon/format and @pyreon/time make them follow the user: one function per job over Intl, dates as plain strings, month ends and daylight saving done right, and “2 sec ago” with no timer code. Both packages are Experimental."
date: 2026-12-18
slug: numbers-and-dates-that-follow-the-user
tags: [javascript, typescript, i18n, webdev]
cover: /blog/covers/numbers-and-dates-that-follow-the-user.png
---

Open any real app and count the places it prints a number or a date. A price. A file size. “Updated 3 minutes ago”. A date range on a booking. A percentage on a dashboard. A duration under a video.

Now switch the language. Half of them follow. The other half still print `1,234.50` where a German reader expects `1.234,50 €`, keep saying “2 minutes ago” until the next refresh, and show the 17th for something that happened on the 18th.

`@pyreon/format` and `@pyreon/time` are two new packages for exactly this. **Change the language once, and every price, date and size on the page follows.** Dates stay plain strings. Calendar math is right about month ends and daylight saving. “2 sec ago” updates itself with no timer code. Both packages are **Experimental**: the API may still change in a minor release.

This post shows what they do with real code and real output, what they cost in bytes (including where a rival is smaller), and where they stop.

## The whole idea in one component

```tsx
import { formatBytes, formatCurrency, formatDate, setLocale } from '@pyreon/format'

function Order(props: { total: number; size: number; placed: string }) {
  return (
    <ul>
      <li>{formatCurrency(props.total, 'EUR')}</li>
      <li>{formatBytes(props.size)}</li>
      <li>{formatDate(props.placed, 'long')}</li>
    </ul>
  )
}

setLocale('de') // every binding above now reads German
```

Mount `<Order total={1234.5} size={1_536_000} placed="2026-11-18" />` and the list reads, from `en-US` to German:

```text
<ul><li>€1,234.50</li><li>1.5 MB</li><li>November 18, 2026</li></ul>
<ul><li>1.234,50 €</li><li>1,5 MB</li><li>18. November 2026</li></ul>
```

No locale is passed anywhere. The component runs once; the active locale is a signal, each function reads it, and each binding rewrites its own text node when it changes. The same call on five locales, run with the explicit `locale` option so you can reproduce the table:

| `locale` | price | size | date | percent | duration |
| --- | --- | --- | --- | --- | --- |
| `en-US` | €1,234.50 | 1.5 MB | November 18, 2026 | 42.7% | 1 hr, 5 min, 5 sec |
| `de` | 1.234,50 € | 1,5 MB | 18. November 2026 | 42,7 % | 1 Std., 5 Min. und 5 Sek. |
| `cs` | 1 234,50 € | 1,5 MB | 18. listopadu 2026 | 42,7 % | 1 h, 5 min a 5 s |
| `ja` | €1,234.50 | 1.5 MB | 2026年11月18日 | 42.7% | 1時間 5分 5秒 |
| `ar` | ‏1,234.50 € | 1.5 م.ب | 18 نوفمبر، 2026 | 42.7‎%‎ | 1 س 5 د 5 ث |

Every cell is `Intl` output, so a language you add tomorrow works the same way. The package does not translate your UI; it makes the numbers, dates and units inside your UI agree with the language you chose.

## One function per job

Every operation is one plain function, imported on its own, so a bundler keeps only what you use:

| call (`en-US`) | result |
| --- | --- |
| `formatNumber(1234567.891)` | `1,234,567.891` |
| `formatCurrency(9.99, 'EUR')` | `€9.99` |
| `formatPercent(0.42)` | `42%` |
| `formatCompact(1_240_000)` | `1.2M` |
| `formatUnit(72, 'kilometer-per-hour')` | `72 km/h` |
| `formatBytes(1536)` | `1.5 kB` |
| `formatDuration({ hours: 2, minutes: 5 })` | `2 hr, 5 min` |
| `formatList(['red', 'green', 'blue'])` | `red, green, and blue` |
| `formatDate('2026-11-12')` | `Nov 12, 2026` |
| `formatDateRange('2026-11-12', '2026-11-15')` | `Nov 12 – 15, 2026` |
| `formatRelativeTo('2026-11-17', '2026-11-18')` | `yesterday` |

(Outputs are `en-US` unless a call says otherwise.) Options are the platform's own `Intl` option names plus `locale`, `timeZone` and `fallback`, and a string in place of the options is a preset (`'long'`, `'compact'`, `'or'`). There is nothing new to learn if you know `Intl.NumberFormat`. What you get on top is the part `Intl` leaves to you:

- **One cached `Intl` formatter per locale and options.** The package builds each `Intl` formatter once and looks it up after that, instead of constructing a new one in every render. The tables are bounded (locales, variants, presets, option shapes), so a locale that comes from a request cannot grow memory, and a test proves each bound.
- **It never throws on user data.** `null` returns your `fallback`, an invalid date returns it with one development warning, and only programmer errors (an unknown unit, a bad option) throw, with a `[Pyreon]` message that says how to fix it. A render function that throws takes the page down; a missing date should not.

```ts
formatNumber(null, { fallback: '-' })       // "-"
formatDate('2026-02-30', { fallback: '?' }) // "?"  (plus one dev warning)
```

## The locale is a signal

`setLocale('de')` sets the app default. `provideLocale('de')` scopes a subtree, and it takes an accessor, which is the seam a translation library calls: `provideLocale(() => i18n.locale())`. Resolution order: an explicit `options.locale`, then the nearest `provideLocale`, then `setLocale`, then `navigator.language` in the browser or the runtime default on a server. Formatters read the active value, so they update inside JSX, effects and computeds; an explicit `locale` option opts out and does not subscribe.

On a server, `provideLocale` writes to the request-scoped context, never to module state (`setLocale` is a no-op there, because one process serves many requests). Three requests rendered at the same time, each with its own language, each rendering `formatCurrency(1234.5, 'EUR')` and `formatDate('2026-11-18', 'long')`:

```text
de     <p>1.234,50 € 18. November 2026</p>
ja     <p>€1,234.50 2026年11月18日</p>
en-US  <p>€1,234.50 November 18, 2026</p>
```

No request saw another's locale (a test with interleaved renders covers it), and the same rule holds for the time zone and the clock.

## A formatter is a value

Sometimes you need the formatter itself: a chart axis, a table column, an `Array#map` callback. Each kind has a factory that returns a plain `(value) => string`, which follows the active locale like the free functions do:

```ts
import { currencyFormatter } from '@pyreon/format'

const price = currencyFormatter('EUR', { locale: 'en-US' })
price(9.99)                          // "€9.99"
price.range(10, 20)                  // "€10.00 – €20.00"
price.parts(9.99).map((p) => p.type) // ["currency", "integer", "decimal", "fraction"]

const rounded = price.with({ maximumFractionDigits: 0 }) // derive; price is untouched
rounded(9.99)                        // "€10"

const fromCents = price.from((cents: number) => cents / 100) // adapt the input
fromCents(999)                       // "€9.99"
;[999, 1250].map(fromCents)          // ["€9.99", "€12.50"]
```

Your money lives in cents, your formatter takes cents, and nothing in between divides by 100 by hand. Derived formatters share the cached `Intl` object, and `defineFormats` names a set of them once (`price`, `priceShort`, `size`), where a spec can extend another by name and a typo is a type error.

## What people really type

Output is half of localisation. The other half is reading what a person types into a field, in their language:

```ts
parseNumber('1 234,5', { locale: 'cs' })   // 1234.5
parseNumber('1234.5', { locale: 'cs' })    // 1234.5   (a numpad dot)
parseNumber('1.234', { locale: 'de' })     // 1234
parseNumber('1.5', { locale: 'de' })       // null
parseDate('18. 11. 2026', { locale: 'cs' })        // "2026-11-18"
parseDate('18. listopadu 2026', { locale: 'cs' }) // "2026-11-18"
parseDate('31. 2. 2026', { locale: 'cs' })         // null
parseCurrency('9,99 €', 'EUR', { locale: 'de' })   // 9.99
```

A numpad types `.`, whatever the language. In a language whose decimal separator is a comma and whose group separator is not a dot (Czech, French, Polish, Russian), a lone dot is accepted as the decimal separator. Where the dot is the group separator (German, Spanish, Italian, Dutch), it never is: `1.234` is 1234 and `1.5` is `null`. The rule comes from `Intl` parts, not from a list of locales. For comparison, `Number('1 234,5')` is `NaN` and `parseFloat('1 234,5')` is `1`.

Parsing is strict on purpose: `null` means “not a number yet”, so keep the draft text and validate on blur. It does **not** read compact notation (`1.2M`), scientific notation (`1e3`), natural language (`next Friday`), weekday names, times, or non-Gregorian calendars other than Buddhist and Minguo (a Persian date is `null`, never a wrong date).

## The small things you stop writing

A few results that are easy to get wrong by hand, each from a call you can run:

```ts
formatBytes(999999)                                   // "1 MB"    (never "1000 kB")
formatDuration(3_905_000, { style: 'digital' })       // "1:05:05"
formatDateRange('2026-11-15', '2026-11-12')           // "Nov 12 – 15, 2026" (a range picker mid-selection)
formatCurrency(-0.001, 'USD')                         // "$0.00"
```

- **Bytes carry.** Rounding up moves to the next unit, so 999,999 bytes is `1 MB`, not `1000 kB`.
- **A reversed range is ordered first.** Raw `Intl` prints `Nov 15 – 12, 2026` for the same pair; a range picker produces reversed pairs while the user is still choosing, so these functions order the two ends.
- **Negative zero prints `0`.** `signDisplay` defaults to `'negative'`, so a refund of a fraction of a cent reads `$0.00`, where `toLocaleString` prints `-$0.00`. This is one of the few deliberate differences from raw `Intl`; pass `signDisplay: 'auto'` for the platform's behaviour.

## Dates that do not shift

`new Date('2026-11-18')` is midnight UTC. Format it in a zone west of Greenwich and it shows the 17th:

```ts
new Date('2026-11-18').toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium' })
// "Nov 17, 2026"

formatDate('2026-11-18', { locale: 'en-US', timeZone: 'America/Los_Angeles' })  // "Nov 18, 2026"
formatDate('2026-11-18', { locale: 'en-US', timeZone: 'Pacific/Kiritimati' })   // "Nov 18, 2026"
```

Two kinds of value look alike and mean different things, so the packages keep them apart:

| input | meaning | time zone |
| --- | --- | --- |
| `'2026-11-18'` | a calendar date | ignored: the 18th everywhere |
| `'2026-11-18T14:30'` | a wall-clock time | ignored: 14:30 everywhere |
| `'2026-11-18T23:30:00Z'`, `'…+02:00'` | an instant | the active zone |
| `Date`, a number (epoch ms) | an instant | the active zone |

A birthday, an invoice date and a check-in are calendar dates. A message timestamp is an instant: `formatDate('2026-11-18T23:30:00Z', { timeZone: 'Asia/Tokyo' })` is `Nov 19, 2026`, as it should be.

## Dates as strings: `@pyreon/time`

`@pyreon/time` treats a date as what it already is in your props, your JSON and your URL: a string. `"2026-11-18"` is a date, `"14:30"` is a time of day, and an instant is the epoch-millisecond number `Date.now()` returns. Every operation is one function. There is nothing to construct, clone or unwrap, and literals type-check without casts.

```ts
import { add, diff, startOf, monthGrid } from '@pyreon/time/core'

add('2026-01-31', { months: 1 })       // '2026-02-28'  (the day clamps to the end of the month)
diff('2026-11-18', '2026-12-24', 'day') // 36
startOf('2026-11-18', 'week')           // '2026-11-16'  (Monday)
monthGrid('2026-11')[0]
// ['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']
```

The same job with `Date`, run in four different time zones, gives the same wrong answer in all of them:

```js
const d = new Date(2026, 0, 31)
d.setMonth(d.getMonth() + 1)
`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` // "2026-3-3"
```

January 31st plus one month is March 3rd, because `Date` rolls the overflow into the next month. Here the day clamps, which is what a billing date means.

Operations compose, because they are plain functions. `@pyreon/time/fp` has the value-last form of each one, plus `pipe`:

```ts
import { add, startOf, pipe } from '@pyreon/time/fp'

const nextMonthStart = pipe(add({ months: 1 }), startOf('month'))
nextMonthStart('2026-01-31')                    // '2026-02-01'
['2026-01-31', '2026-11-18'].map(nextMonthStart) // ['2026-02-01', '2026-12-01']
```

### Daylight saving, with the four answers Temporal gives

A wall-clock time can fall in a gap (it does not exist: the clocks jump forward) or an overlap (it happens twice). `toInstant` takes Temporal's four `disambiguation` modes. On 29 March 2026 in Prague, 02:30 does not exist:

```ts
import { toInstant, toPlainDateTime } from '@pyreon/time/core'

const at = (mode) => toPlainDateTime(toInstant('2026-03-29T02:30', 'Europe/Prague', { disambiguation: mode }), 'Europe/Prague')
at('compatible') // '2026-03-29T03:30'  (the default: shifted forward by the length of the gap)
at('earlier')    // '2026-03-29T01:30'
at('later')      // '2026-03-29T03:30'
at('reject')     // throws RangeError: [Pyreon] toInstant: 2026-03-29T02:30 does not exist in Europe/Prague
                 //   (the clocks jump forward). Pass { disambiguation: 'earlier' | 'later' | 'compatible' } to pick an instant.
```

And `addInstant(instant, { days: 1 }, zone)` moves the zone's wall clock, so it keeps the time of day across the change (the day is 23 hours long), while `{ hours: 24 }` moves the instant by exactly 24 hours. Noon in Prague the day before the change plus one day is `2026-03-29T12:00`, 23 hours later; plus 24 hours it is `2026-03-29T13:00`.

### Checked against Temporal

The package ships no time zone database. Offsets come from `Intl` with one cached formatter per zone, so results agree with `Date` and `Temporal` on the same engine. The correctness claim is tested, not asserted: seeded randomized tests compare every arithmetic, comparison, week, grid and zone function with `Temporal` (it exists in Bun 1.4 and Node 26, so the oracle run is `bun run test:oracle`), with samples concentrated around each zone's real transitions. Next to them sits a hand-verified table of DST gaps and overlaps in every mode, 30- and 45-minute zones (Kathmandu, St. John's, Lord Howe) and the day Samoa skipped in 2011, which also runs in real Chromium because zone data differs by engine.

## Clocks that tick once for the whole page

A relative label such as “2 sec ago” is the classic place where every component grows its own `setInterval`. Here it is one element:

```tsx
import { RelativeTime } from '@pyreon/format/components'

const week = { after: { days: 7 } }

<RelativeTime value={comment.createdAt} threshold={week} />
```

Rendered on a server at 12:00 UTC on 18 Nov 2026 for a comment created at 11:58 UTC, with the zone set to `Europe/Prague`, that is:

```html
<time datetime="2026-11-18T11:58:00.000Z" title="Wednesday, November 18, 2026 at 12:58:00 PM GMT+1" style="unicode-bidi: isolate;">2 minutes ago</time>
```

It renders a `<time>` with the machine-readable `datetime`, an exact `title` for hover, and text that keeps itself current: every second under a minute, at the target's own minute and hour marks (“1 minute ago” appears when the target is one minute old, not at the next wall-clock minute), at local midnight once it counts days. After seven days it becomes a date and never changes again, which costs no timer.

The timers are shared. We mounted 200 labels with ages from 5 seconds to 20 hours, counted the live timers, and then let a couple of seconds pass:

```text
labels on the page        200
live timers               2        (one for the seconds, one for every other change)
about 2 seconds later     2        the first label: "5 seconds ago" -> "6 seconds ago"
after unmounting them     0
```

The timers start with the first label, stop with the last, never run while the page is hidden and are never created on a server. The tests pin this (`relative-time.test.tsx`, “200 labels of every age share two timers”), and labels that each want their own exact instant share one timer between them.

### Correct on the server, too

Text computed from the clock is where server rendering usually fails: the server prints “2 minutes ago”, the client hydrates later, reads its own clock and prints “12 minutes ago”, and hydration reports a mismatch. The fix is to hand the server's instant to the client:

```tsx
import { clockScript, provideClock } from '@pyreon/ambient'

provideClock(requestStartedAt)          // in the root component, on the server
// in the page head:
clockScript({ instant: requestStartedAt })
// for a request that started at 2026-11-18T12:00:00Z:
// '<script>window.__PYREON_CLOCK__=1795003200000</script>'
```

On the server a relative label prints the request's clock and starts no timer. The client reads the instant before hydration, so its first render prints what the server printed (“2 minutes ago” in our check), and one macrotask later real time takes over with a single update (“12 minutes ago”). Today your app wires `provideClock` and the script; having `@pyreon/zero` do it is a follow-up. The rules behind “yesterday” itself, and the whole hand-over, are the subject of the next article in this series, “What ‘yesterday’ means”.

The shared locale, time zone and clock live in a third small package, `@pyreon/ambient`. You rarely import it: `@pyreon/format` and `@pyreon/time` read it for you, and you reach for it directly to set app defaults, scope a request, or pin the clock in tests with `setClock`.

## Four decisions, and the reasons

**1. Plain values.** A date is a string, an instant is a number, a formatter is a function. That is what already travels through props, JSON, URL parameters and form fields, so there is no `new`, no wrapper to unwrap and nothing to clone. Output is canonical (the shortest exact form, which is what `<input type="time">` produces), so equal values are equal strings: `===`, a signal's `Object.is`, a `Map` key and a plain sort are all correct.

**2. Follow Temporal's model without depending on it.** `PlainDate`, `PlainTime`, instants, zones, four disambiguation modes, a month-end that clamps, `diff` and `between` with Temporal's semantics: the vocabulary is the one the platform is converging on, so what you learn carries over. There is no Temporal dependency, and `fromTemporal` and `toTemporal` do not exist yet. The reason is typing them without pulling in Temporal's typings; a Plain value maps to Temporal with one `Temporal.PlainDate.from(value)`.

**3. No hand-made “per month” currency pattern.** There is no helper for `€9.99/month`. The platform has no locale data for a currency “per” pattern (only unit formatting has one), so a pattern we invented would be wrong in many languages: word order, the preposition, the spacing. Format the value and put it in a translated message:

```ts
const price = currencyFormatter('EUR')
t('billing.perMonth', { price: price(9.99) }) // "{price} per month" in your message catalog
```

**4. Calendar dates never shift.** A calendar date is the same day in every zone, and an instant is shown in the zone you choose. The two are different types of input, and that is the whole fix for the Los Angeles 17th.

## What it costs, and where it loses

Sizes are gzip, tree-shaken and minified with the Bun bundler (`target: browser`, `NODE_ENV=production`), which does not depend on machine load. We publish no timings for either package: the timing benchmarks are written, but they have not been run under conditions that meet our own rules, so there is no number to quote.

**`@pyreon/time/core`, the same ten operations in every arm** (add days and months, diff in days, compare, start of week and month, month grid, parse ISO, instant to wall time and back in a zone; run 18 Nov 2026 with `bun run bench:bundle`, recorded in `BENCHMARKS.md`):

| library | gzip |
| --- | ---: |
| Temporal (native, adapter code only) | 0.41 kB |
| `Date` (hand-written UTC code) | 0.58 kB |
| Day.js + utc, timezone, isoWeek | **5.42 kB** |
| `@pyreon/time/core` | **5.90 kB** |
| date-fns + `@date-fns/tz` | 8.53 kB |
| Luxon | 21.89 kB |

**Day.js is 8% smaller than `@pyreon/time` for this task set, and the platform (`Date`, `Temporal`) is far smaller than any library.** The Pyreon figure includes full DST disambiguation, ISO weeks and strict validation with messages that say how to fix the problem. One function alone, `add`, is 2.65 kB; the five-function set `add`, `diff`, `startOf`, `monthGrid`, `toInstant` is 5.47 kB, which misses our own target of 3 kB for typical date arithmetic. If bytes are the only thing you optimise, the table says what to pick.

**`@pyreon/format/core`, one task at a time** (the package's own `bench/format-size.ts`, run 18 Nov 2026):

| task | `@pyreon/format/core` | the rest |
| --- | ---: | --- |
| format a number | 1,198 B | `@formatjs/intl` 13,107 B; a hand-written cache helper over `Intl` 169 B; `toLocaleString` is built in |
| format bytes | 2,133 B | pretty-bytes 1,361 B |
| format a duration | 2,796 B | pretty-ms 1,200 B; humanize-duration 7,065 B |
| format a date | 2,713 B | `@formatjs/intl` 13,115 B; a hand-written cache helper 187 B |

Against `@formatjs/intl` it is about a tenth of the size for one formatter. Against `toLocaleString`, a cache helper you write yourself, pretty-bytes or pretty-ms it is larger. The hand-written helper has no validation, no presets, no locale resolution, no warnings and no parsing, and it takes the locale as an argument every time, which is the plumbing this package exists to remove. Our own target of under 1 kB for a number formatter is also missed.

## Where it stops today

- **Experimental.** Both packages say so on their docs page and in their README. The API may change in a minor release before they are promoted to Stable.
- **`@pyreon/i18n` integration is planned, not shipped.** `provideLocale(() => i18n.locale())` is the seam, and you can write that line yourself today. i18n feeding the shared locale and delegating its formatting to `@pyreon/format` is the follow-up.
- **iOS and Android are planned, not shipped.** `@pyreon/format` is tier `web-only` today; a core set of `Intl` calls already lowers natively without this package, and mapping these functions onto it is the planned work.
- **No natural-language parsing,** no compact or scientific notation, no weekday names, and no non-Gregorian calendars beyond Buddhist and Minguo.
- **The clock hand-over is wired by your app** (`provideClock` plus `clockScript`), not by `@pyreon/zero` yet.
- **No benchmark numbers** beyond the sizes above. Timing is not published for either package.

## Try it

```bash
npm install @pyreon/format @pyreon/time
```

Start with `formatCurrency` and one `setLocale` call, add `<RelativeTime>` to the first list that says “ago”, and read the “coming from” tables in the docs for the call that replaces the one you use today.

- Docs: [format](/docs/format), [time](/docs/time) and [ambient](/docs/ambient)
- Star the repo: [github.com/pyreon/pyreon](https://github.com/pyreon/pyreon)
- A rough edge, a locale that prints something odd, a zone case we got wrong: open an issue on [GitHub](https://github.com/pyreon/pyreon/issues). A wrong answer in a date library is a bug we want to read.
