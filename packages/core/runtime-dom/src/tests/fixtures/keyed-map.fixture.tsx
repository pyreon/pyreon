/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `hydrate-keyed-map.browser.test.tsx`: lists written with a keyed `.map()`. The server's
 * HTML is in `keyed-map.json`, written by `hydrate-keyed-map.test.tsx`.
 */
interface Ids {
  ids: () => number[]
}

export const Sole = (props: Ids) => (
  <ul>
    {props.ids().map((id) => (
      <li key={id}>
        <input id={`row-${id}`} />
      </li>
    ))}
  </ul>
)

export const Beside = (props: Ids) => (
  <main>
    <input id="first" />
    {props.ids().map((id) => (
      <p key={id}>
        <input id={`row-${id}`} />
      </p>
    ))}
    <input id="last" />
  </main>
)

export const Table = (props: Ids) => (
  <table>
    {props.ids().map((id) => (
      <tr key={id}>
        <td>
          <input id={`row-${id}`} />
        </td>
      </tr>
    ))}
  </table>
)

const Row = (props: { id: number }) => (
  <>
    <dt>{props.id}</dt>
    <dd>
      <input id={`row-${props.id}`} />
    </dd>
  </>
)

export const Pairs = (props: Ids) => (
  <dl>
    {props.ids().map((id) => (
      <Row key={id} id={id} />
    ))}
  </dl>
)
