import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_VALIDATE_OPTIONS } from '../../../../../scripts/native-first-party-plugins'
import { MAIN_DISPATCHER_STUB } from '../../../runtime-kotlin/scripts/main-dispatcher-stub'
import { KOTLIN_COMPOSE_STUBS } from '../kotlin-stubs'
import { kotlinAugmentation, swiftAugmentation } from '../stub-augmentation'
import { SWIFT_UI_STUBS } from '../swift-stubs'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'

/**
 * `await`, `catch`, `finally` and promises do on iOS and Android what they do on the web, proven by RUNNING them: the
 * button of every component below is pressed in Node, in Swift and in Kotlin, and the lines each press logs are compared
 * in their order. The promises are the shipped ones of both runtimes (`PyreonPromise`).
 *
 * Honest limits: the views are the compile gate's stubs with a button that presses itself, the main thread of Android is
 * a queue, and two promises that settle in the same turn may answer in another order than in a browser: where two
 * functions of a component wait side by side, one of them waits for a timer.
 */

const SRC = `
import { onMount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useBiometrics, usePayments } from '@pyreon/hooks'
import { defineStore } from '@pyreon/store'
import { Button, Text } from '@pyreon/primitives'

type Row = { id: number; name: string }
type Send = (id: number) => Promise<string>
type Actions = { go: (id: number) => void; label: string }
type Note = { id: number; text?: string }
type Gate = { label: string; authenticate: (why: string) => boolean }

const draft = signal('text')
const seen = signal('')
async function tick(): Promise<void> {}
async function one(): Promise<number> { await tick(); return 1 }
async function send(id: number): Promise<string> {
  console.log(\`send\${id}\`)
  await tick()
  if (id > 1) throw new Error(\`refused\${id}\`)
  return \`sent\${id}\`
}
async function row(id: number): Promise<Row> { await tick(); return { id, name: \`row\${id}\` } }
async function find(id: number): Promise<Row | undefined> { await tick(); if (id === 1) return { id, name: 'found' }; return undefined }
async function is(ok: boolean): Promise<boolean> { console.log('is'); await tick(); return ok }
async function refuse(): Promise<void> { throw new Error('atonce') }
async function maybe(id: number): Promise<string | undefined> { await tick(); if (id === 1) return 'one' }
function atonce(id: number): string | undefined { if (id === 1) return 'one' }
function close(isWell: boolean) { if (!isWell) throw new Error('closing') }
async function untyped(n: number) { await tick(); return n * 2 }
const plus = async (n: number): Promise<number> => (await one()) + n
const save = async () => { console.log('save'); await tick(); console.log('saved') }
function passed(id: number): Promise<string> { return send(id) }
async function again(id: number): Promise<string> { return send(id) }
function later(ms: number): Promise<void> { return new Promise((done) => setTimeout(done, ms)) }
function asked(ok: boolean): Promise<number> {
  return new Promise<number>((resolve, reject) => { if (ok) resolve(7); else reject(new Error('asked')) })
}
const sends: Send[] = [send, async (id) => { await tick(); return \`arrow\${id}\` }]

const useCart = defineStore('cart', () => {
  const last = signal('none')
  const buy = async (id: number): Promise<boolean> => { console.log('buy'); const answer = await send(id); last.set(answer); return true }
  const both = async () => { const ok = await buy(1); console.log(ok ? last() : 'no'); await tick(); console.log('both') }
  return { last, buy, both }
})

export function WaitsForAFunctionOfTheFile() {
  const log = signal('')
  const first = async () => { await tick(); log.set(log() + '1') }
  const run = async () => { await first(); log.set(log() + '2'); console.log(log()) }
  return <Button onPress={run}>x</Button>
}
export function WaitsForAValue() {
  return <Button onPress={async () => { const n = await plus(2); console.log(n); console.log(await untyped(n)) }}>x</Button>
}
export function WaitsForAnObject() {
  return <Button onPress={async () => { const r = await row(3); console.log(r.name); console.log((await row(4)).name) }}>x</Button>
}
export function WaitsForWhatMayBeMissing() {
  return <Button onPress={async () => { const a = await find(1); console.log(a?.name ?? 'missing'); const b = await find(2); console.log(b?.name ?? 'missing') }}>x</Button>
}
export function WaitsInAnArgument() {
  return <Button onPress={async () => { console.log((await one()) + (await plus(1))); console.log(\`n\${await one()}\`) }}>x</Button>
}
export function CatchesWithTheError() {
  const run = async () => { try { console.log(await send(2)); console.log('never') } catch (e) { console.log((e as Error).message) } finally { console.log('finally') } console.log('after') }
  return <Button onPress={run}>x</Button>
}
export function CatchesWithoutTheError() {
  const run = async () => { try { await send(2); console.log('never') } catch { console.log('caught') } }
  return <Button onPress={run}>x</Button>
}
export function CatchesWhatIsThrownAtOnce() {
  const run = async () => { try { await refuse() } catch (e) { console.log((e as Error).message) } console.log('after') }
  return <Button onPress={() => { run(); console.log('pressed') }}>x</Button>
}
export function CatchesWithoutAnyAwait() {
  const run = async () => { try { if (draft() === 'text') throw new Error('own'); console.log('never') } catch (e) { console.log((e as Error).message) } }
  const plain = () => { try { throw new Error('plain') } catch (e) { console.log((e as Error).message) } }
  return <Button onPress={() => { run(); plain() }}>x</Button>
}
function Sender(props: { send: () => Promise<string>; onDone?: (text: string) => void }) {
  const run = async () => { try { const answer = await props.send(); console.log(answer); props.onDone?.(answer) } catch { console.log('failed') } }
  return <Button onPress={run}>x</Button>
}
export function CatchesAroundAProp() { return <Sender send={() => send(1)} onDone={(text) => console.log(\`done-\${text}\`)} /> }
export function CatchesAroundAPropThatFails() { return <Sender send={async () => { await send(2); return 'never' }} /> }
export function CatchesAroundAnAsyncFunctionInAProp() {
  const own = async () => { await tick(); return 'own' }
  return <Sender send={own} />
}
export function CatchesAroundAStore() {
  const cart = useCart()
  const run = async () => { try { await cart.store.buy(2); console.log('never') } catch (e) { console.log((e as Error).message) } }
  return <Button onPress={run}>x</Button>
}
export function CatchesAroundAService() {
  const bio = useBiometrics()
  const run = async () => { try { const ok = await bio.authenticate('Unlock'); console.log(ok ? 'open' : 'locked') } catch { console.log('caught') } finally { console.log('finally') } }
  return <Button onPress={run}>x</Button>
}
export function GivesWhatAServiceAnswers() {
  const bio = useBiometrics()
  const ask = async () => bio.authenticate('Unlock')
  const plain = () => bio.authenticate('Unlock')
  async function stated() { console.log('stated'); return bio.authenticate('Unlock') }
  return <Button onPress={async () => { console.log((await ask()) ? 'open' : 'locked'); console.log((await plain()) ? 'open' : 'locked'); console.log((await stated()) ? 'open' : 'locked') }}>x</Button>
}
export function KeepsTheAnswerOfAService() {
  const bio = useBiometrics()
  const run = async () => { const answer = bio.authenticate('Unlock'); console.log('asked'); console.log((await answer) ? 'open' : 'locked') }
  return <Button onPress={run}>x</Button>
}
export function HandsOnTheAnswerOfAService() {
  const bio = useBiometrics()
  const show = async (answer: Promise<boolean>) => { console.log((await answer) ? 'open' : 'locked') }
  return <Button onPress={() => { show(bio.authenticate('Unlock')); console.log('pressed') }}>x</Button>
}
export function AsksAServiceAndGoesOn() {
  const bio = useBiometrics()
  const run = async () => { bio.authenticate('Unlock'); console.log('asked'); await tick(); console.log('on') }
  return <Button onPress={() => { bio.authenticate('Unlock'); run(); console.log('pressed') }}>x</Button>
}
export function OnlyAsksAService() {
  const bio = useBiometrics()
  return <Button onPress={() => bio.authenticate('Unlock')}>x</Button>
}
export function WaitsForTheServiceThatIsChosen() {
  const bio = useBiometrics()
  const ask = async (isNeeded: boolean) => { const ok = await (isNeeded ? bio.authenticate('Unlock') : bio.authenticate('Again')); console.log(ok ? 'open' : 'locked') }
  return <Button onPress={() => { ask(true); ask(false) }}>x</Button>
}
export function ReadsAnotherObjectOfThatName() {
  const bio = useBiometrics()
  const ask = (bio: Gate) => { console.log(bio.authenticate('Unlock') ? bio.label : 'closed') }
  return <Button onPress={async () => { ask({ label: 'own', authenticate: (why) => why === 'Unlock' }); console.log((await bio.authenticate('Unlock')) ? 'open' : 'locked') }}>x</Button>
}
export function LeavesATryWithAPromise() {
  const bio = useBiometrics()
  const run = async () => { try { return send(2) } catch { console.log('never') } finally { console.log('finally') } }
  const ask = async () => { try { return bio.authenticate('Unlock') } catch { console.log('never') } }
  return <Button onPress={() => { run(); ask(); console.log('after') }}>x</Button>
}
export function GivesAnAnswerFromATry() {
  const bio = useBiometrics()
  const inner = async (): Promise<string> => { try { return await send(2) } catch { console.log('inner'); return 'instead' } finally { console.log('finally') } }
  const ask = async (): Promise<boolean> => { try { return await bio.authenticate('Unlock') } finally { console.log('asked') } }
  return <Button onPress={async () => { console.log(await inner()); console.log((await ask()) ? 'open' : 'locked') }}>x</Button>
}
export function GivesAPromiseOfABlock() {
  const inner = async (id: number): Promise<string> => { if (id > 0) { const text = send(id); console.log('asked'); return text } return 'none' }
  return <Button onPress={async () => { console.log(await inner(0)); console.log(await inner(1)) }}>x</Button>
}
export function StartsOnOneSide() {
  const isOn = signal(true)
  const bio = useBiometrics()
  const run = async () => { isOn() && bio.authenticate('Unlock'); isOn() && send(1); isOn() || send(1); isOn() ? console.log('on') : send(1); console.log('goes-on') }
  return <Button onPress={() => { run(); console.log('pressed') }}>x</Button>
}
export function PressStartsOnOneSide() {
  const isOn = signal(true)
  return <Button onPress={() => isOn() && send(2)}>x</Button>
}
export function WaitsForOneSide() {
  const isOn = signal(true)
  const known = signal<boolean | undefined>(undefined)
  const bio = useBiometrics()
  const run = async () => {
    console.log((await (isOn() && is(true))) ? 'yes' : 'no')
    console.log((await (isOn() && is(true))) ? 'yes' : 'no')
    await (isOn() || send(1))
    isOn.set(true)
    console.log((await (isOn() && bio.authenticate('Unlock'))) ? 'yes' : 'no')
    console.log((await (known() ?? bio.authenticate('Unlock'))) ? 'yes' : 'no')
    console.log((await (known() ?? is(true))) ? 'yes' : 'no')
    console.log(await (isOn() ? send(1) : 'none'))
    console.log(await (known() === undefined ? 'none' : isOn() ? send(1) : 'off'))
  }
  return <Button onPress={() => { run(); isOn.set(false); console.log('pressed') }}>x</Button>
}
export function WaitsWhereAValueIsMissing() {
  const kept = signal<Row | undefined>(undefined)
  const run = async () => {
    await tick()
    const k = kept()
    const r = k === undefined ? await row(1) : k
    console.log(r.name)
    const t = atonce(2)
    console.log(t !== undefined ? t : await send(1))
    console.log(k ? k.name : await send(1))
    const u = atonce(1)
    console.log(u === undefined ? await send(2) : u)
    console.log(\`<\${k === undefined ? await send(1) : k.name}>\`)
    console.log(\`<\${[1, 2].map((n) => { switch (n) { case 1: return 'one'; default: return 'more' } }).join()}>\`)
    const id = 2
    console.log(atonce(id) === undefined ? await send(1) : atonce(id))
    console.log(k ? (await row(k.id)).name : 'none')
    kept.set({ id: 1, name: 'kept' })
    const now = kept()
    console.log(now === undefined ? 'none' : await send(now.id))
    console.log((now ? await find(now.id) : now)?.name ?? 'none')
  }
  return <Button onPress={run}>x</Button>
}
export function GivesOneSide() {
  const isOn = signal(true)
  const bio = useBiometrics()
  const ask = async () => (isOn() ? bio.authenticate('Unlock') : true)
  const check = async () => { return isOn() && is(true) }
  const get = async (id: number): Promise<string> => { if (id > 0) return isOn() ? send(id) : 'off'; return 'none' }
  return <Button onPress={async () => { console.log((await ask()) ? 'open' : 'locked'); console.log((await check()) ? 'yes' : 'no'); console.log(await get(0)); console.log(await get(1)) }}>x</Button>
}
export function AddsWhatItWaitedFor() {
  const run = async () => {
    let sum = 1
    let text = 'a'
    const add = async () => { sum += await asked(true) }
    const say = async (id: number) => { text += await send(id) }
    await Promise.all([add(), add()])
    await Promise.all([say(1), say(1)])
    console.log(\`\${sum}:\${text}\`)
  }
  return <Button onPress={run}>x</Button>
}
export function ThrowsAgain() {
  const inner = async () => { try { await send(2) } catch (e) { console.log('inner'); throw e } finally { console.log('innerFinally') } }
  const run = async () => { try { await inner() } catch (e) { console.log((e as Error).message) } }
  return <Button onPress={run}>x</Button>
}
export function WaitsInACatch() {
  const run = async () => { try { await send(2) } catch { console.log(await send(1)); console.log('caught') } finally { console.log('finally') } console.log('after') }
  return <Button onPress={run}>x</Button>
}
export function FailsInACatch() {
  const run = async () => { try { try { await send(2) } catch { await send(3) } finally { console.log('finally') } } catch (e) { console.log((e as Error).message) } }
  return <Button onPress={run}>x</Button>
}
export function WaitsInAFinally() {
  const run = async () => { try { await send(2) } catch (e) { console.log((e as Error).message) } finally { console.log(await send(1)) } console.log('after') }
  return <Button onPress={run}>x</Button>
}
export function FinallyAfterAReturn() {
  const get = async (): Promise<string> => { try { return await send(1) } finally { console.log('finally') } }
  const early = async () => { try { if (draft() === 'text') return; await send(1) } finally { console.log('early') } console.log('never') }
  return <Button onPress={async () => { console.log(await get()); await early(); console.log('after') }}>x</Button>
}
export function WaitingFinallyAfterAReturn() {
  const get = async (): Promise<string> => { try { return await send(1) } finally { await tick(); console.log('finally') } }
  return <Button onPress={async () => { console.log(await get()) }}>x</Button>
}
export function FailsInAFinally() {
  const inner = async () => { try { console.log('in'); await tick() } catch { console.log('never') } finally { close(false) } }
  const early = async (): Promise<string> => { try { return draft() } finally { close(true); console.log('closed') } }
  const run = async () => { try { await inner() } catch (e) { console.log((e as Error).message) } console.log(await early()) }
  return <Button onPress={run}>x</Button>
}
export function EndsWithoutAReturn() {
  return <Button onPress={async () => { console.log((await maybe(1)) ?? 'none'); console.log((await maybe(2)) ?? 'none'); console.log(atonce(2) ?? 'none') }}>x</Button>
}
export function StartsWhereItStands() {
  return <Button onPress={() => { void (async () => { console.log('in'); await tick(); console.log('later') })(); void (async () => { await later(5); console.log('last') })(); console.log('pressed') }}>x</Button>
}
export function WaitsInALoop() {
  const run = async () => { for (const id of [1, 0]) console.log(await send(id)); let left = 2; while (left > 0) { await tick(); left--; console.log(left) } for (let i = 0; i < 2; i++) { await tick(); console.log(\`i\${i}\`) } }
  return <Button onPress={run}>x</Button>
}
export function LeavesALoop() {
  const run = async () => {
    for (const id of [0, 1, 2, 3]) { if (id === 0) continue; try { console.log(await send(id)) } catch { console.log('stop'); break } }
    for (const id of [5, 6, 7]) { console.log(id); if (id === 6) { await tick(); continue } if (id === 7) return; console.log('round') }
  }
  return <Button onPress={run}>x</Button>
}
export function LeavesATryInALoop() {
  const own = signal('own')
  const run = async () => {
    for (const id of [0, 1, 2]) { try { if (id === 0) continue; console.log(own()); console.log(await send(id)); if (id === 1) break } finally { console.log(\`closed\${id}\`) } }
    for (const id of [0, 1]) { try { if (id === 0) break; await tick() } finally { console.log(\`end\${id}\`) } }
    console.log('after')
  }
  return <Button onPress={() => { run(); own.set('changed') }}>x</Button>
}
export function ReturnsAfterItWaited() {
  const run = async (isOld: boolean) => { if (isOld) { await tick(); console.log('old'); return } console.log('new') }
  const either = async (isOld: boolean) => { if (isOld) { console.log('now'); await tick(); return } else { await tick(); return } }
  return <Button onPress={async () => { await run(true); await run(false); await either(true); console.log('after') }}>x</Button>
}
export function CatchesInEachRound() {
  const run = async () => { let failed = 0; for (const id of [1, 2, 3]) { try { await send(id) } catch { failed++ } } console.log(failed) }
  return <Button onPress={run}>x</Button>
}
export function RunsAtTheCall() {
  const submit = async () => { console.log('now'); const answer = await send(1); console.log(answer); console.log(draft()) }
  return <Button onPress={() => { submit(); draft.set('changed'); console.log('pressed'); draft.set('text') }}>x</Button>
}
export function ReadsAtTheCall() {
  const own = signal('own')
  const echo = async (text: string): Promise<string> => { await tick(); return text }
  const submit = async () => { console.log(await echo(own().trim())) }
  return <Button onPress={() => { submit(); own.set('changed') }}>x</Button>
}
export function ReadsAtTheCallInABranch() {
  const own = signal('own')
  const submit = async () => { if (own() === 'own') { console.log(own()); await tick(); console.log(own()) } else { console.log('never') } console.log('end') }
  const guarded = async () => { if (own() !== 'own') return; await later(5); console.log('guarded') }
  return <Button onPress={() => { submit(); guarded(); own.set('changed') }}>x</Button>
}
export function ReadsAtTheCallInATry() {
  const own = signal('own')
  const submit = async () => { try { console.log(own()); await send(2) } catch (e) { console.log(own()) } }
  return <Button onPress={() => { submit(); own.set('changed') }}>x</Button>
}
export function ReadsAtTheCallInALoop() {
  const own = signal('own')
  const submit = async () => { for (const id of [0, 1]) { console.log(\`\${own()}\${id}\`); await tick() } }
  return <Button onPress={() => { submit(); own.set('changed') }}>x</Button>
}
export function ReadsWhatStandsBeforeTheAwait() {
  const limit = signal(1)
  const submit = async () => { console.log([1, 2, 3].filter((id) => id > limit()).length + (await plus(1))) }
  return <Button onPress={() => { submit(); limit.set(5) }}>x</Button>
}
export function CallsOneSideBeforeTheAwait() {
  const said = (text: string): string => { console.log(\`said\${text}\`); return text }
  const submit = async (isNew: boolean) => { console.log((isNew ? said('new') : said('old')) + (await send(1))) }
  return <Button onPress={() => { submit(true); console.log('pressed') }}>x</Button>
}
export function ReadsAVariableAroundIt() {
  const begin = () => { let n = 1; const go = async () => { console.log(await plus(n)); console.log(n) }; go(); n = 5 }
  return <Button onPress={begin}>x</Button>
}
export function ReadsWhatItsOwnClosureChanges() {
  const run = async () => { let n = 1; const up = () => { n = n + 10 }; const asked = plus(n); up(); console.log(await asked); console.log(n) }
  return <Button onPress={run}>x</Button>
}
export function SetsAtTheCall() {
  const isSending = signal(false)
  const submit = async () => { if (isSending()) return; isSending.set(true); try { console.log(await send(1)) } finally { isSending.set(false); console.log('free') } }
  return <Button onPress={() => { submit(); submit() }}>x</Button>
}
export function StoredPromise() {
  return <Button onPress={async () => { const p = send(1); console.log('asked'); console.log(await p); console.log(await p) }}>x</Button>
}
export function ReturnedPromise() {
  return <Button onPress={async () => { console.log(await passed(1)); try { await again(2) } catch (e) { console.log((e as Error).message) } }}>x</Button>
}
export function NobodyWaits() {
  return <Button onPress={() => { save(); void save(); console.log('pressed') }}>x</Button>
}
export function NobodyHearsTheError() {
  const lost = async () => { await tick(); throw new Error('lost') }
  return <Button onPress={async () => { lost(); console.log('pressed'); await later(20); console.log('goes-on') }}>x</Button>
}
export function NobodyHearsAnErrorAtOnce() {
  return <Button onPress={async () => { refuse(); console.log('pressed'); await later(20); console.log('goes-on') }}>x</Button>
}
export function Then() {
  return <Button onPress={() => { send(1).then((text) => console.log(text), (e) => console.log(e.message)); console.log('pressed') }}>x</Button>
}
export function ThenFailed() {
  return <Button onPress={() => { send(2).then(() => console.log('never'), (e) => console.log(e.message)) }}>x</Button>
}
export function ThenCatchFinally() {
  return <Button onPress={() => { plus(1).then((n) => n * 2).then((n) => { console.log(n) }).finally(() => console.log('finally')) }}>x</Button>
}
export function ThenAnEmptyText() {
  return <Button onPress={() => { send(1).then(() => '').then((text) => console.log(\`empty\${text.length}\`)) }}>x</Button>
}
export function CatchThen() {
  return <Button onPress={() => { send(2).catch((e: Error) => { console.log(e.message); return 'instead' }).then((text) => console.log(text)) }}>x</Button>
}
export function AwaitWithACatch() {
  return <Button onPress={async () => { const text = await send(2).catch(() => 'instead'); console.log(text); await send(3).catch(() => {}); console.log('after') }}>x</Button>
}
export function ThenOfAStore() {
  const cart = useCart()
  return <Button onPress={() => { cart.store.buy(1).then((ok) => { console.log(ok ? cart.store.last() : 'no') }, () => console.log('never')) }}>x</Button>
}
export function StoreAction() {
  const cart = useCart()
  return <Button onPress={async () => { await cart.store.both(); console.log('after') }}>x</Button>
}
export function All() {
  return <Button onPress={async () => { const [a, b] = await Promise.all([plus(1), plus(5)]); console.log(a + b); const all = await Promise.all([1, 0].map((id) => send(id))); console.log(all.join('-')) }}>x</Button>
}
export function AllAsAList() {
  return <Button onPress={async () => { const all = await Promise.all([send(1), send(0)]); const first = all[0]; console.log(first); console.log(all.length) }}>x</Button>
}
export function AllOfSeveralTypes() {
  return <Button onPress={async () => { const [n, text] = await Promise.all([plus(1), send(1)]); console.log(n); console.log(text) }}>x</Button>
}
export function AllFails() {
  return <Button onPress={async () => { try { await Promise.all([tick(), refuse()]); console.log('never') } catch (e) { console.log((e as Error).message) } }}>x</Button>
}
export function NewPromise() {
  return <Button onPress={async () => { await new Promise((done) => setTimeout(done, 5)); console.log('waited'); await later(5); console.log(await asked(true)); try { await asked(false) } catch (e) { console.log((e as Error).message) } }}>x</Button>
}
export function ListOfFunctions() {
  return <Button onPress={async () => { for (const each of sends) console.log(await each(1)) }}>x</Button>
}
export function OnlySometimes() {
  const run = async (isNew: boolean) => { const text = isNew ? await send(1) : 'old'; console.log(text); isNew && (await tick()); console.log('after') }
  return <Button onPress={async () => { await run(true); await run(false) }}>x</Button>
}
export function InForEachAndATimer() {
  const go = () => {
    [1, 0].forEach(async (id) => { const text = await send(id); if (id === 0) return; console.log(text) })
    setTimeout(async () => { await tick(); if (draft() === 'text') { console.log('timer'); return } console.log('never') }, 5)
    console.log('pressed')
  }
  return <Button onPress={go}>x</Button>
}
function Goes(props: { go: () => void }) { return <Button onPress={() => { props.go(); console.log('went') }}>x</Button> }
export function WhereNothingIsRead() {
  const own = signal('own')
  return <Goes go={async () => { console.log(own()); await tick(); if (own() === 'own') return; console.log('never') }} />
}
export function NamedWhereNothingIsRead() {
  const go = async () => { console.log('go'); await tick(); console.log('gone') }
  const twice = async () => { await go(); console.log('twice') }
  return <><Goes go={go} /><Goes go={twice} /></>
}
export function InARecord() {
  const actions: Actions = { label: 'record', go: async (id) => { console.log(await send(id)); if (id > 0) return; console.log('never') } }
  return <Button onPress={() => { actions.go(1); console.log(actions.label) }}>x</Button>
}
export function FillsAVariable() {
  const run = async (id: number) => { let text: string; try { text = await send(id) } catch { text = 'instead' } console.log(text) }
  const either = async (isNew: boolean) => { let text: string; if (isNew) { text = 'new'; console.log(text) } else { text = await send(0) } await tick(); console.log(text) }
  return <Button onPress={async () => { await run(1); await run(2); await either(true); await either(false) }}>x</Button>
}
export function KeepsWhatItAskedFor() {
  const run = async (id: number) => { const word = atonce(id); if (word === undefined) { console.log('none'); return } await tick(); console.log(word.length) }
  return <Button onPress={async () => { await run(1); await run(2) }}>x</Button>
}
export function KeepsAFieldItAskedFor() {
  const run = async (note: Note) => { if (note.text === undefined) { console.log('empty'); return } await tick(); console.log(note.text.length); if (note.id > 1) return; console.log(note.text) }
  return <Button onPress={async () => { await run({ id: 1, text: 'note' }); await run({ id: 2 }) }}>x</Button>
}
export function KeepsItInABranch() {
  const chosen = signal<Row | null>(null)
  const run = async () => { const at = chosen(); if (at !== null) { console.log(at.name); await tick(); console.log(at.id) } else console.log('nothing') }
  return <Button onPress={async () => { await run(); chosen.set({ id: 3, name: 'three' }); await run() }}>x</Button>
}
export function AsksAgainAfterAWait() {
  const run = async (note: Note) => { if (note.text === undefined) return; console.log(note.text.length); await tick(); if (note.text === undefined) return; console.log(note.text); if (note.text) console.log(note.text.length) }
  return <Button onPress={async () => { await run({ id: 1, text: 'twice' }); await run({ id: 2 }) }}>x</Button>
}
export function InASwitch() {
  const run = async (kind: string) => { switch (kind) { case 'a': console.log(await send(1)); break; case 'b': return; default: console.log('other') } console.log('after') }
  return <Button onPress={async () => { await run('a'); await run('b'); await run('c') }}>x</Button>
}
export function LeavesInEachCase() {
  const pick = async (kind: string): Promise<string> => { switch (kind) { case 'a': return await send(1); case 'b': throw new Error('refused'); default: return 'other' } }
  return <Button onPress={async () => { console.log(await pick('a')); console.log(await pick('c')); try { await pick('b') } catch (e) { console.log((e as Error).message) } }}>x</Button>
}
export function StartsItsOwnInAHandler() {
  const isOn = signal(true)
  const keep = async () => { console.log('keep'); await tick(); console.log('kept') }
  return <Button onPress={() => isOn() && keep()}>x</Button>
}
export function StartsItsOwnOnOneSide() {
  const isOn = signal(true)
  const keep = async (text: string) => { console.log(text); await tick(); console.log(isOn()) }
  const show = (text: string) => { console.log(text) }
  const both = async () => { isOn() && keep('both'); await later(5); isOn() ? show('on') : keep('off') }
  const either = () => isOn() && show('either')
  return <Button onPress={() => { isOn() || keep('never'); !isOn() || keep('or'); void (isOn() && keep('void')); either(); both(); isOn() && isOn.set(false); console.log('pressed') }}>x</Button>
}
export function ChoosesInAThen() {
  const keep = async () => { console.log('keep'); await tick(); console.log('kept') }
  const show = (text: string) => { console.log(text) }
  return <Button onPress={async () => { await send(1).then((text) => text === 'sent1' && keep()); send(0).then((text) => text === 'sent1' ? keep() : show(text)); console.log('pressed') }}>x</Button>
}
export function InAService() {
  const pay = usePayments()
  onMount(() => {
    pay.connect(() => ({
      purchase: async (p) => { const n = await plus(1); if (n > 9) { pay.purchaseFailed(p, 'no'); return } console.log(n); pay.purchaseSucceeded(p) },
      restore: (r) => { send(1).then(() => pay.restored(r, []), () => pay.restored(r, [])) },
    }))
  })
  return <Text>x</Text>
}
`

/** Compiled with the others and not run: the web's test double has no store to buy from, and a handler that only asks logs nothing. */
const NOT_RUN = ['InAService', 'OnlyAsksAService']
const NAMES = [...SRC.matchAll(/^export function (\w+)\(/gm)].map((m) => m[1]!).filter((name) => !NOT_RUN.includes(name))

type Runs = Record<string, string>

/** What each press logged: the lines printed between its heading and the next one. */
function runs(output: string): Runs {
  const sections = output.split(/^== /m).slice(1)

  return Object.fromEntries(
    sections.map((s) => {
      const lines = s.split('\n').map((line) => line.trim())

      return [lines[0]!, lines.slice(1).filter((line) => line !== '').join(',')]
    }),
  )
}

function run(tool: string, args: string[], cwd: string): string {
  try {
    return execFileSync(tool, args, { cwd, encoding: 'utf8', stdio: 'pipe' })
  } catch (e) {
    throw new Error(`[Pyreon] ${tool} failed:\n${String((e as { stderr?: unknown }).stderr ?? e)}`, { cause: e })
  }
}

function inTempDir<T>(work: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'pyreon-async-'))
  try {
    return work(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The components as JavaScript, in a process of their own: an unhandled rejection is Node's to report. */
function web(): Runs {
  const js = ts.transpileModule(SRC, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h', jsxFragmentFactory: 'Fragment' },
  }).outputText
  const harness = `
process.on('unhandledRejection', (e) => console.log('unheard:' + e.message))
const h = (type, props) => { if (type === 'Button') props.onPress(); else if (typeof type === 'function') type(props ?? {}) }
const Fragment = 'Fragment'
const modules = {
  '@pyreon/reactivity': { signal: (value) => Object.assign(() => value, { set: (next) => { value = next } }) },
  '@pyreon/hooks': { useBiometrics: () => ({ authenticate: async () => false }) },
  '@pyreon/store': { defineStore: (_, setup) => { const store = setup(); return () => ({ store }) } },
  '@pyreon/primitives': { Button: 'Button', Text: 'Text' },
}
const app = {}
;((exports, require) => {${js}})(app, (name) => modules[name])
void (async () => {
  for (const name of ${JSON.stringify(NAMES)}) {
    console.log('== ' + name)
    app[name]({})
    await new Promise((done) => setTimeout(done, 40))
  }
})()
`

  return inTempDir((dir) => {
    writeFileSync(join(dir, 'app.cjs'), harness)

    return runs(run(process.execPath, ['app.cjs'], dir))
  })
}

/** `text` with each piece of the stubs that does nothing replaced by one that acts; throws when a stub has changed. */
function acting(text: string, changes: readonly (readonly [from: string, to: string])[]): string {
  return changes.reduce((out, [from, to]) => {
    if (out.split(from).length !== 2) throw new Error(`[Pyreon] the stubs no longer hold exactly one:\n${from}`)

    return out.replace(from, () => to)
  }, text)
}

const RUNTIMES = join(__dirname, '../../..')
const KOTLIN_SOURCES = 'runtime-kotlin/src/main/kotlin/com/pyreon/runtime'

const SWIFT_ACTS = [
  // A view belongs to the main actor in the SDK, and with it what its handlers start.
  ['public protocol View {', '@MainActor public protocol View {'],
  ['@resultBuilder public enum ViewBuilder {', '@resultBuilder @MainActor public enum ViewBuilder {'],
  ['public protocol ButtonStyle {', '@MainActor public protocol ButtonStyle {'],
  ['public struct EmptyView: View { public init() {}', 'public struct EmptyView: View { nonisolated public init() {}'],
  ['public struct Group<Content: View>: View {\n  public init(@ViewBuilder content: () -> Content) {}\n  public typealias Body = Never\n}', 'public struct Group<Content: View>: View {\n  public let body: Content\n  public init(@ViewBuilder content: () -> Content) { body = content() }\n}'],
  ['  public init(_ title: String, action: @escaping () -> Void) {}\n}\npublic struct Toggle', '  public init(_ title: String, action: @escaping () -> Void) { action() }\n}\npublic struct Toggle'],
  ['public struct AnyStubView: View { public init() {}; public typealias Body = Never }', 'public struct AnyStubView: View { let show: () -> Void; public init() { show = {} }; init(_ show: @escaping () -> Void) { self.show = show }; public typealias Body = Never }'],
  ['buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView() }', 'buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView { render(e) } }'],
  ['buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView() }', 'buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView { for part in parts { part.show() } } }'],
  ['  public init(wrappedValue: Value) {}\n', '  private let box: StubBox<Value>\n  public init(wrappedValue: Value) { box = StubBox(wrappedValue) }\n'],
  ['  public init(initialValue value: Value) {}\n  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }\n  public var projectedValue: Binding<Value> { fatalError() }\n}', '  public init(initialValue value: Value) { box = StubBox(value) }\n  public var wrappedValue: Value { get { box.value } nonmutating set { box.value = newValue } }\n  public var projectedValue: Binding<Value> { fatalError() }\n}\nfinal class StubBox<Value> { var value: Value; init(_ value: Value) { self.value = value } }'],
] as const

/** The files of the runtime that run here, in place of what the stubs declare of them. */
const SWIFT_RUNTIME = ['PyreonPromise', 'PyreonTimers', 'PyreonNumber', 'PyreonCollections', 'PyreonSlice'].map((name) => `${name}.swift`)

function withoutRuntime(stubs: string): string {
  const texts = SWIFT_RUNTIME.map((file) => readFileSync(join(RUNTIMES, 'runtime-swift/Sources/PyreonRuntime', file), 'utf8')).join('\n')
  const names = new Set([...texts.matchAll(/^(?:@\w+ )*(?:public )?(?:final )?(?:func|enum|class|protocol|struct) (\w+)/gm)].map((m) => m[1]!))

  return stubs
    .replace(/^extension \w+: PyreonBitwiseOperand .*\n/gm, '')
    .replace(/^(?:@\w+ )*(?:public )?(?:final )?(?:func|enum|class|protocol|struct|extension) (\w+)(?:.*\{\n[\s\S]*?^\}\n|.*\n)/gm, (declaration, name: string) => (names.has(name) ? '' : declaration))
}

function swift(code: string): Runs {
  return inTempDir((dir) => {
    writeFileSync(join(dir, 'Stubs.swift'), acting(withoutRuntime(SWIFT_UI_STUBS), SWIFT_ACTS) + swiftAugmentation(FIRST_PARTY_VALIDATE_OPTIONS, code))
    writeFileSync(join(dir, 'App.swift'), `import Foundation\nimport Observation\n${code.replace(/^import (?:SwiftUI|PyreonRuntime|PyreonRouter)\s*$/gm, '')}`)
    for (const file of SWIFT_RUNTIME) copyFileSync(join(RUNTIMES, 'runtime-swift/Sources/PyreonRuntime', file), join(dir, file))
    const render = '@MainActor func render<V: View>(_ view: V) { if let parts = view as? AnyStubView { parts.show() } else if V.Body.self != Never.self { render(view.body) } }'
    writeFileSync(join(dir, 'Render.swift'), `${render}\n`)
    // Each press runs on the main thread, whose run loop then has the time to end what it started.
    const presses = NAMES.map((name) => `print("== ${name}")\nrender(${name}())\nRunLoop.main.run(until: Date().addingTimeInterval(0.1))`)
    writeFileSync(join(dir, 'main.swift'), `import Foundation\nMainActor.assumeIsolated {\n${presses.join('\n')}\n}\n`)
    const target = process.platform === 'darwin' ? ['-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`] : []
    run('swiftc', [...target, '-swift-version', '5', '-module-cache-path', join(dir, 'ModuleCache'), '-o', 'run', 'Stubs.swift', 'App.swift', 'Render.swift', 'main.swift', ...SWIFT_RUNTIME], dir)

    return runs(run(join(dir, 'run'), [], dir).replaceAll('[Pyreon] Unhandled error in an async handler: Error: ', 'unheard:'))
  })
}

const KOTLIN_ACTS = [
  ['  colors: ButtonColorsStub = ButtonColorsStub(),\n  content: @Composable () -> Unit,\n) {\n  content()\n}', '  colors: ButtonColorsStub = ButtonColorsStub(),\n  content: @Composable () -> Unit,\n) {\n  onClick()\n  content()\n}'],
  ['  fun setTimeout(ms: Number, fn: () -> Unit): Long = 0L', '  val waiting = ArrayDeque<() -> Unit>()\n  fun setTimeout(ms: Number, fn: () -> Unit): Long { waiting.add(fn); return 1L }'],
] as const

const KOTLIN_RUNTIME = ['PyreonPromise', 'PyreonNumber'].map((name) => `${name}.kt`)

/** The promises and the numbers of the stubs are signatures; here the shipped ones run. */
const withoutKotlinRuntime = (stubs: string): string => {
  const numbers = readFileSync(join(RUNTIMES, KOTLIN_SOURCES, 'PyreonNumber.kt'), 'utf8')
  const names = new Set([...numbers.matchAll(/^fun (\w+)\(/gm)].map((m) => m[1]!))
  const [from, to] = [stubs.indexOf('// Promises and the scope of the app'), stubs.indexOf('// A composable-top `val scope')]
  if (from < 0 || to < from) throw new Error('[Pyreon] the stubs no longer hold the promises where this test cuts them out')

  return (stubs.slice(0, from) + stubs.slice(to)).replace(/^(?:@Suppress\([^)]*\) )?fun (\w+)\(.*\n/gm, (declaration, name: string) => (names.has(name) ? '' : declaration))
}

function kotlin(code: string): Runs {
  return inTempDir((dir) => {
    writeFileSync(join(dir, 'Stubs.kt'), acting(withoutKotlinRuntime(KOTLIN_COMPOSE_STUBS), KOTLIN_ACTS) + kotlinAugmentation(FIRST_PARTY_VALIDATE_OPTIONS, code))
    writeFileSync(join(dir, 'Coroutines.kt'), MAIN_DISPATCHER_STUB)
    for (const file of KOTLIN_RUNTIME) copyFileSync(join(RUNTIMES, KOTLIN_SOURCES, file), join(dir, file))
    writeFileSync(join(dir, 'App.kt'), `import com.pyreon.runtime.*\n${code}`)
    // The main thread runs what waits; a timer fires when nothing does.
    const settle = 'fun settle() { do { kotlinx.coroutines.MainQueue.run(); val next = PyreonTimers.waiting.removeFirstOrNull(); next?.invoke() } while (next != null) }'
    writeFileSync(join(dir, 'Main.kt'), `${settle}\nfun main() {\n  System.setErr(System.out)\n${NAMES.map((name) => `  println("== ${name}"); ${name}(); settle()`).join('\n')}\n}\n`)
    run('kotlinc', ['-nowarn', 'Stubs.kt', 'Coroutines.kt', ...KOTLIN_RUNTIME, 'App.kt', 'Main.kt', '-include-runtime', '-d', 'run.jar'], dir)
    const output = run(jvmPath()!, ['-cp', 'run.jar', 'MainKt'], dir)

    return runs(output.replaceAll(/\[Pyreon\] Unhandled error in an async handler: (?:[\w$.]+: )?/g, 'unheard:'))
  })
}

describe('await, catch, finally and promises, as on the web', () => {
  it('on the web every press ends', () => {
    const ran = web()

    expect(Object.keys(ran)).toEqual(NAMES)
    expect(Object.entries(ran).filter(([, lines]) => lines === '')).toEqual([])
    expect(ran.NobodyHearsTheError).toBe('pressed,unheard:lost,goes-on')
    expect(ran.NobodyHearsAnErrorAtOnce).toBe('pressed,unheard:atonce,goes-on')
  })

  it.each(['swift', 'kotlin'] as const)('%s: nothing is named as lost', (target) => {
    expect(transform(SRC, { target }).warnings).toEqual([])
  })

  it('kotlin: a started handler does not belong to its screen', () => {
    // `rememberCoroutineScope()` is cancelled when its component leaves the composition.
    expect(transform(SRC, { target: 'kotlin' }).code).not.toContain('rememberCoroutineScope')
  })

  it.skipIf(!isSwiftcAvailable())('in Swift', () => {
    expect(swift(transform(SRC, { target: 'swift' }).code!)).toEqual(web())
  }, 300_000)

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin', () => {
    expect(kotlin(transform(SRC, { target: 'kotlin' }).code!)).toEqual(web())
  }, 300_000)
})
