import { describe, expect, it } from 'vitest'
import { transform } from '../index'
import { createModuleIndex } from '../module-index'

const APP: Record<string, string> = {
  '/app/models.ts': 'export interface Item { id: string; label: string }\nexport interface Props { item: Item }\n',
  '/app/index.ts': "export type { Item, Props as CardProps } from './models'\nexport { Card } from './Card'\n",
  '/app/Card.tsx': "import { Text } from '@pyreon/primitives'\nimport type { Item } from './models'\ninterface Props { item: Item }\nexport function Card(props: Props) { return <Text>{props.item.label}</Text> }\n",
  '/app/List.tsx': "import { Stack } from '@pyreon/primitives'\nimport { Card, type Item as Entry } from './index'\ninterface Props { first: Entry; second: Entry }\nexport function List(props: Props) { return <Stack><Card item={props.first} /><Card item={props.second} /></Stack> }\n",
  '/app/App.tsx': "import { List } from './List'\nimport type { Item, CardProps } from './index'\nconst one: Item = { id: '1', label: 'One' }\nconst card: CardProps = { item: one }\nexport function App() { return <List first={one} second={card.item} /> }\n",
}

const PAGES = ['/app/Card.tsx', '/app/List.tsx', '/app/App.tsx']

describe('the files of a build', () => {
  it.each(['swift', 'kotlin'] as const)('are each read once, whatever looks them up: %s', (target) => {
    const reads = new Map<string, number>()
    const moduleIndex = createModuleIndex({
      compiledModules: PAGES,
      readModule: (path) => {
        reads.set(path, (reads.get(path) ?? 0) + 1)

        return APP[path]
      },
    })
    for (const filename of PAGES) transform(APP[filename]!, { target, filename, moduleIndex, compiledModules: PAGES })
    expect([...reads.keys()]).toEqual(expect.arrayContaining(Object.keys(APP)))
    expect([...reads].filter(([, times]) => times > 1)).toEqual([])
  })

  it('are parsed once for the steps that only read them, and again for another text', () => {
    const index = createModuleIndex({ readModule: (path) => APP[path] })
    const [path, source] = Object.entries(APP)[0]!
    const tree = index.parsed(path, source)
    expect(index.parsed(path, source)).toBe(tree)
    expect(index.parsed(path, `${source}export type Id = string\n`).program.body).toHaveLength(tree.program.body.length + 1)
  })
})
