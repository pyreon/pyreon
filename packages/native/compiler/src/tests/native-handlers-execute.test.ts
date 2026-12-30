import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'
import { componentNames, pressInKotlin, pressInSwift, pressOnWeb } from './press-harness'

/**
 * A press runs the function the source names, proven by PRESSING: every component below is rendered on the web, in Swift
 * and in Kotlin, its button is pressed (its field typed into), and what ran is compared.
 *
 * A closure that holds a function instead of calling it (`Button(onClick = { save })`) compiles on both targets and does
 * nothing, so neither the compilers nor a look at the output finds it.
 * The pressing is in press-harness.ts.
 */

const SRC = `
import { computed, signal } from '@pyreon/reactivity'
import { useAuth, useClipboard } from '@pyreon/hooks'
import { defineStore } from '@pyreon/store'
import { Button, Field } from '@pyreon/primitives'

type Acts = { go: () => void; maybe?: () => void }
type User = { name: string }
function top() { console.log('top') }
function make(): () => void { return top }
const acts: Acts = { go: top }
const useCart = defineStore('cart', () => {
  const total = signal(2)
  const add = () => { console.log('add') }
  const outside = () => { top(); const run = make(); run(); console.log(three()); console.log(total()) }
  const say = () => { console.log('store') }
  const pass = () => { runNow(say); const own = say; own() }
  return { total, add, outside, say, pass }
})
function three(): number { return 3 }
function say() { console.log('file') }
function runNow(fn: () => void) { fn() }
const jobs = [top, say]
function runAll(all: (() => void)[]) { for (const job of all) job() }

export function Named() { return <Button onPress={top}>x</Button> }
export function StoreCallsTheFile() {
  const cart = useCart()
  return <Button onPress={() => cart.store.outside()}>x</Button>
}
export function StoreGivesItsAction() {
  const cart = useCart()
  return <Button onPress={() => { cart.store.pass(); say() }}>x</Button>
}
export function Local() {
  const local = () => { console.log('local') }
  return <Button onPress={local}>x</Button>
}
export function Member() { return <Button onPress={acts.go}>x</Button> }
export function Missing() { return <Button onPress={acts.maybe}>x</Button> }
export function BoundMember() {
  const go = acts.go
  return <Button onPress={go}>x</Button>
}
export function BoundResult() {
  const go = make()
  return <Button onPress={go}>x</Button>
}
export function TakenMember() {
  const own: Acts = { go: top }
  const { go } = own
  return <Button onPress={go}>x</Button>
}

export function Service() {
  const auth = useAuth()
  return <Button onPress={auth.signOut}>x</Button>
}
export function BoundService() {
  const auth = useAuth()
  const out = auth.signOut
  return <Button onPress={out}>x</Button>
}
export function BoundServiceInArrow() {
  const auth = useAuth()
  const out = auth.signOut
  return <Button onPress={() => out()}>x</Button>
}
export function TakenService() {
  const { signOut } = useAuth()
  return <Button onPress={signOut}>x</Button>
}
export function TakenServiceLater() {
  const auth = useAuth()
  const { signOut: out } = auth
  return <Button onPress={out}>x</Button>
}

export function Store() {
  const cart = useCart()
  return <Button onPress={cart.store.add}>x</Button>
}
export function BoundStore() {
  const cart = useCart()
  const add = cart.store.add
  return <Button onPress={add}>x</Button>
}
export function BoundStoreAtOnce() {
  const add = useCart().store.add
  return <Button onPress={add}>x</Button>
}
export function TakenStore() {
  const { store } = useCart()
  return <Button onPress={store.add}>x</Button>
}
export function TakenStoreMember() {
  const cart = useCart()
  const { add: plus } = cart.store
  return <Button onPress={plus}>x</Button>
}
export function TakenInHandler() {
  const cart = useCart()
  return <Button onPress={() => { const { add } = cart.store; add() }}>x</Button>
}

function PropButton(props: { onGo: () => void }) { return <Button onPress={props.onGo}>x</Button> }
export function Prop() { return <PropButton onGo={top} /> }
function TakenPropButton({ onGo }: { onGo: () => void }) { return <Button onPress={onGo}>x</Button> }
export function TakenProp() { return <TakenPropButton onGo={top} /> }
function BoundPropButton(props: { onGo: () => void }) {
  const go = props.onGo
  return <Button onPress={go}>x</Button>
}
export function BoundProp() { return <BoundPropButton onGo={top} /> }
function FallbackButton(props: { onGo?: () => void }) { return <Button onPress={props.onGo ?? top}>x</Button> }
export function Fallback() { return <FallbackButton /> }

function PickButton(props: { onPickItem: (id: string) => void }) { return <Button onPress={() => props.onPickItem('seven')}>x</Button> }
export function PickItem() {
  const pick = (id: string) => { console.log(id) }
  return <PickButton onPickItem={pick} />
}
export function NamedLikeAFunction() {
  const local = () => { console.log('local') }
  const run = (f: () => void) => { f() }
  const all = [top, top]
  return <Button onPress={() => {
    for (const local of all) run(local)
    all.forEach((local) => { run(local) })
    run(local)
  }}>x</Button>
}

export function ListByLoop() {
  const all = [top, say]
  return <Button onPress={() => { for (const job of all) job() }}>x</Button>
}
export function ListByForEach() {
  const all = [top, say]
  return <Button onPress={() => { all.forEach((job) => { job() }) }}>x</Button>
}
export function ListByShortForEach() {
  const all = [top, say]
  return <Button onPress={() => { all.forEach((job) => job()) }}>x</Button>
}
export function ListWithAType() {
  const all: (() => void)[] = [top, say]
  return <Button onPress={() => { for (const job of all) job() }}>x</Button>
}
export function ListOfLocals() {
  const first = () => { console.log('first') }
  function second() { console.log('second') }
  const all = [first, second]
  return <Button onPress={() => { for (const job of all) job(); all.forEach((job) => { job() }) }}>x</Button>
}
export function ListOfArrows() {
  const all = [() => { console.log('first') }, () => { console.log('second') }]
  return <Button onPress={() => { for (const job of all) job() }}>x</Button>
}
export function ListOfAnswers() {
  const all = [three, three]
  return <Button onPress={() => { for (const ask of all) console.log(ask()) }}>x</Button>
}
export function ListTakenApart() {
  const all = [top, say]
  return <Button onPress={() => { const [first] = all; first(); const more = [...all, top]; for (const job of more) job() }}>x</Button>
}
export function ListChosen() {
  const on = signal(false)
  const all = [top, say]
  return <Button onPress={() => { const some = on() ? all : [say]; for (const job of some) job(); for (const job of [...all].reverse()) job(); all.forEach((job, i) => { if (i > 0) job() }) }}>x</Button>
}
export function ListComputed() {
  const all = [top, say]
  const later = computed(() => all)
  function pick() { return all }
  return <Button onPress={() => { for (const job of later()) job(); for (const job of pick()) job() }}>x</Button>
}
export function ListInHandler() {
  return <Button onPress={() => { const all = [top, say]; for (const job of all) { if (all.length > 1) job() } }}>x</Button>
}
export function ListWrittenInTheLoop() {
  return <Button onPress={() => { for (const job of [top, say]) job() }}>x</Button>
}
export function ListOfTheFile() { return <Button onPress={() => { for (const job of jobs) job() }}>x</Button> }
export function ListGiven() { return <Button onPress={() => { runAll([top, say]); runAll(jobs) }}>x</Button> }
export function ListNameOfASignal() {
  const total = signal(1)
  const all = [top, say]
  return <Button onPress={() => { for (const total of all) total(); console.log(total()) }}>x</Button>
}

export function ServiceNameOfAConst() {
  const auth = useAuth()
  const out = auth.signOut
  return <Button onPress={() => { const out = top; out() }}>x</Button>
}
export function ServiceNameOfAParameter() {
  const auth = useAuth()
  const out = auth.signOut
  const show = (out: string) => { console.log(out) }
  return <Button onPress={() => { show('shown'); out() }}>x</Button>
}
export function ServiceNameOfACallback() {
  const auth = useAuth()
  const out = auth.signOut
  const words = ['a', 'b']
  return <Button onPress={() => { words.forEach((out) => { console.log(out) }); out() }}>x</Button>
}
export function ServiceNameOfALoop() {
  const auth = useAuth()
  const out = auth.signOut
  const words = ['a', 'b']
  return <Button onPress={() => { for (const out of words) { console.log(out) } out() }}>x</Button>
}
export function ServiceNameOfACatch() {
  const auth = useAuth()
  const out = auth.signOut
  return <Button onPress={() => { try { throw new Error('bad') } catch (out) { console.log((out as Error).message) } out() }}>x</Button>
}
export function ServiceNameOfABlock() {
  const auth = useAuth()
  const out = auth.signOut
  const words = ['a', 'b']
  return <Button onPress={() => { if (words.length > 1) { const out = top; out() } else { out() } out() }}>x</Button>
}
export function ServiceNameKept() {
  const auth = useAuth()
  const out = auth.signOut
  return <Button onPress={() => { const go = () => { out() }; go(); const row = { out: 'field' }; console.log(row.out) }}>x</Button>
}
export function ServiceTaken() {
  const { signOut } = useAuth()
  return <Button onPress={() => { const signOut = top; signOut() }}>x</Button>
}
export function ServiceNamedInHandler() {
  const auth = useAuth()
  return <Button onPress={() => { const out = auth.signOut; out() }}>x</Button>
}
export function ServiceValue() {
  const clip = useClipboard()
  const copied = clip.copied
  return <Button onPress={() => { console.log(copied() ? 'copied' : 'empty') }}>x</Button>
}
export function ServiceValueInHandler() {
  const clip = useClipboard()
  return <Button onPress={() => { const copied = clip.copied; console.log(copied() ? 'copied' : 'empty') }}>x</Button>
}
export function ServiceTakenInHandler() {
  const clip = useClipboard()
  const auth = useAuth()
  return <Button onPress={() => { const { copied } = clip; const { signOut } = auth; console.log(copied() ? 'copied' : 'empty'); signOut() }}>x</Button>
}
export function ServiceNamedBelow() {
  const auth = useAuth()
  function leave() { out() }
  const out = auth.signOut
  return <Button onPress={leave}>x</Button>
}
export function StoreNameOfALoop() {
  const cart = useCart()
  const { add } = cart.store
  const words = ['a', 'b']
  return <Button onPress={() => { for (const add of words) { console.log(add) } add() }}>x</Button>
}
export function StorePartAndMore() {
  const cart = useCart()
  return <Button onPress={() => { const total = cart.store.total, more = 3; console.log(total()); console.log(more) }}>x</Button>
}
export function StorePartByLet() {
  const cart = useCart()
  return <Button onPress={() => { let total = cart.store.total; console.log(total()) }}>x</Button>
}

export function ServiceNamedInABlock() {
  const clip = useClipboard()
  return <Button onPress={() => { const { copied } = clip; const words = ['a', 'b']; if (words.length > 1) { const first = copied; console.log(first() ? 'copied' : 'empty') } }}>x</Button>
}

export function AskedAgainInABranch() {
  const auth = useAuth<User>()
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() !== null) { auth.signOut(); if (auth.user() === null) { console.log('gone') } else { console.log('still in') } } }}>x</Button>
}
export function AskedAgainByAGuard() {
  const auth = useAuth<User>()
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() === null) return; console.log(auth.user().name); auth.signOut(); if (auth.user() === null) { console.log('gone'); return } console.log('still in') }}>x</Button>
}
export function AskedAgainAndThere() {
  const auth = useAuth<User>()
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() === null) return; console.log(auth.user().name); auth.signInSucceeded({ name: 'bob' }); if (auth.user() === null) return; console.log(auth.user().name) }}>x</Button>
}
export function AskedAgainAfterACondition() {
  const auth = useAuth<User>()
  const busy = signal(false)
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() === null) return; console.log(auth.user().name); auth.signInSucceeded({ name: 'bob' }); if (busy() || auth.user() === null) return; console.log(auth.user().name) }}>x</Button>
}
export function AskedAgainAtOnce() {
  const auth = useAuth<User>()
  const busy = signal(false)
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() === null) return; auth.signInSucceeded({ name: 'bob' }); if (busy() || auth.user() === null) return; console.log(auth.user().name); if (auth.user() !== null) { auth.signOut(); if (!busy() && auth.user() !== null) { console.log('still in') } else { console.log('gone') } } }}>x</Button>
}
export function AskedAgainInARound() {
  const auth = useAuth<User>()
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() !== null) { while (auth.user() !== null) { const now = auth.user(); if (now === null) break; console.log(now.name); auth.signOut() } console.log('done') } }}>x</Button>
}
export function AskedAgainInAValue() {
  const auth = useAuth<User>()
  function drop() { auth.signOut() }
  return <Button onPress={() => { auth.signInSucceeded({ name: 'ann' }); if (auth.user() !== null) { console.log(auth.user().name); drop(); console.log(auth.user() === null ? 'gone' : auth.user().name); console.log(auth.user()?.name ?? 'nobody') } }}>x</Button>
}
export function AskedAgainOfASignal() {
  const row = signal<User | null>(null)
  const clear = () => { row.set(null) }
  return <Button onPress={() => { row.set({ name: 'ann' }); if (row() !== null) { console.log(row()!.name); clear(); if (row() === null) { console.log('gone') } else { console.log('still there') } } }}>x</Button>
}
export function AskedAgainOfASignalByAGuard() {
  const row = signal<User | null>(null)
  const next = () => { row.set({ name: 'bob' }) }
  return <Button onPress={() => { row.set({ name: 'ann' }); if (row() === null) return; console.log(row()!.name); next(); if (row() === null) return; console.log(row()!.name) }}>x</Button>
}

export function ChoiceOfArrows(props: { isNew?: boolean }) {
  return <Button onPress={props.isNew === true ? () => console.log('new') : () => console.log('old')}>x</Button>
}
export function Choice() {
  const on = signal(false)
  const local = () => { console.log('local') }
  return <Button onPress={on() ? top : local}>x</Button>
}
export function Typed() {
  const text = signal('')
  const keep = (next: string) => { console.log(next) }
  return <Field value={text()} onChangeText={keep} />
}
`

describe('an event handler runs the function it names', () => {
  it('on the web', () => {
    const ran = pressOnWeb(SRC)

    expect(Object.keys(ran)).toEqual(componentNames(SRC))
    expect(Object.entries(ran).filter(([, what]) => what === '')).toEqual([['Missing', '']])
  })

  it.each(['swift', 'kotlin'] as const)('%s: only the handler chosen by state is named', (target) => {
    const { warnings } = transform(SRC, { target })

    expect(warnings).toEqual([expect.stringContaining('An event handler is chosen by an expression that reads `on()`')])
  })

  it.skipIf(!isSwiftcAvailable())('in Swift, as on the web', () => {
    expect(pressInSwift(SRC)).toEqual(pressOnWeb(SRC))
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin, as on the web', () => {
    expect(pressInKotlin(SRC)).toEqual(pressOnWeb(SRC))
  })
})
