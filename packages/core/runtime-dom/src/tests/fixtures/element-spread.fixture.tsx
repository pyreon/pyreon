// @ts-nocheck — the shapes repeat names on purpose, which the JSX types refuse.
/* oxlint-disable jsx-a11y/control-has-associated-label, jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions, pyreon/no-props-destructure -- one spread per element is what the table tests; nobody uses this markup */
/**
 * Element spreads (#5405), compiled by the real transform for
 * `element-spread.test.ts` (happy-dom and the server, both compiler backends)
 * and `element-spread.browser.test.tsx` (Chromium). `_element-spread-table.ts`
 * runs them. Each entry is a pair: the props object itself (`{...p}`, live
 * values are getters) and an object made by a call (`{...p.make()}`).
 */
import { For, mergeProps, Show, splitProps } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { Transition } from '@pyreon/runtime-dom'

/** The one signal every live value follows. */
export const on = signal(false)
/** What the handlers and refs below report. */
export const log: string[] = []

const own = (name) => {
  log.push(`${name} created`)

  return () => log.push(name)
}

const ownRef = (el) => log.push(el ? 'own ref' : 'own ref: null')
const label = () => (on() ? 'own 2' : 'own 1')
const SHOWN = true
const Icon = () => <i>icon</i>
const Box = (props) => <section>{props.children}</section>

const Pass = (props) => {
  const [mine, rest] = splitProps(props, ['children'])

  return <b {...rest}>{mine.children}</b>
}

const PassCall = (props) => <b {...props.make()}>{props.children}</b>

/** Where an element with a spread can stand and what it can hold. The behaviour is the same for all. */
export const SHAPES = {
  'text inside': [(p) => <b {...p}>x</b>, (p) => <b {...p.make()}>x</b>],
  'a plain attribute before': [(p) => <b class="a" {...p}>x</b>, (p) => <b class="a" {...p.make()}>x</b>],
  'a plain attribute after': [(p) => <b {...p} class="a">x</b>, (p) => <b {...p.make()} class="a">x</b>],
  'a handler after': [(p) => <b {...p} onFocus={() => {}}>x</b>, (p) => <b {...p.make()} onFocus={() => {}}>x</b>],
  'a live attribute before': [(p) => <b class={on() ? 'b' : 'a'} {...p}>x</b>, (p) => <b class={on() ? 'b' : 'a'} {...p.make()}>x</b>],
  'a key': [(p) => <b key="k" {...p}>x</b>, (p) => <b key="k" {...p.make()}>x</b>],
  'another spread before': [(p) => <b {...{ class: 'a' }} {...p}>x</b>, (p) => <b {...{ class: 'a' }} {...p.make()}>x</b>],
  'nothing inside': [(p) => <b {...p}></b>, (p) => <b {...p.make()}></b>],
  'self-closing': [(p) => <input {...p} />, (p) => <input {...p.make()} />],
  'self-closing, attributes on both sides': [(p) => <input class="a" {...p} name="n" />, (p) => <input class="a" {...p.make()} name="n" />],
  'an element inside': [(p) => <b {...p}><i>x</i></b>, (p) => <b {...p.make()}><i>x</i></b>],
  'a void element inside': [(p) => <b {...p}><input /></b>, (p) => <b {...p.make()}><input /></b>],
  'a component inside': [(p) => <b {...p}><Icon /></b>, (p) => <b {...p.make()}><Icon /></b>],
  'a component and text inside': [(p) => <b {...p}><Icon /> x</b>, (p) => <b {...p.make()}><Icon /> x</b>],
  'an element with a component inside': [(p) => <b {...p}><i><Icon /></i></b>, (p) => <b {...p.make()}><i><Icon /></i></b>],
  '<Show> inside': [(p) => <b {...p}><Show when={true}>x</Show></b>, (p) => <b {...p.make()}><Show when={true}>x</Show></b>],
  '<For> inside': [
    (p) => <b {...p}><For each={[1]} by={(n) => n}>{(n) => <i>{n}</i>}</For></b>,
    (p) => <b {...p.make()}><For each={[1]} by={(n) => n}>{(n) => <i>{n}</i>}</For></b>,
  ],
  'a conditional inside': [(p) => <b {...p}>{on() ? <i>1</i> : <u>2</u>}</b>, (p) => <b {...p.make()}>{on() ? <i>1</i> : <u>2</u>}</b>],
  'components from a map inside': [(p) => <b {...p}>{[1].map(() => <Icon />)}</b>, (p) => <b {...p.make()}>{[1].map(() => <Icon />)}</b>],
  'last in an element': [(p) => <div><b class="a" {...p}>x</b></div>, (p) => <div><b class="a" {...p.make()}>x</b></div>],
  'between siblings': [(p) => <div><i>1</i><b {...p}>x</b><u>2</u></div>, (p) => <div><i>1</i><b {...p.make()}>x</b><u>2</u></div>],
  'two levels deep': [(p) => <div><p><b {...p}>x</b></p></div>, (p) => <div><p><b {...p.make()}>x</b></p></div>],
  'self-closing in an element': [(p) => <div><input {...p} /></div>, (p) => <div><input {...p.make()} /></div>],
  'in a component': [(p) => <Box><b {...p}>x</b></Box>, (p) => <Box><b {...p.make()}>x</b></Box>],
  'in a fragment': [(p) => <><b {...p}>x</b></>, (p) => <><b {...p.make()}>x</b></>],
  'in a conditional': [(p) => <div>{SHOWN ? <b {...p}>x</b> : null}</div>, (p) => <div>{SHOWN ? <b {...p.make()}>x</b> : null}</div>],
  'in a map': [(p) => <div>{[1].map(() => <b {...p}>x</b>)}</div>, (p) => <div>{[1].map(() => <b {...p.make()}>x</b>)}</div>],
  'through a component with children': [(p) => <Pass {...p}><Icon /></Pass>, (p) => <PassCall make={p.make}><Icon /></PassCall>],
  textarea: [(p) => <textarea {...p}></textarea>, (p) => <textarea {...p.make()}></textarea>],
  'select with options': [(p) => <select {...p}><option>1</option></select>, (p) => <select {...p.make()}><option>1</option></select>],
  svg: [(p) => <svg {...p}><path d="M0 0" /></svg>, (p) => <svg {...p.make()}><path d="M0 0" /></svg>],
}

/** Three rows: hydration replays the first row's plan on the others. */
export const ROWS = [
  (p) => <ul><For each={[1, 2, 3]} by={(n) => n}>{() => <li {...p}><input {...p} /></li>}</For></ul>,
  (p) => <ul><For each={[1, 2, 3]} by={(n) => n}>{() => <li {...p.make()}><input {...p.make()} /></li>}</For></ul>,
]

/** The last write of a name wins, as in one props object. `title` and the click tell who won. */
export const ORDER = {
  'a value before': { shapes: [(p) => <b title="own" {...p}>x</b>, (p) => <b title="own" {...p.make()}>x</b>], titles: ['no', 'yes'], clicks: ['first', 'second'] },
  'a value after': { shapes: [(p) => <b {...p} title="own">x</b>, (p) => <b {...p.make()} title="own">x</b>], titles: ['own', 'own'], clicks: ['first', 'second'] },
  'a value on both sides': {
    shapes: [(p) => <b title="a" {...p} title="own">x</b>, (p) => <b title="a" {...p.make()} title="own">x</b>],
    titles: ['own', 'own'],
    clicks: ['first', 'second'],
  },
  'a live value before': {
    shapes: [(p) => <b title={on() ? 'own 2' : 'own 1'} {...p}>x</b>, (p) => <b title={on() ? 'own 2' : 'own 1'} {...p.make()}>x</b>],
    titles: ['no', 'yes'],
    clicks: ['first', 'second'],
  },
  'a live value after': {
    shapes: [(p) => <b {...p} title={on() ? 'own 2' : 'own 1'}>x</b>, (p) => <b {...p.make()} title={on() ? 'own 2' : 'own 1'}>x</b>],
    titles: ['own 1', 'own 2'],
    clicks: ['first', 'second'],
  },
  'an accessor before': {
    shapes: [(p) => <b title={label} {...p}>x</b>, (p) => <b title={label} {...p.make()}>x</b>],
    titles: ['no', 'yes'],
    clicks: ['first', 'second'],
  },
  'an accessor after': {
    shapes: [(p) => <b {...p} title={label}>x</b>, (p) => <b {...p.make()} title={label}>x</b>],
    titles: ['own 1', 'own 2'],
    clicks: ['first', 'second'],
  },
  'a text or an accessor after': {
    shapes: [(p) => <b {...p} title={on() ? label : 'off'}>x</b>, (p) => <b {...p.make()} title={on() ? label : 'off'}>x</b>],
    titles: ['off', 'own 2'],
    clicks: ['first', 'second'],
  },
  'a spread after': {
    shapes: [(p) => <b {...p} {...{ title: 'last' }}>x</b>, (p) => <b {...p.make()} {...{ title: 'last' }}>x</b>],
    titles: ['last', 'last'],
    clicks: ['first', 'second'],
  },
  'a handler before': {
    shapes: [(p) => <b onClick={own('own')} {...p}>x</b>, (p) => <b onClick={own('own')} {...p.make()}>x</b>],
    titles: ['no', 'yes'],
    clicks: ['first', 'second'],
    created: 1,
  },
  'a handler after': {
    shapes: [(p) => <b {...p} onClick={own('own')}>x</b>, (p) => <b {...p.make()} onClick={own('own')}>x</b>],
    titles: ['no', 'yes'],
    clicks: ['own', 'own'],
    created: 1,
  },
  'a ref before': {
    shapes: [(p) => <b ref={ownRef} {...p}>x</b>, (p) => <b ref={ownRef} {...p.make()}>x</b>],
    titles: ['no', 'yes'],
    clicks: ['first', 'second'],
    refs: ['spread ref', 'spread ref: null'],
  },
  'a ref after': {
    shapes: [(p) => <b {...p} ref={ownRef}>x</b>, (p) => <b {...p.make()} ref={ownRef}>x</b>],
    titles: ['no', 'yes'],
    clicks: ['first', 'second'],
    refs: ['own ref', 'own ref: null'],
  },
}

const Field = () => {
  log.push('field made')

  return <input />
}

/** One child, not two: children that are read again rebuild a single child, but keep the entries of an array. */
const hold = (Label) => () => <Label><span>Name<Field /></span></Label>
const invalid = () => ({ 'aria-invalid': on() ? 'true' : undefined })

/** Components whose children reach the element through the call. `title` tells the change. */
export const KEEPS = {
  'mergeProps(props, { title })': hold((props) => <label {...mergeProps(props, { title: on() ? 'yes' : 'no' })} />),
  '{ ...props, title }': hold((props) => <label {...{ ...props, title: on() ? 'yes' : 'no' }} />),
  '{ title, children: props.children }': hold((props) => {
    const get = () => ({ title: on() ? 'yes' : 'no', children: props.children })

    return <label class="a" {...get()} id="l" />
  }),
  'one object or another': hold((props) => <label {...(on() ? { ...props, title: 'yes' } : { title: 'no', ...props })} />),
  '{ ...field(), ...props }': hold((props) => <label {...{ ...invalid(), ...props }} title={on() ? 'yes' : 'no'} />),
}

/** What only a call can do: bring names, take them away, bring children. `p.make` is the test's. */
export const CALLS = {
  'an attribute before it is the fallback': (p) => <b title="own" {...p.make()}>x</b>,
  'an object by name': (p) => <input {...p.make()} id="a" />,
  'a value by name beside it': (p) => <input value="a" {...p.make()} />,
  'an element with a state': (p) => <details {...p.make()}><summary>x</summary></details>,
  'children in it': (p) => <b {...p.make()} />,
  'children in it, inside <Show>': (p) => <Show when={p.shown()}><b {...p.make()} /></Show>,
  'children in it, the same element shown twice': (p) => {
    const el = <b {...p.make()} />

    return <div>{() => (p.shown() ? el : null)}</div>
  },
  'children by position win': (p) => <b {...p.make()}>own</b>,
  'a child that throws': (p) => <b {...p.make()}>{() => { throw new Error('no child') }}</b>,
  'a form control': (p) => <input {...p.make()} type="checkbox" />,
  'a text area': (p) => <textarea {...p.make()} />,
  'a select': (p) => <select {...p.make()}><option value="1">1</option><option value="2">2</option></select>,
  'accessors by name': (p) => <select {...p.make()} class={p.class} hidden={p.hidden} value={p.value}><option>1</option><option>2</option></select>,
  'a style and class before': (p) => <b class="own" style="color: red" {...p.make()}>x</b>,
  'a link': (p) => <a {...p.make()}>x</a>,
  'in an accessor': (p) => <div>{() => <input {...p.make()} />}</div>,
  'inside <Show>': (p) => <Show when={p.shown()}><b {...p.make()}>x</b></Show>,
  'one element in two places': (p) => {
    const el = <input {...p.make()} />

    return <div>{el}{el}</div>
  },
  'the same element shown twice': (p) => {
    const el = <b {...p.make()}>x</b>

    return <div>{() => (p.shown() ? el : null)}</div>
  },
  'inside <Transition>': (p) => <Transition show={() => true}><b ref={ownRef} {...p.make()}>x</b></Transition>,
  'rows with a key': (p) => <div>{() => p.rows().map((n) => <b {...p.make(n)}>{n}</b>)}</div>,
  'created before a change, mounted after it': (p) => {
    const el = <b {...p.make()}>x</b>
    on.set(true)

    return el
  },
  'created and never mounted': (p) => {
    void <b {...p.make()}>x</b>

    return null
  },
}
