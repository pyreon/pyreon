/* oxlint-disable jsx-a11y/prefer-tag-over-role -- a scrollable region with a name: a <section> would not be keyboard-scrollable without tabindex, and the role is what names it */
import { For, nativeCompat, onMount } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { formatTime } from '@pyreon/format'
import { computed, signal } from '@pyreon/reactivity'
import type { AgendaDay } from './agenda'
import { dayLabel, eventLabel } from './labels'
import { daySpan } from './lanes'
import { createEventContent, newest, useOccurrences } from './live-event'
import { colorStyle } from './month-view'
import type { ViewProps } from './month-view'
import type { EventOccurrence } from './types'
import { once, useOneCalendar } from './once'
import { windowRows } from './window'

/** Row sizes of the agenda in pixels (the stylesheet draws to the same numbers): a day's heading, one event, the gap after a day. */
const HEAD = 40
const ROW = 44
const GAP = 8

function AgendaEvent<Meta>(props: { first: EventOccurrence<Meta>; find: () => EventOccurrence<Meta> | undefined; view: ViewProps<Meta>; date: string }): VNodeChild {
  const { calendar } = once(props).view
  const { key } = once(props).first
  const event = newest(props)
  // the days it is on (an all-day end and a midnight end are exclusive): it goes on before or after this day only inside them
  const before = computed(() => daySpan(event() as EventOccurrence).first < props.date)
  const after = computed(() => daySpan(event() as EventOccurrence).last > props.date)

  const label = (): string => eventLabel(event() as EventOccurrence, calendar.locale(), calendar.messages())
  const clock = (at: EventOccurrence['start']): string => formatTime(at, { locale: calendar.locale(), timeStyle: 'short' })
  const time = (): string => (event().allDay ? calendar.messages().allDay : calendar.messages().range(clock(event().start), clock(event().end)))

  const content = createEventContent(() => props.view, event, label, before, after)

  return (
    <li class="pcal-agenda-item">
      <button type="button" class="pcal-event pcal-agenda-event" style={() => colorStyle(event().event.color)} data-key={key} data-time={() => time()} aria-label={() => label()} onClick={() => calendar.eventClick(key)}>
        {content}
      </button>
    </li>
  )
}

function Day<Meta>(props: { first: AgendaDay; find: () => AgendaDay | undefined; occurrences: () => Map<string, EventOccurrence<Meta>>; view: ViewProps<Meta> }): VNodeChild {
  const { calendar } = once(props).view
  const { date } = once(props).first
  const day = newest(props)

  return (
    <section class="pcal-agenda-day" data-date={date} data-today={() => (calendar.todayDate() === date ? '' : undefined)} style={() => `block-size:${HEAD + day().occurrences.length * ROW + GAP}px`}>
      <h3 class="pcal-agenda-head">{() => `${dayLabel(date, calendar.locale())}${calendar.todayDate() === date ? `, ${calendar.messages().today}` : ''}`}</h3>
      <ul class="pcal-agenda-list">
        <For each={() => day().occurrences as readonly EventOccurrence<Meta>[]} by={(o: EventOccurrence<Meta>) => o.key}>
          {(o: EventOccurrence<Meta>) => <AgendaEvent first={o} find={() => props.occurrences().get(o.key)} view={props.view} date={date} />}
        </For>
      </ul>
    </section>
  )
}

/**
 * The agenda: a list of the days that have events (`agendaDays` long, 30 by default), each with its events in order, all-day
 * first. A list of headings and buttons, not a grid: Tab walks the events. Only the days near the viewport are in the page (the
 * heights are known, so it is windowed with a binary search over the running total), so a year of events costs what a screenful does.
 */
export const AgendaView = /* @__PURE__ */ nativeCompat(function AgendaView<Meta = unknown>(props: ViewProps<Meta>): VNodeChild {
  const view = useOneCalendar(props)
  const { calendar } = view
  const scroll = signal(0)
  const viewport = signal(640)
  const days = computed(() => calendar.agenda())
  const occurrences = useOccurrences(() => calendar.occurrences() as readonly EventOccurrence<Meta>[])
  const empty = computed(() => days().length === 0)
  const heights = computed(() => days().map((d) => HEAD + d.occurrences.length * ROW + GAP))
  const window = computed(() => windowRows(heights(), scroll(), viewport(), 2))
  let box: HTMLElement | null = null

  onMount(() => {
    if (box === null) return undefined
    const el = box
    viewport.set(el.clientHeight || 640)
    const watch = new ResizeObserver(() => viewport.set(el.clientHeight || 640))
    watch.observe(el)

    return () => watch.disconnect()
  })

  return (
    <div
      class={props.class ?? 'pcal-agenda'}
      data-view="agenda"
      role="region"
      aria-label={() => `${calendar.messages().views.agenda ?? 'Agenda'}, ${calendar.title()}`}
      ref={(el: HTMLElement | null) => {
        box = el
      }}
      onScroll={(e: Event) => scroll.set((e.currentTarget as HTMLElement).scrollTop)}
    >
      {() =>
        empty() ? (
          <p class="pcal-agenda-empty">{() => calendar.messages().noEvents}</p>
        ) : (
          <div class="pcal-agenda-space" style={() => `block-size:${window().total}px`}>
            <div class="pcal-agenda-window" style={() => `transform:translateY(${window().offset}px)`}>
              <For each={() => days().slice(window().start, window().end)} by={(d: AgendaDay) => d.date}>
                {(day: AgendaDay) => <Day first={day} find={() => days().find((d) => d.date === day.date)} occurrences={occurrences} view={view} />}
              </For>
            </div>
          </div>
        )
      }
    </div>
  )
})
