/** @jsxImportSource @pyreon/core */
/** Tab and Shift+Tab end inside an open dialog, also after a click on its text. Real keys: the browser moves the focus. */
import { _rp, type VNodeChild } from '@pyreon/core'
import { openLayer } from '@pyreon/core/internal'
import { signal } from '@pyreon/reactivity'
import { query } from '@pyreon/test-utils'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { Overlay } from '../Overlay'

const element = (id: string): HTMLElement => query<HTMLElement>(document, `#${id}`)
const focused = (): string => document.activeElement?.id || document.activeElement?.localName || ''
const isOpen = (id: string): boolean => document.querySelector(`#${id}`) !== null
const tab = (): Promise<void> => userEvent.keyboard('{Tab}')
const back = (): Promise<void> => userEvent.keyboard('{Shift>}{Tab}{/Shift}')

let ends: (() => void)[] = []

afterEach(() => {
  for (const end of ends.splice(0)) end()
})

const show = (page: VNodeChild): void => {
  ends.push(mountInBrowser(page as never).unmount)
}

/** An element of the page that is there before the test mounts something. */
function place(where: 'prepend' | 'append', html = ''): HTMLElement {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body[where](box)
  ends.push(() => box.remove())

  return box
}

type Kind = { type?: 'modal' | 'dropdown'; at?: HTMLElement | undefined; closeOn?: 'manual' | 'clickOnTrigger' }

/** A layer with the controls `<name>1` and `<name>2`, and the button `open-<name>` that opens it. */
const layer = (name: string, kind: Kind = {}, inside?: VNodeChild) => (
  <Overlay
    type={kind.type ?? 'modal'}
    openOn="click"
    closeOn={kind.closeOn ?? 'manual'}
    {...(kind.at && { DOMLocation: kind.at })}
    trigger={(t) => <button ref={t.ref} id={`open-${name}`} />}
  >
    {(c) => (
      <div ref={c.ref} style="background: white; padding: 8px">
        <p id={`${name}-title`}>Title</p>
        <button id={`${name}1`} />
        <p id={`${name}-text`}>Text</p>
        {inside}
        <button id={`${name}2`} />
        <p id={`${name}-end`}>The end</p>
      </div>
    )}
  </Overlay>
)

/** A dialog with this content. The button `open-d` opens it. */
const dialog = (...content: VNodeChild[]) => (
  <Overlay type="modal" openOn="click" closeOn="manual" trigger={(t) => <button ref={t.ref} id="open-d" />}>
    {(c) => <div ref={c.ref}>{content}</div>}
  </Overlay>
)

async function open(name: string, focus = `${name}1`): Promise<void> {
  element(`open-${name}`).click()
  await expect.poll(focused).toBe(focus)
}

const page = (...layers: VNodeChild[]) => (
  <div>
    <a id="before" href="#before">
      before
    </a>
    {layers}
    <a id="after" href="#after">
      after
    </a>
  </div>
)

describe('Tab in an open dialog', () => {
  it.each(['title', 'text', 'end'])('after a click on its %s: Tab goes to the first control, Shift+Tab to the last', async (text) => {
    show(page(layer('a')))
    await open('a')
    await userEvent.click(element(`a-${text}`))
    expect(focused()).toBe('body')
    await back()
    expect(focused()).toBe('a2')
    await userEvent.click(element(`a-${text}`))
    await tab()
    expect(focused()).toBe('a1')
  })

  it('comes back from a control of the page behind', async () => {
    show(page(layer('a')))
    await open('a')
    element('before').focus()
    await tab()
    expect(focused()).toBe('a1')
    element('after').focus()
    await back()
    expect(focused()).toBe('a2')
  })

  it('goes round where the last control that can be seen is, not at a hidden one', async () => {
    show(page(layer('a')))
    await open('a')
    element('a2').insertAdjacentHTML('afterend', '<button id="secret" style="display: none"></button>')
    element('a2').focus()
    await tab()
    expect(focused()).toBe('a1')
    await back()
    expect(focused()).toBe('a2')
  })

  it('goes round at both ends, and one by one between them', async () => {
    show(page(layer('a', {}, <button id="middle" />)))
    await open('a')
    await back()
    expect(focused()).toBe('a2')
    await tab()
    expect(focused()).toBe('a1')
    await tab()
    expect(focused()).toBe('middle')
  })

  it.each(['a field with a handler', 'an editor that listens itself'])('stays in a control that uses Tab, as to indent: %s', async (kind) => {
    const use = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') e.preventDefault()
    }
    const isField = kind === 'a field with a handler'
    show(page(dialog(<button id="first" />, isField ? <textarea id="editor" onKeyDown={use} /> : <div id="editor" contenteditable="true" />)))
    await open('d', 'first')
    if (!isField) element('editor').onkeydown = use
    element('editor').focus()
    await tab()
    expect(focused()).toBe('editor')
    await back()
    expect(focused()).toBe('editor')
  })

  it.each([true, false])('takes a radio group for one stop, checked: %s', async (isChecked) => {
    const plans = ['r1', 'r2', 'r3'].map((id) => <input type="radio" name="plan" id={id} />)
    const stop = isChecked ? 'r2' : 'r1'
    const choose = (): void => {
      if (isChecked) (element('r2') as HTMLInputElement).checked = true
      element('r2').focus()
    }
    show(page(dialog(plans, <button id="ok" />)))
    await open('d', 'r1')
    choose()
    await back()
    expect(focused()).toBe('ok')
    await tab()
    expect(focused()).toBe(stop)
    ends.pop()?.()

    show(page(dialog(<button id="ok" />, plans)))
    await open('d', 'ok')
    choose()
    await tab()
    expect(focused()).toBe('ok')
    await back()
    expect(focused()).toBe(stop)
  })

  it('is the page again when the dialog is gone', async () => {
    const there = signal(true)
    show(page(_rp(() => (there() ? layer('a') : null)) as never))
    await open('a')
    there.set(false)
    element('before').focus()
    await tab()
    expect(focused()).toBe('after')
  })
})

describe('a dropdown that was opened in a dialog', () => {
  const inDialog = async (at?: HTMLElement): Promise<void> => {
    show(page(layer('a', {}, layer('menu', { type: 'dropdown', closeOn: 'clickOnTrigger', at }))))
    await open('a')
    element('open-menu').click()
    await expect.poll(() => isOpen('menu1')).toBe(true)
  }

  it.each([
    ['after the dialog', undefined],
    ['before the dialog', 'prepend'],
  ] as const)('stands %s: it has its own order, and Tab goes from its ends to the controls around its button', async (_, where) => {
    await inDialog(where && place(where))
    element('menu1').focus()
    await tab()
    expect(focused()).toBe('menu2')
    await tab()
    expect(focused()).toBe('a2')
    element('menu2').focus()
    await back()
    expect(focused()).toBe('menu1')
    await back()
    expect(focused()).toBe('open-menu')
  })

  it('counts through another dropdown too', async () => {
    const inner = layer('more', { type: 'dropdown', at: place('prepend') })
    show(page(layer('a', {}, layer('menu', { type: 'dropdown' }, inner))))
    await open('a')
    element('open-menu').click()
    await expect.poll(() => isOpen('open-more')).toBe(true)
    element('open-more').click()
    await expect.poll(() => isOpen('more2')).toBe(true)
    element('more1').focus()
    await tab()
    expect(focused()).toBe('more2')
    await tab()
    expect(focused()).toBe('menu2')
    await tab()
    expect(focused()).toBe('a2')
    element('more1').focus()
    await back()
    expect(focused()).toBe('open-more')
  })

  it.each(['is gone', 'was never named'])('keeps its own order when its button %s', async (button) => {
    const there = signal(true)
    const named = button === 'is gone'
    show(
      page(
        layer(
          'a',
          {},
          <Overlay
            type="dropdown"
            isOpen={!named}
            openOn="click"
            closeOn="manual"
            trigger={(t) => _rp(() => (there() ? <button {...(named && { ref: t.ref })} id="open-list" /> : null)) as never}
          >
            {(c) => (
              <div ref={c.ref}>
                <button id="list1" />
                <button id="list2" />
              </div>
            )}
          </Overlay>,
        ),
      ),
    )
    await open('a')
    if (named) element('open-list').click()
    await expect.poll(() => isOpen('list2')).toBe(true)
    if (named) there.set(false)
    element('list1').focus()
    await tab()
    expect(focused()).toBe('list2')
    await back()
    expect(focused()).toBe('list1')
  })

  it('leaves nothing behind when it is closed, or when the dialog is', async () => {
    const at = place('prepend')
    await inDialog(at)
    element('open-menu').click()
    expect(isOpen('menu1')).toBe(false)
    at.innerHTML = '<button id="old1"></button><button id="old2"></button>'
    element('old1').focus()
    await tab()
    expect(focused()).toBe('a1')
  })
})

it('the popup of another library, after the dialog, keeps the order of the browser', async () => {
  show(page(layer('a')))
  await open('a')
  place('append', '<input id="from"><input id="to">')
  element('from').focus()
  await tab()
  expect(focused()).toBe('to')
  await back()
  expect(focused()).toBe('from')
})

describe('two dialogs on top of each other', () => {
  it('Tab stays in the one that was opened last, then in the other', async () => {
    show(page(layer('b', { closeOn: 'clickOnTrigger' }), layer('a')))
    await open('a')
    await open('b')
    await userEvent.click(element('b-text'))
    await back()
    expect(focused()).toBe('b2')
    await tab()
    expect(focused()).toBe('b1')
    element('open-b').click()
    expect(isOpen('b1')).toBe(false)
    await back()
    expect(focused()).toBe('a2')
  })

  it('the order stays when an option of the one below changes', async () => {
    const closeOnEsc = signal(true)
    show(
      page(
        <Overlay type="modal" openOn="click" closeOn="manual" closeOnEsc={_rp(closeOnEsc) as never} trigger={(t) => <button ref={t.ref} id="open-c" />}>
          {(c) => (
            <div ref={c.ref}>
              <button id="c1" />
            </div>
          )}
        </Overlay>,
        layer('b'),
      ),
    )
    await open('c')
    await open('b')
    closeOnEsc.set(false)
    await back()
    expect(focused()).toBe('b2')
  })

  it('over one with `useFocusTrap`, which brings the focus back: it takes the focus and keeps it', async () => {
    const other = place('prepend', '<button id="h1"></button><button id="h2"></button>')
    ends.push(openLayer({ el: () => other, traps: () => true, recapture: (el) => el.querySelector('button')?.focus() }))
    show(page(layer('a')))
    await open('a')
    await userEvent.click(element('a-text'))
    await back()
    expect(focused()).toBe('a2')
  })
})
