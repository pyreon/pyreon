import { signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { resolveText } from './entry'
import type { PaletteMessages, PaletteMessagesInput, PaletteOptions } from './palette-types'
import { createInline } from './inline-sources'
import type { Inline } from './inline-sources'
import { createSource } from './source'
import type { Source } from './source'
import type { Command, Commands } from './types'

/** One level of nested pages: the command that opened it, and the query that was typed above it. */
export interface PageFrame {
  id: string
  command: Command
  parentQuery: string
  /** The command is not in the registry (it came from an async source): the page keeps its own copy. */
  external?: boolean
}

const DEFAULT_MESSAGES: PaletteMessages = {
  label: 'Command palette',
  placeholder: 'Type a command or search…',
  results: (count) => (count === 1 ? '1 result' : `${count} results`),
  noResults: 'No results',
  loading: 'Loading…',
  failed: (error) => `Failed: ${error instanceof Error ? error.message : String(error)}`,
  unavailable: (title, reason) => (reason === undefined ? `${title}, unavailable` : `${title}, unavailable: ${reason}`),
  recent: 'Recent',
  back: 'Back',
  close: 'Close',
  retry: 'Retry',
}

let counter = 0

/**
 * `palette.messages`: a view over `options.messages` that resolves each field when it is READ, never a copy made at
 * creation. A `Text` accessor is called at every read, so a read inside an effect, a computed or a JSX accessor tracks the
 * locale signal behind it; a getter in `messages` is read each time too. A field left out falls back to English.
 */
function messagesOf(options: PaletteOptions): PaletteMessages {
  const given = (): Partial<PaletteMessagesInput> | undefined => options.messages
  const text = (key: 'label' | 'placeholder' | 'noResults' | 'loading' | 'recent' | 'back' | 'close' | 'retry'): string =>
    resolveText(given()?.[key]) ?? DEFAULT_MESSAGES[key]

  return {
    get label() {
      return text('label')
    },
    get placeholder() {
      return text('placeholder')
    },
    get noResults() {
      return text('noResults')
    },
    get loading() {
      return text('loading')
    },
    get recent() {
      return text('recent')
    },
    get back() {
      return text('back')
    },
    get close() {
      return text('close')
    },
    get retry() {
      return text('retry')
    },
    results: (count) => (given()?.results ?? DEFAULT_MESSAGES.results)(count),
    failed: (error) => (given()?.failed ?? DEFAULT_MESSAGES.failed)(error),
    unavailable: (title, reason) => (given()?.unavailable ?? DEFAULT_MESSAGES.unavailable)(title, reason),
  }
}

/** Everything the parts of a palette share. Plain data and signals: the functions in the other files work on it. */
export interface PaletteCore {
  readonly options: PaletteOptions
  readonly commands: Commands
  readonly messages: Readonly<PaletteMessages>
  readonly open: Signal<boolean>
  readonly query: Signal<string>
  readonly frames: Signal<readonly PageFrame[]>
  readonly active: Signal<string | null>
  readonly running: Signal<string | null>
  readonly runError: Signal<unknown>
  readonly source: Source
  readonly inline: Inline
  readonly ids: { base: string; input: string; list: string }
  /** Bumped at every open and close: work that outlives its session checks it. */
  session: number
  /** Aborts the run in progress when the palette closes. */
  runController: AbortController | null
  /** What had focus when the palette opened. */
  opener: Element | null
  disposed: boolean
}

export function createCore(options: PaletteOptions, commands: Commands): PaletteCore {
  const base = `pyreon-cmd-${++counter}`

  return {
    options,
    commands,
    messages: messagesOf(options),
    open: signal(false),
    query: signal(''),
    frames: signal<readonly PageFrame[]>([]),
    active: signal<string | null>(null),
    running: signal<string | null>(null),
    runError: signal<unknown>(undefined),
    source: createSource(options.debounceMs ?? 150),
    inline: createInline(options.debounceMs ?? 150),
    ids: { base, input: `${base}-input`, list: `${base}-list` },
    session: 0,
    runController: null,
    opener: null,
    disposed: false,
  }
}
