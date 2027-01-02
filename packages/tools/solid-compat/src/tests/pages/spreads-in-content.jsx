/** A component with `{...values()}` inside of other content stays when the values change, and gets names that come and go. */
import { children, createComponent, createMemo, createSignal, ErrorBoundary, For, Index, Match, mergeProps, onCleanup, onMount, Show, splitProps, Suspense, Switch } from 'solid-js'
import { Dynamic } from 'solid-js/web'

export const log = []
const [n, setN] = createSignal(1)
const values = () => ({ title: 't' + n(), ...(n() === 3 ? { class: 'three' } : {}) })

const Field = (props) => {
  onMount(() => log.push('made ' + props.name))
  onCleanup(() => log.push('gone ' + props.name))

  return <input name={props.name} title={props.title} class={props.class} data-names={Object.keys(props).join(' ')} data-has={'class' in props} />
}

const Box = (props) => <p>{props.children}</p>
const Kids = (props) => { const kids = children(() => props.children); return <p>{kids()}</p> }
const Handed = (props) => <Field name="handed" {...props.of} />
const Slots = (props) => <p>{props.row({ ...values() })}{props.head}</p>
const Chosen = (props) => { const [own, rest] = splitProps(props, ['as']); return <Dynamic component={own.as} {...rest} /> }
const Merged = (props) => { const all = mergeProps({ class: 'default' }, props); return <Dynamic component={all.as} {...all} /> }

export default function App() {
  const isShown = createMemo(() => n() > 0)
  const memo = createMemo(() => isShown() && <Field name="memo" {...values()} />)
  const inCall = () => <Field name="call" {...values()} />
  const variable = <Field name="variable" {...values()} />

  return <div>
    {memo()}{variable}
    {n() > 0 && <Field name="and" {...values()} />}{n() > 0 ? <Field name="test" {...values()} /> : null}{n() > 0 && <input name="element" {...values()} />}
    <Show when={n() > 0}><Field name="show" {...values()} /></Show><Show when={n() > 0}>{() => <Field name="show, called" {...values()} />}</Show>
    <Switch><Match when={n() > 0}><Field name="match" {...values()} /></Match></Switch>
    <For each={[1]}>{() => <Field name="for" {...values()} />}</For><Index each={[n()]}>{(value) => <Field name="index" {...values()} title={value()} />}</Index>
    <Box><Field name="box" {...values()} /></Box><Kids><Field name="kids" {...values()} /></Kids><Box>{[<Field name="list" {...values()} />, n()]}</Box>
    {inCall()}<Handed of={values()} /><Handed {...{ of: values() }} />
    <ErrorBoundary fallback="failed"><Field name="boundary" {...values()} /></ErrorBoundary><Suspense fallback="waits"><Field name="suspense" {...values()} /></Suspense>
    {createComponent(Field, mergeProps({ name: 'created' }, values))}<Slots row={(given) => <Field name="row" {...given} />} head={<Field name="head" {...values()} />} />
    <Dynamic component={Box}><Field name="in dynamic" {...values()} /></Dynamic><Dynamic component={Field} name="dynamic" {...values()} />
    <Chosen as={Field} name="chosen" title={'t' + n()} {...values()} /><Merged as={Field} name="merged" {...values()} />
    <button onclick={() => log.push('small ' + n())}>small</button><button {...{ onclick: () => log.push('small, spread ' + n()) }}>small</button>
  </div>
}

const type = (page) => {
  for (const field of page.querySelectorAll('input')) field.value = 'typed'
  page.querySelector('[name=show]').focus()
}

export const steps = [
  ['type', type],
  ['two', () => setN(2)],
  ['three', () => setN(3)],
  ['press', (page) => { for (const button of page.querySelectorAll('button')) button.click() }],
  ['four', () => setN(4)],
  ['none', () => setN(0)],
]

const ORDER = 'What goes in one update ends in another order: here what reads the signal first, then what a test takes away. At the end of the page the first one ends first.'

export const differs = [
  {
    step: 'none',
    why: ORDER,
    what: 'log',
    solid: 'gone memo, gone and, gone test, gone show, gone show, called, gone match, gone list, gone row, made list, made row',
    layer: 'gone list, gone row, gone memo, gone and, gone test, gone show, gone show, called, gone match, made list, made row',
  },
  {
    step: 'end',
    why: ORDER,
    what: 'log',
    solid:
      'gone merged, gone chosen, gone dynamic, gone in dynamic, gone head, gone row, gone created, gone suspense, gone boundary, gone call, gone list, gone kids, gone box, gone handed, gone handed, gone index, gone for, gone variable',
    layer:
      'gone variable, gone for, gone index, gone box, gone kids, gone list, gone call, gone handed, gone handed, gone boundary, gone suspense, gone created, gone row, gone head, gone in dynamic, gone dynamic, gone chosen, gone merged',
  },
]
