import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_VALIDATE_OPTIONS } from '../../../../../scripts/native-first-party-plugins'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { kotlinAugmentation, swiftAugmentation } from '../stub-augmentation'
import { SWIFT_UI_STUBS } from '../swift-stubs'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'

/**
 * A press runs the function the source names, proven by PRESSING: every component below is rendered on the web, in Swift
 * and in Kotlin, its button is pressed (its field typed into), and what ran is compared.
 *
 * A closure that holds a function instead of calling it (`Button(onClick = { save })`) compiles on both targets and does
 * nothing, so neither the compilers nor a look at the output finds it.
 *
 * Honest limit: the views are the compile gate's stubs with a button that presses itself, not SwiftUI and Compose.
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
  const buy = (name: string) => { console.log('buy-' + name) }
  return { total, add, outside, say, pass, buy }
})
function three(): number { return 3 }
function say() { console.log('file') }
function runNow(fn: () => void) { fn() }
const jobs = [top, say]
function runAll(all: (() => void)[]) { for (const job of all) job() }
const save = () => { console.log('save') }
const close = () => { console.log('close') }
const arrows = [save, close]
const fileRows = [{ name: 'one', run: top }, { name: 'two', run: say }]
function place(name: string, i: number): string { return name + '-' + String(i) }
function shout(name: string): string { return name + '!' }
type Tell = (name: string) => string
type Picks = { pick: (name: string) => void }
const picks: Picks = { pick: () => { console.log('picked') } }
const steps: ((name: string) => void)[] = [() => { console.log('step') }, (name) => { console.log(name) }]
const fixed: (name: string) => string = () => 'fixed'
function maker(): (name: string) => string { return () => 'made' }
function told(tell: (name: string, at: number) => string): string { return tell('told', 1) }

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

export function ListChosenInside() {
  const on = signal(true)
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const all = [on() ? mine : yours, yours]
  return <Button onPress={() => { for (const job of all) job(); all.forEach((job) => { job() }) }}>x</Button>
}
export function ListWithGaps() {
  const on = signal(false)
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const all = [on() ? mine : null, yours]
  return <Button onPress={() => { for (const job of all) job?.(); for (const job of all) { if (job) job() } }}>x</Button>
}
export function ListInASignal() {
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const all = signal([mine, yours])
  return <Button onPress={() => { for (const job of all()) job(); all.set([yours]); for (const job of all()) job() }}>x</Button>
}
export function ListInATypedSignal() {
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const all = signal<(() => void)[]>([mine, yours])
  return <Button onPress={() => { all().forEach((job) => { job() }); all.set([...all(), () => { console.log('third') }]); for (const job of all()) job() }}>x</Button>
}
export function FunctionInASignal() {
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const next = signal<() => void>(mine)
  return <Button onPress={() => { next()(); next.set(yours); next()() }}>x</Button>
}
export function LocalInASignal() {
  const mine = () => { console.log('mine') }
  const yours = (): void => console.log('yours')
  const next = signal(mine)
  return <Button onPress={() => { next()(); next.set(yours); next()() }}>x</Button>
}
export function ArrowInASignal() {
  const next = signal(() => { console.log('first') })
  return <Button onPress={() => { next()(); next.set(top); next()() }}>x</Button>
}
export function ChoiceInASignal(props: { isNew?: boolean }) {
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const next = signal<() => void>(props.isNew === true ? mine : yours)
  const other = signal(props.isNew === true ? mine : yours)
  return <Button onPress={() => { next()(); next.set(mine); next()(); other()() }}>x</Button>
}
export function ResultInASignal() {
  const half = signal(0.5)
  const label = (n: number) => 'n' + String(n)
  const sum = (n: number) => { let all = 0; all += n * half(); return all }
  const next = signal(label)
  const count = signal(sum)
  const twice = signal((n: number) => 'twice-' + String(n) + String(n))
  return <Button onPress={() => { console.log(next()(1)); next.set((n) => 'm' + String(n)); console.log(next()(2)); console.log(String(count()(3))); console.log(twice()(4)) }}>x</Button>
}
export function ResultInAListAndAField() {
  const label = (n: number) => 'n' + String(n)
  const again = (n: number) => label(n) + '!'
  const all = signal([label, again])
  const row = { run: label }
  return <Button onPress={() => { for (const give of all()) console.log(give(1)); console.log(row.run(2)) }}>x</Button>
}
export function ListOfFileArrows() { return <Button onPress={() => { for (const job of arrows) job() }}>x</Button> }
export function RowsOfTheFile() { return <Button onPress={() => { for (const row of fileRows) { console.log(row.name); row.run() } }}>x</Button> }
export function RowsOfFunctions() {
  const mine = () => { console.log('mine') }
  const yours = () => { console.log('yours') }
  const rows = [{ name: 'one', run: mine }, { name: 'two', run: yours }]
  return <Button onPress={() => { rows.forEach((row) => { row.run() }); for (const row of rows) { console.log(row.name); row.run() } }}>x</Button>
}
export function EachToAStore() {
  const cart = useCart()
  const names = ['a', 'b']
  return <Button onPress={() => { names.forEach(cart.store.buy) }}>x</Button>
}
export function EachToAService() {
  const auth = useAuth<User>()
  const users: User[] = [{ name: 'ann' }, { name: 'bob' }]
  return <Button onPress={() => { users.forEach(auth.signInSucceeded); console.log(auth.user()?.name ?? 'nobody') }}>x</Button>
}
export function EachWithItsPlace() {
  const names = ['a', 'b']
  return <Button onPress={() => { console.log(names.map(place).join('+')); console.log(names.map(shout).join('+')) }}>x</Button>
}
export function EachWithoutAParameter() {
  const names = ['a', 'b']
  const mine = () => { console.log('mine') }
  return <Button onPress={() => { names.forEach(mine); names.forEach(top) }}>x</Button>
}
export function LeavesOutTheElement() {
  const names = ['a', 'b']
  return <Button onPress={() => {
    console.log(names.map(() => 'x').join('+'))
    console.log(names.map(() => { const y = 'y'; return y }).join('+'))
    names.forEach(() => { console.log('each') })
    console.log(names.filter(() => true).join('+'))
    console.log(names.some(() => true) ? 'some' : 'none')
    console.log(names.every(() => false) ? 'all' : 'not-all')
    console.log(names.find(() => true) ?? 'nothing')
    console.log(String(names.findIndex(() => true)))
    console.log(names.flatMap(() => ['p', 'q']).join('+'))
  }}>x</Button>
}
export function LeavesOutOneOfTwo() {
  const names = ['a', 'b']
  return <Button onPress={() => {
    console.log(names.reduce((all) => all + '!', 'n'))
    console.log(names.reduce(() => 'same', 'n'))
    console.log([...names].sort(() => 0).join('+'))
  }}>x</Button>
}
export function LeavesOutThePlace() {
  const names = ['a', 'b']
  return <Button onPress={() => {
    console.log(Array.from({ length: 3 }, () => 'x').join('+'))
    console.log(Array.from(names, () => 'y').join('+'))
  }}>x</Button>
}
export function LeavesOutGiven() { return <Button onPress={() => { console.log(told(() => 'nothing')); console.log(told((name) => name)) }}>x</Button> }
export function LeavesOutTyped() {
  const first: (name: string) => string = () => 'first'
  return <Button onPress={() => {
    const second: (name: string) => string = () => 'second'
    let third: (name: string) => string = (name) => name
    console.log(first('a') + second('b') + third('c'))
    third = () => 'third'
    console.log(third('c'))
  }}>x</Button>
}
export function LeavesOutByName() {
  const loud: Tell = (name) => name + '!'
  const none: Tell = () => 'none'
  const press: (event: string) => void = () => { console.log(loud('a') + none('b')) }
  return <Button onPress={press}>x</Button>
}
export function LeavesOutTheTypes() {
  return <Button onPress={() => { console.log(told((name) => { if (name === 'told') return 'early'; return name })) }}>x</Button>
}
export function LeavesOutTheFirst() {
  const second = (_: string, name: string) => name
  return <Button onPress={() => console.log(second('a', 'b'))}>x</Button>
}
export function LeavesOutChosen(props: { isNew?: boolean }) {
  const pick: (name: string) => string = props.isNew === true ? () => 'new' : () => 'old'
  return <Button onPress={() => console.log(pick('a'))}>x</Button>
}
export function LeavesOutOfTheFile() { return <Button onPress={() => { console.log(fixed('a')); console.log(maker()('b')) }}>x</Button> }
export function LeavesOutInAField() { return <Button onPress={() => { picks.pick('a'); for (const step of steps) step('b') }}>x</Button> }
function MoveButton(props: { onMove: (from: string, to: string) => void; label: (name: string) => string }) {
  return <Button onPress={() => { props.onMove('a', 'b'); console.log(props.label('c')) }}>x</Button>
}
export function LeavesOutOfAProp() { return <MoveButton onMove={() => { console.log('moved') }} label={() => 'label'} /> }
export function LeavesOutOneOfAProp() { return <MoveButton onMove={(from) => { console.log(from) }} label={(name) => name} /> }
`

const NAMES = [...SRC.matchAll(/^export function (\w+)\(/gm)].map((m) => m[1]!)

/** What each component's press ran: the lines printed between its heading and the next one. */
function runs(output: string): Record<string, string> {
  const sections = output.split(/^== /m).slice(1)

  return Object.fromEntries(sections.map((s) => [s.slice(0, s.indexOf('\n')).trim(), s.slice(s.indexOf('\n') + 1).trim().split(/\s+/).join(',')]))
}

/** The component as JavaScript, its button pressed as soon as it renders. */
function web(): Record<string, string> {
  const js = ts.transpileModule(SRC, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
  }).outputText
  const lines: string[] = []
  const say = (line: string): void => void lines.push(line)
  const h = (type: unknown, props: Record<string, ((value?: string) => void) | undefined> | null): void => {
    if (type === 'Button') props?.onPress?.()
    else if (type === 'Field') props?.onChangeText?.('typed')
    else (type as (p: object) => void)(props ?? {})
  }
  const auth = (): object => {
    let user: unknown = null

    return {
      user: () => user,
      signInSucceeded: (next: unknown) => void (user = next),
      signOut: () => {
        say('signOut')
        user = null
      },
    }
  }
  const modules: Record<string, object> = {
    '@pyreon/reactivity': { computed: (read: () => unknown) => read, signal: (value: unknown) => Object.assign(() => value, { set: (next: unknown) => void (value = next) }) },
    '@pyreon/hooks': { useAuth: auth, useClipboard: () => ({ copied: () => false }) },
    '@pyreon/store': {
      defineStore: (_: string, setup: () => object) => {
        const store = setup()

        return () => ({ store })
      },
    },
    '@pyreon/primitives': { Button: 'Button', Field: 'Field' },
  }
  const components: Record<string, (props: object) => void> = {}
  new Function('exports', 'require', 'h', 'console', js)(components, (name: string) => modules[name], h, { log: say })
  for (const name of NAMES) {
    say(`== ${name}`)
    components[name]!({})
  }

  return runs(`${lines.join('\n')}\n`)
}

/** `text` with each piece of the stubs that does nothing replaced by one that acts; throws when a stub has changed. */
function acting(text: string, changes: readonly (readonly [from: string, to: string])[]): string {
  return changes.reduce((out, [from, to]) => {
    if (out.split(from).length !== 2) throw new Error(`[Pyreon] the stubs no longer hold exactly one:\n${from}`)

    return out.replace(from, () => to)
  }, text)
}

function build(tool: string, args: string[], cwd: string): void {
  try {
    execFileSync(tool, args, { cwd, stdio: 'pipe' })
  } catch (e) {
    throw new Error(`the output does not compile:\n${String((e as { stderr?: unknown }).stderr ?? e)}`, { cause: e })
  }
}

function inTempDir<T>(run: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-handlers-'))
  try {
    return run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const SWIFT_ACTS = [
  // A builder's part keeps the views it was built from, so a component inside a body is rendered too.
  ['public struct AnyStubView: View { public init() {}; public typealias Body = Never }', 'public struct AnyStubView: View { let show: () -> Void; public init() { show = {} }; init(_ show: @escaping () -> Void) { self.show = show }; public typealias Body = Never }'],
  ['buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView() }', 'buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView { render(e) } }'],
  ['buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView() }', 'buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView { for part in parts { part.show() } } }'],
  ['  public init(_ title: String, action: @escaping () -> Void) {}\n}\npublic struct Toggle', '  public init(_ title: String, action: @escaping () -> Void) { action() }\n}\npublic struct Toggle'],
  ['public struct TextField: View {\n  public init(_ title: String, text: Binding<String>) {}', 'public struct TextField: View {\n  public init(_ title: String, text: Binding<String>) { text.wrappedValue = "typed" }'],
  ['  public init(wrappedValue: Value) {}\n', '  private let box: StubBox<Value>\n  public init(wrappedValue: Value) { box = StubBox(wrappedValue) }\n'],
  ['  public init(initialValue value: Value) {}\n  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }\n  public var projectedValue: Binding<Value> { fatalError() }\n}', '  public init(initialValue value: Value) { box = StubBox(value) }\n  public var wrappedValue: Value { get { box.value } nonmutating set { box.value = newValue } }\n  public var projectedValue: Binding<Value> { Binding(get: { box.value }, set: { box.value = $0 }) }\n}\nfinal class StubBox<Value> { var value: Value; init(_ value: Value) { self.value = value } }'],
  ['  public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) {}\n  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }', '  private let read: () -> Value\n  private let write: (Value) -> Void\n  public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) { read = get; write = set }\n  public var wrappedValue: Value { get { read() } nonmutating set { write(newValue) } }'],
  ['public func signOut() {}', 'public func signOut() { print("signOut"); user = nil }'],
  ['public func signInSucceeded(_ user: User) {}', 'public func signInSucceeded(_ user: User) { self.user = user }'],
] as const

function swift(code: string): Record<string, string> {
  return inTempDir((dir) => {
    writeFileSync(join(dir, 'Stubs.swift'), acting(SWIFT_UI_STUBS, SWIFT_ACTS) + swiftAugmentation(FIRST_PARTY_VALIDATE_OPTIONS, code))
    writeFileSync(join(dir, 'App.swift'), `import Foundation\nimport Observation\n${code.replace(/^import (?:SwiftUI|PyreonRuntime|PyreonRouter)\s*$/gm, '')}`)
    // A view's body is a view: rendered until one has no body of its own.
    const render = 'func render<V: View>(_ view: V) { if let parts = view as? AnyStubView { parts.show() } else if V.Body.self != Never.self { render(view.body) } }'
    writeFileSync(join(dir, 'Render.swift'), `${render}\n`)
    writeFileSync(join(dir, 'main.swift'), `${NAMES.map((name) => `print("== ${name}"); render(${name}())`).join('\n')}\n`)
    const target = process.platform === 'darwin' ? ['-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`] : []
    build('swiftc', [...target, '-module-cache-path', join(dir, 'ModuleCache'), '-o', 'run', 'Stubs.swift', 'App.swift', 'Render.swift', 'main.swift'], dir)

    return runs(execFileSync(join(dir, 'run'), { encoding: 'utf8' }))
  })
}

const KOTLIN_ACTS = [
  ['  colors: ButtonColorsStub = ButtonColorsStub(),\n  content: @Composable () -> Unit,\n) {\n  content()\n}', '  colors: ButtonColorsStub = ButtonColorsStub(),\n  content: @Composable () -> Unit,\n) {\n  onClick()\n  content()\n}'],
  ['  // Type-check-only stub. Real Compose Material renders an outlined\n', '  onValueChange("typed")\n'],
  ['fun signOut() {}', 'fun signOut() { println("signOut"); user.value = null }'],
  ['fun signInSucceeded(user: User) {}', 'fun signInSucceeded(user: User) { this.user.value = user }'],
] as const

function kotlin(code: string): Record<string, string> {
  return inTempDir((dir) => {
    writeFileSync(join(dir, 'Stubs.kt'), acting(KOTLIN_COMPOSE_STUBS, KOTLIN_ACTS) + kotlinAugmentation(FIRST_PARTY_VALIDATE_OPTIONS, code))
    writeFileSync(join(dir, 'App.kt'), code)
    writeFileSync(join(dir, 'Main.kt'), `fun main() {\n${NAMES.map((name) => `  println("== ${name}"); ${name}()`).join('\n')}\n}\n`)
    build('kotlinc', ['-nowarn', 'Stubs.kt', 'App.kt', 'Main.kt', '-include-runtime', '-d', 'run.jar'], dir)

    return runs(execFileSync(jvmPath()!, ['-cp', 'run.jar', 'MainKt'], { cwd: dir, encoding: 'utf8' }))
  })
}

describe('an event handler runs the function it names', () => {
  it('on the web', () => {
    const ran = web()

    expect(Object.keys(ran)).toEqual(NAMES)
    expect(Object.entries(ran).filter(([, what]) => what === '')).toEqual([['Missing', '']])
  })

  it.each(['swift', 'kotlin'] as const)('%s: only the handler chosen by state is named', (target) => {
    const { warnings } = transform(SRC, { target })

    expect(warnings).toEqual([expect.stringContaining('An event handler is chosen by an expression that reads `on()`')])
  })

  it.skipIf(!isSwiftcAvailable())('in Swift, as on the web', () => {
    expect(swift(transform(SRC, { target: 'swift' }).code!)).toEqual(web())
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin, as on the web', () => {
    expect(kotlin(transform(SRC, { target: 'kotlin' }).code!)).toEqual(web())
  })
})
