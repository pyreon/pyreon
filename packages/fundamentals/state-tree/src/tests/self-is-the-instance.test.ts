import { describe, expect, it } from 'vitest'
import {
  addMiddleware,
  applyPatch,
  applySnapshot,
  arrayOf,
  clone,
  destroy,
  getParent,
  getPath,
  getRoot,
  getSnapshot,
  getType,
  hasParent,
  identifier,
  isAlive,
  isRoot,
  model,
  onAction,
  onPatch,
  onSnapshot,
  reference,
  type ReferenceField,
  resolveIdentifier,
} from '../index'
import { getModelInstance, getModelSnapshot, registerInstance, unregisterInstance } from '../devtools'

/**
 * Inside a model, `self` is the instance. Each function that takes an instance is
 * called with it here, from an action, without a cast.
 */
const Todo = model({ state: { id: identifier(), title: '', done: false } })
  .views((self) => ({
    label: () => `${getPath(self)} ${self.title()}`,
  }))
  .actions((self) => ({
    me: () => self,
    toggle: () => self.done.update((d) => !d),
    call: <T>(fn: (node: typeof self) => T): T => fn(self),
  }))

const List = model({ state: { todos: arrayOf(Todo), selected: reference(Todo) } })

function setup() {
  const list = List.create({
    todos: [
      { id: 'a', title: 'one', done: false },
      { id: 'b', title: 'two', done: false },
    ],
  })

  return { list, todo: list.todos()[1]! }
}

const settled = () => new Promise<void>((resolve) => queueMicrotask(resolve))

describe('self is the instance', () => {
  it('has one identity', () => {
    const { list, todo } = setup()
    expect(todo.me()).toBe(todo)
    expect(list.todos().includes(todo.me() as typeof todo)).toBe(true)
  })

  it('getSnapshot, applySnapshot, onSnapshot', async () => {
    const { todo } = setup()
    expect(todo.call((self) => getSnapshot(self))).toEqual({ id: 'b', title: 'two', done: false })

    const seen: unknown[] = []
    todo.call((self) => onSnapshot(self, (snapshot) => seen.push(snapshot)))
    todo.call((self) => applySnapshot(self, { title: 'three' }))
    expect(todo.title()).toBe('three')
    await settled()
    expect(seen).toEqual([{ id: 'b', title: 'three', done: false }])
  })

  it('onPatch, applyPatch', () => {
    const { todo } = setup()
    const paths: string[] = []
    todo.call((self) => onPatch(self, (patch) => paths.push(patch.path)))
    todo.call((self) => applyPatch(self, { op: 'replace', path: '/title', value: 'new' }))
    expect(todo.title()).toBe('new')
    expect(paths).toEqual(['/title'])
  })

  it('addMiddleware, onAction', () => {
    const { todo } = setup()
    const names: string[] = []
    todo.call((self) => {
      onAction(self, (call) => names.push(`seen ${call.name}`))
      addMiddleware(self, (call, next) => {
        names.push(`around ${call.name}`)

        return next(call)
      })
    })
    todo.toggle()
    expect(names).toEqual(['seen toggle', 'around toggle'])
  })

  it('getParent, hasParent, isRoot, getRoot, getPath', () => {
    const { list, todo } = setup()
    expect(todo.call((self) => getParent(self))).toBe(list)
    expect(todo.call((self) => hasParent(self))).toBe(true)
    expect(todo.call((self) => isRoot(self))).toBe(false)
    expect(todo.call((self) => getRoot(self))).toBe(list)
    expect(todo.call((self) => getPath(self))).toBe('/todos/1')
    expect(todo.label()).toBe('/todos/1 two')
  })

  it('resolveIdentifier and a reference field', () => {
    const { list, todo } = setup()
    expect(todo.call((self) => resolveIdentifier(self, Todo, 'b'))).toBe(todo)

    todo.call((self) => getRoot<typeof list>(self).selected.set(self as typeof todo))
    expect(list.selected.id()).toBe('b')
    expect(list.selected()).toBe(todo)
  })

  it('a reference field takes self without a cast', () => {
    // The example of the changeset.
    const Item = model({ state: { id: identifier(), title: '' } }).actions((self) => ({
      select: () => getRoot<{ selected: ReferenceField<object> }>(self).selected.set(self),
    }))
    const Items = model({ state: { items: arrayOf(Item), selected: reference(Item) } })
    const items = Items.create({ items: [{ id: 'a', title: 'one' }] })

    items.items()[0]!.select()
    expect(items.selected()).toBe(items.items()[0])
  })

  it('clone, getType', () => {
    const { todo } = setup()
    const copy = todo.call((self) => clone(self))
    expect(copy).not.toBe(todo)
    expect(getSnapshot(copy)).toEqual(getSnapshot(todo))
    expect(todo.call((self) => getType(self))).toBe(Todo)
  })

  it('registerInstance of the devtools', () => {
    const { todo } = setup()
    todo.call((self) => registerInstance('todo', self))
    expect(getModelInstance('todo')).toBe(todo)
    expect(getModelSnapshot('todo')).toEqual(getSnapshot(todo))
    unregisterInstance('todo')
  })

  it('isAlive, destroy', () => {
    const { todo } = setup()
    expect(todo.call((self) => isAlive(self))).toBe(true)
    todo.call((self) => destroy(self))
    expect(isAlive(todo)).toBe(false)
  })

  it('works in lifecycle handlers, also when afterCreate destroys the instance', () => {
    const seen: string[] = []
    const Draft = model({ state: { title: 'x' } }).lifecycle((self) => ({
      afterCreate: () => {
        seen.push(`created ${JSON.stringify(getSnapshot(self))}`)
        destroy(self)
      },
      beforeDestroy: () => {
        seen.push(`closing ${isAlive(self)}`)
        destroy(self)
      },
    }))

    expect(isAlive(Draft.create())).toBe(false)
    expect(seen).toEqual(['created {"title":"x"}', 'closing true'])
  })
})
