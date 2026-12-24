import { Async, For, type AsyncLike } from '@pyreon/core'

export interface Row {
  id: number
  title: string
}

/** What an app writes: a list with an input per row, and a heading that reads the first row. */
export function Todos(props: { rows: AsyncLike<Row[]> }) {
  return (
    <main>
      <Async of={props.rows} pending={<p>loading</p>} error={() => <p class="error">failed</p>} empty={<p class="empty">none</p>}>
        {(all) => (
          <section>
            <h1>{all()[0]!.title}</h1>
            <For each={all} by={(r) => r.id}>
              {(r) => (
                <label>
                  {r.title}
                  <input />
                </label>
              )}
            </For>
          </section>
        )}
      </Async>
    </main>
  )
}

/** Two sources shown together. */
export function Greeting(props: { rows: AsyncLike<Row[]>; name: AsyncLike<string> }) {
  return (
    <Async of={[props.name, props.rows]} pending={<p>loading</p>} error={() => <p class="error">failed</p>}>
      {(name, rows) => (
        <p class="greeting">
          {name()}: {rows().length}
        </p>
      )}
    </Async>
  )
}
