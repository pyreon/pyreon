/** @jsxImportSource @pyreon/react-compat */
/* oxlint-disable jsx-a11y/anchor-has-content, jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- elements for the type checker, never on a page */
/** Handlers and attributes in JSX have React's types. The checks are the `@ts-expect-error` lines. */
import * as React from '../index'
import { createContext, useState } from '../index'
import type { ChangeEvent, FocusEvent, FormEvent, KeyboardEvent, MouseEvent, SyntheticEvent } from '../index'

const press = (e: KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.value
const click = (e: MouseEvent<HTMLButtonElement>) => e.nativeEvent.offsetX
const any = (e: SyntheticEvent) => e.persist()
const change = (e: ChangeEvent<HTMLInputElement>) => e.target.checked

function Field() {
  const [value, setValue] = useState('')

  return <input value={value} onInput={(e) => setValue(e.currentTarget.value)} onKeyDown={press} onFocus={any} />
}

describe('types of elements', () => {
  it('a handler written for React fits', () => {
    expect(<Field />).toBeTruthy()
    expect(<input type="checkbox" onChange={change} />).toBeTruthy()
    expect(<button onClick={click} onClickCapture={(e) => e.isPropagationStopped()} />).toBeTruthy()
    expect(<button onDoubleClick={(e) => e.nativeEvent.detail} />).toBeTruthy()
    expect(<form onSubmit={(e) => e.preventDefault()} />).toBeTruthy()
    expect(<select onChange={(e) => e.target.selectedIndex} defaultValue="a" />).toBeTruthy()
  })

  it('one that names its event fits', () => {
    const elements = [
      <input onChange={(e: ChangeEvent<HTMLInputElement>) => e.target.value} />,
      <input type="checkbox" onChange={(e: React.ChangeEvent<HTMLInputElement>) => e.target.checked} />,
      <input onChange={(e: SyntheticEvent) => e.preventDefault()} />,
      <input onChange={(e: FormEvent<HTMLInputElement>) => e.currentTarget.value} />,
      <input onInput={(e: FormEvent<HTMLInputElement>) => e.currentTarget.value} />,
      <input onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key} onKeyUp={(e: KeyboardEvent) => e.key} />,
      <input onFocus={(e: FocusEvent<HTMLInputElement>) => e.target.value} onBlur={(e: FocusEvent) => e.relatedTarget} />,
      <select onChange={(e: ChangeEvent<HTMLSelectElement>) => e.target.selectedOptions} />,
      <select onBlur={(e: FocusEvent<HTMLSelectElement>) => e.currentTarget.value} />,
      <textarea onChange={(e: ChangeEvent<HTMLTextAreaElement>) => e.target.value} />,
      <textarea onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => e.shiftKey} />,
      <form onSubmit={(e: FormEvent<HTMLFormElement>) => new FormData(e.currentTarget)} />,
      <form onSubmit={(e: FormEvent) => e.preventDefault()} onReset={(e: FormEvent<HTMLFormElement>) => e.type} />,
      <button onClick={(e: MouseEvent<HTMLButtonElement>) => e.clientX} />,
      <button onClick={(e: MouseEvent) => e.stopPropagation()} />,
      <a href="/" onClick={(e: MouseEvent<HTMLAnchorElement>) => e.currentTarget.href} />,
      <div onClick={(e: MouseEvent<HTMLDivElement>) => e.currentTarget.id} />,
      <div onMouseEnter={(e: MouseEvent<HTMLElement>) => e.type} />,
    ]
    expect(elements.every(Boolean)).toBe(true)
  })

  it('one that has the type of a handler fits', () => {
    const onChange: React.ChangeEventHandler<HTMLInputElement> = (e) => e.target.value
    const onKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => e.key
    const onFocus: React.FocusEventHandler<HTMLInputElement> = (e) => e.target.value
    const onClick: React.MouseEventHandler<HTMLButtonElement> = (e) => e.clientX
    const onSubmit: React.FormEventHandler<HTMLFormElement> = (e) => e.preventDefault()
    const onAny: React.EventHandler<React.SyntheticEvent> = (e) => e.preventDefault()
    expect(<input onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onAny} />).toBeTruthy()
    expect(<button onClick={onClick} />).toBeTruthy()
    expect(<form onSubmit={onSubmit} />).toBeTruthy()
  })

  it('one for another element does not', () => {
    // @ts-expect-error — `click` is for a button
    expect(<input onClick={click} />).toBeTruthy()
    // @ts-expect-error — a click has no key
    expect(<button onClick={(e) => e.key} />).toBeTruthy()
    // @ts-expect-error — a key event is not a click
    expect(<button onClick={(e: KeyboardEvent<HTMLButtonElement>) => e.key} />).toBeTruthy()
    // @ts-expect-error — nor is the click of a button that of a link
    expect(<a href="/" onClick={(e: MouseEvent<HTMLButtonElement>) => e.type} />).toBeTruthy()
  })

  it('the names that are written as tags are tags', () => {
    const Hello: React.FC<{ name: string }> = ({ name }) => <p>{name}</p>
    const Box = ({ children, icon }: React.PropsWithChildren<{ icon?: React.ReactNode }>) => (
      <div>
        {icon}
        {children}
      </div>
    )
    Hello.displayName = 'Hello'
    const page: React.ReactElement = (
      <React.StrictMode>
        <React.Suspense fallback={<p>wait</p>}>
          <React.Fragment key="a">
            text {1} {null}
            <Hello name="a" />
          </React.Fragment>
          <Box icon={<i />}>text</Box>
        </React.Suspense>
      </React.StrictMode>
    )
    expect(page).toBeTruthy()
    // @ts-expect-error — a fragment has no attributes
    expect(<React.Fragment class="a" />).toBeTruthy()
    // @ts-expect-error — `name` is missing
    expect(<Hello />).toBeTruthy()
  })

  it('a select has a start value, and an element without one does not', () => {
    expect(<select defaultValue="a" />).toBeTruthy()
    expect(<select defaultValue={2} />).toBeTruthy()
    expect(<select multiple defaultValue={['a', 'b']} />).toBeTruthy()
    // @ts-expect-error — not a choice
    expect(<select defaultValue={true} />).toBeTruthy()
    // @ts-expect-error — a `div` starts with nothing
    expect(<div defaultValue="a" />).toBeTruthy()
  })

  it('SVG attributes have their names in React', () => {
    expect(<path strokeWidth={2} strokeLinecap="round" fillRule="evenodd" d="M0 0" />).toBeTruthy()
    // @ts-expect-error — not a line cap
    expect(<path strokeLinecap="big" />).toBeTruthy()
  })

  it('a context is an element, and its value is checked', () => {
    const Size = createContext(1)
    expect(<Size value={2}>text</Size>).toBeTruthy()
    expect(<Size.Provider value={2} />).toBeTruthy()
    // @ts-expect-error — a context of numbers takes no text
    expect(<Size value="2" />).toBeTruthy()
  })
})
