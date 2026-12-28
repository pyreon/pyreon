import { For } from '@pyreon/core'
import { Button, Field, Inline, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

/**
 * Add a few todos. In the browser, `<Stack>`, `<Text>`, `<Field>` and `<Button>` become
 * ordinary HTML elements. The same file is the source of the iOS and Android view.
 */
export default function TodoApp() {
  const draft = signal('')
  const todos = signal<string[]>([])

  return (
    <Stack gap="md" padding="md">
      <Text size="lg" weight="bold">Todos</Text>
      <Field
        value={() => draft()}
        onChangeText={(t) => draft.set(t)}
        onSubmit={() => {
          if (draft().trim() === '') return
          todos.update((xs) => [...xs, draft()])
          draft.set('')
        }}
        placeholder="Add..."
      />
      <Inline gap="sm" align="center">
        <Text>Total: {() => todos().length}</Text>
        <Button
          variant="primary"
          onPress={() => {
            todos.update((xs) => [...xs, draft()])
            draft.set('')
          }}
        >
          Add
        </Button>
        <Button
          variant="ghost"
          onPress={() => todos.set([])}
        >
          Clear
        </Button>
      </Inline>
      <Stack gap="xs">
        <For each={() => todos().map((t, i) => ({ t, i }))} by={(x) => x.i}>
          {(x) => <Text>• {x.t}</Text>}
        </For>
      </Stack>
    </Stack>
  )
}
