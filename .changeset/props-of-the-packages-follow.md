---
'@pyreon/code': patch
'@pyreon/command': patch
'@pyreon/flow': patch
'@pyreon/rich-text': patch
'@pyreon/solid-compat': patch
'@pyreon/svelte-compat': patch
'@pyreon/toast': patch
'@pyreon/upload': patch
'@pyreon/zero-content': patch
---

The components of these packages follow their props. `<CodeEditor class={wide() ? 'wide' : ''} />` kept its first class, and so did the text, class or style props of most components of `@pyreon/command`, `@pyreon/flow`, `@pyreon/rich-text` and `@pyreon/zero-content`: a prop was read once, when the component was made. It works like a component of your own app now.

- **flow**: `<MiniMap>` uses its `class` and `style`. Before, it ignored both. `<NodeToolbar>` follows `showOnSelect`, and `<Flow>` its `class`, `style` and `ariaLabel`. `<Flow>` reads its `instance`, `nodeTypes`, `edgeTypes` and `connectionLine` once, as before.
- **code**: a tab of `<TabbedEditor>` keeps its element when you choose another one, and so the focus. `<CodeEditor>` and `<TabbedEditor>` read their `instance` once. Two files with one name in `createTabbedEditor({ tabs })` are two tabs.
- **upload**: the file dialog of `<FileDrop>` and `<FilePicker>` follows `directories`.
- **zero-content**: `<Math>` and `<Mermaid>` draw a text that reads a signal (they showed nothing), and draw it again when it changes. `<Example>` loads another `file`. `<Tabs>` with a list that arrives later has an active tab. `<Toc>` watches the headings of the new page after a navigation. The blog components show a post, a tag or a link that changes.
- **zero-content**: the preview of `<Playground>` follows what you type. It showed only what the editors started with.
- **command**: `<Highlight>` follows its text and its ranges. `<CommandItem>` and `<CommandGroup>` read their `item` and `group` once, as before: a row is of one item.
- In an app that comes from React or Preact, what your app shows in one of these components stays when the app renders again: a typed text, the focus and the state. In `<NodeToolbar>`, `<FileDrop>`, `<FilePicker>` and `<CommandPalette>` it started anew. `<FileDrop>` and `<FilePicker>` keep their list of refused files too, and the region that a screen reader listens to. A node type written in the JSX (`nodeTypes={{ task: (p) => … }}`) is a new component with each render there, so those nodes start anew; write it outside of your component.
- In an app that is written for Solid or Svelte, a component that you show in a slot or in a function among the children is mounted again with each new element there, and the old one ends. So `onMount` always gets the element that is on the page. In Solid, a function with a signal of its own is a component there, and what you show in it keeps its state.

Upgrade: none
