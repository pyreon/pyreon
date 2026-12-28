/** Props, children, spreads, contexts and `<Dynamic>`. */
import { createSignal, mergeProps, splitProps, children, createContext, useContext, createMemo, createEffect, onMount } from 'solid-js'
import { Dynamic } from 'solid-js/web'
export const log = []
const [a, setA] = createSignal('a1')
const [b, setB] = createSignal('b1')
const Ctx = createContext('none')
const Leaf = () => <code>{useContext(Ctx)}</code>
const Merged = (given) => { const props = mergeProps({ a: 'default', c: 'c0' }, given); const [own, rest] = splitProps(props, ['a']); return <p {...rest}>{own.a}{props.c}</p> }
const Kids = (props) => { const c = children(() => props.children); createEffect(() => log.push('kids ' + c.toArray().length)); return <div>{c()}</div> }
const Twice = (props) => <section>{props.children}|{props.label}</section>
const Render = (props) => <aside>{props.children(props.x)}</aside>
const Spread = (props) => <a {...props} />
export default function App() {
  let box, input
  onMount(() => log.push('box ' + box?.tagName + ' ' + input?.tagName))
  const attrs = () => (a() === 'a1' ? { title: a(), id: 'q' } : { title: a(), lang: 'cs' })
  return <div ref={box}>
    <input ref={(el) => { input = el }} value={a()} />
    <Merged a={a()} title={b()} />
    <Merged title={b()} />
    <Kids>{a()}<b>x</b>{b()}</Kids>
    <Twice label={b()}>one {a()}</Twice>
    <Twice label={b()}>{a()}</Twice>
    <Render x={a()}>{(x) => <i>{x} {b()}</i>}</Render>
    <Spread href={a()} class={b()}>link {a()}</Spread>
    <u {...attrs()}>u</u>
    <Ctx.Provider value={a()}><Leaf /></Ctx.Provider>
    <Dynamic component={a() === 'a1' ? 'h1' : 'h2'} title={b()}>dyn {b()}</Dynamic>
    <button disabled={a() === ''} aria-label={`x ${b()}`}>{`t ${a()}`}</button>
  </div>
}
export const steps = [['a', () => setA('a2')], ['b', () => setB('b2')], ['a empty', () => setA('')]]
