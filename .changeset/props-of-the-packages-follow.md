---
'@pyreon/code': patch
'@pyreon/command': patch
'@pyreon/flow': patch
'@pyreon/i18n': patch
'@pyreon/rich-text': patch
'@pyreon/toast': patch
'@pyreon/upload': patch
'@pyreon/zero-content': patch
---

The components of these packages follow their props. `<CodeEditor class={wide() ? 'wide' : ''} />` kept its first class, and so did the text, class or style props of most components of `@pyreon/command`, `@pyreon/flow`, `@pyreon/rich-text` and `@pyreon/zero-content`: a prop was read once, when the component was made. It works like a component of your own app now.

- **flow**: `<MiniMap>` uses its `class` and `style`. Before, it ignored both. `<NodeToolbar>` follows `showOnSelect`, and `<Flow>` its `class`, `style` and `ariaLabel`.
- **upload**: the file dialog of `<FileDrop>` and `<FilePicker>` follows `directories`.
- **zero-content**: `<Math>` and `<Mermaid>` draw a text that reads a signal (they showed nothing), and draw it again when it changes. `<Example>` loads another `file`. `<Tabs>` with a list that arrives later has an active tab. `<Toc>` watches the headings of the new page after a navigation.
- **command**: `<Highlight>` follows its text and its ranges. `<CommandItem>` and `<CommandGroup>` read their `item` and `group` once, as before: a row is of one item.

Upgrade: none
