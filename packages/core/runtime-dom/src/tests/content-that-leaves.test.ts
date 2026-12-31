/**
 * Content that leaves rests: its condition says it should not be there, and an animation keeps it on the page a little
 * longer. Nothing in it runs until then. A leave that is cancelled goes on with what is there now, and a leave that ends
 * takes the content away with what it has missed.
 */
import * as Core from '@pyreon/core'
import { batch, computed, createSelector, effect, registerReset, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _b } from '@pyreon/reactivity/internal'
import { renderToString } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateRoot, mount, Transition, TransitionGroup } from '../index'
import { compilePlainModule } from './plain-harness'

interface User {
  name: string
}

const PARTS = `
const name = () => user().name
const Follows = () => { effect(() => { log.push('effect ' + name()); return () => log.push('cleanup') }); return <p>effect</p> }
const Reads = () => { const n = computed(name); return <p>{n()}</p> }
const ReadsInAttribute = () => { const n = computed(name); return <p title={n()}>computed</p> }
const ReadsThrough = () => { const n = computed(name); const twice = computed(() => n() + n()); return <p>{twice()}</p> }
const ReadsBehindEager = () => { const n = computed(name); const same = computed(() => n(), { equals: (a, b) => a === b }); return <p>{() => same()}</p> }
const ReadsInEffect = () => { const n = computed(name); effect(() => { log.push(n()) }); return <p>effect</p> }
const ReadsInSpread = () => { const n = computed(name); return <p {...{ title: () => n() }}>spread</p> }
const ReadsInLiveSpread = () => { const n = computed(name); const attrs = () => ({ title: () => n(), lang: user() ? 'en' : 'cs' }); return <p {...attrs()} id="a">spread</p> }
const ReadsInTernary = () => { const n = computed(() => name() === 'Ann'); return <div>{n() ? <p>yes</p> : <p>no</p>}</div> }
const ReadsInAnd = () => { const n = computed(() => name() === 'Ann'); return <div>{n() && <p>yes</p>}</div> }
const ShowsText = (props) => <p>{props.value}</p>
const ShowsAttribute = (props) => <p title={props.value}>given</p>
const GivesText = () => { const n = computed(name); return <ShowsText value={n()} /> }
const GivesAttribute = () => { const n = computed(name); return <ShowsAttribute value={n()} /> }
const Inner = () => { onUnmount(() => { log.push('unmount') }); return <p>{name()}</p> }`

/** All of them read `user().name`, and that fails when nobody is there. */
const CONTENTS: Record<string, string> = {
  'a text': '<p>{user().name}</p>',
  'a text beside another': '<p>Hello {user().name}!</p>',
  'a text accessor': '<p>{() => name()}</p>',
  'an attribute': '<p title={user().name}>attribute</p>',
  'a class': '<p class={{ [user().name]: true }}>class</p>',
  'a style': '<p style={{ color: user().name }}>style</p>',
  'a property': '<input value={user().name} />',
  'a spread': '<p {...{ title: user().name }}>spread</p>',
  'a content accessor': '<div>{() => <p>{user().name}</p>}</div>',
  'a list': '<ul><For each={() => [user().name, "x"]} by={(c) => c}>{(c) => <li>{c}</li>}</For></ul>',
  'a keyed map': '<ul>{user().name.split("").map((c) => <li key={c}>{c}</li>)}</ul>',
  'HTML': '<p dangerouslySetInnerHTML={{ __html: user().name }} />',
  'a condition': '<div><Show when={() => user().name}><p>{user().name}</p></Show></div>',
  'a ternary': '<div>{user().name === "Ann" ? <p>yes</p> : <p>no</p>}</div>',
  'a Match': '<div><Switch><Match when={() => user().name}><p>match</p></Match></Switch></div>',
  'an effect': '<Follows />',
  'a computed in a text': '<Reads />',
  'a computed in an attribute': '<ReadsInAttribute />',
  'a computed behind a computed': '<ReadsThrough />',
  'a computed behind one with equals': '<ReadsBehindEager />',
  'a computed in an effect': '<ReadsInEffect />',
  'a computed in a function of a spread': '<ReadsInSpread />',
  'a computed in a spread of its own': '<ReadsInLiveSpread />',
  'a computed in a ternary': '<ReadsInTernary />',
  'a computed in an && condition': '<ReadsInAnd />',
  'a computed given to a component that shows it': '<GivesText />',
  'a computed given to a component, in an attribute': '<GivesAttribute />',
  'a component': '<div><Inner /></div>',
}

/** The element that is animated is the `<section>`. */
const IN: Record<string, (content: string, when?: string) => string> = {
  '<Transition>': (content, when = 'user() !== null') => `<Transition show={() => ${when}}><section>${content}</section></Transition>`,
  '<TransitionGroup>': (content, when = 'user() !== null') =>
    `<TransitionGroup items={() => ${when} ? [1] : []} by={(n) => n} render={() => <section>${content}</section>} />`,
}

function world(page: string, more = '', ssr = false) {
  const w = { log: [] as string[], user: signal<User | null>({ name: 'Ann' }), other: signal(1), box: {} as Record<string, () => void> }
  const { createContext, ErrorBoundary, For, lazy, Match, onMount, onUnmount, provide, Show, Suspense, Switch, useContext } = Core
  const names = { ...w, batch, computed, createContext, createSelector, effect, ErrorBoundary, For, lazy, Match, mount, onMount, onUnmount, provide, Show, signal, Suspense, Switch, Transition, TransitionGroup, useContext }
  const source = `${PARTS}\n${more}\nexport const App = () => <main>${page}<i>{() => 'other ' + other()}</i></main>`

  return { ...w, App: compilePlainModule<{ App: Core.ComponentFn }>(source, ['App'], names, { ssr }).exports.App }
}

type World = ReturnType<typeof world>

let host: HTMLElement
let stop: () => void
/** What the error handler of the app hears. */
let told: string[]

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.append(host)
  stop = () => {}
  told = []
  setErrorHandler((err) => told.push((err as Error).message))
})

afterEach(() => {
  stop()
  setErrorHandler(undefined as never)
  vi.restoreAllMocks()
  vi.useRealTimers()
  host.remove()
  const left = _b.l
  _b.l = null
  if (left !== null) throw new Error('something still rests')
})

/** The classes of the end are set, and what they started runs. Without any CSS it would be over in the frame after that. */
const frame = () => vi.advanceTimersToNextFrame()
const section = () => host.querySelector('section')
/** The content of the animated element, without the markers of a hydrated page. An input is what it says now. */
const content = (el = section()): string | undefined => el?.querySelector('input')?.value ?? el?.innerHTML.replaceAll(/<!--.*?-->/g, '')

/** The animation of the leaving element is over. */
function endLeave(el: Element | null = section()): void {
  frame()
  el?.dispatchEvent(new Event('transitionend'))
}

function start(page: string, more?: string): World {
  const w = world(page, more)
  stop = mount(Core.h(w.App, null), host)

  return w
}

async function hydrated(page: string, more?: string): Promise<World> {
  host.innerHTML = await renderToString(Core.h(world(page, more, true).App, null))
  const w = world(page, more)
  stop = hydrateRoot(host, Core.h(w.App, null))

  return w
}

/** What a page shows that has `name` from the beginning. */
function fresh(page: string, name: string): string | undefined {
  const w = world(page)
  w.user.set({ name })
  const el = document.createElement('div')
  const end = mount(Core.h(w.App, null), el)
  const shown = content(el.querySelector('section'))
  end()

  return shown
}

for (const [where, wrap] of Object.entries(IN)) {
  describe(`${where}: content that leaves`, () => {
    for (const [what, inside] of Object.entries(CONTENTS)) {
      for (const at of ['mounted', 'hydrated'] as const) {
        it(`${what}, ${at}: stays as it was, goes on after a cancel, and is gone at the end`, async () => {
          const page = wrap(inside)
          const w = at === 'mounted' ? start(page) : await hydrated(page)
          const before = content()
          w.user.set(null)
          w.user.set(null)
          frame()
          expect(content()).toBe(before)
          expect(before).toBe(fresh(page, 'Ann'))

          w.user.set({ name: 'Bob' })
          expect(content()).toBe(fresh(page, 'Bob'))
          w.user.set({ name: 'Eve' })
          expect(content()).toBe(fresh(page, 'Eve'))

          w.user.set(null)
          endLeave()
          expect(section()).toBeNull()
          w.other.set(2)
          expect(host.textContent).toBe('other 2')

          w.user.set({ name: 'Bob' })
          expect(content()).toBe(fresh(page, 'Bob'))
          w.user.set(null)
          stop()
          stop = () => {}
          expect(told).toEqual([])
        })

        it(`${what}, ${at}: rests too when a batch tells it before its condition`, async () => {
          const page = wrap(inside, 'isOpen()')
          const more = 'const isOpen = signal(true); box.leave = () => batch(() => { user.set(null); isOpen.set(false) }); box.back = () => batch(() => { user.set({ name: "Bob" }); isOpen.set(true) })'
          const w = at === 'mounted' ? start(page, more) : await hydrated(page, more)
          const before = content()
          // The second time the content is a later build.
          for (const _ of [1, 2]) {
            w.box.leave!()
            expect(told).toEqual([])
            expect(content()).toBe(before)
            endLeave()
            expect(section()).toBeNull()
            w.box.back!()
            expect(content()).toBe(fresh(wrap(inside), 'Bob'))
            w.user.set({ name: 'Ann' })
            expect(content()).toBe(before)
          }
        })
      }
    }

    it.each(Object.keys(CONTENTS))('%s: rests too when its condition hears of the change after it', (what) => {
      const w = start(wrap(CONTENTS[what]!, 'other() === 1 || user() !== null'))
      const before = content()
      w.other.set(2)
      w.user.set(null)
      expect(content()).toBe(before)
      endLeave()
      expect(section()).toBeNull()
      expect(told).toEqual([])
    })

    it.each(Object.keys(CONTENTS))('%s: still fails after a cancel, and the boundary shows it', (what) => {
      const w = start(`<ErrorBoundary fallback={(e) => <b>{e.message}</b>}>${wrap(CONTENTS[what]!, 'other() === 2 || user() !== null')}</ErrorBoundary>`)
      w.user.set(null)
      expect(host.querySelector('b')).toBeNull()
      w.other.set(2)
      expect(host.querySelector('b')?.textContent).toContain('null')
      expect(told).toEqual([])
    })

    it.each([true, false])('a text that is a signal stays too, its condition hears of the change first: %s', (first) => {
      const w = start(wrap('<p>{message()}</p>', first ? "message() !== ''" : "other() === 1 || message() !== ''"), `const message = signal('Saved'); box.clear = () => message.set('')`)
      w.other.set(2)
      w.box.clear!()
      expect(host.querySelector('p')?.textContent).toBe('Saved')
    })

    const SHOWS: Record<string, string> = {
      'a ternary': '<div>{message() ? <p>Saved</p> : <p>Nothing</p>}</div>',
      'an && condition': '<div>{message() && <p>Saved</p>}</div>',
      'a condition in a component that got it': '<Shows value={message()} />',
    }
    it.each(Object.keys(SHOWS).flatMap((what) => [[what, true], [what, false]] as const))('%s whose test is a signal stays too, its condition hears of the change first: %s', (what, first) => {
      const more = `const message = signal('Saved'); box.clear = () => message.set(''); box.back = () => { message.set('Saved'); other.set(1) }
        const Shows = (props) => <div>{props.value ? <p>Saved</p> : <p>Nothing</p>}</div>`
      const w = start(wrap(SHOWS[what]!, first ? "message() !== ''" : "other() === 1 || message() !== ''"), more)
      const before = content()
      w.other.set(2)
      w.box.clear!()
      expect(content()).toBe(before)
      expect(host.querySelector('p')?.textContent).toBe('Saved')
      w.box.back!()
      expect(content()).toBe(before)
    })

    it('a condition shows what is there now when the leave is cancelled', () => {
      const w = start(wrap('<div>{isOn() ? <p>on</p> : <p>off</p>}</div>', 'other() === 1'), 'const isOn = signal(true); box.off = () => isOn.set(false)')
      w.other.set(2)
      w.box.off!()
      expect(host.querySelector('p')?.textContent).toBe('on')
      w.other.set(1)
      expect(host.querySelector('p')?.textContent).toBe('off')
    })

    it('runs once after a cancel, however much changed in the meantime', () => {
      const w = start(wrap('<Seen />'), `const Seen = () => { effect(() => { log.push(other() + ' ' + user()?.name) }); return null }`)
      w.user.set(null)
      w.other.set(2)
      w.other.set(3)
      expect(w.log).toEqual(['1 Ann'])
      w.user.set({ name: 'Bob' })
      expect(w.log).toEqual(['1 Ann', '3 Bob'])
    })

    it('runs nothing after a cancel when nothing has changed for it', () => {
      const w = start(wrap('<Seen />', 'other() === 1'), `const Seen = () => { effect(() => { log.push(user().name) }); return null }`)
      w.other.set(2)
      w.other.set(1)
      expect(w.log).toEqual(['Ann'])
    })

    it('leaves its cleanups for the end, and never runs what it has missed', () => {
      const w = start(wrap('<Follows /><Inner />'))
      w.user.set(null)
      expect(w.log).toEqual(['effect Ann'])
      endLeave()
      expect(w.log.toSorted()).toEqual(['cleanup', 'effect Ann', 'unmount'])
    })

    it('the page around it goes on, with an effect that reads the same signal', () => {
      const w = start(`${wrap(CONTENTS['a text']!)}<Around />`, `const Around = () => { effect(() => { log.push(user()?.name ?? 'nobody') }); return <u>{user()?.name ?? 'nobody'}</u> }`)
      w.user.set(null)
      expect(host.querySelector('u')?.textContent).toBe('nobody')
      expect(w.log).toEqual(['Ann', 'nobody'])
    })

    it('an event handler in it still runs, and its writes are seen outside', () => {
      const w = start(wrap('<button onClick={() => other.set(other() + 1)}>{other()}</button>'))
      w.user.set(null)
      host.querySelector('button')!.click()
      expect(host.querySelector('i')?.textContent).toBe('other 2')
      expect(host.querySelector('button')?.textContent).toBe('1')
      w.user.set({ name: 'Bob' })
      expect(host.querySelector('button')?.textContent).toBe('2')
    })

    it.each(['<Late />', '<LateEager />'])('a leave that ends inside a batch takes the content away before anything in it runs: %s', (inside) => {
      const more = `const late = () => { if (other() === 2) throw new Error('late'); log.push(user()?.name); return 'x' }
        const Late = () => { effect(() => { late() }); return null }
        const LateEager = () => { const n = computed(late, { equals: (a, b) => a === b }); return <p>{() => n()}</p> }`
      const w = start(wrap(inside), more)
      w.user.set(null)
      frame()
      batch(() => {
        w.other.set(2)
        section()!.dispatchEvent(new Event('transitionend'))
      })
      expect(section()).toBeNull()
      expect(w.log.filter((name) => name === undefined).length).toBeLessThan(inside === '<Late />' ? 1 : 2)
      expect(told).toEqual([])
    })

    it('a cleanup that throws at the end does not keep anything at rest', () => {
      const w = start(wrap('<Throws />'), `const Throws = () => { effect(() => { user(); return () => { throw new Error('cleanup') } }); onUnmount(() => { throw new Error('unmount') }); return <p>{name()}</p> }`)
      w.user.set(null)
      expect(_b.l).not.toBeNull()
      try {
        endLeave()
      } catch {
        // Where it is heard is not the question here.
      }
      expect(_b.l).toBeNull()
      w.user.set({ name: 'Bob' })
      expect(host.querySelector('p')?.textContent).toBe('Bob')
    })

    it('an unmount while it leaves ends the rest too', () => {
      const w = start(wrap('<Follows />'))
      w.user.set(null)
      stop()
      stop = () => {}
      expect(_b.l).toBeNull()
      expect(w.log).toEqual(['effect Ann', 'cleanup'])
    })

    it('an effect that was disposed while it waited does not run after a cancel', () => {
      const w = start(wrap('<Ends />'), `const Ends = () => { const e = effect(() => { log.push(user()?.name) }); box.end = () => e.dispose(); return null }`)
      w.user.set(null)
      w.box.end!()
      w.user.set({ name: 'Bob' })
      expect(w.log).toEqual(['Ann'])
    })

    it('nor does a part of it that was mounted by hand and is gone', () => {
      const more = `const Ends = () => { const el = document.createElement('div'); const own = signal(1); box.write = () => own.set(2)
        box.end = mount(<p title={other()}>{own()}</p>, el); const p = el.firstChild; box.see = () => log.push(p.outerHTML); return null }`
      const w = start(wrap('<Ends />'), more)
      w.user.set(null)
      w.other.set(2)
      w.box.write!()
      w.box.end!()
      w.user.set({ name: 'Bob' })
      w.box.see!()
      expect(w.log).toEqual(['<p title="1">1</p>'])
    })

    it('a computed that is read outside too fails there, as everywhere', () => {
      const page = `<ErrorBoundary fallback={(e) => <b>{e.message}</b>}><Shared /></ErrorBoundary>`
      const w = start(page, `const Shared = () => { const n = computed(name); return <div>${wrap('<p>{n()}</p>')}<u>{n()}</u></div> }`)
      w.user.set(null)
      expect(host.querySelector('b')?.textContent).toContain('null')
    })

    it('a computed that failed gives neither its old error nor its old value after a cancel', () => {
      const w = start(wrap('<Both />'), `const Both = () => { const n = computed(() => user().name + other()); box.read = () => log.push(n()); return <p>{n()}</p> }`)
      w.user.set(null)
      w.other.set(2)
      w.user.set({ name: 'Bob' })
      expect(host.querySelector('p')?.textContent).toBe('Bob2')
      w.box.read!()
      expect(w.log).toEqual(['Bob2'])
      expect(told).toEqual([])
    })

    it('what fails while it is built again, after the leave has ended, reaches the boundary as always', () => {
      const w = start(`<ErrorBoundary fallback={(e) => <b>{e.message}</b>}>${wrap('<p>{user().name.length}</p>', 'other() === 1')}</ErrorBoundary>`)
      w.other.set(2)
      endLeave()
      w.user.set(null)
      expect(host.querySelector('b')).toBeNull()
      w.other.set(1)
      expect(host.querySelector('b')?.textContent).toContain('null')
    })

    it('content that is shown is like any other', () => {
      const w = start(`<ErrorBoundary fallback={(e) => <b>{e.message}</b>}>${wrap(CONTENTS['a text']!, 'other() === 1')}</ErrorBoundary>`)
      w.user.set(null)
      expect(host.querySelector('b')?.textContent).toContain('null')
    })

    it.each(Object.keys(CONTENTS))('%s: a sign-out makes it leave, and one while it leaves changes nothing', async (what) => {
      const page = wrap(CONTENTS[what]!)
      const w = start(page)
      const before = content()
      const off = registerReset(() => w.user.set(null))
      const signOut = async (): Promise<void> => {
        const reset = resetScope('user')
        await vi.advanceTimersByTimeAsync(0)
        await reset
      }
      await signOut()
      expect(content()).toBe(before)
      await signOut()
      expect(content()).toBe(before)
      w.user.set({ name: 'Bob' })
      expect(content()).toBe(fresh(page, 'Bob'))
      await signOut()
      endLeave()
      expect(section()).toBeNull()
      off()
      expect(told).toEqual([])
    })

    describe('a binding of createSelector()', () => {
      const more = (text: string) => `const chosen = signal(1); const isChosen = createSelector(() => chosen()); box.choose = () => chosen.set(3 - chosen())
        const Row = (props) => <p class={isChosen(props.id) ? 'on ' + user().name : 'off'}>{isChosen(props.id) ? ${text} : 'off'}</p>`
      const rows = wrap('<Row id={1} /><Row id={2} />')

      it('stays as it was, follows once after a cancel, and is gone at the end', () => {
        const w = start(rows, more('(log.push(props.id), user().name)'))
        w.user.set(null)
        w.log.length = 0
        for (let i = 0; i < 3; i++) w.box.choose!()
        expect(content()).toBe('<p class="on Ann">Ann</p><p class="off">off</p>')
        w.user.set({ name: 'Bob' })
        expect(content()).toBe('<p class="off">off</p><p class="on Bob">Bob</p>')
        expect(w.log).toEqual([2])
        w.user.set(null)
        w.box.choose!()
        endLeave()
        expect(section()).toBeNull()
        expect(told).toEqual([])
      })

      it('rests too when the condition hears of the change after it', () => {
        const w = start(rows, `${more('user().name')}\nbox.leave = () => batch(() => { box.choose(); user.set(null) })`)
        w.box.leave!()
        expect(content()).toBe('<p class="on Ann">Ann</p><p class="off">off</p>')
        expect(told).toEqual([])
      })
    })

    it('what is built just when the leave starts is built to the end', () => {
      const more = `const isOpen = signal(false); box.open = () => batch(() => isOpen.set(true))
        const Leaves = () => { other.set(2); return null }
        const Says = () => <p title={user().name}>{other()}</p>`
      const w = start(wrap('<Show when={() => isOpen()}><div><Leaves /><Says /></div></Show>', 'other() === 1'), more)
      w.box.open!()
      expect(content()).toBe('<div><p title="Ann">2</p></div>')
      endLeave()
      expect(section()).toBeNull()
      expect(told).toEqual([])
    })

    it('a class name that throws when the leave starts: nothing leaves, and the content goes on', () => {
      const w = start(wrap('<p>{other()}</p>').replace(' ', ' name={user().name} '))
      w.user.set(null)
      expect(_b.l).toBeNull()
      expect(told).toEqual(["Cannot read properties of null (reading 'name')"])
      w.other.set(2)
      expect(content()).toBe('<p>2</p>')
    })

    it('<Suspense> in it whose promise resolves in the meantime shows its content after a cancel', async () => {
      const more = `const Late = lazy(() => new Promise((r) => { box.arrive = () => r({ default: () => <p>{name()}</p> }) }))`
      const w = start(wrap('<Suspense fallback={<em>wait</em>}><Late /></Suspense>'), more)
      expect(host.querySelector('em')).not.toBeNull()
      w.user.set(null)
      w.box.arrive!()
      await vi.advanceTimersByTimeAsync(0)
      expect(host.querySelector('em')).not.toBeNull()
      w.user.set({ name: 'Bob' })
      expect(host.querySelector('p')?.textContent).toBe('Bob')
      expect(told).toEqual([])
    })
  })
}

describe('one inside the other', () => {
  const page = `<Transition show={() => other() === 1}><section>
    <Transition show={() => user() !== null}><div>{user().name}</div></Transition><p>{user()?.name ?? 'nobody'}</p>
  </section></Transition>`

  it('content that still leaves goes on resting when the leave around it is cancelled', () => {
    const w = start(page)
    w.user.set(null)
    w.other.set(2)
    w.user.set(null)
    w.other.set(1)
    expect(host.querySelector('div')?.textContent).toBe('Ann')
    expect(host.querySelector('p')?.textContent).toBe('nobody')
    w.user.set({ name: 'Bob' })
    expect(host.querySelector('div')?.textContent).toBe('Bob')
    expect(told).toEqual([])
  })

  it('a condition inside that turned false in the meantime leaves after the cancel', () => {
    const w = start(page)
    w.other.set(2)
    w.user.set(null)
    expect(host.querySelector('p')?.textContent).toBe('Ann')
    w.other.set(1)
    expect(host.querySelector('p')?.textContent).toBe('nobody')
    expect(host.querySelector('div')?.textContent).toBe('Ann')
    endLeave(host.querySelector('div'))
    expect(host.querySelector('div')).toBeNull()
    expect(told).toEqual([])
  })

  describe.each(['first', 'last', 'in one batch'])('what has left inside comes back while the content around it leaves: %s', (when) => {
    const inner: Record<string, string> = {
      '<Transition>': '<Transition show={() => user() !== null}><div>inside</div></Transition>',
      '<TransitionGroup>': '<TransitionGroup items={() => user() ? [1] : []} by={(n) => n} render={() => <div>inside</div>} />',
    }
    for (const [outside, wrap] of Object.entries(IN)) {
      it.each(Object.keys(inner))(`%s in ${outside}`, (what) => {
        const w = start(wrap(inner[what]!, 'other() === 1'))
        const back = [() => w.user.set({ name: 'Bob' }), () => w.other.set(1)]
        w.user.set(null)
        w.other.set(2)
        endLeave([...host.querySelectorAll('section div')].find((el) => el.textContent === 'inside' && !el.firstElementChild))
        if (when === 'in one batch') batch(() => back.forEach((set) => set()))
        else for (const set of when === 'first' ? back : back.reverse()) set()
        vi.advanceTimersByTime(20_000)
        expect(section()?.textContent).toBe('inside')
        expect(told).toEqual([])
      })
    }
  })

  it('a leave that ends in the same batch in which its condition turns true again: it enters', () => {
    const w = start('<Transition show={() => user() !== null}><section>x</section></Transition>')
    w.user.set(null)
    batch(() => {
      endLeave()
      w.user.set({ name: 'Bob' })
    })
    expect(section()?.className).toBe('pyreon-enter-from pyreon-enter-active')
  })

  it('both end', () => {
    const w = start(page)
    w.user.set(null)
    w.other.set(2)
    endLeave()
    expect(section()).toBeNull()
    expect(_b.l).toBeNull()
  })
})

it.each(['h()', 'compiled'])('a <Transition> that is the whole page: %s', (how) => {
  const user = signal<User | null>({ name: 'Ann' })
  const show = (): boolean => user() !== null
  const App =
    how === 'h()'
      ? () => Core.h(Transition, { show } as never, Core.h('section', null, () => user()!.name))
      : compilePlainModule<{ App: Core.ComponentFn }>('export const App = () => <Transition show={() => show()}><section>{user().name}</section></Transition>', ['App'], { show, Transition, user }).exports.App
  stop = mount(Core.h(App, null), host)
  user.set(null)
  expect(section()?.textContent).toBe('Ann')
  user.set({ name: 'Bob' })
  expect(section()?.textContent).toBe('Bob')
  user.set(null)
  endLeave()
  expect(section()).toBeNull()
  expect(told).toEqual([])
})

describe('a list', () => {
  const page = `<TransitionGroup items={() => people()} by={(p) => p} render={(p) => <section><p>{p + names()[p].length + other()}</p></section>} />`
  const more = `const people = signal(['Ann', 'Bob', 'Cid']); const names = signal({ Ann: 'x', Bob: 'xx', Cid: 'xxx' })
    box.remove = () => { const { Bob, ...rest } = names(); names.set(rest); people.set(['Ann', 'Cid']) }
    box.removeAtOnce = () => batch(box.remove)
    box.back = () => batch(() => { names.set({ Ann: 'x', Bob: 'xxxx', Cid: 'xxx' }); people.set(['Ann', 'Bob', 'Cid']) })`
  const rows = () => [...host.querySelectorAll('section')].map((el) => el.textContent)

  it('only the row that leaves rests, the others follow', () => {
    const source = more.replace('box.remove = () => { ', 'box.remove = () => { people.set(["Ann", "Cid"]); ')
    const w = start(page, source)
    w.box.remove!()
    w.other.set(2)
    expect(rows()).toEqual(['Ann12', 'Bob21', 'Cid32'])
    w.box.back!()
    expect(rows()).toEqual(['Ann12', 'Bob42', 'Cid32'])
    expect(told).toEqual([])
  })
})

describe('the classes of a transition', () => {
  const DIRECTION = `const dir = signal('left'); box.turn = () => batch(() => { dir.set('right'); other.set(3 - other()) })`

  it('`name` is read when a leave or an enter starts, also when both change at once', () => {
    const w = start(`<Transition name={dir()} show={() => other() === 1}><section>x</section></Transition>`, DIRECTION)
    w.box.turn!()
    expect(section()?.className).toBe('right-leave-from right-leave-active')
    frame()
    expect(section()?.className).toBe('right-leave-active right-leave-to')
    w.box.turn!()
    expect(section()?.className).toBe('right-enter-from right-enter-active')
  })

  it.each(Object.keys(IN))('%s: an enter after a cancel keeps its start classes when the class of the element has changed', (where) => {
    const page = IN[where]!('x', 'user() !== null').replace('<section>', '<section class={other() === 1 ? "panel" : "wide panel"}>')
    const w = start(page)
    w.user.set(null)
    w.other.set(2)
    expect(section()?.className).toBe('panel pyreon-leave-from pyreon-leave-active')
    w.user.set({ name: 'Bob' })
    expect(section()?.className).toBe('wide panel pyreon-enter-from pyreon-enter-active')
    frame()
    expect(section()?.className).toBe('wide panel pyreon-enter-active pyreon-enter-to')
  })

  it('an enter that its own callback turns into a leave has only the classes of the leave', () => {
    const w = start('<Transition show={() => other() !== 2} onBeforeEnter={() => other.set(2)}><section>x</section></Transition>')
    w.other.set(2)
    w.other.set(3)
    expect(section()?.className).toBe('pyreon-leave-from pyreon-leave-active')
  })

  it('so are the classes that are given one by one', () => {
    const w = start(`<Transition enterFrom={dir()} leaveFrom={dir() + '-out'} show={() => other() === 1}><section>x</section></Transition>`, DIRECTION)
    w.box.turn!()
    expect(section()?.className).toBe('right-out pyreon-leave-active')
    w.box.turn!()
    expect(section()?.className).toBe('right pyreon-enter-active')
  })

  it('and those of a list', () => {
    const page = `<TransitionGroup name={dir()} items={() => (other() === 1 ? [1] : [])} by={(n) => n} render={() => <section>x</section>} />`
    const w = start(page, DIRECTION)
    w.box.turn!()
    expect(section()?.className).toBe('right-leave-from right-leave-active')
  })

  it('a change of the name alone starts nothing, and nobody is asked again', () => {
    const more = `const dir = signal('left'); box.turn = () => dir.set('right'); const asked = () => { log.push('asked'); return other() === 1 }`
    const w = start(`<Transition name={dir()} show={() => asked()}><section>x</section></Transition>
      <TransitionGroup name={dir()} items={() => asked() ? [1] : []} by={(n) => n} render={() => <section>x</section>} />`, more)
    w.other.set(2)
    w.log.length = 0
    w.box.turn!()
    expect(section()?.className).toBe('left-leave-from left-leave-active')
    expect(w.log).toEqual([])
  })
})
