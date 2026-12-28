import { createContext, provide, useContext } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'
import { _currentScope, _lastingWith } from '@pyreon/reactivity/internal'
import { createCommands } from './commands'
import { detached } from './entry'
import type { Command, Commands } from './types'

const CommandsContext = createContext<Commands | null>(null)

let fallback: Commands | null = null

/** The registry an app uses when it provides none. Created on first use; inert on the server. */
function defaultCommands(): Commands {
  fallback ??= detached(() => createCommands())
  return fallback
}

/** The registry provided by the nearest `provideCommands`, or the app-wide default. */
export function useCommands(): Commands {
  return useContext(CommandsContext) ?? defaultCommands()
}

/** Make `commands` the registry of this component and everything below it. */
export function provideCommands(commands: Commands): void {
  provide(CommandsContext, commands)
}

/**
 * Register a command, a list of them, or a function that returns one, for the lifetime of the component: when it unmounts the command and its shortcut go away, so the
 * list always matches what is on screen. Pass a function to read signals: its fields update in place and the shortcut
 * is re-registered only when it changed.
 */
export function useCommand(command: Command | readonly Command[] | (() => Command)): void {
  const commands = useCommands()
  if (!_currentScope()?._last) {
    commands.register(command)

    return
  }
  for (const one of typeof command === 'function' ? [command()] : [command].flat() as Command[]) {
    _lastingWith([useCommand, one.id], one, (newest, now) => registerLasting(commands, newest, now))
  }
}

/** What one can see of a command. Its functions are not compared: those of the last run are the ones that are called. */
const seenOf = (command: Command): string =>
  JSON.stringify(command, (_, value: unknown) => {
    if (typeof value === 'function') return value.name

    return typeof Node !== 'undefined' && value instanceof Node ? undefined : value
  })

/**
 * For a body that runs again (a compat layer): the command stays registered, in its place, and the list changes only when
 * something of it that one can see did. Registered anew, it would change in each run, and a body that shows it never rest.
 */
function registerLasting(commands: Commands, command: Command, now: () => Command): void {
  const seen = computed(() => seenOf(now()), { equals: Object.is })

  commands.register(() => {
    seen()

    // Another object says that it changed. It answers with the values of the last run.
    return new Proxy(command, {})
  })
}

/** @internal Testing: dispose the app-wide default registry and start the next `useCommands()` with a fresh one. */
export function _resetDefaultCommands(): void {
  fallback?.dispose()
  fallback = null
}
