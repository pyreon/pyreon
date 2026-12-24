/**
 * Type-only fixture for `fragment-tag.types.test.ts`: `<Fragment>` as a JSX tag.
 * Checked by `tsc --noEmit` (core's vitest config has no JSX transform, so no
 * test imports it).
 */
import { Fragment } from '../h'
import type {} from '../jsx-runtime'

interface Row {
  id: number
  term: string
  text: string
}

// The reason to write the tag instead of `<>`: a key inside a list.
export const list = (rows: Row[]) => (
  <dl>
    {rows.map((row) => (
      <Fragment key={row.id}>
        <dt>{row.term}</dt>
        <dd>{row.text}</dd>
      </Fragment>
    ))}
  </dl>
)

export const empty = <Fragment />
export const oneChild = <Fragment>text</Fragment>
export const accessorChild = <Fragment>{() => 'text'}</Fragment>

// @ts-expect-error `key` and `children` are the only props
export const withClass = <Fragment class="row">text</Fragment>
