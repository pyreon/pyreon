// @ts-nocheck — PMTC handles typing; tsc errors are noise.
//
// The bare `<Text>{count} text</Text>` multi-child shape (canonical
// Pyreon-runtime pattern) trips a TS variance limitation: each multi-
// child slot is typed against `VNodeChildAtom`, and a `Computed<T>` is
// `(): T` + extra props, which fails the strict overload assignment.
// The web Vite build doesn't care (Vite/esbuild don't typecheck);
// only `tsc --noEmit` does. Native targets typecheck via PMTC, not tsc.
// `@ts-nocheck` keeps the source readable + cross-target clean.
//
// PMTC TodoMVC reference — the SINGLE source for web, iOS, and Android.
//
// Phase E3 acceptance criterion: one file in `examples/native-todomvc/src/`.
// The web host's `src/entry-client.tsx` imports it, and the iOS and Android
// emit scripts (`scripts/build-ios.sh`, `scripts/build-android.sh`) compile
// it. ONE file, THREE targets.
//
// Uses canonical @pyreon/primitives vocabulary (auto-imported on web
// via @pyreon/vite-plugin's jsxAutoImport pass; on native the PMTC
// compiler resolves bare tags via its canonical-primitives table —
// imports would be no-ops, so iOS source keeps the import surface
// minimal):
//
//   <Stack> / <Inline>          (was <VStack> / <HStack>)
//   <Field value onChangeText>  (was <TextField value onInput>)
//   <Button onPress>            (was <Button onClick>)
//   <Toggle value onChange>     (was <Checkbox checked onChange>)
//
// `gap` / `align` props resolve per-target via the canonical-primitives
// table (web: flex CSS; SwiftUI: spacing arg + alignment; Compose:
// Arrangement.spacedBy + alignment). `data-testid` becomes
// `.accessibilityIdentifier()` on SwiftUI and `Modifier.testTag()` on
// Compose — the same string the web e2e selects on (`getByTestId`)
// reaches XCUITest + Espresso. The compiler handles the translation
// silently for any data-* attr (E3.1).

import { state, derived, signalOf } from '@pyreon/core/plain'
// `@pyreon/storage` — cross-platform persistence (Phase 0+: still
// uses localStorage on web; Phase 1+ adds @pyreon/storage-ios /
// @pyreon/storage-android per the platform-abstractions spec).
import { useStorage } from '@pyreon/storage'
import { useCrashReporter } from '@pyreon/hooks'
// Canonical primitives — type-only on native (PMTC resolves bare
// JSX tags via its canonical-primitives table at compile time),
// real values on web (the imported components ARE the DOM renderers).
// Same .tsx file works on all three targets.
import { For, Show } from '@pyreon/core'
import { Stack, Inline, Text, Button, Field, Toggle } from '@pyreon/primitives'
// `<TransitionGroup>` (the animated keyed-list wrapper) is used BARE — no
// import. On native, PMTC lowers the tag via its emit table (SwiftUI VStack +
// `.animation`, Compose `animateContentSize`). On web, @pyreon/vite-plugin's
// jsxAutoImport pass supplies its DOM-package component (same mechanism as
// For/Show above). The source must NOT import that DOM package itself — PMTC
// classifies any such file as web-only and skips its native emit.

type Todo = { id: number; text: string; done: boolean }
type Filter = 'all' | 'active' | 'completed'


export function TodoApp() {
  const todos = useStorage<Todo[]>('pyreon-todomvc:todos', [])
  // Crash reporting for the shipped app: the release lanes crash a RELEASE build of this app on a Simulator and an
  // emulator and symbolicate the report this reporter persists (CRA-5, scripts/release-crash-*.sh). The emit starts
  // it on appear; nothing here reads it, so the binding is unused on purpose.
  // oxlint-disable-next-line no-unused-vars
  const crash = useCrashReporter()
  let filter = state<Filter>('all')
  let draft = state<string>('')

  const visible = derived(() => {
    const xs = todos()
    if (filter === 'active') return xs.filter(t => !t.done)
    if (filter === 'completed') return xs.filter(t => t.done)
    return xs
  })

  const remaining = derived(() => todos().filter(t => !t.done).length)
  const hasCompleted = derived(() => todos().some(t => t.done))

  const addTodo = () => {
    const text = draft.trim()
    if (text.length === 0) return
    // Derive the next id from PERSISTED state — a module-level counter
    // resets on every launch while todos survive via useStorage, so a
    // second-session add collided with a persisted id and the duplicate
    // `<For by={id}>` key silently dropped the new row (caught by
    // test_todosPersistAcrossRelaunch on a state-polluted simulator).
    const maxId = todos().reduce((m, t) => (t.id > m ? t.id : m), 0)
    todos.set([...todos(), { id: maxId + 1, text, done: false }])
    draft = ''
  }

  const toggle = (id: number) => {
    todos.set(todos().map(t => t.id === id ? { ...t, done: !t.done } : t))
  }

  const remove = (id: number) => {
    todos.set(todos().filter(t => t.id !== id))
  }

  const clearCompleted = () => {
    todos.set(todos().filter(t => !t.done))
  }

  // A web `<For>` row runs once per key, so its `t` is the todo as it was
  // when the row mounted: `toggle` replaces the object under the same id, and
  // a row reading `t.done` (or `props.todo.done` in `TodoRow`) keeps the first
  // value on web. It shows the moment something other than this checkbox
  // changes `done` — a second tab writing the same storage key. iOS and
  // Android redraw the row, so only web went stale. Read the live value by id:
  // the call keeps it reactive on web and lowers to a plain lookup on native.
  const isDone = (id: number) => todos().some(t => t.id === id && t.done)

  return (
    <Stack gap={2} data-testid="todo-app">
      <Field
        value={signalOf<typeof draft>(draft)}
        onChangeText={(t) => { draft = t }}
        onSubmit={addTodo}
        placeholder="What needs to be done?"
        data-testid="new-todo"
      />

      {/* M2.8 animated keyed list — <TransitionGroup> animates the enter/
          leave of the <For> rows. Native: iOS wraps the ForEach in a stable
          VStack carrying `.animation(.default, value: visible)` (SwiftUI
          animates ForEach insert/remove keyed on the list); Android wraps the
          list in `Column(modifier = Modifier.animateContentSize())`. The
          web-only CSS enter/leave props are ignored on native. Adding/removing
          a todo now flows through the animated list path. */}
      <TransitionGroup>
        <For each={signalOf<typeof visible>(visible)} by={(t) => t.id}>
          {(t) => (
            <TodoRow
              todo={t}
              done={isDone(t.id)}
              onToggle={() => toggle(t.id)}
              onRemove={() => remove(t.id)}
            />
          )}
        </For>
      </TransitionGroup>

      <Inline gap={2} align="center">
        <Text>{remaining} remaining</Text>
        <Button onPress={() => { filter = 'all' }}>All</Button>
        <Button onPress={() => { filter = 'active' }}>Active</Button>
        <Button onPress={() => { filter = 'completed' }}>Completed</Button>
        <Show when={signalOf<typeof hasCompleted>(hasCompleted)}>
          <Button onPress={clearCompleted}>Clear completed</Button>
        </Show>
      </Inline>
    </Stack>
  )
}

// `done` arrives as its own prop, not as `props.todo.done`: the parent reads
// it live by id (see `isDone`), while `todo` is the object the row mounted
// with — fine for `text`, which nothing replaces.
export function TodoRow(props: { todo: Todo; done: boolean; onToggle: () => void; onRemove: () => void }) {
  return (
    <Inline gap={2} align="center">
      <Toggle value={props.done} onChange={props.onToggle} />
      <Text>{props.todo.text}</Text>
      <Button onPress={props.onRemove}>Remove</Button>
    </Inline>
  )
}
