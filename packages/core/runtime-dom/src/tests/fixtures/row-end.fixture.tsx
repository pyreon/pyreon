/** The lists of `_row-end-cases.ts` as a user writes them, for the real transform. */
import { For, Match, Show, Switch } from '@pyreon/core'
import type { RowsProps } from '../_row-end-cases'

export const ShowRows = (props: RowsProps) => (
  <main>
    <For each={props.list} by={(n) => n}>
      {(n) => (
        <Show when={() => props.open()}>
          <p>{n}</p>
        </Show>
      )}
    </For>
    <u>z</u>
  </main>
)

const Row = (props: { n: number; open: () => boolean }) => () => (props.open() ? <p>{props.n}</p> : null)

export const FunctionRows = (props: RowsProps) => (
  <main>
    <For each={props.list} by={(n) => n}>
      {(n) => <Row n={n} open={props.open} />}
    </For>
    <u>z</u>
  </main>
)

export const LazyRows = (props: RowsProps) => {
  const Late = props.Late

  return (
    <main>
      <For each={props.list} by={(n) => n}>
        {(n) => <Late n={n} />}
      </For>
      <u>z</u>
    </main>
  )
}

export const LastPartRows = (props: RowsProps) => (
  <main>
    <For each={props.list} by={(n) => n}>
      {(n) => (
        <>
          <i>{n}</i>
          <Switch>
            <Match when={() => props.open()}>
              <p>{n}</p>
            </Match>
          </Switch>
        </>
      )}
    </For>
    <u>z</u>
  </main>
)

export const MappedRows = (props: RowsProps) => (
  <main>
    {() =>
      props.list().map((n) => (
        <Show key={n} when={() => props.open()}>
          <p>{n}</p>
        </Show>
      ))
    }
    <u>z</u>
  </main>
)

export const NestedRows = (props: RowsProps) => (
  <main>
    <For each={props.list} by={(n) => n}>
      {(n) => (
        <For each={props.list} by={(m) => m}>
          {(m) => (
            <Show when={() => props.open()}>
              <p>{`${n}-${m}`}</p>
            </Show>
          )}
        </For>
      )}
    </For>
    <u>z</u>
  </main>
)
