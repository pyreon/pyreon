/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `custom-element-props.browser.test.tsx` (#5216).
 */
import type { Signal } from '@pyreon/reactivity'

export function AttrOnly(props: { n: Signal<number>; l: Signal<string> }) {
  return (
    <section>
      <ce-attr-only count={props.n()} camera-orbit={props.l()} tabindex={props.n()} />
    </section>
  )
}

export function PropOnly(props: { renderer: object; config: Signal<object | null> }) {
  return (
    <div>
      <ce-prop-only renderer={props.renderer} config={props.config()} />
    </div>
  )
}

export function Late(props: { n: Signal<number> }) {
  return (
    <div>
      <ce-late count={props.n()} />
    </div>
  )
}

export function Sequence(props: { v: Signal<unknown> }) {
  return (
    <section>
      <ce-attr-only count={props.v()} />
      <ce-prop-only renderer={props.v()} />
    </section>
  )
}

export function OwnAccessor(props: { v: Signal<unknown> }) {
  return (
    <section>
      <ce-own-accessor count={props.v()} />
      <ce-own-accessor-c count={props.v()} />
      <ce-class-field count={props.v()} />
    </section>
  )
}

export function Upgrade(props: { v: Signal<unknown> }) {
  return (
    <div>
      <ce-upgrade count={props.v()} />
    </div>
  )
}

export function UpgradeOwn(props: { v: Signal<unknown> }) {
  return (
    <div>
      <ce-up-field count={props.v()} />
      <ce-up-acc-c count={props.v()} />
      <ce-up-acc-n count={props.v()} />
    </div>
  )
}

export function UpgradeKept(props: { v: Signal<unknown> }) {
  return (
    <div>
      <ce-kept-field count={props.v()} />
      <ce-kept-lit count={props.v()} />
    </div>
  )
}

export function TakenOver(props: { v: Signal<unknown> }) {
  return (
    <div>
      <ce-to-acc-n count={props.v()} />
      <ce-to-acc-c count={props.v()} />
      <ce-to-value count={props.v()} />
      <ce-to-locked count={props.v()} />
      <ce-to-field count={props.v()} />
    </div>
  )
}

export function Locked(props: { v: Signal<unknown> }) {
  return (
    <div>
      <ce-lock-frozen count={props.v()} />
      <ce-lock-sealed count={props.v()} />
      <ce-lock-data count={props.v()} />
    </div>
  )
}

export function NonExtensible(props: { v: Signal<unknown> }) {
  return (
    <div>
      <ce-nx-frozen count={props.v()} />
      <ce-nx-sealed count={props.v()} />
      <ce-nx-prevented count={props.v()} />
    </div>
  )
}

export function LockAfter(props: { v: Signal<unknown>; s: Signal<unknown> }) {
  return (
    <div>
      <ce-la-prevented count={props.v()} />
      <ce-la-sealed count={props.v()} />
      <ce-throwing count={props.s()} />
    </div>
  )
}

/** `never`: the tests write values here that the types of these attributes refuse. */
export function Globals(props: { v: Signal<never> }) {
  return (
    <div>
      <ce-globals-class title={props.v()} hidden={props.v()} draggable={props.v()} lang={props.v()} translate={props.v()} />
      <ce-globals-own title={props.v()} hidden={props.v()} draggable={props.v()} lang={props.v()} translate={props.v()} />
      <ce-globals-none title={props.v()} hidden={props.v()} draggable={props.v()} lang={props.v()} translate={props.v()} />
    </div>
  )
}

export function LateGlobals(props: { v: Signal<never> }) {
  return (
    <div>
      <ce-late-globals-class title={props.v()} hidden={props.v()} draggable={props.v()} lang={props.v()} translate={props.v()} />
      <ce-late-globals-none title={props.v()} hidden={props.v()} draggable={props.v()} lang={props.v()} translate={props.v()} />
    </div>
  )
}
