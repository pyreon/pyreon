import { For, Show } from '@pyreon/core'
import { font, gradient, radius, space, text, weight } from '../theme'
import { Badge } from './badge'
import type { BarChart, BarChartGroup } from './bar-chart'
import { el, pair, tone, txt } from './bases'
import { keepRanges } from './keep-ranges'
import { Note } from './note'

const ListBox = el
  .config({ name: 'BarList' })
  .attrs({ block: true, contentDirection: 'rows', contentAlignX: 'block', gap: space[225] })
  .theme(() => ({ minWidth: 0 }))

const Title = txt
  .config({ name: 'BarListTitle' })
  .attrs({ tag: 'p' })
  .theme((_t, m) => ({ display: 'block', margin: 0, color: tone(m, 'strong'), fontSize: text.small.size, fontWeight: weight.medium }))

const GroupBox = el.config({ name: 'BarListGroup' }).attrs({ block: true, contentDirection: 'rows', contentAlignX: 'block', gap: space[125] }).theme(() => ({ minWidth: 0 }))

const GroupHead = el
  .config({ name: 'BarListHead' })
  .attrs({ block: true, contentDirection: 'inline', contentAlignX: 'spaceBetween', contentAlignY: 'center', gap: space[150] })

const Rows = el.config({ name: 'BarListRows' }).attrs({ tag: 'ul', block: true, contentDirection: 'rows', contentAlignX: 'block', gap: space[125] }).theme(() => ({ margin: 0, padding: 0, listStyle: 'none' }))

/** The name and its value on one line, the bar under both: no name is too long, and no bar leaves the screen. */
const Row = el
  .config({ name: 'BarListRow' })
  .attrs({ tag: 'li', block: true })
  .theme((_t, m) => ({
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    columnGap: space[150],
    rowGap: space[50],
    fontFamily: font.mono,
    fontSize: text.mono.size,
    color: tone(m, 'mist'),
  }))
  .states((_t, m) => ({ own: { color: tone(m, 'strong'), fontWeight: weight.semibold }, other: {}, reference: {} }))

const BarMark = el
  .config({ name: 'BarListMark' })
  .attrs({ tag: 'span', block: true, 'aria-hidden': 'true' })
  .theme((_t, m) => ({ gridColumn: '1 / -1', height: 8, minWidth: 2, borderRadius: radius.small, backgroundColor: tone(m, 'bar') }))
  .states((_t, m) => ({
    own: { backgroundImage: pair(m, gradient.bar) },
    other: {},
    reference: { backgroundColor: 'transparent', border: '1px dashed', borderColor: tone(m, 'fog') },
  }))

function Group(props: { group: BarChartGroup }) {
  const { title, verdict, rows } = props.group

  return (
    <GroupBox>
      <Show when={title !== undefined || verdict !== undefined}>
        <GroupHead>
          <Title>{title ?? ''}</Title>
          {verdict ? <Badge tone={verdict.tone}>{verdict.label}</Badge> : null}
        </GroupHead>
      </Show>
      <Rows>
        <For each={rows} by={(row) => row.name}>
          {(row) => (
            <Row state={row.kind}>
              <span>{row.name}</span>
              <span>{row.value}</span>
              <BarMark state={row.kind} style={`width:${(row.share * 100).toFixed(1)}%`} />
            </Row>
          )}
        </For>
      </Rows>
    </GroupBox>
  )
}

/** A bar chart of the asset set as text and bars that fit any width: every name and every value is on the screen. */
export function BarList(props: { chart: BarChart }) {
  const { scale, title, groups, notes } = props.chart

  return (
    <ListBox data-bars="">
      <Note size="mono">{scale}</Note>
      {title === undefined ? null : <Title>{title}</Title>}
      <For each={groups} by={(group) => group.title ?? ''}>
        {(group) => <Group group={group} />}
      </For>
      <For each={notes} by={(note) => note}>
        {(note) => <Note>{keepRanges(note)}</Note>}
      </For>
    </ListBox>
  )
}
