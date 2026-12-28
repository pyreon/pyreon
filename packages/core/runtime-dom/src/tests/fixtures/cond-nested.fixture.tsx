// @ts-nocheck — fixture components take loosely typed signals and stubs.
/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `compiled-cond-nested.browser.test.tsx`: a condition inside an arm of another
 * condition. `n` drives the outer one, `x` the inner one.
 */
import type { Signal } from '@pyreon/reactivity'

type Props = { n: Signal<number>; x: Signal<number> }

const Box = (props) => <span class="box">{props.children}</span>

export function TernaryInTernary(props: Props) {
  return <div>{props.n() > 0 ? <p>{props.x() % 2 ? <b>odd</b> : <s>even</s>}</p> : <u>off</u>}</div>
}

export function AndInTernary(props: Props) {
  return <div>{props.n() > 0 ? <p>{props.x() % 2 === 1 && <b>odd</b>}</p> : <u>off</u>}</div>
}

export function TernaryInAnd(props: Props) {
  return <div>{props.n() > 0 && <p>{props.x() % 2 ? <b>odd</b> : <s>even</s>}</p>}</div>
}

export function AndInAnd(props: Props) {
  return <div>{props.n() > 0 && <p>{props.x() % 2 === 1 && <b>odd</b>}</p>}</div>
}

export function ThreeLevels(props: Props) {
  return (
    <div>
      {props.n() > 0 ? <p>{props.n() > -1 && <em>{props.n() > -2 ? <i>{props.x() % 2 ? <b>odd</b> : <s>even</s>}</i> : null}</em>}</p> : <u>off</u>}
    </div>
  )
}

export function InAttribute(props: Props) {
  return <div>{props.n() > 0 ? <p title={props.x() % 2 ? 'odd' : 'even'}>t</p> : <u>off</u>}</div>
}

export function InComponentChildren(props: Props) {
  return (
    <div>
      {props.n() > 0 ? (
        <p>
          <Box>
            <i>{props.x() % 2 ? <b>odd</b> : <s>even</s>}</i>
          </Box>
        </p>
      ) : (
        <u>off</u>
      )}
    </div>
  )
}

/** The shape apps write: the outer object is replaced, the inner condition follows its own field. */
export function UserCard(props: { user: Signal<{ name: string; admin: boolean } | null> }) {
  return <div>{props.user() ? <p>{props.user().admin ? <b>admin</b> : <s>member</s>}</p> : <u>signed out</u>}</div>
}

let watch: (el: Element | null) => void = () => {}

/** The ref of `RefInArm` (reading it from `props` would be a read inside the arm, which is rebuilt instead). */
export const setWatch = (fn: typeof watch) => {
  watch = fn
}

const onRef = (el: Element | null) => watch(el)

export function RefInArm(props: Props) {
  return <div>{props.n() > 0 ? <b ref={onRef}>on</b> : <u>off</u>}</div>
}
