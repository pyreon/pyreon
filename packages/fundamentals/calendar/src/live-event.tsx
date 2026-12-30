import type { VNodeChild } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import type { Calendar } from './calendar-types'
import type { EditKind } from './editing'
import { eventLabel } from './labels'
import type { ViewProps } from './month-view'
import type { EventOccurrence } from './types'

const sameValues = <T extends object>(a: T, b: T, except?: keyof T): boolean => {
  const keys = Object.keys(a) as (keyof T)[]

  return keys.length === Object.keys(b).length && keys.every((key) => key === except || Object.is(a[key], b[key]))
}

/** Is there nothing new to draw? A list that is loaded again has new objects with the same values. */
const unchanged = <Meta,>(a: EventOccurrence<Meta>, b: EventOccurrence<Meta>): boolean => sameValues(a, b, 'event') && (a.event === b.event || sameValues(a.event, b.event))

/**
 * The occurrences of a list by key. One that did not change stays the same object, so only the element of an event that changed is drawn again.
 *
 * It is a `use…`, because it remembers: the compiler repeats `const x = f(props.y)` where the JSX reads `x`, but not the call of a `use…` or `create…`.
 */
export function useOccurrences<Meta>(list: () => readonly EventOccurrence<Meta>[]): () => Map<string, EventOccurrence<Meta>> {
  let last = new Map<string, EventOccurrence<Meta>>()

  return computed(() => {
    const next = new Map<string, EventOccurrence<Meta>>()
    for (const o of list()) {
      const before = last.get(o.key)
      next.set(o.key, before !== undefined && unchanged(before, o) ? before : o)
    }
    last = next

    return next
  })
}

/**
 * The newest value for an item of a keyed list. The list makes the element of a key once and keeps it, so an element that
 * shows something which can change under its key (an event, the place it is laid out in) reads it through this. An element
 * whose item has left the list keeps the last value until it is removed.
 */
export function newest<T>(item: { first: T; find: () => T | undefined }): () => T {
  let last = item.first

  return computed(() => {
    last = item.find() ?? last

    return last
  })
}

/** What is inside an event: its title, or what the app draws there (again when the event, its name or its edges change). */
export function eventContent<Meta>(slot: ViewProps<Meta>['renderEvent'], event: () => EventOccurrence<Meta>, label: () => string, before: () => boolean, after: () => boolean): VNodeChild {
  if (slot === undefined) return <span class="pcal-event-title">{() => event().title}</span>

  return slot({ occurrence: event(), label: label(), continuesBefore: before(), continuesAfter: after() })
}

/** Whether an event can be moved and resized, is being dragged or grabbed, waits for the app. Each one is its own computed, so a drag re-runs only the dragged event's bindings. */
function editState<Meta>(calendar: Calendar<Meta>, key: string, event: () => EventOccurrence<Meta>): Record<'movable' | 'resizable' | 'dragging' | 'pending', () => boolean> {
  const dragging = computed(() => calendar.isEditing(key))
  const pending = computed(() => calendar.isPending(key))
  // `canEdit` answers for the moment it is asked, so what its answer depends on is read here
  const can = (kind: EditKind): (() => boolean) =>
    computed(() => {
      event()
      pending()

      return calendar.canEdit(key, kind)
    })

  return { movable: can('move'), resizable: can('resize'), dragging, pending }
}

/** The place a layout gives an event: a segment of a row of days, a block of a day, a bar of a resource. */
interface Place {
  occurrenceKey: string
  continuesBefore: boolean
  continuesAfter: boolean
}

/** The props of an element that draws an event in a place: the item it was made for, and where to find the newest one. */
export interface PlacedProps<Meta, P extends Place> {
  first: P
  find: () => P | undefined
  occurrences: () => Map<string, EventOccurrence<Meta>>
  view: ViewProps<Meta>
}

const flag = (on: () => boolean) => (): string | undefined => (on() ? '' : undefined)

/** Everything the element of a placed event shows, each part a function to read in the markup. `null` when the event is not there. */
export function placedEvent<Meta, P extends Place>(props: PlacedProps<Meta, P>) {
  const { occurrences, view } = props
  const { calendar } = view
  const key = props.first.occurrenceKey
  const first = occurrences().get(key)
  if (first === undefined) return null
  const place = newest(props)
  const event = newest({ first, find: () => occurrences().get(key) })
  const before = computed(() => place().continuesBefore)
  const after = computed(() => place().continuesAfter)
  const state = editState(calendar, key, event)
  const label = (): string => eventLabel(event() as EventOccurrence, calendar.locale(), calendar.messages())

  return {
    key,
    place,
    event,
    label,
    content: () => eventContent(view.renderEvent, event, label, before, after),
    // the edges that can be dragged: not where the event goes on in another place
    startEdge: () => state.resizable() && !before(),
    endEdge: () => state.resizable() && !after(),
    editable: flag(state.movable),
    dragging: flag(state.dragging),
    pending: flag(state.pending),
    before: flag(before),
    after: flag(after),
  }
}
