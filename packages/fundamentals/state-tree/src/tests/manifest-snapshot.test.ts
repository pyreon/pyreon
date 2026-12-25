import {
  renderApiReferenceEntries,
  renderLlmsFullSection,
  renderLlmsTxtLine,
} from '@pyreon/manifest'
import manifest from '../manifest'

describe('gen-docs — state-tree snapshot', () => {
  it('renders to llms.txt bullet', () => {
    expect(renderLlmsTxtLine(manifest)).toMatchInlineSnapshot(`"- [@pyreon/state-tree](https://pyreon.dev/docs/reference/state-tree): Structured reactive state tree — composable models with snapshots, patches, and middleware. State mutations must go through actions — direct \`.set()\` calls on state signals bypass middleware and patch recording. The model enforces this in dev mode."`)
  })

  it('renders to llms-full.txt section', () => {
    expect(renderLlmsFullSection(manifest)).toMatchInlineSnapshot(`
      "## @pyreon/state-tree — State Tree

      MobX-State-Tree-inspired structured state management built on Pyreon signals. Models compose state (signals), views (computeds), and actions into self-contained units that support typed snapshots, JSON-patch record/replay, and action interception middleware. Models can nest other models for tree-shaped state, and \`.asHook(id)\` provides singleton instances scoped to a store-like registry — per process in a browser, and per REQUEST on a server under \`@pyreon/runtime-server\`, which isolates that registry automatically.

      \`\`\`typescript
      import { model, getSnapshot, applySnapshot, onPatch, applyPatch, addMiddleware } from '@pyreon/state-tree'

      // Define a model — chainable: state, then .views(), then .actions():
      const Todo = model({ state: { title: '', done: false } })
        .views((self) => ({
          summary: () => \`\${self.title()} [\${self.done() ? 'x' : ' '}]\`,
        }))
        .actions((self) => ({
          toggle: () => self.done.set(!self.done()),
          rename: (title: string) => self.title.set(title),
        }))

      const TodoList = model({ state: { todos: [] as ReturnType<typeof Todo.create>[] } })
        .actions((self) => ({
          add: (title: string) => {
            const todo = Todo.create({ title, done: false })
            self.todos.update(list => [...list, todo])
          },
        }))

      // Create instances:
      const list = TodoList.create({ todos: [] })
      list.add('Write tests')
      list.todos()[0].toggle()

      // Snapshots — typed recursive serialization:
      const snap = getSnapshot(list)
      applySnapshot(list, { todos: [{ title: 'Restored', done: true }] })

      // JSON patches — record/replay for undo, sync, debugging:
      const patches: Patch[] = []
      const dispose = onPatch(list, (patch) => patches.push(patch))
      list.add('New item')
      // Later: applyPatch(list, patches[0]) to replay

      // Middleware — intercept any action in the tree:
      addMiddleware(list, (call, next) => {
        console.log(\`Action: \${call.name}\`, call.args)
        return next(call)
      })

      // Singleton hook for app-wide state:
      const useTodoList = TodoList.asHook('todo-list')
      const shared = useTodoList() // same ModelInstance on every call
      shared.add('Persisted item')
      \`\`\`

      > **Actions only**: State mutations must go through actions — direct \`.set()\` calls on state signals bypass middleware and patch recording. The model enforces this in dev mode.
      >
      > **Snapshot serialization**: \`getSnapshot\` reads via \`.peek()\` so it does not subscribe to signals. The snapshot is a one-time read, not a reactive computed.
      >
      > **Devtools**: Import \`@pyreon/state-tree/devtools\` for a WeakRef-based registry of live model instances. Tree-shakeable — zero cost unless imported.
      >
      > **Sign-out**: An \`asHook\` singleton belongs to the signed-in user: \`resetScope('user')\` (from \`@pyreon/reactivity\`) sets it back to its initial state and destroys it, and the next use makes a new one. \`asHook(id, { perUser: false })\` keeps one every user of the browser shares. An instance you made with \`.create()\` is yours: put it in a component, or clear it with \`registerReset()\`.
      "
    `)
  })

  it('renders to MCP api-reference entries', () => {
    const record = renderApiReferenceEntries(manifest)
    // model + SchemaModelHelpers + DeepPartial + ModelDefinition + getSnapshot
    // + applySnapshot + onPatch + applyPatch + addMiddleware
    // + destroy + isAlive + clone + getType (PR 2)
    // + volatile + onSnapshot + onAction (PR 3)
    // + getParent (tree helpers) = 17
    // + resetHook (asHook singleton reset) = 21
    // + arrayOf (arrayOf / mapOf model containers) = 22
    expect(Object.keys(record).length).toBe(22)
    expect(record['state-tree/arrayOf']!.notes).toContain('mapOf')
    expect(record['state-tree/resetHook']!.notes).toContain('singleton')
    expect(record['state-tree/model']!.notes).toContain('chainable builder')
    expect(record['state-tree/model']!.notes).toContain('schema')
    expect(record['state-tree/model']!.notes).toContain('async')
    expect(record['state-tree/model']!.mistakes?.split('\n').length).toBe(6)
    expect(record['state-tree/ModelDefinition']).toBeDefined()
    expect(record['state-tree/ModelDefinition']!.notes).toContain('chainable')
    expect(record['state-tree/SchemaModelHelpers']).toBeDefined()
    expect(record['state-tree/SchemaModelHelpers']!.notes).toContain('five')
    expect(record['state-tree/SchemaModelHelpers']!.example).toContain('deepPatch')
    expect(record['state-tree/SchemaModelHelpers']!.example).toContain('update')
    expect(record['state-tree/DeepPartial']).toBeDefined()
    expect(record['state-tree/DeepPartial']!.notes).toContain('Recursive partial')
    // Lifecycle surface (PR 2)
    expect(record['state-tree/destroy']!.notes).toContain('does NOT free memory')
    expect(record['state-tree/isAlive']).toBeDefined()
    expect(record['state-tree/clone']!.notes).toContain('independent')
    expect(record['state-tree/getType']).toBeDefined()
    // Volatile + subscriptions (PR 3)
    expect(record['state-tree/volatile']!.notes).toContain('EXCLUDED from snapshots')
    expect(record['state-tree/onSnapshot']!.notes).toContain('COALESCED')
    expect(record['state-tree/onAction']!.notes).toContain('observe')
    // Tree traversal
    expect(record['state-tree/getParent']!.notes).toContain('tree PARENT')
    // References & identifiers
    expect(record['state-tree/identifier']!.notes).toContain('IDENTIFIER')
    expect(record['state-tree/reference']!.notes).toContain('RESOLVES to the live node')
    expect(record['state-tree/resolveIdentifier']).toBeDefined()
  })
})
