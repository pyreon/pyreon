/** What an element takes as in Solid. The type check of the package fails if a line stops being right, or stops being an error. */
import { createSignal, type JSX } from '../index'

const [on] = createSignal(true)
const select = (_id: number, event: MouseEvent & { currentTarget: HTMLButtonElement }): void => event.currentTarget.blur()
const Card = (props: { title?: JSX.Element; children: JSX.Element }): JSX.Element => <p title="card">{props.title}{props.children}</p>
const Button = (props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & { tone: string }): JSX.Element => <button {...props} class={props.tone} />
const red: JSX.CSSProperties = { color: 'red' }
const focus: JSX.EventHandlerUnion<HTMLInputElement, FocusEvent> = (event) => event.currentTarget.select()
const model = (el: HTMLInputElement, value: () => string): string => `${el.value}${value()}`

export const right = (): JSX.Element[] => {
  let box: HTMLDivElement | undefined

  return [
    <div ref={box}>{box?.id}</div>,
    <button ref={(el) => el.focus()} onClick={(event) => event.currentTarget.blur()}>a</button>,
    <button onClick={[select, 5]} classList={{ on: on() }}>b</button>,
    <button onclick={(event) => event.currentTarget.blur()} ondblclick={[select, 7]}>b</button>,
    <button on:click={(event) => event.currentTarget.blur()} oncapture:keydown={(event) => event.key}>c</button>,
    <div on:wheel={{ handleEvent: (event) => event.deltaY, passive: true }}>d</div>,
    <div on:my-event={(event: CustomEvent<string>) => event.detail}>e</div>,
    <input prop:value="a" attr:data-id={5} bool:inert={on()} use:model="a" />,
    <svg ref={(el) => el.ownerSVGElement?.getBBox()} />,
    <Button tone="dark" disabled style={red} onClick={[select, 6]} ref={(el) => el.focus()}>
      h
    </Button>,
    <input onFocus={focus} />,
    <Card title={<b>f</b>}>text</Card>,
    <Card title="g">{on() && 'text'}</Card>,
  ]
}

export const wrong = (): JSX.Element[] => {
  let box: HTMLDivElement | undefined

  return [
    // @ts-expect-error -- a `<div>` is no `<input>`
    <input ref={box} />,
    // @ts-expect-error -- a button has no `href`
    <button href="/">a</button>,
    // @ts-expect-error -- a click has no `key`
    <button on:click={(event) => event.key}>b</button>,
    // @ts-expect-error -- the data has a handler
    <button onClick={['select', 5]}>c</button>,
    <p>{box?.id}</p>,
  ]
}

it('is checked by the type check', () => {
  expect([typeof right, typeof wrong, typeof model]).toEqual(['function', 'function', 'function'])
})
