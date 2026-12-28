/** Where only a real browser decides: the focus, the selection in a field, and what the page of a server keeps when it is taken over. */
import { query } from '@pyreon/test-utils'
import { userEvent } from 'vitest/browser'
import { createSignal, Dynamic, For, hydrate, render, type ValidComponent } from '../index'
import { log, NotesPage, SERVED } from './fixtures/notes'

let page: HTMLElement
let stop: (() => void) | undefined

beforeEach(() => {
  page = document.body.appendChild(document.createElement('main'))
  log.length = 0
})

afterEach(() => {
  stop?.()
  stop = undefined
  page.remove()
})

const field = (name = 'input') => query<HTMLInputElement>(page, name)
const rows = (): string => [...page.querySelectorAll('li')].map((row) => row.textContent).join()

describe('the page of a server', () => {
  it('stays when the browser takes it over: nodes, typed text and focus, and never the fallback', async () => {
    page.innerHTML = SERVED
    const before = [...page.querySelectorAll('*')]
    field().focus()
    await userEvent.keyboard('tea')
    field().setSelectionRange(1, 2)
    let hasWaited = false
    const watcher = new MutationObserver(() => {
      hasWaited ||= page.querySelector('em') !== null
    })
    watcher.observe(page, { childList: true, subtree: true })

    stop = hydrate(() => <NotesPage />, page)
    await expect.poll(() => log.filter((line) => line !== 'asks')).toEqual(['mounted in the page: true, with 2', 'text: '])
    expect([...page.querySelectorAll('*')]).toEqual(before)
    expect(hasWaited).toBe(false)
    expect(document.activeElement).toBe(field())
    expect([field().value, field().selectionStart, field().selectionEnd]).toEqual(['tea', 1, 2])
    watcher.disconnect()

    const note = field('[aria-label=note]')
    await userEvent.type(note, 'jam')
    await userEvent.click(query(page, 'button'))
    expect([rows(), note.value, page.querySelector('button')?.textContent]).toEqual(['jam,milk,bread', '', 'Add 3'])
  })
})

describe('a field below a list', () => {
  it('keeps the focus and the selection while the list changes', async () => {
    const [names, setNames] = createSignal(['b', 'c'])
    let blurs = 0
    stop = render(
      () => (
        <div>
          <ul>{names().map((name) => <li>{name}</li>)}</ul>
          <ol><For each={names()}>{(name, at) => <li>{at()}{name}</li>}</For></ol>
          <p>{names().length > 0 && <input aria-label="name" onBlur={() => blurs++} />}</p>
        </div>
      ),
      page,
    )
    const own = field()
    own.focus()
    await userEvent.keyboard('hello')
    own.setSelectionRange(1, 4)
    for (const next of [['a', 'b', 'c'], ['c', 'b', 'a'], ['c'], ['d', 'c', 'e']]) {
      setNames(next)
      expect(rows()).toBe([...next, ...next.map((name, at) => at + name)].join())
      expect(field()).toBe(own)
      expect([document.activeElement === own, own.selectionStart, own.selectionEnd]).toEqual([true, 1, 4])
    }
    await userEvent.keyboard('i')
    expect([own.value, blurs]).toEqual(['hio', 0])
  })

  it('keeps them in a row that moves', async () => {
    const all = [1, 2, 3].map((id) => ({ id }))
    const [items, setItems] = createSignal(all)
    stop = render(() => <For each={items()}>{(item) => <input id={`f${item.id}`} />}</For>, page)
    const own = field('#f2')
    own.focus()
    await userEvent.keyboard('two')
    setItems([{ id: 4 }, ...all.toReversed()])
    expect([...page.querySelectorAll('input')].map(({ id }) => id)).toEqual(['f4', 'f3', 'f2', 'f1'])
    expect([page.querySelector('#f2') === own, own.value, document.activeElement === own]).toEqual([true, 'two', true])
  })
})

describe('<Dynamic>', () => {
  it('keeps its element while the attributes change, and makes another one for another tag', async () => {
    const Loud = (props: { title?: string; children?: unknown }) => <strong title={props.title}>{props.children as string}!</strong>
    const [tag, setTag] = createSignal<ValidComponent>('button')
    const [title, setTitle] = createSignal('one')
    let clicks = 0
    stop = render(() => <Dynamic component={tag()} title={title()} onClick={() => clicks++}>{title()}</Dynamic>, page)
    const first = query(page, 'button')
    first.focus()
    setTitle('two')
    expect([page.querySelector('button') === first, first.title, first.textContent, document.activeElement === first]).toEqual([true, 'two', 'two', true])
    await userEvent.click(first)
    expect(clicks).toBe(1)
    setTag('a')
    expect(page.innerHTML.replaceAll(/<!--.*?-->/g, '')).toBe('<a title="two">two</a>')
    setTag(() => Loud)
    setTitle('three')
    expect(page.innerHTML.replaceAll(/<!--.*?-->/g, '')).toBe('<strong title="three">three!</strong>')
  })
})
