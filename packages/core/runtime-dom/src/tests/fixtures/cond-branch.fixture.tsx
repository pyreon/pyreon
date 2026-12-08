// @ts-nocheck — fixture components take loosely typed signals and stubs.
/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `compiled-cond-branch.browser.test.tsx`: conditional children lowered to
 * `_cond`, and the arms the template path refuses (raw-text, property-only
 * attributes) beside the same elements rendered unconditionally.
 */
import type { Signal } from '@pyreon/reactivity'

export function InputCond(props: { n: Signal<number> }) {
  return <div class="card">{props.n() > 5 ? <label><input class="big" /></label> : <span>small</span>}</div>
}

export function MidCond(props: { n: Signal<number> }) {
  return <div class="mid"><b>x</b>{props.n() > 5 ? <label><input class="big" /></label> : <span>small</span>}<i>y</i></div>
}

export function ArrowCond(props: { n: Signal<number>; Panel: () => unknown }) {
  const Panel = props.Panel
  return <div class="arrow">{() => (props.n() > 5 ? <Panel /> : null)}</div>
}

export function RefusedArms(props: { on: Signal<boolean> }) {
  return (
    <main class="refused">
      {props.on() ? <style>.refused-probe &#123; color: rgb(1, 2, 3) &#125;</style> : null}
      {props.on() ? <textarea defaultValue="dv"></textarea> : null}
      {props.on() ? <noscript><b>n</b></noscript> : null}
      {props.on() ? <script>{'globalThis.__condScriptRan = (globalThis.__condScriptRan ?? 0) + 1'}</script> : null}
      <p class="refused-probe">probe</p>
    </main>
  )
}

export function RefusedArmsReference() {
  return (
    <main class="refused-ref">
      <style>.refused-ref-probe &#123; color: rgb(1, 2, 3) &#125;</style>
      <textarea defaultValue="dv"></textarea>
      <noscript><b>n</b></noscript>
      <script>{'globalThis.__condRefScriptRan = (globalThis.__condRefScriptRan ?? 0) + 1'}</script>
      <p class="refused-ref-probe">probe</p>
    </main>
  )
}

// Final review of #5041: a guarded read in a branch (`user().name`) must never
// run with the value that removes the branch, after hydration too.
export function GuardCond(props: { user: Signal<{ name: string } | null> }) {
  return <div class="guard">{props.user() ? <b>{props.user().name}</b> : <i>none</i>}</div>
}

export function GuardMidAnd(props: { user: Signal<{ name: string } | null> }) {
  return <div class="guardmid"><u>x</u>{props.user() && <b>{props.user().name}</b>}<u>y</u></div>
}
