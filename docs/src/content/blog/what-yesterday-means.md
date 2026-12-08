---
title: "What “yesterday” means: relative time, midnight and daylight saving"
description: "A comment written at 23:50 and read at 00:10 is not “yesterday”, and a day with 23 hours in it is not 24 hours long. How @pyreon/format counts the calendar, reads a date in the zone of the person looking, and keeps 200 “ago” labels on two timers, on the server and in the browser. Experimental."
date: 2026-12-22
slug: what-yesterday-means
tags: [javascript, typescript, datetime, webdev]
cover: /blog/covers/what-yesterday-means.png
---

Somewhere in your app a label says “yesterday”. How is it computed?

The helper most of us write first is three lines of arithmetic:

```ts
const helper = (then: number, now: number) => {
  const days = Math.floor((now - then) / 86_400_000)
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}
```

It is right most of the time, and wrong at exactly the moments people notice: right after midnight, and on the two days a year when the clocks change. Here is the same pair of moments, read in Prague, through that helper and through `formatRelativeTo` from `@pyreon/format` (Experimental):

| posted (Prague) | read (Prague) | elapsed | the 24-hour helper | `formatRelativeTo` |
| --- | --- | ---: | --- | --- |
| 18 Nov 23:50 | 19 Nov 00:10 | 0.33 h | today | 20 minutes ago |
| 18 Nov 23:30 | 19 Nov 23:00 | 23.5 h | today | 23 hours ago |
| 18 Nov 23:30 | 20 Nov 00:10 | 24.67 h | yesterday | 2 days ago |
| 27 Mar 12:00 | 29 Mar 11:00 | 46 h | yesterday | 2 days ago |
| 28 Mar 12:00 | 29 Mar 12:00 | 23 h | today | 23 hours ago |
| 28 Mar 12:00 | 29 Mar 13:00 | 24 h | yesterday | yesterday |
| 24 Oct 12:00 | 25 Oct 12:00 | 25 h | yesterday | yesterday |

Row three is the one to look at. A comment posted on the 18th and read on the 20th is two calendar days old, and 24.67 hours is “one day” only if you count in blocks of 24 hours. The last rows are the clock changes: 29 March 2026 has 23 hours in Prague (the clocks jump forward in the night) and 25 October has 25. This post is about the rule behind that column, the zone it is counted in, and the machinery that keeps the text current without a timer in your component.

## The rule: elapsed time under a day, the calendar from a day on

`formatRelativeTo(target, base)` picks a unit from the distance:

| distance | unit | how it is counted |
| --- | --- | --- |
| under 1 minute | seconds | elapsed, truncated toward zero |
| under 1 hour | minutes | elapsed |
| under 24 hours | hours | elapsed |
| 24 hours or more, under 7 calendar days | days | calendar days between the local dates in the zone |
| under 30 days, or the same calendar month | weeks | 7-day blocks of calendar days |
| up to 11 calendar months | months | calendar months (“last month” is the previous calendar month) |
| 12 calendar months or more | years | calendar years (“last year” is the previous calendar year) |

Two properties follow, and both are on purpose.

**“Yesterday” is always true when it is said.** The word only appears once at least 24 hours have passed and the local dates differ by exactly one. A comment from 23:50 read at 00:10 says “20 minutes ago”, which is what happened. The same comment read the next evening says “yesterday”, and read on the 20th, “2 days ago”, even though only 24.67 hours have passed.

**Under a day, elapsed time wins, even across midnight.** 23 hours is “23 hours ago”. Across the March change, noon to noon is 23 hours, so “yesterday” appears an hour later, at 13:00. The thresholds are not options: a label that changes its rules per call is a label two screens disagree about.

Truncation matters at the edges. 59 minutes 40 seconds is “59 minutes”, never “60 minutes”, and 86,399 seconds is “23 hours”, not “1 day”. Run in `en-US` with a fixed base, the distances `0`, 2 s, 59 s, 60 s, 59 min 0 s, 59 min 59 s, 60 min, 23 h 59 min 59 s, 24 h and 7 days give:

```text
now · 2 seconds ago · 59 seconds ago · 1 minute ago · 59 minutes ago · 59 minutes ago · 1 hour ago · 23 hours ago · yesterday · last week
```

Other languages come from `Intl.RelativeTimeFormat`, so the grammar is theirs: the same calendar rule gives `včera` in Czech for one day back, `před 3 dny` for three, `vor 3 Tagen` in German, and `昨日` in Japanese. `numeric: 'always'` turns “yesterday” into “1 day ago” when a table column needs the number.

## The zone is the zone of the person looking

Counting calendar days needs a zone, because the day depends on where you are. The zone is the `timeZone` option, else the active zone (`setTimeZone`, `provideTimeZone`). The calendar rule is also what the clock changes need: because days are counted as local dates, a 23-hour day and a 25-hour day are each one day.

Dates without a time have the same question. A due date, a birthday and a release day are calendar dates (`'2026-11-18'`), and the packages never turn them into UTC midnight. In relative time a date-only value names a **day**, not a moment: it is compared as a calendar day **in the display zone** and never reads as hours. Here are three readers of the same `'2026-11-18'`, each at a different moment:

```ts
const base = Date.parse('2026-11-18T01:00:00Z')
formatRelativeTo('2026-11-18', base, { locale: 'en-US', timeZone: 'Asia/Tokyo' }) // "today"

const evening = Date.parse('2026-11-17T20:00:00Z')
formatRelativeTo('2026-11-18', evening, { locale: 'en-US', timeZone: 'America/Los_Angeles' }) // "tomorrow"

const noon = Date.parse('2026-11-18T10:00:00Z')
formatRelativeTo('2026-11-18', noon, { locale: 'en-US', timeZone: 'Pacific/Kiritimati' }) // "yesterday"
```

In Tokyo it is 10:00 on the 18th, so the 18th is today. In Los Angeles it is noon on the 17th, so the 18th is tomorrow. In Kiritimati (UTC+14) it is already midnight on the 19th, so the 18th is yesterday. Each answer is true for the person reading it, at any hour. Now pass the instant `Date.parse('2026-11-18')` instead of the string, which is UTC midnight, and the same two readers disagree with their calendars:

```ts
formatRelativeTo(Date.parse('2026-11-18'), noon, { locale: 'en-US', timeZone: 'Pacific/Kiritimati' }) // "10 hours ago"
formatRelativeTo(Date.parse('2026-11-18'), base, { locale: 'en-US', timeZone: 'Asia/Tokyo' })          // "1 hour ago"
```

Same day, same moment, different answers: one is a calendar date and the other is a moment. That is the distinction the package keeps, and `@pyreon/time` answers the same questions with the same words (`relativeDistance` returns the structured `{ value: -1, unit: 'day' }`; both packages test the same table of cases).

## A label that changes when its text changes

A static reading is `formatRelativeTo`. A label that stays current is `<RelativeTime>`, or `useRelativeTime` when you want the accessor:

```tsx
import { useRelativeTime } from '@pyreon/format'
import { RelativeTime } from '@pyreon/format/components'

function Comment(props: { comment: { createdAt: number } }) {
  const ago = useRelativeTime(() => props.comment.createdAt)

  return <span>{ago()}</span> // "now", "3 minutes ago", "yesterday" ... changes by itself
}

<RelativeTime value={comment.createdAt} />
```

The text is `formatRelativeTo` against the shared clock, so it is the same calendar-true text, and it changes **at the moment it changes**:

- each second while it counts seconds;
- at the target's own minute and hour marks: “1 minute ago” appears when the target is one minute old, not at the next minute on the wall clock;
- at local midnight once it counts days;
- when a future target comes within a day.

After a configurable distance it can become a date and stop: `threshold: { after: { days: 7 }, as: 'medium' }` reads “3 hours ago”, “yesterday”, “last week” and then “Nov 12, 2026”, and a label that has switched to its date never changes again and costs no timer.

### Two timers for the whole page

A label per timer would be the obvious implementation, and it would be the wrong one on a page with a long thread. Every relative label shares: one timer for the seconds, and one for every other change. We mounted 200 labels aged between 5 seconds and 20 hours and counted live timers with a wrapper around `setTimeout` and `setInterval`:

```text
labels on the page        200
live timers               2
about 2 seconds later     2   (the first label moved from "5 seconds ago" to "6 seconds ago")
after unmounting them     0
```

The rules behind that number belong to `@pyreon/ambient`, the small package that holds the shared locale, time zone and clock, and each rule has a test:

- **One ticker per granularity**, created by the first reader, never at import and never on a server.
- **Aligned to the wall clock.** A second ticker fires on the full second; `hour` and `day` align to the local hour and the local midnight of the zone, exact on 23- and 25-hour days and in 30- and 45-minute zones.
- **No drift.** Each tick is scheduled from the clock to the next boundary, not by adding an interval to the last one.
- **Refcounted.** The last reader to go away stops the timer. Outside a component, the hook is a plain reading with no timer to leak.
- **Paused while the page is hidden.** When it becomes visible again, every reader updates once; a missed tick is recomputed, not replayed.
- **One timer for any number of exact instants.** A label that must change when *its own* subject crosses a mark asks for `{ at: instant }`, and readers that each want their own instant are kept in a sorted list served by one timer. The test mounts 200 readers with 200 different instants and counts one timer.

## On the server and back

Text computed from the clock is the classic hydration mismatch. The server renders “2 minutes ago”, the browser hydrates some minutes later, reads its own clock and prints something else. Pyreon's label has no timer on a server and reads the request's clock, so the server side is deterministic and request-scoped:

```tsx
import { provideClock, clockScript } from '@pyreon/ambient'

provideClock(requestStartedAt) // in the root component, on the server
// in the page head, before the app script (or clockAttributes() on <html> under a strict CSP):
clockScript({ instant: requestStartedAt })
```

For a request at `2026-11-18T12:00:00Z` the script is:

```html
<script>window.__PYREON_CLOCK__=1795003200000</script>
```

and the same server render, with the locale and zone provided on the request (`en-US`, `Europe/Prague`), prints:

```html
<time datetime="2026-11-18T11:58:00.000Z" title="Wednesday, November 18, 2026 at 12:58:00 PM GMT+1" style="unicode-bidi: isolate;">2 minutes ago</time>
```

In Czech, `provideLocale('cs')` on another request prints `před 2 minutami` with the title `středa 18. listopadu 2026 v 12:58:00 SEČ`, and a date-only target of the previous day prints `včera`. Two requests rendered at the same time with different instants never see each other's, which the SSR tests run with interleaved renders.

On the client, the first `now()` or `useNow()` reads the instant before hydration, so the first render prints exactly what the server printed. One macrotask later the hand-over is released: `now()` returns real time again and every ticker updates once. We ran the client side with a label whose server instant was ten minutes behind the real clock:

```text
first client render, with the hand-over     "2 minutes ago"    (matches the server HTML)
one macrotask later                         "12 minutes ago"   (real time took over)
first client render, without the hand-over  "12 minutes ago"   (the mismatch)
```

A page that never received a hand-over is unaffected. Today your app wires `provideClock` and the script; having `@pyreon/zero` capture the request's start instant and emit the script itself is a follow-up and is not shipped.

## Tests that do not depend on the real time

`setClock` pins the clock for the whole app, so a screenshot or a test always says the same thing:

```ts
import { now, setClock } from '@pyreon/ambient'

setClock(() => Date.UTC(2026, 10, 18, 12))
now() // 1795003200000
setClock(null) // back to the system clock
```

It is process-wide state, so on a server use `provideClock` per request and keep `setClock` for tests. Tickers use `setTimeout` and read `Date.now()` through `now()`, so fake timers drive them, and `@pyreon/ambient/testing` has reset hooks for the clock and locale state between tests. A helper in `@pyreon/testing` for this is planned, not shipped.

## Where this stops today

- **Experimental.** Both packages may change in a minor release before Stable.
- The thresholds in the table above are fixed. `threshold` lets a label switch to a date after a distance you choose; it does not move the unit boundaries.
- **The clock hand-over is wired by your app,** not by `@pyreon/zero`, which is a follow-up.
- `@pyreon/i18n` feeding its locale into the same shared value, and iOS and Android support for `@pyreon/format`, are planned and not shipped.
- No timing numbers exist for either package: the benchmarks are written but have not been run under valid conditions.

## Try it

```bash
npm install @pyreon/format
```

Put `<RelativeTime value={…} />` where your first “ago” lives, and add `provideClock` plus `clockScript` to the server render if the page is server-rendered.

- Docs: [format](/docs/format) (Relative time), [ambient](/docs/ambient) (the clock) and [time](/docs/time)
- Star the repo: [github.com/pyreon/pyreon](https://github.com/pyreon/pyreon)
- A case where the word is wrong for the person reading it: open an issue on [GitHub](https://github.com/pyreon/pyreon/issues) with the zone and the two moments.
