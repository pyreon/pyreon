/** @jsxImportSource @pyreon/preact-compat */
/* oxlint-disable jsx-a11y/anchor-has-content, jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- elements for the type checker, never on a page */
/** Handlers, tags and attributes in JSX have Preact's types. The checks are the `@ts-expect-error` lines. */
import type { ComponentChildren, FunctionalComponent, Signalish, SignalLike, TargetedEvent, TargetedMouseEvent, VNode } from '../index'
import * as React from '../compat'
import { computed, signal } from '../signals'
import type { ChangeEvent, FocusEvent, FormEvent, KeyboardEvent, MouseEvent, SyntheticEvent } from '../compat'

describe('types of elements', () => {
  it("one that names the event as in 'preact' fits", () => {
    const Field: FunctionalComponent<{ children: ComponentChildren }> = ({ children }) => <label>{children}</label>
    const field: VNode = (
      <Field>
        <input onInput={(e: TargetedEvent<HTMLInputElement>) => e.currentTarget.value} />
        <input onInput={(e: TargetedEvent<HTMLInputElement, InputEvent>) => e.data} />
        <button onClick={(e: TargetedMouseEvent<HTMLButtonElement>) => e.clientX} />
      </Field>
    )
    expect(field).toBeTruthy()
  })

  it('one that names its event fits', () => {
    const elements = [
      <input onChange={(e: ChangeEvent<HTMLInputElement>) => e.currentTarget.value} />,
      <input type="checkbox" onChange={(e: React.ChangeEvent<HTMLInputElement>) => e.currentTarget.checked} />,
      <input onChange={(e: SyntheticEvent) => e.preventDefault()} />,
      <input onChange={(e: FormEvent<HTMLInputElement>) => e.currentTarget.value} />,
      <input onInput={(e: FormEvent<HTMLInputElement>) => e.currentTarget.value} />,
      <input onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key} onKeyUp={(e: KeyboardEvent) => e.key} />,
      <input onFocus={(e: FocusEvent<HTMLInputElement>) => e.currentTarget.value} onBlur={(e: FocusEvent) => e.relatedTarget} />,
      <select onChange={(e: ChangeEvent<HTMLSelectElement>) => e.currentTarget.selectedOptions} />,
      <select onBlur={(e: FocusEvent<HTMLSelectElement>) => e.currentTarget.value} />,
      <textarea onChange={(e: ChangeEvent<HTMLTextAreaElement>) => e.currentTarget.value} />,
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
    const onChange: React.ChangeEventHandler<HTMLInputElement> = (e) => e.currentTarget.value
    const onKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => e.key
    const onFocus: React.FocusEventHandler<HTMLInputElement> = (e) => e.currentTarget.value
    const onClick: React.MouseEventHandler<HTMLButtonElement> = (e) => e.clientX
    const onSubmit: React.FormEventHandler<HTMLFormElement> = (e) => e.preventDefault()
    const onAny: React.EventHandler<React.SyntheticEvent> = (e) => e.preventDefault()
    expect(<input onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onAny} />).toBeTruthy()
    expect(<button onClick={onClick} />).toBeTruthy()
    expect(<form onSubmit={onSubmit} />).toBeTruthy()
  })

  it('one for another element does not', () => {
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
      <React.Fragment>
        <React.Suspense fallback={<p>wait</p>}>
          <React.Fragment key="a">
            text {1} {null}
            <Hello name="a" />
          </React.Fragment>
          <Box icon={<i />}>text</Box>
        </React.Suspense>
      </React.Fragment>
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

  it('an attribute takes a signal of its value', () => {
    const name = signal('Ada')
    const count = signal(3)
    const elements = [
      <input value={name} disabled={computed(() => count.value > 3)} onInput={(e) => (name.value = e.currentTarget.value)} />,
      <progress value={count} max={10} />,
      <button type="button" class={computed(() => `size-${count.value}`)} title={signal<string | undefined>(undefined)} aria-label={name} />,
      <p style={computed(() => ({ opacity: count.value / 10 }))}>{count}</p>,
      // @ts-expect-error -- `disabled` is a boolean
      <button type="button" disabled={name} />,
      // @ts-expect-error -- `tabIndex` is a number
      <p tabIndex={name} />,
      // @ts-expect-error -- a handler is a function, not a signal of one
      <button type="button" onClick={signal(() => {})} />,
      // @ts-expect-error -- a list of values does not come from a signal
      <select multiple value={signal(['a', 'b'])} />,
      // @ts-expect-error -- nor does a list of classes
      <p class={signal(['a', 'b'])} />,
    ]
    expect(elements).toHaveLength(9)
  })

  it('a prop of your own takes a value or a signal of it', () => {
    const Title = ({ text }: { text: Signalish<string> }) => <h1 title={text}>{typeof text === 'string' ? text : text.value}</h1>
    const text: SignalLike<string> = signal('Ada')
    const titles = [
      <Title text="Ada" />,
      <Title text={text} />,
      // @ts-expect-error -- a signal of a number
      <Title text={signal(1)} />,
    ]
    expect(titles).toHaveLength(3)
  })
})
