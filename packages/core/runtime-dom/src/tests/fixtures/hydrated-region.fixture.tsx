/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `hydrated-region.browser.test.tsx`. In each page the browser renders one place
 * differently; what has an `id` is on both sides. The server's HTML is in
 * `hydrated-region.json`, written by `hydrated-region.test.tsx`.
 */
import { For } from '@pyreon/core'

export interface Side {
  client: boolean
  /** Until then the async component is loading. */
  ready?: Promise<void> | undefined
}

/** One control becomes a button and the same control, between two others. */
export const Between = (props: Side) => (
  <main>
    <nav>
      <input id="first" />
      <iframe id="frame" title="t"></iframe>
    </nav>
    <section>
      {props.client ? (
        <>
          <button>new</button>
          <input id="same" />
        </>
      ) : (
        <input id="same" />
      )}
    </section>
    <aside>
      <input id="last" />
    </aside>
  </main>
)

const Notice = (props: Side) => (props.client ? null : <p>of the server</p>)

/** The last components of an element: the first one shows nothing in the browser. */
export const Tail = (props: Side) => (
  <main>
    <input id="first" />
    <Notice client={props.client} />
    <Field />
  </main>
)

const Field = () => <input id="last" />

/** The second row is another one. */
export const Rows = (props: Side) => (
  <ul>
    <For each={[1, 2, 3, 4]} by={(n) => n}>
      {(n) =>
        n === 2 && props.client ? (
          <li>
            <button>new</button>
          </li>
        ) : (
          <li>
            <input id={`row-${n}`} />
          </li>
        )
      }
    </For>
  </ul>
)

const Later = async (props: Pick<Side, 'ready'>) => {
  await props.ready

  return (
    <>
      <button>new</button>
      <input id="same" />
    </>
  )
}

/** An async component where the server has a control, between two others. */
export const Arrives = (props: Side) => (
  <main>
    <input id="first" />
    <section>{props.client ? <Later ready={props.ready} /> : <input id="same" />}</section>
    <input id="last" />
  </main>
)
