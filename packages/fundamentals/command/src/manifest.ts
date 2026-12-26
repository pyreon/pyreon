import { defineManifest } from '@pyreon/manifest'
import { entry, typeEntry } from './manifest-parts'

/** Every `// =>` line in an example is executed by `src/tests/examples.test.ts` and compared with the value after the arrow. */
export default defineManifest({
  name: '@pyreon/command',
  title: 'Command',
  tagline: 'A command palette for Pyreon: a fuzzy matcher, a registry of commands with shortcuts, recents and nested pages',
  description:
    'Every action of an app, found by typing and run from the keyboard. `@pyreon/command/core` is the pure matcher: `fuzzyMatch` and `rank` are case- and diacritic-insensitive (Résumé is found by "resume", Straße by "strasse", ユーザー by ゆーざー), score word starts, camelCase humps, consecutive characters and prefixes (so "np" finds New Project), match the words of a query in any order, and return ranges in UTF-16 offsets that are right for emoji and combining marks, for highlighting. `createRanker` keeps the prepared texts and narrows: a query that extends the previous one only looks at what the previous one matched. The registry (`createCommands`, `useCommands`, `useCommand`, `provideCommands`) holds the commands: `useCommand` registers one for the lifetime of a component, so the list always matches what is on screen; a title can be a function (switching the locale re-ranks); a command can have nested pages (`children`); recents are kept and can be persisted; a command with a `shortcut` is registered through `@pyreon/hotkeys` exactly once while it is registered and enabled, with a development warning that names both commands when two share a shortcut. Typo tolerance is not part of v0. `createPalette` is the state of the palette with no markup: open and close, the query, nested pages three deep, the rows grouped and ranked, async sources (debounced, cancellable, latest answer wins, the previous rows kept while the next load and dropped when it fails, a failed one asked again with `retry()`; inside a page, or from the root with `inline: true`), the active row and the whole ARIA combobox wiring. `<CommandPalette>` (`@pyreon/command/components`) is a complete renderer in a native modal `<dialog>`: the page behind is inert, focus is kept inside and comes back, scroll is locked without a shift, a polite live region announces counts and reasons, and long lists are windowed. On the server the registry and the palette are inert.',
  category: 'universal',
  multiplatform: {
    tier: 'web-only',
    rationale: 'a keyboard-driven DOM overlay built on @pyreon/hotkeys; native apps have no command palette convention and the matcher is plain TypeScript a native app can call itself',
  },
  features: [
    'A fuzzy matcher: subsequence, case- and diacritic-insensitive, katakana and hiragana folded, German letters spelled out, scored for word starts, humps, runs and prefixes; words of a query in any order',
    'Match ranges in UTF-16 offsets, right for surrogate pairs, emoji sequences, flags and combining marks, for highlighting',
    'createRanker: prepared texts cached (bounded) and an exact narrowing for a query that extends the previous one',
    'A registry: useCommand registers for the life of a component; the latest registration of an id wins and gives it back when removed; titles as functions follow the locale',
    'Shortcuts through @pyreon/hotkeys: one registration per enabled command, moved only when the shortcut changed, modifier shortcuts fire in text fields and bare keys do not, a dev warning for two commands on one shortcut',
    'Recents with a bounded recency boost, persisted through any { get, set } storage',
    'createPalette: the state of a palette (pages, grouped ranked rows, async sources with latest-wins and retry of a failed one, the ARIA wiring) with no markup; <CommandPalette> renders it as a modal dialog with focus trap and return, inert background, announcements and windowed long lists',
    'Inert on the server; unregister, dispose and unmount leave no hotkey, listener, computed or effect behind',
    'resetScope(\'user\') clears the recents, in their storage too; `recents: { perUser: false }` keeps them',
  ],
  longExample: `import { createCommands } from '@pyreon/command'

const commands = createCommands()
commands.register([{ id: 'new-project', title: 'New Project' }, { id: 'open-panel', title: 'Open Panel' }])

commands.search('np')[0]!.id   // => 'new-project'
commands.search('np')[0]!.ranges   // => [[0, 1], [4, 5]]`,
  api: [
    entry('fuzzyMatch', '(query, text, options?: { anyOrder? }) => { score, ranges } | null', 'Match `query` against `text`: a subsequence of the text, case- and diacritic-insensitive, scored for word starts, humps, consecutive characters and prefixes. The words of the query match in any order. An empty query matches everything with score 0. `ranges` are sorted, merged `[start, end)` UTF-16 offsets for highlighting.', `fuzzyMatch('np', 'New Project')?.ranges   // => [[0, 1], [4, 5]]
fuzzyMatch('resume', 'Résumé')?.ranges   // => [[0, 6]]
fuzzyMatch('xyz', 'New Project')   // => null`),
    entry('rank', '(query, items, getText, options?) => Ranked[]', 'Rank `items` against `query`, best first. `getText` returns one text or several (title, then keywords): the best one counts, and a text after the first is weighted down. Equal scores keep the order of `items`. `boost` adds to the score and `priority` breaks ties; `limit` keeps the best few.', `rank('sa', ['Save', 'Save As…', 'Disable Autosave'], (t) => t).map((r) => r.item)   // => ['Save', 'Save As…', 'Disable Autosave']
rank('np', ['Open Panel', 'New Project'], (t) => t)[0]!.item   // => 'New Project'`),
    entry('createRanker', '(getText, options?: { maxCacheSize? }) => { rank, reset, lastScanned }', 'A ranker that remembers: the prepared (split and folded) texts, bounded by `maxCacheSize`, and the previous candidates, so a query that extends the previous one on the same list only looks at what matched before. The answer is exactly the one a fresh `rank` gives. Call `reset()` when the texts of the items changed.', `const ranker = createRanker<string>((t) => t)
const list = ['open', 'close', 'save']
ranker.rank('o', list).length   // => 2
(ranker.rank('o', list), ranker.rank('op', list).length)   // => 1
(ranker.rank('o', list), ranker.rank('op', list), ranker.lastScanned)   // => 2`),
    entry('MAX_QUERY_UNITS', 'number', 'A query is cut at this many characters (128).', `MAX_QUERY_UNITS   // => 128`, { kind: 'constant' }),
    entry('MAX_QUERY_WORDS', 'number', 'Words of a query beyond this many (8) are ignored.', `MAX_QUERY_WORDS   // => 8`, { kind: 'constant' }),
    entry('MAX_TEXT_UNITS', 'number', 'Only the first this many (512) units of a text are matched.', `MAX_TEXT_UNITS   // => 512`, { kind: 'constant' }),
    entry('prepareText', '(text) => PreparedText', 'Split and fold a text once (units, folded keys, offsets, position bonuses). `fuzzyMatch` accepts the result in place of the string.', `prepareText('Résumé').keys   // => ['r', 'e', 's', 'u', 'm', 'e']`),
    entry('prepareQuery', '(query, options?) => PreparedQuery', 'Split and fold a query into words. `key` is the folded words joined by one space: equal keys are equal queries, and a key that starts with another narrows it.', `prepareQuery('  New   Project ').key   // => 'new project'`),
    entry('matchPrepared', '(query: PreparedQuery, text: PreparedText) => { score, ranges } | null', 'The engine behind `fuzzyMatch`, for callers that prepared both sides.', `matchPrepared(prepareQuery('rs'), prepareText('Résumé'))?.ranges   // => [[0, 1], [2, 3]]`),
    entry('createCommands', '(options?: { recents?, groups?, onError? }) => Commands', 'A registry of commands. `register` takes a command, a list or a function that returns one, and returns the unregister (inside a component it also runs on unmount). `search` ranks the registered commands (or the `children` of `parent`), `run` runs one by id, `recents` lists the last ones run. Registering an id that is registered shadows it until the new one is removed. Inert on the server.', `const commands = createCommands({ recents: { max: 3 } })
const off = commands.register({ id: 'save', title: 'Save', keywords: ['write'] })
commands.search('write')[0]!.field   // => 'keyword'
off()
commands.commands().length   // => 0`),
    entry('createPalette', '(options?: PaletteOptions) => Palette', 'The state of a command palette with no markup. `open(page?)`, `close()`, `toggle()`, a query, a stack of nested pages (`back()`), `results()` (rows grouped and ranked, async rows as they arrive) and `groups()`, the active row and `move(...)`, `runActive()` (opens a page, or runs and closes unless `keepOpen`; an error stays on the palette), a polite `announcement()`, and `inputProps`, `listProps`, `itemProps(item)` and `groupProps(group)` for a renderer of your own. Registers `mod+k` through `@pyreon/hotkeys` (`hotkey: false` for none). `label`, `placeholder` and every text field of `messages` (`noResults`, `loading`, `recent`, `back`, `close`, ...) take a string or an accessor, resolved when rendered or announced, so a signal-backed locale (`() => i18n.t(...)`) updates open and closed palettes without remaking them; `palette.messages` resolves each field when read, so read it in an accessor (`aria-label={() => palette.messages.back}`). One palette is open at a time. Inert on the server.', `const commands = createCommands()
commands.register([{ id: 'save', title: 'Save' }, { id: 'open', title: 'Open File' }])
const palette = createPalette({ commands, hotkey: false })
palette.open()
palette.setQuery('sav')
palette.results().map((r) => r.id)   // => ['save']
(palette.open(), palette.setQuery('xyz'), palette.announcement())   // => 'No results'`),
    entry('palette.retry', '() => void', 'Ask the async sources whose request for the current query failed again, at once (no debounce): the page\'s source and each failed `inline` source; the sources that answered are not asked and their rows stay. The retried source is `\'loading\'` again with its error cleared, and a newer query, leaving the page or closing supersedes it and aborts its signal, as with any request. A source that answers synchronously settles one task later, so the loading state shows and a repeated failure is announced again. Does nothing when no source failed. A failed run is never retried, and while it is the error on show (`error()` reports it first) `canRetry()` is false and `retry()` does nothing, so the button never sits under a run\'s message. `palette.canRetry()` says whether there is something to retry (`<CommandError retry />` shows its button by it). There is no per-source reload: the palette exposes no source handles, and the failed sources are exactly the ones worth asking again.', `const commands = createCommands()
let up = false
const offline = () => { throw new Error('offline') }
commands.register({ id: 'users', title: 'Users', children: () => (up ? [{ id: 'ada', title: 'Ada' }] : offline()) })
const palette = createPalette({ commands, hotkey: false, debounceMs: 0 })
palette.open('users')
palette.status()   // => 'error'
palette.canRetry()   // => true
(up = true, palette.retry(), palette.status())   // => 'loading'
(up = true, palette.retry(), palette.canRetry())   // => false`, { since: '0.56.0' }),
    entry('CommandPalette', '(props: CommandPaletteProps) => VNode', 'A complete palette in a native modal `<dialog>` (import `@pyreon/command/components`): opens on `mod+k`, focus moves to the input, Tab stays inside, the page behind is inert, scroll is locked without a layout shift, Escape goes back a page and then closes, focus returns to what had it, and the close and back buttons work on touch. Pass `palette` (from `createPalette`) or the palette options (`commands`, `hotkey`, `placeholder`, `messages`, `emptyQuery`, `showDisabled`, `filter`, `debounceMs`). Closed, it renders nothing, so the server and the first client render agree. Give it children to lay it out yourself with the parts.', `import { CommandPalette } from '@pyreon/command/components'
import { createCommands } from '@pyreon/command'
import '@pyreon/command/style.css'

const commands = createCommands()
export const App = () => <CommandPalette commands={commands} hotkey="mod+k" />`, { kind: 'component' }),
    entry('CommandInput', '(props: { class? }) => VNode', 'The `<input role="combobox">` of the nearest palette: `aria-expanded`, `aria-controls`, `aria-activedescendant` and the keyboard are wired.', `import { CommandInput } from '@pyreon/command/components'

export const Field = () => <CommandInput class="my-input" />`, { kind: 'component' }),
    entry('CommandList', '(props: { class?, virtualizeAfter?, rowHeight?, children? }) => VNode', 'The `role="listbox"` element with the groups and rows of the nearest palette. Beyond `virtualizeAfter` rows (300) only the rows in view are in the DOM; they keep `aria-setsize` and `aria-posinset`, and every row has one height (`rowHeight`).', `import { CommandList } from '@pyreon/command/components'

export const Results = () => <CommandList virtualizeAfter={500} rowHeight={44} />`, { kind: 'component' }),
    entry('CommandGroup', '(props: { group, class?, headingClass?, children? }) => VNode', 'A `role="group"` with its heading (named by `aria-labelledby`) and its rows.', `import { CommandGroup, usePalette } from '@pyreon/command/components'

export const Groups = () => <>{usePalette().groups().map((group) => <CommandGroup group={group} />)}</>`, { kind: 'component' }),
    entry('CommandItem', '(props: { item, class?, style?, children? }) => VNode', 'A `role="option"` row: the pointer moves the active row, a click runs it, pressing it keeps focus in the input. The default content is the icon, the highlighted title and subtitle, the reason a disabled command cannot run, the shortcuts and a chevron for a page; pass children to replace it.', `import { CommandItem, Highlight, usePalette } from '@pyreon/command/components'

export const Rows = () => <>{usePalette().results().map((item) => <CommandItem item={item}><Highlight text={item.title} ranges={item.ranges} /></CommandItem>)}</>`, { kind: 'component' }),
    entry('Highlight', '(props: { text, ranges, markClass? }) => VNode', 'A text with the runs of `ranges` in `<mark>`.', `import { Highlight } from '@pyreon/command/components'

export const Title = () => <Highlight text="New Project" ranges={[[0, 1], [4, 5]]} />`, { kind: 'component' }),
    entry('CommandShortcut', '(props: { shortcut?, class?, children? }) => VNode', 'A `<kbd>` for a shortcut.', `import { CommandShortcut } from '@pyreon/command/components'

export const Keys = () => <CommandShortcut shortcut="Ctrl+K" />`, { kind: 'component' }),
    entry('CommandEmpty', '(props: { class?, children? }) => VNode', 'Shown when a query or a page has no rows (and nothing is loading).', `import { CommandEmpty } from '@pyreon/command/components'

export const None = () => <CommandEmpty>Nothing matches.</CommandEmpty>`, { kind: 'component' }),
    entry('CommandLoading', '(props: { class?, children? }) => VNode', 'Shown while an async source or a run is pending (hidden from assistive technology: the live region says it).', `import { CommandLoading } from '@pyreon/command/components'

export const Busy = () => <CommandLoading />`, { kind: 'component' }),
    entry('CommandError', '(props: { class?, children?, retry?, retryClass? }) => VNode', 'Shown while the async source or the run has failed, with `messages.failed(error)` (hidden from assistive technology: the live region says it). The failed source lists no rows meanwhile. With `retry`, a native `<button>` labelled `messages.retry` (default "Retry") calls `palette.retry()` and moves focus back to the input; it is shown only while the failure on show is a source\'s (`palette.canRetry()`), never under a failed run\'s message, and is described by the message (`aria-describedby`). `retry` is reactive. The default dialog renders `<CommandError retry />`; in a layout of your own the button is off unless you pass `retry`.', `import { CommandError } from '@pyreon/command/components'

export const Failed = () => <CommandError retry />`, { kind: 'component', since: '0.56.0' }),
    entry('usePalette', '() => Palette', 'The palette of the nearest `<CommandPalette>`, for parts of your own.', `typeof usePalette`),
    entry('routeCommands', '(routes: RouteLike[], options: { navigate, filter?, title?, group?, keywords?, id? }) => Command[]', 'Navigation commands from the routes you gave `createRouter` (import `@pyreon/command/router`): one per route you can go to without more information; a path with a parameter or a wildcard, and a redirect, are left out, and a child path is joined to its parent. The router does not expose its route table, so this takes the same array; `navigate` is `router.push`. The title is `meta.title`, else the name or the last segment made readable, "Home" for the root; the path is always a keyword.', `const routes = [{ path: '/', name: 'home' }, { path: '/settings', meta: { title: 'Settings' }, children: [{ path: 'profile' }, { path: ':section' }] }, { path: '/users/:id' }]
routeCommands(routes, { navigate: () => {} }).map((c) => c.id)   // => ['route:/', 'route:/settings', 'route:/settings/profile']
routeCommands(routes, { navigate: () => {}, filter: (r) => r.path !== '/' }).map((c) => c.title)   // => ['Settings', 'Profile']`),
    entry('useCommands', '() => Commands', 'The registry provided by the nearest `provideCommands`, or the app-wide default registry.', `typeof useCommands   // => 'function'`),
    entry('useCommand', '(command | command[] | () => command) => void', 'Register a command, a list, or a function that returns a command, for the lifetime of the component: it and its shortcut go away on unmount, so the list matches the screen. A function reads signals; its fields update in place and the shortcut is re-registered only when it changed.', `typeof useCommand   // => 'function'`),
    entry('provideCommands', '(commands: Commands) => void', 'Make a registry the one used by this component and everything below it.', `typeof provideCommands   // => 'function'`),
    entry('isCommandEnabled', '(command) => boolean', 'Whether a command is enabled: `enabled` is a boolean or a function, and absent means enabled.', `isCommandEnabled({ id: 'a', title: 'A', enabled: () => false })   // => false`),
    entry('formatShortcut', '(shortcut: string) => string', 'A shortcut as the user reads it on this platform (`@pyreon/hotkeys` `formatCombo`): `mod+k` is "⌘+K" on macOS and "Ctrl+K" elsewhere; a sequence keeps its spaces.', `formatShortcut('ctrl+shift+p')   // => 'Ctrl+Shift+P'`),
    entry('shortcutKeys', '(shortcut: string) => string[][]', 'The keys of each press, to render them as keycaps.', `shortcutKeys('ctrl+k')   // => [['Ctrl', 'K']]`),
    entry('hasCommandModifier', '(shortcut: string) => boolean', 'Whether a shortcut has Ctrl, Alt or Meta (Shift alone does not count). Such a shortcut fires while a text field has focus; a bare key does not. This is the rule commands follow.', `hasCommandModifier('ctrl+k')   // => true`),
    typeEntry('Command', 'interface Command { id; title; subtitle?; keywords?; group?; icon?; shortcut?; enabled?; disabledReason?; run?(context); children?; keepOpen?; priority? }', 'One command. `title`, `subtitle` and `disabledReason` can be functions; `children` is a nested page (a list) or, for an async source, a function of the query and an AbortSignal.', `const command: Command = { id: 'save', title: 'Save', shortcut: 'mod+s', run: () => {} }`),
    typeEntry('Commands', 'interface Commands { register(); registerGroup(); commands(); groups(); get(); run(); search(); recents(); clearRecents(); dispose() }', 'The registry returned by `createCommands`.', `const commands: Commands = createCommands()`),
    typeEntry('Match', 'interface Match { command; id; title; score; field: "title" | "subtitle" | "keyword"; ranges; group; enabled; disabledReason; recent }', 'One search result. `ranges` are offsets into the text named by `field`.', `const none: readonly Match[] = createCommands().search('x')`),
    typeEntry('Palette', 'interface Palette { isOpen(); open(page?); close(); toggle(); query(); setQuery(); page(); pageTitle(); back(); results(); groups(); status(); error(); retry(); canRetry(); running(); activeId(); setActive(); move(); runActive(); runItem(); announcement(); messages; label(); placeholder(); inputProps; listProps; itemProps(); groupProps(); ids; dispose() }', 'What `createPalette` returns.', `const palette: Palette = createPalette({ hotkey: false })`),
    typeEntry('ResultItem', 'interface ResultItem { id; command; title; subtitle; ranges; subtitleRanges; group; enabled; disabledReason; recent; hasPage; shortcuts; index }', 'One row of the list, with the ranges to highlight and the shortcuts as the user reads them.', `const rows: readonly ResultItem[] = createPalette({ hotkey: false }).results()`),
    typeEntry('RouteLike', 'interface RouteLike { path: string; name?: string; meta?: { title? }; redirect?: unknown; children?: RouteLike[] }', 'The part of a `@pyreon/router` route record that `routeCommands` reads. A `RouteRecord` fits.', `const route: RouteLike = { path: '/', meta: { title: 'Home' } }`),
    typeEntry('RunContext', 'interface RunContext { id; source: "palette" | "shortcut" | "programmatic"; query; signal; commands }', 'What a command\'s `run` receives.', `const run = (ctx: RunContext) => ctx.source`),
  ],
  gotchas: [
    { label: 'No typo tolerance in v0', note: 'The matcher finds subsequences. A letter that is missing is fine ("prjct" finds "Project"); a letter that is transposed or wrong is not corrected ("porject" does not).' },
    { label: 'Words match in any order, in one text', note: '"project new" finds "New Project". All the words must match the same text (the title, or the subtitle, or one keyword), not different ones.' },
    { label: 'A later registration of an id wins', note: 'Two screens that both register "save" do not duplicate it: the later registration answers to the id and its shortcut, and the earlier one is back when the later one is removed (a screen change mounts the new page before it unmounts the old one). Development warns once.' },
    { label: 'Shortcuts follow hotkeys\' input rule, with one difference', note: 'A shortcut with Ctrl, Alt or Meta fires while a text field has focus; a bare key (g, /, ?) and Shift alone do not, so typing never runs a command. Hotkeys\' own default suppresses every shortcut in an input; commands opt modifier shortcuts in.' },
    { label: 'Nested pages have no shortcuts', note: 'A command inside `children` is reached through its page; its `shortcut` is not registered (development warns). Register a command you want a shortcut for at the top level.' },
    { label: 'Recents are recency only', note: 'The storage holds a list of ids, so the boost is by how recently a command ran, bounded below one word-start bonus: it settles close calls and never overturns a clearly better match. Frequency is not tracked.' },
    { label: 'Narrowing needs the same list', note: '`createRanker` reuses candidates only for the same array and the same options; the registry resets its rankers when a function title changes. If you keep a ranker over texts that change, call `reset()`.' },
    { label: 'Long input is cut', note: 'A query is cut at 128 characters and 8 words, a text is matched on its first 512 units. Both are far beyond a command title.' },
    { label: 'A failed source stays failed until asked again', note: 'Typing the same query does not ask again (the query did not change). Call `palette.retry()`, or render `<CommandError retry />` (the default dialog does), to ask the failed sources again for the current query.' },
    {
      label: 'Sign-out',
      note: '`resetScope(\'user\')` (from `@pyreon/reactivity`) clears the recents, in the `storage` you passed too. Commands registered in a component go with it; those registered at module level stay. `recents: { perUser: false }` keeps the recents.',
    },
  ],
  since: '0.53.0',
})
