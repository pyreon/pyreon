// @ts-nocheck — fixture components take loosely typed signals and stubs.
/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `compiled-cond-branch.browser.test.tsx`: conditional children lowered to
 * `_cond`, and the arms the template path refuses (raw-text, property-only
 * attributes) beside the same elements rendered unconditionally.
 */
import { onMount } from '@pyreon/core'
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

// Delta review 3 of #5041: user code in an arm being ADOPTED (a ref, a
// component's setup or onMount) writes the test. `setFire` installs the writer.
let fireImpl: () => void = () => {}
export function setFire(f: () => void): void {
  fireImpl = f
}
function fire(): void {
  fireImpl()
}
function WSetup() {
  fire()
  return <em>W</em>
}
function WMount() {
  onMount(() => fire())
  return <em>W</em>
}

export function ReMidRef(props: { on: Signal<boolean> }) {
  return <div class="rm"><u>x</u>{props.on() ? <b ref={() => fire()}>A</b> : <i>B</i>}<u>y</u></div>
}

export function ReLastRef(props: { on: Signal<boolean> }) {
  return <div class="rl"><u>x</u>{props.on() ? <b ref={() => fire()}>A</b> : <i>B</i>}</div>
}

export function ReSoleRef(props: { on: Signal<boolean> }) {
  return <div class="rs">{props.on() ? <b ref={() => fire()}>A</b> : <i>B</i>}</div>
}

export function ReSoleArrowSetup(props: { on: Signal<boolean> }) {
  return <div class="rsa">{() => (props.on() ? <WSetup /> : <i>B</i>)}</div>
}

export function ReMidAndOnMount(props: { on: Signal<boolean> }) {
  return <div class="rma"><u>x</u>{props.on() && <WMount />}<u>y</u></div>
}

export function ReMidTernaryOnMount(props: { on: Signal<boolean> }) {
  return <div class="rmt"><u>x</u>{props.on() ? <WMount /> : <i>B</i>}<u>y</u></div>
}
