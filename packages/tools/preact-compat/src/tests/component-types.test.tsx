/** @jsxImportSource @pyreon/preact-compat */
/* oxlint-disable jsx-a11y/label-has-associated-control, jsx-a11y/control-has-associated-label, jsx-a11y/media-has-caption, jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events, jsx-a11y/anchor-is-valid -- elements for the type checker, never on a page */
/** Components as Preact apps and component kits write them. The checks are the `@ts-expect-error` lines. */
import { h, Suspense as CoreSuspense } from '@pyreon/core'
import type { Dispatch, Inputs, StateUpdater } from '../hooks'
import type {
  AnyComponent,
  Attributes,
  ComponentProps,
  ComponentType,
  Consumer,
  Context,
  CSSProperties,
  HTMLAttributes,
  JSX,
  Provider,
  RenderableProps,
  VNode,
} from '../index'
import * as React from '../compat'
import { render as mountIn } from '../index'
import {
  createContext,
  forwardRef,
  isValidElement,
  memo,
  useReducer,
  useRef,
  useState,
} from '../compat'

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'plain' | 'loud'
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ tone = 'plain', className, ...rest }, ref) => (
    <button ref={ref} className={`${tone} ${className?.trim()}`} {...rest} />
  ),
)

Button.displayName = 'Button'

interface RowProps {
  user: { id: number; name: string }
  onPick?: (id: number) => void
}

const Row = memo(function Row({ user, onPick }: RowProps) {
  return (
    <li>
      <button type="button" onClick={() => onPick?.(user.id)}>
        {user.name}
      </button>
    </li>
  )
})

const ada = { id: 1, name: 'Ada' }

describe('types of components', () => {
  it('forwardRef takes the element and the props', () => {
    const button = React.createRef<HTMLButtonElement>()
    const link = React.createRef<HTMLAnchorElement>()
    const Box = forwardRef<HTMLDivElement>((_, ref) => <div ref={ref} />)
    const Inferred = forwardRef(
      (props: { a: string }, ref: React.ForwardedRef<HTMLInputElement>) => (
        <input ref={ref} value={props.a} readOnly />
      ),
    )
    expect(
      <Button ref={button} tone="loud" type="submit" onClick={(e) => e.currentTarget.form} />,
    ).toBeTruthy()
    expect(<Button ref={(el) => el?.form} key="a" aria-label="b" data-c="d" />).toBeTruthy()
    expect(<Button ref={null} />).toBeTruthy()
    expect(<Box ref={React.createRef()} />).toBeTruthy()
    expect(<Inferred a="b" ref={React.createRef<HTMLInputElement>()} />).toBeTruthy()
    // @ts-expect-error — the ref of a link does not hold a button
    expect(<Button ref={link} />).toBeTruthy()
    // @ts-expect-error — not a tone
    expect(<Button tone="nope" />).toBeTruthy()
    // @ts-expect-error — no such prop
    expect(<Button nope />).toBeTruthy()
    // @ts-expect-error — `a` is missing
    expect(<Inferred />).toBeTruthy()
  })

  it('memo takes props that are an interface', () => {
    const ByName = memo<RowProps>(
      ({ user }) => <li>{user.name}</li>,
      (last, next) => last.user.name === next.user.name,
    )
    const WithRef = memo(
      forwardRef<HTMLLIElement, RowProps>(({ user }, ref) => <li ref={ref}>{user.name}</li>),
    )
    expect(<Row user={ada} onPick={(id) => id.toFixed()} />).toBeTruthy()
    expect(<ByName user={ada} />).toBeTruthy()
    expect(<WithRef user={ada} ref={React.createRef<HTMLLIElement>()} />).toBeTruthy()
    // @ts-expect-error — `user` is missing
    expect(<Row />).toBeTruthy()
    // @ts-expect-error — a click is no prop of it
    expect(<Row user={ada} onClick={() => {}} />).toBeTruthy()
  })

  it('the ref of an element holds that element', () => {
    function Nodes() {
      const [node, setNode] = useState<HTMLDivElement | null>(null)
      const input = useRef<HTMLInputElement>(null)
      const div = useRef<HTMLDivElement>(null)

      return (
        <>
          <div ref={setNode} title={node?.id} />
          <div ref={(el: HTMLDivElement | null) => void el?.align} />
          <input ref={input} />
          <input ref={null} />
          {/* @ts-expect-error — an input is no `<div>` */}
          <input ref={div} />
          {/* @ts-expect-error — nor is a link */}
          <a href="/" ref={(el: HTMLInputElement | null) => void el?.value}>home</a>
        </>
      )
    }
    expect(<Nodes />).toBeTruthy()
  })

  it('the attributes of an element are props of a component', () => {
    interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
      label: string
      onChange?: (value: string) => void
    }
    const Field = ({ label, onChange, ...rest }: FieldProps) => (
      <label>
        {label}
        <input onChange={(e) => onChange?.(e.currentTarget.value)} {...rest} />
      </label>
    )
    const Card = ({ style, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
      <div style={{ ...style, margin: 0 }} {...rest} />
    )
    const Icon = (props: React.SVGProps<SVGSVGElement>) => (
      <svg viewBox="0 0 1 1" strokeWidth={2} {...props} />
    )
    const Link = ({ children, ...rest }: React.ComponentPropsWithoutRef<'a'>) => <a {...rest}>{children}</a>
    const Search = (props: React.HTMLProps<HTMLInputElement>) => <input {...props} />
    const Drawing = (props: React.HTMLProps<SVGSVGElement>) => <svg {...props} />
    const Loud = (props: React.ComponentProps<typeof Button>) => <Button {...props} tone="loud" />
    expect(
      <Field label="a" onChange={(value) => value.trim()} placeholder="b" maxLength={3} />,
    ).toBeTruthy()
    expect(
      <Card id="a" onClick={(e) => e.currentTarget.align} style={{ color: 'red' }} />,
    ).toBeTruthy()
    expect(<Icon width={16} />).toBeTruthy()
    expect(<Link href="/" hrefLang="cs" />).toBeTruthy()
    expect(<Loud disabled />).toBeTruthy()
    expect(<Search type="search" value="a" />).toBeTruthy()
    expect(<Drawing viewBox="0 0 1 1" />).toBeTruthy()
    // @ts-expect-error — no attribute of a `<div>`
    expect(<Card nope="a" />).toBeTruthy()
    // @ts-expect-error — an `<input>` is not sent anywhere
    expect(<Search href="/" />).toBeTruthy()
    // @ts-expect-error — not an attribute of a link
    expect(<Link checked />).toBeTruthy()
    // @ts-expect-error — `label` is missing
    expect(<Field placeholder="b" />).toBeTruthy()
    // @ts-expect-error — `Loud` has the props of `Button`
    expect(<Loud tone={1} />).toBeTruthy()
  })

  it('a component can take a tag or a component', () => {
    type BoxProps<T extends React.ElementType> = { as?: T } & Omit<
      React.ComponentPropsWithoutRef<T>,
      'as'
    >
    function Box<T extends React.ElementType = 'div'>({ as, ...rest }: BoxProps<T>) {
      const Tag: React.ElementType = as ?? 'div'

      return <Tag {...rest} />
    }
    const withFrame =
      <P extends object>(Inner: React.ComponentType<P>) =>
      (props: P) => (
        <div>
          <Inner {...props} />
        </div>
      )
    const Framed = withFrame(Row)
    expect(<Box as="a" href="/" />).toBeTruthy()
    expect(<Box as={Row} user={ada} />).toBeTruthy()
    expect(<Framed user={ada} />).toBeTruthy()
    // @ts-expect-error — a `<div>` has no `href`
    expect(<Box href="/" />).toBeTruthy()
    // @ts-expect-error — `user` is missing
    expect(<Framed />).toBeTruthy()
  })

  it('an element knows its props where they are named', () => {
    const Tabs = ({ children }: { children: React.ReactElement<{ label: string }>[] }) => (
      <p>{children.map((tab) => tab.props.label.toUpperCase())}</p>
    )
    const Tab = ({ label }: { label: string }) => <b>{label}</b>
    const named = (child: React.ReactNode) =>
      isValidElement<{ className?: string }>(child)
        ? React.cloneElement(child, { className: 'a' })
        : child
    expect(
      <Tabs>
        <Tab label="a" />
        <Tab label="b" />
      </Tabs>,
    ).toBeTruthy()
    expect(named(<b />)).toBeTruthy()
    const styled: React.ReactElement<{ className?: string }> = <b />
    expect(React.cloneElement(styled, { className: 'a', title: 'b' })).toBeTruthy()
    const child: VNode = <b />
    expect(React.cloneElement(child, { class: 'on' })).toBeTruthy()
    // @ts-expect-error — props are an object
    expect(React.cloneElement(child, 'on')).toBeTruthy()
  })

  it('a context, a reducer and an error have their types', () => {
    const Size: React.Context<number> = createContext(1)
    const size: React.ContextType<typeof Size> = 2
    const count: React.Reducer<number, 'more' | 'less'> = (state, action) =>
      action === 'more' ? state + 1 : state - 1
    const Count = () => {
      const [n, act] = useReducer(count, size)

      // @ts-expect-error — not an action
      const wrong = () => act('nope')

      return <button onClick={n > 9 ? wrong : () => act('more')}>{n}</button>
    }
    class Catch extends React.Component<React.PropsWithChildren> {
      override componentDidCatch(error: Error, info: React.ErrorInfo) {
        void [error.message, info.componentStack?.trim()]
      }

      override render() {
        return this.props.children
      }
    }
    const keys: React.Key[] = ['a', 1]
    // @ts-expect-error — a context of numbers
    const wrong: React.Context<string> = Size
    expect([<Count />, <Catch key={keys[0]} />, wrong].every(Boolean)).toBe(true)
  })

  it('lazy takes what a module can export as a component', () => {
    class Old extends React.Component<{ title: string }> {
      override render() {
        return this.props.title
      }
    }
    const LazyOld = React.lazy(async () => ({ default: Old }))
    const LazyRow = React.lazy(async () => ({ default: Row }))
    const LazyButton = React.lazy(async () => ({ default: Button }))
    expect(<LazyOld title="a" />).toBeTruthy()
    expect(<LazyRow user={ada} />).toBeTruthy()
    expect(<LazyButton tone="loud" />).toBeTruthy()
    // @ts-expect-error — `title` is missing
    expect(<LazyOld />).toBeTruthy()
  })

  it("the names that 'preact' itself has are in the main entry", () => {
    const Page = ({ children, title }: RenderableProps<{ title: string }>): VNode => (
      <p title={title}>{children}</p>
    )
    const pages: ComponentType<{ title: string }>[] = [Page]
    const props: ComponentProps<typeof Page> = { title: 'a' }
    const attributes: HTMLAttributes<HTMLElement> = {
      className: 'a',
      onClick: (e) => e.currentTarget.id,
    }
    const Size: Context<number> = React.createContext(1)
    expect([pages, props, attributes, Size].every(Boolean)).toBe(true)
  })

  it('JSX has the names that it has in Preact 10', () => {
    interface CardProps extends JSX.HTMLAttributes<HTMLDivElement> {
      tone?: 'plain' | 'loud'
      look?: JSX.CSSProperties
    }
    const Card = ({ tone, look = {}, ...rest }: CardProps): JSX.Element => (
      <div title={tone} style={look} {...rest} />
    )
    const pick = (e: JSX.TargetedMouseEvent<HTMLDivElement>) => e.currentTarget.align
    const move: JSX.PointerEventHandler<HTMLDivElement> = (e) => e.pointerId
    const shown: JSX.TargetedEvent<HTMLInputElement, KeyboardEvent>['key'] = 'a'
    const tag: keyof JSX.IntrinsicElements = 'div'
    expect(<Card tone="loud" look={{ color: 'red' }} onClick={pick} onPointerMove={move} />).toBeTruthy()
    expect([shown, tag]).toEqual(['a', 'div'])
    // @ts-expect-error — not a tone
    expect(<Card tone="nope" />).toBeTruthy()
    // @ts-expect-error — no attribute of a `<div>`
    expect(<Card href="/" />).toBeTruthy()
    // @ts-expect-error — a name of a style
    expect(<Card look={{ colour: 'red' }} />).toBeTruthy()
  })

  it('media, text input and the spellings of Preact are there', () => {
    expect(
      <video
        onEnded={(e) => e.currentTarget.play()}
        onTimeUpdate={(e) => e.currentTarget.currentTime}
      />,
    ).toBeTruthy()
    expect(<input onCompositionEnd={(e) => e.data} />).toBeTruthy()
    expect(
      <div onGotPointerCapture={(e) => e.pointerId} onTransitionStart={(e) => e.propertyName} />,
    ).toBeTruthy()
    expect(<time dateTime="2026-12-23">today</time>).toBeTruthy()
    // @ts-expect-error — a video has no such event
    expect(<video onNope={() => {}} />).toBeTruthy()
  })

  it('a style with a prefix is written with a capital', () => {
    const clamp: React.CSSProperties = { WebkitBoxOrient: 'vertical', WebkitLineClamp: 2 }
    const smooth: React.CSSProperties = {
      MozOsxFontSmoothing: 'grayscale',
      msOverflowStyle: 'none',
      WebkitFontSmoothing: 'antialiased',
    }
    expect(<p style={{ ...clamp, ...smooth, WebkitTransform: 'none' }}>a</p>).toBeTruthy()
    // @ts-expect-error — without its capital the name has no effect
    expect(<p style={{ webkitLineClamp: 2 }}>a</p>).toBeTruthy()
  })

  it('an element that fails, opens or gets a text has the event for it', () => {
    const opens = (e: React.ToggleEvent<HTMLDetailsElement>) => e.newState
    const types = (e: React.CompositionEvent<HTMLInputElement>) => e.data
    expect(
      <img src="/a.png" alt="" onError={(e) => void (e.currentTarget.src = '/b.png')} />,
    ).toBeTruthy()
    expect(<details onToggle={opens} onBeforeToggle={(e) => e.oldState} />).toBeTruthy()
    expect(<input onCompositionStart={types} />).toBeTruthy()
    // @ts-expect-error — a button gets no text from an input method
    expect(<button type="button" onCompositionStart={types} />).toBeTruthy()
  })

  it('the value of a field may be a number', () => {
    expect(<select value={2} onChange={() => {}} />).toBeTruthy()
    expect(<select defaultValue={2} />).toBeTruthy()
    expect(<textarea value={3} onChange={() => {}} />).toBeTruthy()
    expect(<button type="submit" value={4} />).toBeTruthy()
  })

  it('a Suspense may have no fallback, and says nothing about it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(<React.Suspense>text</React.Suspense>).toBeTruthy()
      const box = document.createElement('div')
      mountIn(<React.Suspense>text</React.Suspense>, box)
      expect(box.textContent).toBe('text')
      expect(warn).not.toHaveBeenCalled()
      // One in a component of Pyreon on the same page still says it.
      const own = document.createElement('div')
      mountIn(h(CoreSuspense, { fallback: undefined, children: 'own' }), own)
      expect(own.textContent).toBe('own')
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('a library can name what memo, forwardRef, lazy and createContext make', () => {
    const RowBody = ({ user }: RowProps) => <li>{user.name}</li>
    const Kept: React.MemoExoticComponent<typeof RowBody> = memo(RowBody)
    const Named: React.NamedExoticComponent<RowProps> = Row
    const field: React.ForwardRefRenderFunction<HTMLInputElement, { label: string }> = (
      { label },
      ref,
    ) => <input ref={ref} aria-label={label} />
    const Field = forwardRef(field)
    const Theme = createContext('light')
    const Provider: React.Provider<string> = Theme.Provider
    const Consumer: React.Consumer<string> = Theme.Consumer
    expect(<Kept user={ada} />).toBeTruthy()
    expect(<Named user={ada} />).toBeTruthy()
    expect(<Field label="a" ref={React.createRef<HTMLInputElement>()} />).toBeTruthy()
    expect(
      <Provider value="dark">
        <Consumer>{(theme) => theme.toUpperCase()}</Consumer>
      </Provider>,
    ).toBeTruthy()
    // @ts-expect-error — `user` is missing
    expect(<Kept />).toBeTruthy()
    // @ts-expect-error — `user` is missing
    expect(<Named />).toBeTruthy()
    // @ts-expect-error — `label` is missing
    expect(<Field />).toBeTruthy()
    // @ts-expect-error — the ref of a button
    expect(<Field label="a" ref={React.createRef<HTMLButtonElement>()} />).toBeTruthy()
    // @ts-expect-error — a context of texts
    expect(<Provider value={1} />).toBeTruthy()
    // @ts-expect-error — a number has no such method
    expect(<Consumer>{(theme) => theme.toFixed()}</Consumer>).toBeTruthy()
  })

  it('every element has the type of its attributes', () => {
    const Load = (props: React.ScriptHTMLAttributes<HTMLScriptElement>) => <script {...props} />
    const Quote = (props: React.BlockquoteHTMLAttributes<HTMLQuoteElement>) => <blockquote {...props} />
    const Cues = (props: React.TrackHTMLAttributes<HTMLTrackElement>) => <track {...props} />
    const media: React.MediaHTMLAttributes<HTMLVideoElement> = { muted: true, preload: 'none' }
    const named: React.AriaAttributes = { 'aria-label': 'a' }
    const parts: React.DOMAttributes<HTMLButtonElement> = { onClick: (e) => e.currentTarget.form }
    const target: React.HTMLAttributeAnchorTarget = '_blank'
    const role: React.AriaRole = 'dialog'
    const kept: React.ClassAttributes<HTMLButtonElement> = { key: 'a', ref: { current: null } }
    expect(<Load src="/a.js" async />).toBeTruthy()
    expect(<Quote cite="/a" />).toBeTruthy()
    expect(<Cues kind="captions" />).toBeTruthy()
    expect(<video {...media} />).toBeTruthy()
    expect(<button type="button" {...named} {...parts} {...kept} role={role} />).toBeTruthy()
    expect(<a href="/" target={target}>a</a>).toBeTruthy()
    // @ts-expect-error — a script goes nowhere
    expect(<Load href="/" />).toBeTruthy()
    // @ts-expect-error — a video opens nothing
    expect((props: React.MediaHTMLAttributes<HTMLVideoElement>) => props.href).toBeTruthy()
    // @ts-expect-error — no attribute for assistive technology
    expect((props: React.AriaAttributes) => props.id).toBeTruthy()
    // @ts-expect-error — neither a handler nor the content
    expect((props: React.DOMAttributes<HTMLButtonElement>) => props.id).toBeTruthy()
  })

  it("the names of 'preact' and 'preact/hooks' that libraries use", () => {
    const Field = ({ label, ref, children }: RenderableProps<{ label: string }, HTMLInputElement>) => (
      <label>
        {label}
        <input ref={ref} />
        {children}
      </label>
    )
    class Old extends React.Component<{ label: string }> {
      override render() {
        return this.props.label
      }
    }
    const both: AnyComponent<{ label: string }>[] = [Field, Old]
    const red: CSSProperties = { color: 'red' }
    const key: Attributes = { key: 1 }
    const Theme = createContext('light')
    const provider: Provider<string> = Theme.Provider
    const consumer: Consumer<string> = Theme.Consumer
    const next: StateUpdater<number> = (n) => n + 1
    const set: Dispatch<StateUpdater<number>> = () => {}
    const inputs: Inputs = [set(next)]
    // @ts-expect-error — the ref of an input
    expect(<Field label="a" ref={React.createRef<HTMLButtonElement>()} />).toBeTruthy()
    // @ts-expect-error — it takes a label
    const wrong: AnyComponent<{ size: number }> = Old
    // @ts-expect-error — a name of a style
    const style: CSSProperties = { colour: 'red' }
    expect(<Field label="a" ref={React.createRef<HTMLInputElement>()} />).toBeTruthy()
    expect([both, red, key, provider, consumer, inputs, wrong, style].every(Boolean)).toBe(true)
  })

  it('what the layer does not do is refused', () => {
    // @ts-expect-error — a set is not shown as a list: use `[...names]`
    expect(<p>{new Set(['a'])}</p>).toBeTruthy()
    // @ts-expect-error — a form is sent by the browser: use `onSubmit`
    expect(<form action={() => {}} />).toBeTruthy()
    // @ts-expect-error — other text than the server sent is always replaced
    expect(<p suppressHydrationWarning>a</p>).toBeTruthy()
  })
})
