// Coverage: swift-reserved-rename.ts — declaration and reference shapes `swift-reserved-names.test.ts` does not
// write, each asserted on the renamed source: a reserved name bound through array / rest destructuring, an
// `extends` / `implements` clause naming a reserved type (directly and through a namespace import of a sibling), a
// class EXPRESSION, a JSX member tag, `typeof M.Task`, a labelled statement, a qualified type reference with type
// arguments, re-exports from a package and `export { x as Task }`, a source that does not parse, and the name rename of
// a SYNTHESIZED type that collides with an existing name.
import { describe, expect, it } from 'vitest'
import { isSwiftReservedName, renameSwiftReservedNames, sourceSpelling, synthesizedReservedRenames } from '../swift-reserved-rename'

const renamed = (src: string): string => renameSwiftReservedNames(src)?.code ?? src

describe('bindings', () => {
  it('array and rest destructuring bind a reserved name like a plain declaration', () => {
    expect(renamed('const [Task, ...Group] = [1, 2]\nconst { a, ...Data } = { a: 1 }\nconsole.log(Task, Group, Data)\n')).toBe(
      'const [Task_, ...Group_] = [1, 2]\nconst { a, ...Data_ } = { a: 1 }\nconsole.log(Task_, Group_, Data_)\n',
    )
  })

  it('an array hole binds nothing', () => {
    expect(renamed('const [, Task] = [1, 2]\nconsole.log(Task)\n')).toBe('const [, Task_] = [1, 2]\nconsole.log(Task_)\n')
  })

  it('a class EXPRESSION bound to a reserved name is renamed as a value', () => {
    expect(renamed('const Task = class Inner {}\nnew Task()\n')).toBe('const Task_ = class Inner {}\nnew Task_()\n')
  })
})

describe('reference positions', () => {
  // `M.Data` in an `extends` / `implements` clause is a MemberExpression (an expression position), and was left as
  // `Data` while the sibling declares `Data_`: the heritage named a type that does not exist natively.
  it('extends / implements clauses (also through a namespace import) and qualified type references with arguments', () => {
    const out = renamed(`import * as M from './models'
interface Error { code: number }
interface Rich extends Error, M.Data { more: string }
class Impl implements Error, M.Group { code = 1 }
type Box = M.Group<Error>
type Q = typeof M.Task
`)
    expect(out).toContain('interface Error_ {')
    expect(out).toContain('interface Rich extends Error_, M.Data_ {')
    expect(out).toContain('class Impl implements Error_, M.Group_ {')
    expect(out).toContain('type Box_ = M.Group_<Error_>')
    expect(out).toContain('type Q = typeof M.Task_')
  })

  it('a JSX member tag reads only its object; a label is not a binding', () => {
    const out = renamed(`import * as UI from './ui'
const Group = 1
export function Page() {
  Group: for (const x of [Group]) { break Group }
  return <UI.Group n={Group} />
}
`)
    expect(out).toContain('const Group_ = 1')
    expect(out).toContain('for (const x of [Group_])')
    expect(out).toContain('Group: for')
    expect(out).toContain('break Group }')
    // `<UI.Group>`: the member of a namespace tag is the sibling's component, spelled by the sibling.
    expect(out).toContain('<UI.Group n={Group_} />')
  })
})

describe('exports', () => {
  // `export { local as Task }` in a file with no reserved binding of its own was left as `Task`, while every importer
  // spells it `Task_`: the import then named an export that does not exist.
  it('a re-export from a package is never renamed; `export { x as Task }` renames the exported name', () => {
    expect(renameSwiftReservedNames("export { Task } from '@acme/models'\n")).toBeUndefined()
    expect(renamed('const local = 1\nexport { local as Task }\n')).toBe('const local = 1\nexport { local as Task_ }\n')
  })

  it('in a file that renames its own name, a package re-export and a non-reserved import type stay as written', () => {
    expect(renamed("const Task = 1\nexport { Group } from '@acme/models'\nexport { Task }\ntype M = import('./models').Mine\n")).toBe(
      "const Task_ = 1\nexport { Group } from '@acme/models'\nexport { Task_ }\ntype M = import('./models').Mine\n",
    )
  })

  it('a re-export from a sibling under a reserved name is renamed on both sides', () => {
    expect(renamed("export { Task as Group } from './models'\n")).toBe("export { Task_ as Group_ } from './models'\n")
  })
})

describe('refusals', () => {
  it('a source that does not parse is left to the parser', () => {
    expect(renameSwiftReservedNames('const Task = (\n')).toBeUndefined()
  })

  it('isSwiftReservedName: undefined and the primitive spellings are not reserved; trailing underscores are', () => {
    expect(isSwiftReservedName(undefined)).toBe(false)
    expect(isSwiftReservedName('Int')).toBe(false)
    expect(isSwiftReservedName('Task__')).toBe(true)
  })
})

describe('synthesizedReservedRenames / sourceSpelling', () => {
  it('a synthesized reserved type is renamed past every name already declared or kept', () => {
    const code = 'struct Task {}\nstruct Task_ {}\nstruct Group {}\nenum Mine {}\n'
    // Two synthesized names whose first free spelling is the same one must not both take it (a duplicate declaration).
    expect([...synthesizedReservedRenames(code, new Set(['Group', 'Task__']), '')]).toEqual([
      ['Task', 'Task___'],
      ['Task_', 'Task____'],
    ])
    expect([...synthesizedReservedRenames(code, new Set(), 'Home')]).toEqual([
      ['Task', 'TaskHome'],
      ['Task_', 'Task_Home'],
      ['Group', 'GroupHome'],
    ])
  })

  it('sourceSpelling with nothing renamed is the text itself', () => {
    expect(sourceSpelling('Task_ stays', [])).toBe('Task_ stays')
  })
})
