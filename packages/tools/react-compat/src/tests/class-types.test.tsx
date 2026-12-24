/** @jsxImportSource @pyreon/react-compat */
/**
 * Class components in JSX and in `createElement()`: their props, `defaultProps`
 * and refs have types. The checks are the `@ts-expect-error` lines, as in
 * `jsx-typed-props.test.ts`.
 */
import type { VNodeChild } from '@pyreon/core'
import { act, Component, createElement, createRef } from '../index'
import { createRoot } from '../dom'

interface LabelProps {
  text: string
  size: number
}

class Label extends Component<LabelProps, { on: boolean }> {
  static defaultProps = { size: 1 }
  override state = { on: false }

  toggle(): void {
    this.setState({ on: !this.state.on })
  }

  override render(): VNodeChild {
    return <b title={String(this.state.on)}>{`${this.props.text} ${this.props.size}`}</b>
  }
}

async function show(view: VNodeChild): Promise<string> {
  const el = document.createElement('div')
  await act(() => createRoot(el).render(view))

  return el.innerHTML.replace(/<!--.*?-->/gs, '')
}

describe('types of class components', () => {
  it('JSX takes the props of the class, a key and a ref', async () => {
    const ref = createRef<Label>()
    expect(await show(<Label text="a" size={2} key="k" ref={ref} />)).toBe('<b title="false">a 2</b>')
    expect(ref.current?.props.text).toBe('a')
  })

  it('a prop with a default can be left out', async () => {
    expect(await show(<Label text="a" />)).toBe('<b title="false">a 1</b>')
  })

  it('JSX rejects a missing prop and one of the wrong type', () => {
    // @ts-expect-error — `text` is required
    expect(<Label />).toBeTruthy()
    // @ts-expect-error — `size` is a number
    expect(<Label text="a" size="big" />).toBeTruthy()
  })

  it('createElement() does the same', async () => {
    expect(await show(createElement(Label, { text: 'a', size: 3 }))).toBe('<b title="false">a 3</b>')
    // @ts-expect-error — `size` is a number
    expect(createElement(Label, { text: 'a', size: 'big' })).toBeTruthy()
  })
})
